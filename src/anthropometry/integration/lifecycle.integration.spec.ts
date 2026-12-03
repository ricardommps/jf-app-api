import { CreateAnthropometryNotificationOutbox1793657200000 } from '../../migration/1793657200000-CreateAnthropometryNotificationOutbox';
import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
import { assertResponse } from '../../../test/anthropometry/openapi-contract';
import { AnthropometryPdfRenderer } from '../pdf/pdf-renderer.service';
import { CreateAnthropometryPdfFiles1793653600000 } from '../../migration/1793653600000-CreateAnthropometryPdfFiles';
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
import {
  ANTHROPOMETRY_PROTOCOL_DEFINITIONS,
  APPROVED_PROTOCOL_DEFINITIONS,
  CLINICAL_PROTOCOL_VERSION,
  PENDING_PROTOCOL_DEFINITIONS as PROTOCOL_DEFINITIONS,
} from '../catalog/protocol-definitions';
import {
  ANTHROPOMETRY_CALCULATION_METHODS,
  CALCULATION_METHODS,
  ANTHROPOMETRY_CLOCK,
} from '../calculation/calculation-methods';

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
const alternate: ProtocolDefinition = {
  ...synthetic,
  version: 'evolution-test-alt',
  variants: synthetic.variants.map((v) => ({
    ...v,
    validationStatus: 'approved' as const,
    validationMessage: null,
    approval: {
      approvedBy: 'Synthetic',
      approvedAt: '2026-11-02T00:00:00Z',
      evidenceVersion: 'alt-test-evidence',
    },
    rules: {
      ...v.rules,
      minAgeYears: 62,
      maxAgeYears: 90,
      methodVersion: 'test-density-alt',
      densityConversionVersion: 'test-conversion-alt',
    },
  })),
};
const methods = {
  density: [
    {
      version: 'test-density',
      calculate: (ctx) => ctx.skinfoldSumMm / 10,
    },
    { version: 'test-density-alt', calculate: (ctx) => ctx.skinfoldSumMm / 10 },
  ],
  conversion: [
    { version: 'test-conversion', calculate: (d) => d },
    { version: 'test-conversion-alt', calculate: (d) => d },
  ],
};
const clock = () => new Date('2026-11-02T12:00:00Z');

