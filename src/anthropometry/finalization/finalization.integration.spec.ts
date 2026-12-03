import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource, DataSourceOptions } from 'typeorm';
import * as request from 'supertest';
import { RolesGuard } from '../../guards/roles.guard';
import { UserType } from '../../utils/user-type.enum';
import { CreateAnthropometryTables1793642400000 } from '../../migration/1793642400000-CreateAnthropometryTables';
import { CreateAnthropometryRequests1793650000000 } from '../../migration/1793650000000-CreateAnthropometryRequests';
import { AnthropometryModule } from '../anthropometry.module';
import {
  AnthropometryProtocol,
  EquationSex,
} from '../entities/anthropometry.enums';
import { ProtocolDefinition } from '../catalog/protocol-catalog.types';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import {
  ANTHROPOMETRY_PROTOCOL_DEFINITIONS,
  PENDING_PROTOCOL_DEFINITIONS as PROTOCOL_DEFINITIONS,
} from '../catalog/protocol-definitions';
import {
  ANTHROPOMETRY_CALCULATION_METHODS,
  ANTHROPOMETRY_CLOCK,
} from '../calculation/calculation-methods';
import { CalculationEngineService } from '../calculation/calculation-engine.service';

const databaseUrl = process.env.ANTHROPOMETRY_TEST_DATABASE_URL;
const describeDatabase = databaseUrl ? describe : describe.skip;
// Artificial functions and approval metadata are test fixtures, never registered in production.
const synthetic: ProtocolDefinition = {
  code: AnthropometryProtocol.JACKSON_POLLOCK_3,
  version: 'finalization-test-only',
  name: 'Synthetic fixture',
  active: true,
  skinfoldCount: 3,
  variants: [EquationSex.MALE, EquationSex.FEMALE].map((equationSex) => ({
    equationSex,
    validationStatus: 'approved',
    validationMessage: null,
    approval: {
      approvedBy: 'Synthetic test',
      approvedAt: '2026-11-02T00:00:00Z',
      evidenceVersion: 'test-criteria',
    },
    references: [
      {
        title: 'Synthetic test',
        citation: 'Not a scientific reference or approval.',
        url: null,
      },
    ],
    rules: {
      requiredSkinfolds: ['chest', 'abdominal', 'thigh'],
      requiresAge: true,
      minAgeYears: 18,
      maxAgeYears: 61,
      requiredInputs: ['ageYears'],
      criteria: 'Synthetic fixture only.',
      methodVersion: 'test-density',
      densityConversionVersion: 'test-conversion',
    },
  })),
};
const methods = {
  density: [
    {
      version: 'test-density',
      calculate: (ctx) => 1 + ctx.skinfoldSumMm / 1000 + ctx.ageYears / 100000,
    },
  ],
  conversion: [{ version: 'test-conversion', calculate: (d) => d * 10 }],
};
const clock = () => new Date('2026-11-02T12:00:00Z');

