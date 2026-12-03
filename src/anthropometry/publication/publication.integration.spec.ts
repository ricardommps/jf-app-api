import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
import {
  AnthropometryPdfRenderer,
  PDF_TEMPLATE_VERSION,
} from '../pdf/pdf-renderer.service';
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
  PENDING_PROTOCOL_DEFINITIONS as PROTOCOL_DEFINITIONS,
} from '../catalog/protocol-definitions';
import {
  ANTHROPOMETRY_CALCULATION_METHODS,
  ANTHROPOMETRY_CLOCK,
} from '../calculation/calculation-methods';
import { UnprocessableEntityException } from '@nestjs/common';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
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

describeDatabase('Atomic anthropometry publication with PostgreSQL', () => {
  let app: INestApplication, dataSource: DataSource, jwt: JwtService;
  let renderer: AnthropometryPdfRenderer;
  const previousSecret = process.env.JWT_SECRET;
  const schema = `publication_test_${randomBytes(6).toString('hex')}`;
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
    notes: 'Você está evoluindo. Avaliação de força e composição corporal.',
    interpretation: 'Parecer sintético. Não constitui aprovação científica.',
    conclusion: 'Continuar o acompanhamento.',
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
    const pdfMigration = new CreateAnthropometryPdfFiles1793653600000();
    await pdfMigration.up(runner);
    await pdfMigration.down(runner);
    await pdfMigration.up(runner);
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
    renderer = module.get(AnthropometryPdfRenderer);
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

  const publish = (
    id: number,
    revision = 2,
    version = 1,
    key = randomUUID(),
    auth = token(),
  ) =>
    request(app.getHttpServer())
      .post(path(id, version) + '/publish')
      .set('Authorization', `Bearer ${auth}`)
      .set('Idempotency-Key', key)
      .send({ expectedRevision: revision });
  const pdf = (id: number, revision = 2, version = 1) =>
    request(app.getHttpServer())
      .post(path(id, version) + '/pdf/retry')
      .set('Authorization', `Bearer ${token()}`)
      .set('Idempotency-Key', randomUUID())
      .send({ expectedRevision: revision });
  const studentFile = (id: number, version = 1, studentId = 101) =>
    request(app.getHttpServer())
      .get(path(id, version) + '/pdf/file')
      .set('Authorization', `Bearer ${token(UserType.User, studentId)}`);
  const detail = (id: number, version = 1) =>
    request(app.getHttpServer())
      .get(path(id, version))
      .set('Authorization', `Bearer ${token()}`);
  const ready = async () => {
    const a = (await create().expect(201)).body.assessment;
    await finalize(a.id).expect(200);
    await pdf(a.id).expect(202);
    return a;
  };
  const nextVersion = async (id: number, sourceRevision = 3) => {
    await reopen(id, sourceRevision).expect(201);
    await finalize(id, 1, randomUUID(), 2).expect(200);
    await pdf(id, 2, 2).expect(202);
  };

  it('publishes a ready frozen version and immediately authorizes only the owner student, without recalculating or generating another PDF', async () => {
    const a = await ready();
    await studentFile(a.id).expect(404);
    const original = (await detail(a.id).expect(200)).body.assessment;
    const calc = jest.spyOn(app.get(CalculationEngineService), 'calculate');
    const render = jest.spyOn(renderer, 'render');
    const result = await publish(a.id).expect(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body.assessment).toMatchObject({
      id: a.id,
      version: 1,
      revision: 3,
      status: 'published',
      isVisibleToStudent: true,
      publishedAt: expect.any(String),
      pdf: { status: 'ready' },
    });
    expect(result.body.assessment.data).toEqual(original.data);
    expect(result.body.assessment.results).toEqual(original.results);
    expect(result.body.assessment.scientificSnapshot).toEqual(
      original.scientificSnapshot,
    );
    expect(result.body.assessment.finalizedAt).toBe(original.finalizedAt);
    await studentFile(a.id)
      .expect(200)
      .expect('Content-Type', /application\/pdf/);
    await studentFile(a.id, 1, 202).expect(404);
    expect(calc).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    expect(
      await dataSource.query('SELECT attempts FROM anthropometric_documents'),
    ).toEqual([{ attempts: 1 }]);
  });
  it('replays the response before checking consumed revision, rejects conflicting key payload, and remains idempotent after ledger expiry', async () => {
    const a = await ready(),
      key = randomUUID();
    const first = await publish(a.id, 2, 1, key).expect(200);
    expect((await publish(a.id, 2, 1, key).expect(200)).body).toEqual(
      first.body,
    );
    expect((await publish(a.id, 3, 1, key).expect(409)).body.code).toBe(
      'IDEMPOTENCY_CONFLICT',
    );
    await dataSource.query(
      "UPDATE anthropometry_requests SET created_at=CURRENT_TIMESTAMP-interval '2 days', expires_at=CURRENT_TIMESTAMP-interval '1 day' WHERE key=$1",
      [key],
    );
    expect((await publish(a.id, 2, 1, key).expect(200)).body).toEqual(
      first.body,
    );
    expect((await publish(a.id, 2).expect(200)).body).toEqual(first.body);
    expect(
      await dataSource.query(
        'SELECT revision FROM anthropometric_assessment_versions',
      ),
    ).toEqual([{ revision: 3 }]);
  });
  it('preserves the existing publication during revision and atomically replaces its visibility with the new version', async () => {
    const a = await ready();
    await publish(a.id).expect(200);
    const old = (await detail(a.id).expect(200)).body.assessment;
    await nextVersion(a.id);
    await studentFile(a.id).expect(200);
    await studentFile(a.id, 2).expect(404);
    const result = await publish(a.id, 2, 2).expect(200);
    expect(result.body.assessment).toMatchObject({
      version: 2,
      status: 'published',
      revision: 3,
      isVisibleToStudent: true,
    });
    const hidden = (await detail(a.id).expect(200)).body.assessment;
    expect(hidden).toMatchObject({
      status: 'published',
      revision: 4,
      isVisibleToStudent: false,
      publishedAt: old.publishedAt,
    });
    expect(hidden.data).toEqual(old.data);
    expect(hidden.pdf).toEqual(old.pdf);
    expect(hidden.results).toEqual(old.results);
    await studentFile(a.id).expect(404);
    await studentFile(a.id, 2).expect(200);
    // Neither a new key nor replaying an earlier revision may reactivate history.
    expect(
      (await publish(a.id, 2).expect(200)).body.assessment.isVisibleToStudent,
    ).toBe(false);
    await studentFile(a.id).expect(404);
    await studentFile(a.id, 2).expect(200);
  });
  it('rejects draft, stale revision, malformed DTOs, foreign ownership and student mutations', async () => {
    const a = (await create().expect(201)).body.assessment;
    expect((await publish(a.id, 1).expect(409)).body.code).toBe(
      'INVALID_STATE',
    );
    await finalize(a.id).expect(200);
    expect((await publish(a.id, 1).expect(409)).body.code).toBe(
      'REVISION_CONFLICT',
    );
    await publish(a.id, 2, 1, randomUUID(), token(UserType.Admin, 8)).expect(
      404,
    );
    await publish(a.id, 2, 1, randomUUID(), token(UserType.Root, 8)).expect(
      404,
    );
    await publish(a.id, 2, 1, randomUUID(), token(UserType.User, 101)).expect(
      403,
    );
    await publish(2147483647).expect(404);
    await publish(a.id, 2, 9).expect(404);
    await publish(0).expect(400);
    await request(app.getHttpServer())
      .post(path(a.id) + '/publish')
      .send({ expectedRevision: 2 })
      .expect(403);
    for (const body of [
      { expectedRevision: 0 },
      { expectedRevision: '2' },
      { expectedRevision: 2, status: 'published' },
      {},
    ])
      await request(app.getHttpServer())
        .post(path(a.id) + '/publish')
        .set('Authorization', `Bearer ${token()}`)
        .set('Idempotency-Key', randomUUID())
        .send(body)
        .expect(400);
    await request(app.getHttpServer())
      .post(path(a.id) + '/publish')
      .set('Authorization', `Bearer ${token()}`)
      .send({ expectedRevision: 2 })
      .expect(400);
  });
  it('blocks absent, pending and failed PDF without changing state; accepts a new request after recovery', async () => {
    const a = (await create().expect(201)).body.assessment;
    await finalize(a.id).expect(200);
    expect((await publish(a.id).expect(409)).body.code).toBe('PDF_NOT_READY');
    const render = jest
      .spyOn(renderer, 'render')
      .mockRejectedValueOnce(new Error('synthetic failure'));
    await pdf(a.id).expect(202);
    const failedKey = randomUUID();
    expect((await publish(a.id, 2, 1, failedKey).expect(409)).body.code).toBe(
      'PDF_NOT_READY',
    );
    expect((await detail(a.id).expect(200)).body.assessment).toMatchObject({
      status: 'finalized',
      revision: 2,
      isVisibleToStudent: false,
      pdf: { status: 'failed' },
    });
    // Failed HTTP operation does not reserve its key, so it can be retried after PDF recovery.
    render.mockRestore();
    await pdf(a.id).expect(202);
    await publish(a.id, 2, 1, failedKey).expect(200);
    const b = (await create().expect(201)).body.assessment;
    await finalize(b.id).expect(200);
    await dataSource.query(
      'INSERT INTO anthropometric_documents(assessment_version_id,template_version) SELECT id,$2 FROM anthropometric_assessment_versions WHERE assessment_id=$1',
      [b.id, PDF_TEMPLATE_VERSION],
    );
    expect((await publish(b.id).expect(409)).body.code).toBe('PDF_NOT_READY');
  });
  it('revalidates exact scientific approval and rejects pending or divergent criteria while keeping the PDF and finalized version', async () => {
    const a = await ready();
    const catalog = app.get(ProtocolCatalogService);
    const resolve = jest
      .spyOn(catalog, 'resolveCalculationContext')
      .mockImplementationOnce(() => {
        throw new UnprocessableEntityException({
          code: 'PROTOCOL_NOT_VALIDATED',
          message: 'Protocolo pendente.',
        });
      });
    expect((await publish(a.id).expect(422)).body.code).toBe(
      'PROTOCOL_NOT_VALIDATED',
    );
    resolve.mockRestore();
    const original = catalog.resolveCalculationContext.bind(catalog);
    const mismatch = jest
      .spyOn(catalog, 'resolveCalculationContext')
      .mockImplementation((input) => ({
        ...original(input),
        criteriaVersion: 'changed-evidence',
      }));
    expect((await publish(a.id).expect(422)).body.code).toBe(
      'PROTOCOL_NOT_VALIDATED',
    );
    expect((await detail(a.id).expect(200)).body.assessment).toMatchObject({
      status: 'finalized',
      revision: 2,
      isVisibleToStudent: false,
      pdf: { status: 'ready' },
    });
    mismatch.mockRestore();
    const archived = new ProtocolCatalogService([
      ...PROTOCOL_DEFINITIONS,
      { ...synthetic, active: false },
    ]);
    jest
      .spyOn(catalog, 'resolveCalculationContext')
      .mockImplementation((input) => archived.resolveCalculationContext(input));
    await publish(a.id).expect(200);
  });
  it.each(['missing', 'integrity', 'source'])(
    'rejects a %s storage fault before visibility changes',
    async (fault) => {
      const a = await ready();
      // Emulate a private-storage read fault while preserving immutable real DB rows.
      const repository = dataSource.createQueryRunner.bind(dataSource);
      const runnerSpy = jest
        .spyOn(dataSource, 'createQueryRunner')
        .mockImplementation((mode) => {
          const runner = repository(mode),
            original = runner.query.bind(runner);
          jest
            .spyOn(runner, 'query')
            .mockImplementation(async (sql: string, ...args: unknown[]) => {
              if (
                sql ===
                'SELECT source_hash,content FROM anthropometry_pdf_files WHERE document_id=$1'
              )
                return fault === 'missing'
                  ? []
                  : (await original(sql, ...args)).map((file) =>
                      fault === 'source'
                        ? { ...file, source_hash: 'bad' }
                        : { ...file, content: Buffer.from('corrupt') },
                    );
              return original(sql, ...args);
            });
          return runner;
        });
      expect((await publish(a.id).expect(503)).body.code).toBe(
        'PDF_UNAVAILABLE',
      );
      runnerSpy.mockRestore();
      expect(
        (await detail(a.id).expect(200)).body.assessment.isVisibleToStudent,
      ).toBe(false);
      await publish(a.id).expect(200);
    },
  );
  it('rolls back hiding the previous publication when committing the replacement fails', async () => {
    const a = await ready();
    await publish(a.id).expect(200);
    await nextVersion(a.id);
    const previous = (await detail(a.id).expect(200)).body.assessment;
    await dataSource.query(
      `ALTER TABLE anthropometric_assessment_versions ADD CONSTRAINT test_publication_failure CHECK (NOT (version=2 AND status='published'))`,
    );
    await publish(a.id, 2, 2).expect(500);
    expect((await detail(a.id).expect(200)).body.assessment).toEqual(previous);
    await studentFile(a.id).expect(200);
    await studentFile(a.id, 2).expect(404);
    await dataSource.query(
      'ALTER TABLE anthropometric_assessment_versions DROP CONSTRAINT test_publication_failure',
    );
    await publish(a.id, 2, 2).expect(200);
  });
  it('serializes concurrent same-version publications and keeps only one visible version under cross-version races', async () => {
    const a = await ready(),
      key = randomUUID();
    const same = await Promise.all([
      publish(a.id, 2, 1, key),
      publish(a.id, 2, 1, key),
      publish(a.id),
    ]);
    expect(same.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(same[0].body).toEqual(same[1].body);
    expect(same[1].body).toEqual(same[2].body);
    expect((await detail(a.id).expect(200)).body.assessment.revision).toBe(3);
    const b = await ready();
    await nextVersion(b.id, 2);
    const cross = await Promise.all([publish(b.id), publish(b.id, 2, 2)]);
    expect(cross[1].status).toBe(200);
    expect([200, 409]).toContain(cross[0].status);
    expect(
      await dataSource.query(
        'SELECT version FROM anthropometric_assessment_versions WHERE assessment_id=$1 AND is_visible_to_student',
        [b.id],
      ),
    ).toEqual([{ version: 2 }]);
    await studentFile(b.id).expect(404);
    await studentFile(b.id, 2).expect(200);
  });
  it('never publishes an older finalized version over a newer visible publication', async () => {
    const a = await ready();
    await nextVersion(a.id, 2);
    await publish(a.id, 2, 2).expect(200);
    expect((await publish(a.id).expect(409)).body.code).toBe(
      'NEWER_VERSION_PUBLISHED',
    );
    expect((await detail(a.id).expect(200)).body.assessment).toMatchObject({
      status: 'finalized',
      isVisibleToStudent: false,
      revision: 2,
    });
    await studentFile(a.id, 2).expect(200);
  });
  it('revalidates ownership on replay after customer reassignment', async () => {
    const a = await ready(),
      key = randomUUID();
    await publish(a.id, 2, 1, key).expect(200);
    await dataSource.query('UPDATE customer SET user_id=8 WHERE id=101');
    await publish(a.id, 2, 1, key).expect(404);
    await publish(a.id, 2, 1, randomUUID(), token(UserType.Admin, 8)).expect(
      200,
    );
    await studentFile(a.id).expect(200);
  });
});