describeDatabase(
  'Anthropometry end-to-end consumer contract on PostgreSQL',
  () => {
    let app: INestApplication, dataSource: DataSource, jwt: JwtService;
    const previousSecret = process.env.JWT_SECRET;
    const schema = `integration_test_${randomBytes(6).toString('hex')}`;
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
      notes: 'Você está evoluindo. Avaliação de força e composição corporal.',
      interpretation: 'Parecer sintético. Não constitui aprovação científica.',
      conclusion: 'Continuar o acompanhamento.',
    });
    const token = (role: number = UserType.Admin, id: unknown = 7) =>
      jwt.sign({ userId: id, typeUser: role });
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
        migrations: [
          CreateAnthropometryTables1793642400000,
          CreateAnthropometryRequests1793650000000,
          CreateAnthropometryPdfFiles1793653600000,
          CreateAnthropometryNotificationOutbox1793657200000,
        ],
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
      await runner.query(
        `CREATE TABLE notifications(id serial PRIMARY KEY,recipient_id integer REFERENCES customer(id),recipient_user_id integer REFERENCES "user"(id),title varchar(255) NOT NULL,content text NOT NULL,type varchar NOT NULL,link varchar,metadata jsonb,read_at timestamp,created_at timestamp DEFAULT CURRENT_TIMESTAMP,updated_at timestamp DEFAULT CURRENT_TIMESTAMP)`,
      );
      await runner.release();
      expect(await dataSource.showMigrations()).toBe(true);
      expect(
        await dataSource.runMigrations({ transaction: 'all' }),
      ).toHaveLength(4);
      expect(await dataSource.showMigrations()).toBe(false);
      expect(await dataSource.runMigrations({ transaction: 'all' })).toEqual(
        [],
      );
      for (let i = 0; i < 4; i++)
        await dataSource.undoLastMigration({ transaction: 'all' });
      expect(await dataSource.showMigrations()).toBe(true);
      expect(
        await dataSource.runMigrations({ transaction: 'all' }),
      ).toHaveLength(4);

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
        .useValue([
          ...PROTOCOL_DEFINITIONS,
          ...APPROVED_PROTOCOL_DEFINITIONS,
          synthetic,
          alternate,
        ])
        .overrideProvider(ANTHROPOMETRY_CALCULATION_METHODS)
        .useValue({
          density: [...methods.density, ...CALCULATION_METHODS.density],
          conversion: [
            ...methods.conversion,
            ...CALCULATION_METHODS.conversion,
          ],
        })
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

    const base = '/api/v2/anthropometry';
    const vpath = (id: number, version = 1) =>
      `/assessments/${id}/versions/${version}`;
    const pattern = '/assessments/{id}/versions/{version}';
    const studentAuth = (id = 101) => token(UserType.User, id);
    const checked = async (
      method: 'get' | 'post' | 'patch',
      url: string,
      route: string,
      body?: object,
      key?: string,
      auth = token(),
      expected = 200,
    ) => {
      const call = request(app.getHttpServer())
        [method](base + url)
        .set('Authorization', `Bearer ${auth}`);
      if (key) call.set('Idempotency-Key', key);
      if (body) call.send(body);
      const response = await call.expect(expected);
      assertResponse(route, method, response);
      return response;
    };
    const requestPdf = (
      id: number,
      revision: number,
      version = 1,
      key = randomUUID(),
    ) =>
      checked(
        'post',
        vpath(id, version) + '/pdf/retry',
        pattern + '/pdf/retry',
        { expectedRevision: revision },
        key,
        token(),
        202,
      );
    const publishReady = async (id: number, revision: number, version = 1) => {
      await requestPdf(id, revision, version);
      expect(
        (await checked('get', vpath(id, version) + '/pdf', pattern + '/pdf'))
          .body.status,
      ).toBe('ready');
      return checked(
        'post',
        vpath(id, version) + '/publish',
        pattern + '/publish',
        { expectedRevision: revision },
        randomUUID(),
      );
    };
    it('completes a real clinical evaluation, persists classifications, serves PDF, and continues the chosen protocol', async () => {
      const body = {
        ...input(),
        birthDate: '2003-01-01',
        protocol: {
          code: AnthropometryProtocol.JACKSON_POLLOCK_3,
          version: CLINICAL_PROTOCOL_VERSION,
        },
        interpretation: null,
        conclusion: null,
      };
      const initial = { ...body, protocol: null };
      const preview = await checked('post', '/preview', '/preview', initial);
      expect(
        preview.body.alternatives.filter(
          (a) => a.protocol.version === CLINICAL_PROTOCOL_VERSION,
        ),
      ).toHaveLength(4);
      expect(preview.body.selection.selectionRequired).toBe(true);
      const created = (
        await checked(
          'post',
          '/assessments',
          '/assessments',
          body,
          randomUUID(),
          token(),
          201,
        )
      ).body.assessment;
      const finalized = (
        await checked(
          'post',
          vpath(created.id) + '/finalize',
          pattern + '/finalize',
          { expectedRevision: 1 },
          randomUUID(),
        )
      ).body.assessment;
      expect(finalized.status).toBe('finalized');
      expect(finalized.results.bodyFatPercentage.value).toBeGreaterThan(0);
      expect(finalized.results.bodyFatPercentage.classification).toBeNull();
      expect(finalized.results.bmi.classification.label).toBeDefined();
      expect(finalized.data.interpretation).toBeNull();
      expect(
        Object.values(finalized.data.perimetry).every((v) => v !== null),
      ).toBe(true);
      expect(
        Object.values(finalized.data.skinfolds).every((v) => v !== null),
      ).toBe(true);
      const continued = await checked('post', '/preview', '/preview', initial);
      expect(continued.body.protocol).toEqual(body.protocol);
      expect(continued.body.alternatives).toEqual([]);
      const changed = await checked(
        'post',
        '/preview',
        '/preview',
        {
          ...body,
          protocol: {
            ...body.protocol,
            code: AnthropometryProtocol.JACKSON_POLLOCK_7,
          },
        },
        undefined,
        token(),
        422,
      );
      expect(changed.body.code).toBe('PROTOCOL_SELECTION_LOCKED');
      await requestPdf(created.id, finalized.revision);
      const status = await checked(
        'get',
        vpath(created.id) + '/pdf',
        pattern + '/pdf',
      );
      expect(status.body.status).toBe('ready');
      await request(app.getHttpServer())
        .get(base + vpath(created.id) + '/pdf/file')
        .set('Authorization', `Bearer ${token()}`)
        .expect(200)
        .expect('Content-Type', /pdf/);
      const current = (await checked('get', vpath(created.id), pattern)).body
        .assessment;
      await publishReady(created.id, current.revision);
      const student = await checked(
        'get',
        '/me/assessments/' + created.id,
        '/me/assessments/{id}',
        undefined,
        undefined,
        studentAuth(),
      );
      expect(
        student.body.assessment.results.bmi.classification.label,
      ).toBeDefined();
    });

    it('requires a new choice at the birthday after the selected protocol maximum age', async () => {
      const body = {
        ...input(),
        birthDate: '1998-11-01',
        protocol: {
          code: AnthropometryProtocol.GUEDES_1985,
          version: CLINICAL_PROTOCOL_VERSION,
        },
      };
      const a = (
        await checked(
          'post',
          '/assessments',
          '/assessments',
          body,
          randomUUID(),
          token(),
          201,
        )
      ).body.assessment;
      await checked(
        'post',
        vpath(a.id) + '/finalize',
        pattern + '/finalize',
        { expectedRevision: 1 },
        randomUUID(),
      );
      const next = { ...body, assessmentDate: '2026-11-01', protocol: null };
      const preview = await checked('post', '/preview', '/preview', next);
      expect(preview.body.ageYears).toBe(28);
      expect(preview.body.selection).toMatchObject({
        selectionRequired: true,
        reason: 'previous-protocol-not-applicable',
      });
      expect(
        preview.body.alternatives.find(
          (p) =>
            p.protocol.code === 'guedes-1985' &&
            p.protocol.version === CLINICAL_PROTOCOL_VERSION,
        ).results.bodyDensity.status,
      ).toBe('not-applicable');
      const selected = {
        ...next,
        protocol: {
          code: AnthropometryProtocol.JACKSON_POLLOCK_7,
          version: CLINICAL_PROTOCOL_VERSION,
        },
      };
      const b = (
        await checked(
          'post',
          '/assessments',
          '/assessments',
          selected,
          randomUUID(),
          token(),
          201,
        )
      ).body.assessment;
      await checked(
        'post',
        vpath(b.id) + '/finalize',
        pattern + '/finalize',
        { expectedRevision: 1 },
        randomUUID(),
      );
      expect(
        (await checked('post', '/preview', '/preview', next)).body.protocol,
      ).toEqual(selected.protocol);
    });
    it('serializes concurrent first choices for the same student and prevents two different selected protocols', async () => {
      const body = {
        ...input(),
        protocol: {
          code: AnthropometryProtocol.JACKSON_POLLOCK_3,
          version: CLINICAL_PROTOCOL_VERSION,
        },
      };
      const a = (
        await checked(
          'post',
          '/assessments',
          '/assessments',
          body,
          randomUUID(),
          token(),
          201,
        )
      ).body.assessment;
      const b = (
        await checked(
          'post',
          '/assessments',
          '/assessments',
          {
            ...body,
            protocol: {
              ...body.protocol,
              code: AnthropometryProtocol.JACKSON_POLLOCK_7,
            },
          },
          randomUUID(),
          token(),
          201,
        )
      ).body.assessment;
      const responses = await Promise.all(
        [a, b].map((v) =>
          request(app.getHttpServer())
            .post(base + vpath(v.id) + '/finalize')
            .set('Authorization', `Bearer ${token()}`)
            .set('Idempotency-Key', randomUUID())
            .send({ expectedRevision: 1 }),
        ),
      );
      expect(responses.map((r) => r.status).sort()).toEqual([200, 422]);
      expect(responses.find((r) => r.status === 422).body.code).toBe(
        'PROTOCOL_SELECTION_LOCKED',
      );
      const rows = await dataSource.query(
        `SELECT count(*)::int AS count FROM anthropometric_assessment_versions WHERE customer_id=101 AND status='finalized'`,
      );
      expect(rows[0].count).toBe(1);
    });

    it.each(['male', 'female'])(
      'validates the complete synthetic %s lifecycle against the consumer contract',
      async (equationSex) => {
        const full = { ...input(), equationSex };
        const { notes, interpretation, conclusion, ...preview } = full;
        expect([notes, interpretation, conclusion].every(Boolean)).toBe(true);
        const catalog = await checked('get', '/protocols', '/protocols');
        expect(catalog.body.items.length).toBe(10);
        await checked(
          'get',
          '/me/latest',
          '/me/latest',
          undefined,
          undefined,
          studentAuth(),
        );
        const partial = (
          await checked(
            'post',
            '/assessments',
            '/assessments',
            { customerId: 101, assessmentDate: full.assessmentDate },
            randomUUID(),
            token(),
            201,
          )
        ).body.assessment;
        const incomplete = await checked(
          'post',
          vpath(partial.id) + '/finalize',
          pattern + '/finalize',
          { expectedRevision: 1 },
          randomUUID(),
          token(),
          422,
        );
        expect(incomplete.body.code).toBe('INCOMPLETE_ASSESSMENT');
        expect(incomplete.body.errors.length).toBeGreaterThan(0);
        const before = await dataSource.query(
          'SELECT count(*)::int AS count FROM anthropometric_assessment_versions',
        );
        expect(
          (await checked('post', '/preview', '/preview', preview)).body
            .canFinalize,
        ).toBe(true);
        expect(
          await dataSource.query(
            'SELECT count(*)::int AS count FROM anthropometric_assessment_versions',
          ),
        ).toEqual(before);
        const { customerId, ...data } = full;
        expect(customerId).toBe(101);
        await checked('patch', vpath(partial.id), pattern, {
          expectedRevision: 1,
          ...data,
        });
        const finalKey = randomUUID();
        const [finalized, replay] = await Promise.all([
          checked(
            'post',
            vpath(partial.id) + '/finalize',
            pattern + '/finalize',
            { expectedRevision: 2 },
            finalKey,
          ),
          checked(
            'post',
            vpath(partial.id) + '/finalize',
            pattern + '/finalize',
            { expectedRevision: 2 },
            finalKey,
          ),
        ]);
        expect(replay.body).toEqual(finalized.body);
        expect(finalized.body.assessment).toMatchObject({
          revision: 3,
          status: 'finalized',
          isVisibleToStudent: false,
        });
        await checked(
          'get',
          `/me/assessments/${partial.id}`,
          '/me/assessments/{id}',
          undefined,
          undefined,
          studentAuth(),
          404,
        );
        const render = jest
          .spyOn(app.get(AnthropometryPdfRenderer), 'render')
          .mockRejectedValueOnce(new Error('synthetic PDF failure'));
        const failed = await requestPdf(partial.id, 3);
        expect(
          (await checked('get', vpath(partial.id) + '/pdf', pattern + '/pdf'))
            .body.status,
        ).toBe('failed');
        const blocked = await checked(
          'post',
          vpath(partial.id) + '/publish',
          pattern + '/publish',
          { expectedRevision: 3 },
          randomUUID(),
          token(),
          409,
        );
        expect(blocked.body.code).toBe('PDF_NOT_READY');
        render.mockRestore();
        const retried = await requestPdf(partial.id, 3);
        expect(retried.body.documentId).toBe(failed.body.documentId);
        const pubKey = randomUUID();
        const publication = await checked(
          'post',
          vpath(partial.id) + '/publish',
          pattern + '/publish',
          { expectedRevision: 3 },
          pubKey,
        );
        expect(
          (
            await checked(
              'post',
              vpath(partial.id) + '/publish',
              pattern + '/publish',
              { expectedRevision: 3 },
              pubKey,
            )
          ).body,
        ).toEqual(publication.body);
        const latest = await checked(
          'get',
          '/me/latest',
          '/me/latest',
          undefined,
          undefined,
          studentAuth(),
        );
        expect(latest.body.assessment.id).toBe(partial.id);
        await checked(
          'get',
          '/me/assessments',
          '/me/assessments',
          undefined,
          undefined,
          studentAuth(),
        );
        await checked(
          'get',
          `/me/assessments/${partial.id}`,
          '/me/assessments/{id}',
          undefined,
          undefined,
          studentAuth(),
        );
        await checked(
          'get',
          '/customers/101/assessments',
          '/customers/{customerId}/assessments',
        );
        const access = await checked(
          'get',
          `/me/assessments/${partial.id}/pdf`,
          '/me/assessments/{id}/pdf',
          undefined,
          undefined,
          studentAuth(),
        );
        const originalPdf = await request(app.getHttpServer())
          .get(access.body.downloadPath)
          .set('Authorization', `Bearer ${studentAuth()}`)
          .expect(200);
        expect(originalPdf.body.subarray(0, 5).toString()).toBe('%PDF-');
        expect(originalPdf.headers['cache-control']).toBe('private, no-store');
        await checked(
          'get',
          '/me/evolution?metric=bodyFatPercentage',
          '/me/evolution',
          undefined,
          undefined,
          studentAuth(),
        );
        await checked(
          'get',
          '/customers/101/evolution?metric=weightKg',
          '/customers/{customerId}/evolution',
        );
        const other = (
          await checked(
            'post',
            '/assessments',
            '/assessments',
            {
              ...full,
              assessmentDate: '2026-10-20',
              birthDate: '1964-01-01',
              protocol: { code: alternate.code, version: alternate.version },
            },
            randomUUID(),
            token(),
            201,
          )
        ).body.assessment;
        await checked(
          'post',
          vpath(other.id) + '/finalize',
          pattern + '/finalize',
          { expectedRevision: 1 },
          randomUUID(),
        );
        await publishReady(other.id, 2);
        const compare = {
          metric: 'bodyFatPercentage',
          assessments: [
            { id: other.id, version: 1 },
            { id: partial.id, version: 1 },
          ],
        };
        const comparison = await checked(
          'post',
          '/me/comparison',
          '/me/comparison',
          compare,
          undefined,
          studentAuth(),
        );
        expect(comparison.body.differences[0]).toMatchObject({
          comparable: false,
          reason: 'INCOMPATIBLE_METHODS',
          absolute: null,
        });
        await checked(
          'post',
          '/customers/101/comparison',
          '/customers/{customerId}/comparison',
          compare,
        );
        await checked(
          'post',
          vpath(partial.id) + '/reopen',
          pattern + '/reopen',
          { expectedRevision: 4, reason: 'Revisão sintética da integração' },
          randomUUID(),
          token(),
          201,
        );
        expect(
          (
            await checked(
              'get',
              `/me/assessments/${partial.id}`,
              '/me/assessments/{id}',
              undefined,
              undefined,
              studentAuth(),
            )
          ).body.assessment.version,
        ).toBe(1);
        await checked('patch', vpath(partial.id, 2), pattern, {
          expectedRevision: 1,
          weightKg: 76,
          assessmentDate: '2026-10-25',
        });
        const stale = await checked(
          'patch',
          vpath(partial.id, 2),
          pattern,
          { expectedRevision: 1, weightKg: 77 },
          undefined,
          token(),
          409,
        );
        expect(stale.body.code).toBe('REVISION_CONFLICT');
        await checked(
          'post',
          vpath(partial.id, 2) + '/finalize',
          pattern + '/finalize',
          { expectedRevision: 2 },
          randomUUID(),
        );
        await publishReady(partial.id, 3, 2);
        const current = await checked(
          'get',
          '/me/latest',
          '/me/latest',
          undefined,
          undefined,
          studentAuth(),
        );
        expect(current.body.assessment).toMatchObject({
          id: partial.id,
          version: 2,
          data: { weightKg: 76 },
        });
        expect(current.body.assessment).not.toHaveProperty('reopenReason');
        expect(current.body.assessment).not.toHaveProperty('revision');
        const historical = await checked('get', vpath(partial.id), pattern);
        expect(historical.body.assessment.data.weightKg).toBe(80);
        expect(historical.body.assessment.isVisibleToStudent).toBe(false);
        const historicalPdf = await request(app.getHttpServer())
          .get(base + vpath(partial.id) + '/pdf/file')
          .set('Authorization', `Bearer ${token()}`)
          .expect(200);
        expect(historicalPdf.body.equals(originalPdf.body)).toBe(true);
        await checked(
          'get',
          vpath(partial.id) + '/pdf',
          pattern + '/pdf',
          undefined,
          undefined,
          studentAuth(),
          404,
        );
      },
    );
    it.each(
      PROTOCOL_DEFINITIONS.flatMap((p) =>
        p.variants.map((v) => ({
          code: p.code,
          version: p.version,
          equationSex: v.equationSex,
        })),
      ),
    )(
      'keeps real protocol $code / $equationSex scientifically blocked',
      async (p) => {
        const full = {
          ...input(),
          equationSex: p.equationSex,
          protocol: { code: p.code, version: p.version },
        };
        const { notes, interpretation, conclusion, ...preview } = full;
        expect(notes && interpretation && conclusion).toBeTruthy();
        const result = await checked('post', '/preview', '/preview', preview);
        expect(result.body.canFinalize).toBe(false);
        expect(result.body.results.bodyDensity.status).toBe(
          'pending-validation',
        );
        const a = (
          await checked(
            'post',
            '/assessments',
            '/assessments',
            full,
            randomUUID(),
            token(),
            201,
          )
        ).body.assessment;
        const final = await checked(
          'post',
          vpath(a.id) + '/finalize',
          pattern + '/finalize',
          { expectedRevision: 1 },
          randomUUID(),
          token(),
          422,
        );
        expect(final.body.code).toBe('PROTOCOL_NOT_VALIDATED');
        expect(
          (await checked('get', vpath(a.id), pattern)).body.assessment,
        ).toMatchObject({ status: 'draft', pdf: { status: 'not-requested' } });
        expect(
          await dataSource.query('SELECT id FROM anthropometric_documents'),
        ).toEqual([]);
      },
    );
    it('validates failure envelopes and refuses foreign students, drafts and role escalation across the integrated routes', async () => {
      const a = (
        await checked(
          'post',
          '/assessments',
          '/assessments',
          input(),
          randomUUID(),
          token(),
          201,
        )
      ).body.assessment;
      await checked(
        'post',
        vpath(a.id) + '/finalize',
        pattern + '/finalize',
        { expectedRevision: 1 },
        randomUUID(),
      );
      await publishReady(a.id, 2);
      await checked(
        'get',
        `/me/assessments/${a.id}`,
        '/me/assessments/{id}',
        undefined,
        undefined,
        studentAuth(202),
        404,
      );
      await checked(
        'get',
        `/me/assessments/${a.id}/pdf`,
        '/me/assessments/{id}/pdf',
        undefined,
        undefined,
        studentAuth(202),
        404,
      );
      await checked(
        'get',
        '/customers/202/assessments',
        '/customers/{customerId}/assessments',
        undefined,
        undefined,
        token(),
        404,
      );
      await checked(
        'post',
        '/preview',
        '/preview',
        {
          ...input(),
          customerId: 202,
          notes: undefined,
          interpretation: undefined,
          conclusion: undefined,
        },
        undefined,
        token(),
        404,
      );
      await checked(
        'post',
        vpath(a.id) + '/finalize',
        pattern + '/finalize',
        { expectedRevision: 1 },
        randomUUID(),
        studentAuth(),
        403,
      );
      await checked(
        'get',
        '/me/latest',
        '/me/latest',
        undefined,
        undefined,
        'invalid-token',
        403,
      );
      const malformed = await checked(
        'patch',
        vpath(a.id),
        pattern,
        { expectedRevision: 3, perimetry: { fake: 123 } },
        undefined,
        token(),
        400,
      );
      expect(malformed.body.errors[0].field).toBe('perimetry.fake');
    });
    it('documents an unexpected write failure without leaking SQL and rolls back the whole draft operation', async () => {
      const key = randomUUID();
      await dataSource.query(
        'ALTER TABLE anthropometric_measurements ADD CONSTRAINT integration_write_failure CHECK (false)',
      );
      try {
        const failure = await checked(
          'post',
          '/assessments',
          '/assessments',
          input(),
          key,
          token(),
          500,
        );
        expect(failure.body).toEqual({
          statusCode: 500,
          message: 'Internal server error',
        });
        expect(
          await dataSource.query('SELECT id FROM anthropometric_assessments'),
        ).toEqual([]);
        expect(
          await dataSource.query(
            'SELECT id FROM anthropometric_assessment_versions',
          ),
        ).toEqual([]);
        expect(
          await dataSource.query('SELECT id FROM anthropometry_requests'),
        ).toEqual([]);
      } finally {
        await dataSource.query(
          'ALTER TABLE anthropometric_measurements DROP CONSTRAINT integration_write_failure',
        );
      }
      await checked(
        'post',
        '/assessments',
        '/assessments',
        input(),
        key,
        token(),
        201,
      );
    });
  },
);