describeDatabase(
  'Assessment finalization and revisions with real PostgreSQL',
  () => {
    let app: INestApplication, dataSource: DataSource, jwt: JwtService;
    const previousSecret = process.env.JWT_SECRET;
    const schema = `finalization_test_${randomBytes(6).toString('hex')}`;
    const endpoint = '/api/v2/anthropometry/assessments';
    const input = () => ({
      customerId: 101,
      assessmentDate: '2026-10-15',
      birthDate: '1990-06-10',
      equationSex: 'male',
      weightKg: 80,
      heightCm: 180,
      protocol: { code: synthetic.code, version: synthetic.version },
      perimetry: {
        shoulders: 110,
        chest: 100,
        abdomen: 85,
        waist: 80,
        hip: 100,
        neck: 37,
        wrist: 17,
        rightArmRelaxed: 30,
        leftArmRelaxed: 30,
        rightArmContracted: 33,
        leftArmContracted: 33,
        rightThigh: 50,
        leftThigh: 50,
        rightCalf: 35,
        leftCalf: 35,
      },
      skinfolds: {
        subscapular: 12,
        triceps: 10,
        suprailiac: 14,
        midaxillary: 9,
        calf: 10,
        chest: 8,
        abdominal: 15,
        thigh: 18,
        biceps: 6,
      },
      notes: 'Parecer sintético',
    });
    const token = (role: number = UserType.Admin, id: unknown = 7) =>
      jwt.sign({ userId: id, typeUser: role });
    const path = (id: number, version = 1) =>
      `${endpoint}/${id}/versions/${version}`;
    const create = (body: object = input()) =>
      request(app.getHttpServer())
        .post(endpoint)
        .set('Authorization', `Bearer ${token()}`)
        .set('Idempotency-Key', randomUUID())
        .send(body);
    const get = (id: number, version = 1) =>
      request(app.getHttpServer())
        .get(path(id, version))
        .set('Authorization', `Bearer ${token()}`);
    const finalize = (
      id: number,
      revision = 1,
      key = randomUUID(),
      version = 1,
      auth?: string,
    ) =>
      request(app.getHttpServer())
        .post(path(id, version) + '/finalize')
        .set('Authorization', auth ?? `Bearer ${token()}`)
        .set('Idempotency-Key', key)
        .send({ expectedRevision: revision });
    const reopen = (
      id: number,
      revision = 2,
      key = randomUUID(),
      version = 1,
      auth?: string,
    ) =>
      request(app.getHttpServer())
        .post(path(id, version) + '/reopen')
        .set('Authorization', auth ?? `Bearer ${token()}`)
        .set('Idempotency-Key', key)
        .send({ expectedRevision: revision, reason: 'Correção solicitada' });

    beforeAll(async () => {
      if (
        !['localhost', '127.0.0.1', '[::1]'].includes(
          new URL(databaseUrl).hostname,
        )
      )
        throw new Error(
          'Use disposable local PostgreSQL for finalization tests.',
        );
      const options: DataSourceOptions = {
        type: 'postgres',
        url: databaseUrl,
        schema,
        entities: [`${__dirname}/../../**/*.entity{.ts,.js}`],
        synchronize: false,
        migrationsRun: false,
        installExtensions: false,
        extra: { options: `-c search_path=${schema}`, max: 10 },
      };
      dataSource = await new DataSource(options).initialize();
      const runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.query(`CREATE SCHEMA "${schema}"`);
      await runner.query(
        'CREATE TABLE "user"(id serial PRIMARY KEY,name varchar NOT NULL)',
      );
      await runner.query(
        'CREATE TABLE customer(id serial PRIMARY KEY,name varchar NOT NULL,user_id integer NOT NULL,birth_date date,weight numeric,height numeric)',
      );
      await new CreateAnthropometryTables1793642400000().up(runner);
      await new CreateAnthropometryRequests1793650000000().up(runner);
      await runner.release();
      process.env.JWT_SECRET = 'finalization-test-secret';
      const module = await Test.createTestingModule({
        imports: [
          TypeOrmModule.forRootAsync({
            useFactory: () => ({ ...options, retryAttempts: 1 }),
            dataSourceFactory: async () => dataSource,
          }),
          AnthropometryModule,
          JwtModule.register({ secret: process.env.JWT_SECRET }),
        ],
      })
        .overrideProvider(AnthropometryPublicationNotifications)
        .useValue({
          enqueue: jest.fn().mockResolvedValue(undefined),
          deliverAfterCommit: jest.fn().mockResolvedValue(undefined),
        })
        .overrideProvider(ANTHROPOMETRY_PROTOCOL_DEFINITIONS)
        .useValue([...PROTOCOL_DEFINITIONS, synthetic])
        .overrideProvider(ANTHROPOMETRY_CALCULATION_METHODS)
        .useValue(methods)
        .overrideProvider(ANTHROPOMETRY_CLOCK)
        .useValue(clock)
        .compile();
      app = module.createNestApplication({ logger: false });
      jwt = module.get(JwtService);
      app.useGlobalGuards(new RolesGuard(module.get(Reflector), jwt));
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        }),
      );
      app.setGlobalPrefix('api/v2');
      await app.listen(0, '127.0.0.1');
    }, 30000);
    beforeEach(async () => {
      await dataSource.query(
        `TRUNCATE "${schema}".customer,"${schema}"."user" RESTART IDENTITY CASCADE`,
      );
      await dataSource.query(
        `INSERT INTO "user"(id,name) VALUES (7,'Profissional sintético'),(8,'Outro profissional')`,
      );
      await dataSource.query(
        `INSERT INTO customer(id,name,user_id) VALUES (101,'Aluno sintético',7),(202,'Outro aluno',8)`,
      );
    });
    afterEach(() => jest.restoreAllMocks());
    afterAll(async () => {
      if (dataSource?.isInitialized)
        await dataSource.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      if (app) await app.close();
      if (dataSource?.isInitialized) await dataSource.destroy();
      if (previousSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = previousSecret;
    });

    it('recalculates saved data, freezes raw results and criteria, without publishing or creating a PDF', async () => {
      const a = (await create().expect(201)).body.assessment;
      const result = await finalize(a.id).expect(200);
      const v = result.body.assessment;
      expect(result.headers['cache-control']).toBe('no-store');
      expect(v).toMatchObject({
        version: 1,
        revision: 2,
        status: 'finalized',
        ageYears: 36,
        isVisibleToStudent: false,
        publishedAt: null,
        pdf: { status: 'not-requested' },
      });
      expect(v.finalizedAt).toEqual(expect.any(String));
      expect(v.data.notes).toBe('Parecer sintético');
      expect(v.results.bmi.value).toBe(24.69);
      expect(v.results.skinfoldSumMm.value).toBe(41);
      expect(v.results.bodyDensity.value).toBe(1.04136);
      expect(v.results.fatMassKg.value).toBe(8.33);
      expect(v.scientificSnapshot).toMatchObject({
        protocol: { code: synthetic.code, version: synthetic.version },
        criteriaVersion: 'test-criteria',
        appliedRules: { requiredSkinfolds: ['chest', 'abdominal', 'thigh'] },
      });
      const rows = await dataSource.query(
        'SELECT key,value FROM anthropometric_results',
      );
      expect(rows).toHaveLength(8);
      expect(Number(rows.find((r) => r.key === 'fatMassKg').value)).toBeCloseTo(
        8.33088,
        12,
      );
      expect(
        await dataSource.query('SELECT * FROM anthropometric_documents'),
      ).toHaveLength(0);
      expect((await get(a.id).expect(200)).body).toEqual(result.body);
      await request(app.getHttpServer())
        .patch(path(a.id))
        .set('Authorization', `Bearer ${token()}`)
        .send({ expectedRevision: 2, notes: 'Não alterar' })
        .expect(409);
    });

    it('blocks all eight real pending variants without saving results or a finalization key', async () => {
      for (const definition of PROTOCOL_DEFINITIONS)
        for (const variant of definition.variants) {
          const a = (
            await create({
              ...input(),
              protocol: { code: definition.code, version: definition.version },
              equationSex: variant.equationSex,
            }).expect(201)
          ).body.assessment;
          const response = await finalize(a.id).expect(422);
          expect(response.body.code).toBe('PROTOCOL_NOT_VALIDATED');
          expect((await get(a.id).expect(200)).body.assessment).toEqual(a);
        }
      expect(
        await dataSource.query('SELECT * FROM anthropometric_results'),
      ).toHaveLength(0);
      expect(
        await dataSource.query(
          "SELECT * FROM anthropometry_requests WHERE scope LIKE '%/finalize'",
        ),
      ).toHaveLength(0);
    });

    it('rejects incomplete and inapplicable saved inputs and requires the engine method to exist', async () => {
      const incomplete = (
        await create({ customerId: 101, assessmentDate: '2026-10-15' }).expect(
          201,
        )
      ).body.assessment;
      expect((await finalize(incomplete.id).expect(422)).body.code).toBe(
        'INCOMPLETE_ASSESSMENT',
      );
      const old = (
        await create({ ...input(), birthDate: '1950-01-01' }).expect(201)
      ).body.assessment;
      expect((await finalize(old.id).expect(422)).body.code).toBe(
        'PROTOCOL_NOT_APPLICABLE',
      );
      const a = (await create().expect(201)).body.assessment;
      const missing = new CalculationEngineService(
        app.get(ProtocolCatalogService),
        { density: [], conversion: [] },
        clock,
      );
      jest
        .spyOn(app.get(CalculationEngineService), 'calculate')
        .mockImplementation((value) => missing.calculate(value));
      expect((await finalize(a.id).expect(422)).body.code).toBe(
        'CALCULATION_INVALID',
      );
      expect((await get(a.id).expect(200)).body.assessment.status).toBe(
        'draft',
      );
    });

    it('does not read clinical inputs from updated profiles or recalculate consolidated versions later', async () => {
      const a = (await create().expect(201)).body.assessment;
      await dataSource.query(
        "UPDATE customer SET name='Nome novo',birth_date='2000-01-01',weight=999,height=1 WHERE id=101",
      );
      const done = (await finalize(a.id).expect(200)).body;
      expect(done.assessment.customer.name).toBe('Aluno sintético');
      expect(done.assessment.data.weightKg).toBe(80);
      expect(done.assessment.ageYears).toBe(36);
      const calculate = jest
        .spyOn(app.get(CalculationEngineService), 'calculate')
        .mockImplementation(() => {
          throw new Error('No historical recalculation');
        });
      await dataSource.query(
        'UPDATE "user" SET name=\'Nome futuro\' WHERE id=7',
      );
      expect((await get(a.id).expect(200)).body).toEqual(done);
      expect(calculate).not.toHaveBeenCalled();
    });

    it('deduplicates concurrent finalizations and replays the original response before checking the consumed revision', async () => {
      const a = (await create().expect(201)).body.assessment;
      const key = randomUUID();
      const [first, second] = await Promise.all([
        finalize(a.id, 1, key),
        finalize(a.id, 1, key),
      ]);
      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(second.body).toEqual(first.body);
      expect(
        await dataSource.query('SELECT * FROM anthropometric_results'),
      ).toHaveLength(8);
      expect((await get(a.id).expect(200)).body.assessment.revision).toBe(2);
      const different = await finalize(a.id, 2, key).expect(409);
      expect(different.body.code).toBe('IDEMPOTENCY_CONFLICT');
      expect((await finalize(a.id, 2).expect(409)).body.code).toBe(
        'INVALID_STATE',
      );
    });

    it('serializes editing against finalization using the same expected revision', async () => {
      const a = (await create().expect(201)).body.assessment;
      const [done, edit] = await Promise.all([
        finalize(a.id),
        request(app.getHttpServer())
          .patch(path(a.id))
          .set('Authorization', `Bearer ${token()}`)
          .send({ expectedRevision: 1, weightKg: 90 }),
      ]);
      expect([done.status, edit.status].sort()).toEqual([200, 409]);
      const current = (await get(a.id).expect(200)).body.assessment;
      expect(current.revision).toBe(2);
      expect(
        await dataSource.query('SELECT * FROM anthropometric_results'),
      ).toHaveLength(done.status === 200 ? 8 : 0);
      expect(current.status).toBe(done.status === 200 ? 'finalized' : 'draft');
    });

    async function published() {
      const a = (await create().expect(201)).body.assessment;
      await finalize(a.id).expect(200);
      const [version] = await dataSource.query(
        'SELECT id FROM anthropometric_assessment_versions WHERE assessment_id=$1 AND version=1',
        [a.id],
      );
      const [doc] = await dataSource.query(
        "INSERT INTO anthropometric_documents(assessment_version_id,template_version) VALUES ($1,'test-pdf') RETURNING id",
        [version.id],
      );
      await dataSource.query(
        "UPDATE anthropometric_documents SET status='ready',storage_provider='test-private',storage_key='private/source.pdf',sha256=repeat('b',64),byte_size=123,generated_at=now(),revision=revision+1 WHERE id=$1",
        [doc.id],
      );
      // BACK-10 is not implemented here; only the test seeds a published source to verify preservation.
      await dataSource.query(
        "UPDATE anthropometric_assessment_versions SET status='published',published_at=now(),is_visible_to_student=true,revision=revision+1 WHERE id=$1",
        [version.id],
      );
      return {
        a: (await get(a.id).expect(200)).body.assessment,
        versionId: version.id,
        docId: doc.id,
      };
    }

    it('reopens a published source as a clean draft without changing its snapshot, publication or PDF', async () => {
      const source = await published();
      const oldPdf = await dataSource.query(
        'SELECT * FROM anthropometric_documents',
      );
      const opened = (await reopen(source.a.id, 3).expect(201)).body.assessment;
      expect(opened).toMatchObject({
        id: source.a.id,
        version: 2,
        revision: 1,
        status: 'draft',
        results: null,
        scientificSnapshot: null,
        finalizedAt: null,
        publishedAt: null,
        isVisibleToStudent: false,
        reopenReason: 'Correção solicitada',
        pdf: { status: 'not-requested' },
      });
      expect(opened.data).toEqual(source.a.data);
      expect((await get(source.a.id).expect(200)).body.assessment).toEqual(
        source.a,
      );
      expect(
        await dataSource.query('SELECT * FROM anthropometric_documents'),
      ).toEqual(oldPdf);
      expect(
        (
          await dataSource.query(
            'SELECT source_version_id FROM anthropometric_assessment_versions WHERE version=2',
          )
        )[0].source_version_id,
      ).toBe(source.versionId);
      const edited = await request(app.getHttpServer())
        .patch(path(source.a.id, 2))
        .set('Authorization', `Bearer ${token()}`)
        .send({ expectedRevision: 1, weightKg: 90 })
        .expect(200);
      expect(edited.body.assessment.data.weightKg).toBe(90);
      expect(
        (await get(source.a.id).expect(200)).body.assessment.data.weightKg,
      ).toBe(80);
    });

    it('reopens without consulting the future catalog and preserves old consolidated data', async () => {
      const a = (await create().expect(201)).body.assessment;
      const done = (await finalize(a.id).expect(200)).body;
      jest
        .spyOn(app.get(ProtocolCatalogService), 'list')
        .mockImplementation(() => {
          throw new Error('No catalog needed');
        });
      jest
        .spyOn(app.get(CalculationEngineService), 'calculate')
        .mockImplementation(() => {
          throw new Error('No recalculation');
        });
      const opened = await reopen(a.id).expect(201);
      expect(opened.body.assessment.data.protocol).toEqual(
        done.assessment.data.protocol,
      );
      expect((await get(a.id).expect(200)).body).toEqual(done);
    });

    it('deduplicates reopen retries and refuses a second active draft', async () => {
      const a = (await create().expect(201)).body.assessment;
      await finalize(a.id).expect(200);
      const key = randomUUID();
      const [first, second] = await Promise.all([
        reopen(a.id, 2, key),
        reopen(a.id, 2, key),
      ]);
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(first.body).toEqual(second.body);
      expect((await reopen(a.id).expect(409)).body.code).toBe(
        'DRAFT_ALREADY_EXISTS',
      );
      expect(
        await dataSource.query(
          'SELECT id FROM anthropometric_assessment_versions',
        ),
      ).toHaveLength(2);
    });

    it('keeps version numbers monotonic even reopening an older source after another finalization', async () => {
      const a = (await create().expect(201)).body.assessment;
      await finalize(a.id).expect(200);
      await reopen(a.id).expect(201);
      await finalize(a.id, 1, randomUUID(), 2).expect(200);
      const third = await reopen(a.id).expect(201);
      expect(third.body.assessment.version).toBe(3);
      expect((await get(a.id, 2).expect(200)).body.assessment.status).toBe(
        'finalized',
      );
    });

    it.each([UserType.Admin, UserType.Root])(
      'checks ownership on transitions and cached responses, role %s',
      async (role) => {
        const a = (await create().expect(201)).body.assessment;
        const key = randomUUID();
        await finalize(a.id, 1, key).expect(200);
        const other = `Bearer ${token(role, 8)}`;
        await finalize(a.id, 2, randomUUID(), 1, other).expect(404);
        await reopen(a.id, 2, randomUUID(), 1, other).expect(404);
        await dataSource.query('UPDATE customer SET user_id=8 WHERE id=101');
        await finalize(a.id, 1, key).expect(404);
        await reopen(a.id).expect(404);
        expect(
          (await reopen(a.id, 2, randomUUID(), 1, other).expect(201)).body
            .assessment.evaluator.id,
        ).toBe(8);
      },
    );

    it('rejects student/invalid tokens, bad payloads, stale revisions and reopening a draft', async () => {
      const a = (await create().expect(201)).body.assessment;
      for (const auth of [`Bearer ${token(UserType.User)}`, 'Bearer invalid']) {
        await finalize(a.id, 1, randomUUID(), 1, auth).expect(403);
        await reopen(a.id, 1, randomUUID(), 1, auth).expect(403);
      }
      await request(app.getHttpServer())
        .post(path(a.id) + '/finalize')
        .set('Authorization', `Bearer ${token()}`)
        .send({ expectedRevision: 1 })
        .expect(400);
      for (const body of [
        {},
        { expectedRevision: 0 },
        { expectedRevision: '1' },
        { expectedRevision: 1, results: { bmi: 0 } },
      ])
        await request(app.getHttpServer())
          .post(path(a.id) + '/finalize')
          .set('Authorization', `Bearer ${token()}`)
          .set('Idempotency-Key', randomUUID())
          .send(body)
          .expect(400);
      for (const reason of [undefined, ' ', 'a'.repeat(1001)])
        await request(app.getHttpServer())
          .post(path(a.id) + '/reopen')
          .set('Authorization', `Bearer ${token()}`)
          .set('Idempotency-Key', randomUUID())
          .send({ expectedRevision: 1, reason })
          .expect(400);
      expect((await finalize(a.id, 2).expect(409)).body.code).toBe(
        'REVISION_CONFLICT',
      );
      expect((await reopen(a.id, 1).expect(409)).body.code).toBe(
        'INVALID_STATE',
      );
    });

    it('rolls back result writes and final status on failure, permitting retry with the same key', async () => {
      const a = (await create().expect(201)).body.assessment;
      const key = randomUUID();
      await dataSource.query(
        "ALTER TABLE anthropometric_assessment_versions ADD CONSTRAINT test_no_final CHECK (status <> 'finalized')",
      );
      try {
        await finalize(a.id, 1, key).expect(500);
        expect(
          await dataSource.query('SELECT * FROM anthropometric_results'),
        ).toHaveLength(0);
        expect((await get(a.id).expect(200)).body.assessment).toEqual(a);
      } finally {
        await dataSource.query(
          'ALTER TABLE anthropometric_assessment_versions DROP CONSTRAINT test_no_final',
        );
      }
      await finalize(a.id, 1, key).expect(200);
      expect(
        await dataSource.query('SELECT * FROM anthropometric_results'),
      ).toHaveLength(8);
    });

    it('restores existing staging results when result insertion fails and never treats them as definitive', async () => {
      const a = (await create().expect(201)).body.assessment;
      const [v] = await dataSource.query(
        'SELECT id FROM anthropometric_assessment_versions',
      );
      await dataSource.query(
        "INSERT INTO anthropometric_results(assessment_version_id,key,value,unit,status,method_version) VALUES ($1,'bmi',1,'kg/m2','ready','stale-test')",
        [v.id],
      );
      await dataSource.query(
        "ALTER TABLE anthropometric_results ADD CONSTRAINT test_result_failure CHECK (key <> 'fatMassKg')",
      );
      try {
        await finalize(a.id).expect(500);
        expect(
          await dataSource.query(
            'SELECT method_version FROM anthropometric_results',
          ),
        ).toEqual([{ method_version: 'stale-test' }]);
      } finally {
        await dataSource.query(
          'ALTER TABLE anthropometric_results DROP CONSTRAINT test_result_failure',
        );
      }
      expect(
        (await finalize(a.id).expect(200)).body.assessment.results.bmi.value,
      ).toBe(24.69);
    });

    it('rolls back a reopened version if copying its measurements fails', async () => {
      const a = (await create().expect(201)).body.assessment;
      const done = (await finalize(a.id).expect(200)).body;
      const [v] = await dataSource.query(
        'SELECT id FROM anthropometric_assessment_versions',
      );
      const key = randomUUID();
      await dataSource.query(
        `ALTER TABLE anthropometric_measurements ADD CONSTRAINT test_copy_failure CHECK (assessment_version_id=${v.id} OR key <> 'skinfolds.biceps')`,
      );
      try {
        await reopen(a.id, 2, key).expect(500);
        expect(
          await dataSource.query(
            'SELECT id FROM anthropometric_assessment_versions',
          ),
        ).toHaveLength(1);
        expect((await get(a.id).expect(200)).body).toEqual(done);
      } finally {
        await dataSource.query(
          'ALTER TABLE anthropometric_measurements DROP CONSTRAINT test_copy_failure',
        );
      }
      expect(
        (await reopen(a.id, 2, key).expect(201)).body.assessment.version,
      ).toBe(2);
    });

    it('rejects results beyond storage precision instead of persisting a rounded zero or overflowing numeric', async () => {
      const huge = (
        await create({
          ...input(),
          weightKg: 9999999999.99,
          heightCm: 0.01,
        }).expect(201)
      ).body.assessment;
      const failed = await finalize(huge.id).expect(422);
      expect(failed.body).toMatchObject({
        code: 'CALCULATION_INVALID',
        errors: [
          expect.objectContaining({
            field: 'results.bmi',
            code: 'STORAGE_PRECISION',
          }),
        ],
      });
      const a = (await create().expect(201)).body.assessment;
      const tiny = new CalculationEngineService(
        app.get(ProtocolCatalogService),
        {
          density: [{ version: 'test-density', calculate: () => 1e-16 }],
          conversion: [{ version: 'test-conversion', calculate: () => 20 }],
        },
        clock,
      );
      jest
        .spyOn(app.get(CalculationEngineService), 'calculate')
        .mockImplementation((value) => tiny.calculate(value));
      const underflow = await finalize(a.id).expect(422);
      expect(underflow.body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'results.bodyDensity',
            code: 'STORAGE_PRECISION',
          }),
        ]),
      );
      expect(
        await dataSource.query('SELECT * FROM anthropometric_results'),
      ).toHaveLength(0);
      const smallPercentage = new CalculationEngineService(
        app.get(ProtocolCatalogService),
        {
          density: [{ version: 'test-density', calculate: () => 1.05 }],
          conversion: [{ version: 'test-conversion', calculate: () => 1e-16 }],
        },
        clock,
      );
      jest
        .spyOn(app.get(CalculationEngineService), 'calculate')
        .mockImplementation((value) => smallPercentage.calculate(value));
      const third = (await create().expect(201)).body.assessment;
      const percentageFailure = await finalize(third.id).expect(422);
      expect(percentageFailure.body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'results.bodyFatPercentage',
            code: 'STORAGE_PRECISION',
          }),
        ]),
      );
    });
  },
);
