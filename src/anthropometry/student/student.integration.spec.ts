import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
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

describeDatabase('Student private anthropometry access with PostgreSQL', () => {
  let app: INestApplication, dataSource: DataSource, jwt: JwtService;
  const previousSecret = process.env.JWT_SECRET;
  const schema = `student_test_${randomBytes(6).toString('hex')}`;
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

  const studentToken = (id: unknown = 101) => token(UserType.User, id);
  const me = (suffix: string, auth = studentToken()) =>
    request(app.getHttpServer())
      .get('/api/v2/anthropometry/me' + suffix)
      .set('Authorization', `Bearer ${auth}`);
  const latest = () => me('/latest');
  const history = (query = '') => me('/assessments' + query);
  const detail = (id: number, query = '') => me(`/assessments/${id}${query}`);
  const pdfStatus = (id: number) => me(`/assessments/${id}/pdf`);
  const pdfFile = (id: number) => me(`/assessments/${id}/pdf/file`);
  const generate = (id: number, version = 1, owner = 7) =>
    request(app.getHttpServer())
      .post(path(id, version) + '/pdf/retry')
      .set('Authorization', `Bearer ${token(UserType.Admin, owner)}`)
      .set('Idempotency-Key', randomUUID())
      .send({ expectedRevision: 2 });
  const publish = (id: number, version = 1, owner = 7) =>
    request(app.getHttpServer())
      .post(path(id, version) + '/publish')
      .set('Authorization', `Bearer ${token(UserType.Admin, owner)}`)
      .set('Idempotency-Key', randomUUID())
      .send({ expectedRevision: 2 });
  const published = async (body = input(), owner = 7) => {
    const a = (
      await request(app.getHttpServer())
        .post(endpoint)
        .set('Authorization', `Bearer ${token(UserType.Admin, owner)}`)
        .set('Idempotency-Key', randomUUID())
        .send(body)
        .expect(201)
    ).body.assessment;
    await finalize(
      a.id,
      1,
      randomUUID(),
      1,
      `Bearer ${token(UserType.Admin, owner)}`,
    ).expect(200);
    await generate(a.id, 1, owner).expect(202);
    await publish(a.id, 1, owner).expect(200);
    return a;
  };
  it('returns null latest and empty paginated history without inventing a publication', async () => {
    expect((await latest().expect(200)).body).toEqual({ assessment: null });
    expect((await history().expect(200)).body).toEqual({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });
    await detail(2147483647).expect(404);
    await pdfStatus(2147483647).expect(404);
    await pdfFile(2147483647).expect(404);
    await me('/latest', studentToken(999)).expect(404);
    await me('/assessments', studentToken(999)).expect(404);
  });
  it('excludes own drafts and finalized versions from latest, list, detail and all PDF routes', async () => {
    const draft = (await create().expect(201)).body.assessment;
    const finalized = (await create().expect(201)).body.assessment;
    await finalize(finalized.id).expect(200);
    await generate(finalized.id).expect(202);
    expect((await latest().expect(200)).body.assessment).toBeNull();
    expect((await history().expect(200)).body.items).toEqual([]);
    for (const a of [draft, finalized]) {
      await detail(a.id).expect(404);
      await pdfStatus(a.id).expect(404);
      await pdfFile(a.id).expect(404);
      await request(app.getHttpServer())
        .get(path(a.id) + '/pdf/file')
        .set('Authorization', `Bearer ${studentToken()}`)
        .expect(404);
    }
  });
  it('returns explicit student projections with units, frozen results, methods/references, measures and professional texts', async () => {
    const a = await published();
    const response = await detail(a.id).expect(200);
    const v = response.body.assessment;
    expect(response.headers['cache-control']).toBe('no-store');
    expect(Object.keys(v).sort()).toEqual(
      [
        'id',
        'version',
        'status',
        'customer',
        'evaluator',
        'data',
        'ageYears',
        'results',
        'scientificSnapshot',
        'pdf',
        'finalizedAt',
        'publishedAt',
      ].sort(),
    );
    expect(v).toMatchObject({
      id: a.id,
      version: 1,
      status: 'published',
      customer: { id: 101, name: 'Aluno sintético' },
      evaluator: { id: 7, name: 'Profissional sintético' },
      ageYears: 36,
      data: {
        weightKg: 80,
        heightCm: 180,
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
        skinfolds: { chest: 8, biceps: 6 },
        notes: input().notes,
        interpretation: input().interpretation,
        conclusion: input().conclusion,
      },
      results: {
        bmi: { value: 24.69, unit: 'kg/m2' },
        fatMassKg: { value: 8.33, unit: 'kg' },
        bodyDensity: { value: 1.04136, unit: 'g/cm3' },
      },
      scientificSnapshot: {
        protocol: { code: synthetic.code, version: synthetic.version },
        criteriaVersion: 'test-criteria',
        references: expect.any(Array),
      },
      pdf: { status: 'ready' },
    });
    expect((await latest().expect(200)).body).toEqual(response.body);
    const item = (await history().expect(200)).body.items[0];
    expect(Object.keys(item).sort()).toEqual(
      [
        'id',
        'version',
        'assessmentDate',
        'weightKg',
        'status',
        'customer',
        'protocol',
        'results',
        'pdf',
      ].sort(),
    );
    expect(item.weightKg).toBe(80);
    expect(item.results).toEqual(v.results);
    expect(item.pdf).toEqual(v.pdf);
    expect(JSON.stringify(response.body)).not.toMatch(
      /revision|reopenReason|createdAt|updatedAt|isVisibleToStudent|password|storageKey|storageProvider|claim_token|sha256/,
    );
    await dataSource.query(
      "UPDATE customer SET name='Nome atual diferente',user_id=8 WHERE id=101",
    );
    await dataSource.query(`UPDATE "user" SET name='Outro nome' WHERE id=7`);
    expect((await detail(a.id).expect(200)).body).toEqual(response.body);
  });
  it('orders latest and history by assessment date and logical id rather than publication time', async () => {
    const newer = await published({ ...input(), assessmentDate: '2026-10-25' });
    const tie = await published({ ...input(), assessmentDate: '2026-10-25' });
    const backdated = await published({
      ...input(),
      assessmentDate: '2026-10-01',
    });
    expect((await latest().expect(200)).body.assessment.id).toBe(tie.id);
    expect((await history().expect(200)).body.items.map((v) => v.id)).toEqual([
      tie.id,
      newer.id,
      backdated.id,
    ]);
    expect(
      (await history('?pageSize=1&page=2').expect(200)).body,
    ).toMatchObject({
      items: [{ id: newer.id }],
      pagination: { page: 2, pageSize: 1, total: 3, totalPages: 3 },
    });
    expect((await history('?pageSize=1&page=4').expect(200)).body).toEqual({
      items: [],
      pagination: { page: 4, pageSize: 1, total: 3, totalPages: 3 },
    });
    expect(
      (await history('?from=2026-10-01&to=2026-10-25').expect(200)).body
        .pagination.total,
    ).toBe(3);
    expect(
      (
        await history('?from=2026-10-25&to=2026-10-25').expect(200)
      ).body.items.map((v) => v.id),
    ).toEqual([tie.id, newer.id]);
    expect(
      (await history('?to=2026-10-01').expect(200)).body.items.map((v) => v.id),
    ).toEqual([backdated.id]);
  });
  it('keeps the prior publication visible while editing and exposes only the replacement after commit', async () => {
    const a = await published();
    const original = (await pdfFile(a.id).expect(200)).body;
    await reopen(a.id, 3).expect(201);
    expect((await detail(a.id).expect(200)).body.assessment.version).toBe(1);
    expect((await history().expect(200)).body.pagination.total).toBe(1);
    await finalize(a.id, 1, randomUUID(), 2).expect(200);
    await generate(a.id, 2).expect(202);
    expect((await detail(a.id).expect(200)).body.assessment.version).toBe(1);
    expect((await pdfFile(a.id).expect(200)).body.equals(original)).toBe(true);
    await publish(a.id, 2).expect(200);
    expect((await detail(a.id).expect(200)).body.assessment.version).toBe(2);
    expect((await latest().expect(200)).body.assessment.version).toBe(2);
    expect(
      (await history().expect(200)).body.items.map((v) => v.version),
    ).toEqual([2]);
    const file = await pdfFile(a.id).expect(200);
    expect(file.headers['content-disposition']).toContain(
      'avaliacao-antropometrica-aluno-sintetico-data-2026-10-15-v2.pdf',
    );
    await request(app.getHttpServer())
      .get(path(a.id) + '/pdf/file')
      .set('Authorization', `Bearer ${studentToken()}`)
      .expect(404);
  });
  it('streams the private PDF with token authorization on every call and no public URL', async () => {
    const a = await published();
    const status = await pdfStatus(a.id).expect(200);
    expect(status.body).toMatchObject({
      status: 'ready',
      downloadUrl: null,
      expiresAt: null,
      downloadPath: `/api/v2/anthropometry/me/assessments/${a.id}/pdf/file`,
    });
    const file = await pdfFile(a.id)
      .expect(200)
      .expect('Content-Type', /application\/pdf/);
    expect(file.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    await request(app.getHttpServer())
      .get(status.body.downloadPath)
      .expect(403);
    await request(app.getHttpServer())
      .get(status.body.downloadPath)
      .set('Authorization', `Bearer ${studentToken(202)}`)
      .expect(404);
  });
  it('never returns another student publication even with the same trainer or manipulated identifiers', async () => {
    await dataSource.query('UPDATE customer SET user_id=7 WHERE id=202');
    const other = await published({ ...input(), customerId: 202 });
    expect((await latest().expect(200)).body).toEqual({ assessment: null });
    expect((await history().expect(200)).body.items).toEqual([]);
    await detail(other.id).expect(404);
    await pdfStatus(other.id).expect(404);
    await pdfFile(other.id).expect(404);
    await me(`/assessments/${other.id}`, studentToken(202)).expect(200);
    await me(`/assessments/${other.id}/pdf/file`, studentToken(202)).expect(
      200,
    );
    await detail(0).expect(400);
    await detail(2147483648).expect(400);
  });
  it.each([
    '/latest',
    '/assessments',
    '/assessments/1',
    '/assessments/1/pdf',
    '/assessments/1/pdf/file',
  ])('requires a verified student token for %s', async (suffix) => {
    const route = '/api/v2/anthropometry/me' + suffix;
    await request(app.getHttpServer()).get(route).expect(403);
    for (const auth of [
      'not-a-jwt',
      jwt.sign({ userId: 101, typeUser: UserType.User }, { secret: 'wrong' }),
      jwt.sign({ userId: 101, typeUser: UserType.User }, { expiresIn: -1 }),
      token(UserType.Admin),
      token(UserType.Root),
      studentToken('101'),
      studentToken(-1),
    ])
      await me(suffix, auth).expect(403);
  });
  it.each([
    '?page=0',
    '?pageSize=101',
    '?page=1.2',
    '?page=1e2',
    '?page=',
    '?page=1&page=2',
    '?from=2026-02-30',
    '?from[x]=2026-10-01',
    '?to=2025-02-29',
    '?from=2026-10-16&to=2026-10-15',
    '?customerId=202',
    '?status=draft',
    '?protocol=jackson-pollock-3',
    '?version=1',
    '?isVisibleToStudent=false',
  ])('rejects invalid or admin filters %s', async (query) => {
    const r = await history(query).expect(400);
    expect(r.body.code).toBe('VALIDATION_ERROR');
  });
  it.each([
    '/latest?customerId=202',
    '/latest?version=1',
    '/assessments/1?customerId=202',
    '/assessments/1?version=1',
    '/assessments/1/pdf?version=1',
    '/assessments/1/pdf/file?customerId=202',
  ])(
    'rejects identity/version selectors on fixed routes %s',
    async (suffix) => {
      expect((await me(suffix).expect(400)).body.code).toBe('VALIDATION_ERROR');
    },
  );
  it('reads a bounded summary page without private snapshots, measurements or file bytes', async () => {
    await published();
    await published();
    const queries: string[] = [];
    const factory = dataSource.createQueryRunner.bind(dataSource);
    const spy = jest
      .spyOn(dataSource, 'createQueryRunner')
      .mockImplementation((mode) => {
        const runner = factory(mode),
          original = runner.query.bind(runner);
        jest
          .spyOn(runner, 'query')
          .mockImplementation((sql: string, ...args: unknown[]) => {
            queries.push(sql);
            return original(sql, ...args);
          });
        return runner;
      });
    const result = await history('?pageSize=1').expect(200);
    spy.mockRestore();
    expect(result.body.items).toHaveLength(1);
    expect(result.body.pagination.total).toBe(2);
    const selects = queries.filter((q) => /^SELECT/.test(q));
    expect(selects.length).toBeLessThanOrEqual(5);
    expect(
      selects.some((q) =>
        /anthropometric_measurements|anthropometry_pdf_files|scientific_snapshot|interpretation|conclusion|storage_key|storage_provider/.test(
          q,
        ),
      ),
    ).toBe(false);
    expect(queries.some((q) => /^(UPDATE|INSERT|DELETE)/.test(q))).toBe(false);
  });
});
