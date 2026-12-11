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

describeDatabase('Administrative anthropometry history with PostgreSQL', () => {
  let app: INestApplication, dataSource: DataSource, jwt: JwtService;
  const previousSecret = process.env.JWT_SECRET;
  const schema = `history_test_${randomBytes(6).toString('hex')}`;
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

  const history = (query = '', customerId = 101, auth = token()) =>
    request(app.getHttpServer())
      .get(`/api/v2/anthropometry/customers/${customerId}/assessments${query}`)
      .set('Authorization', `Bearer ${auth}`);
  const detail = (id: number, version = 1, auth = token()) =>
    request(app.getHttpServer())
      .get(path(id, version))
      .set('Authorization', `Bearer ${auth}`);
  const publish = (id: number, revision = 2, version = 1) =>
    request(app.getHttpServer())
      .post(path(id, version) + '/publish')
      .set('Authorization', `Bearer ${token()}`)
      .set('Idempotency-Key', randomUUID())
      .send({ expectedRevision: revision });
  const pdf = (id: number, revision = 2, version = 1) =>
    request(app.getHttpServer())
      .post(path(id, version) + '/pdf/retry')
      .set('Authorization', `Bearer ${token()}`)
      .set('Idempotency-Key', randomUUID())
      .send({ expectedRevision: revision });

  it('returns an empty, paginated history only for an authorized customer', async () => {
    const result = await history().expect(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).toEqual({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });
    expect((await history('?page=2&pageSize=5').expect(200)).body).toEqual({
      items: [],
      pagination: { page: 2, pageSize: 5, total: 0, totalPages: 0 },
    });
    await history('', 101, token(UserType.Root)).expect(200);
  });
  it('lists revisions and frozen result/PDF summaries while keeping the complete snapshot in the version detail', async () => {
    const a = (await create().expect(201)).body.assessment;
    await finalize(a.id).expect(200);
    await pdf(a.id).expect(202);
    await publish(a.id).expect(200);
    await reopen(a.id, 3).expect(201);
    const list = (await history().expect(200)).body;
    expect(list.pagination).toEqual({
      page: 1,
      pageSize: 20,
      total: 2,
      totalPages: 1,
    });
    expect(
      list.items.map((v) => [v.id, v.version, v.status, v.isVisibleToStudent]),
    ).toEqual([
      [a.id, 2, 'draft', false],
      [a.id, 1, 'published', true],
    ]);
    const draft = list.items[0],
      published = list.items[1];
    expect(draft).toMatchObject({
      revision: 1,
      customer: { id: 101, name: 'Aluno sintético' },
      protocol: { code: synthetic.code, version: synthetic.version },
      results: null,
      pdf: { status: 'not-requested', documentId: null },
    });
    expect(published).toMatchObject({
      revision: 3,
      results: {
        bodyDensity: { value: 1.04136, unit: 'g/cm3' },
        fatMassKg: { value: 8.33, unit: 'kg' },
      },
      pdf: {
        status: 'ready',
        documentId: expect.any(String),
        templateVersion: expect.any(String),
      },
    });
    for (const v of list.items) {
      expect(Object.keys(v).sort()).toEqual(
        [
          'id',
          'version',
          'revision',
          'assessmentDate',
          'createdAt',
          'updatedAt',
          'status',
          'isVisibleToStudent',
          'customer',
          'protocol',
          'results',
          'pdf',
        ].sort(),
      );
    }
    const text = JSON.stringify(list);
    expect(text).not.toMatch(
      /storageKey|storageProvider|claim_token|sha256|scientificSnapshot|interpretation|conclusion|perimetry|skinfolds/,
    );
    for (const item of list.items) {
      expect(new Date(item.createdAt).toISOString()).toBe(item.createdAt);
      expect(new Date(item.updatedAt).toISOString()).toBe(item.updatedAt);
    }
    const source = (await detail(a.id).expect(200)).body.assessment;
    expect(published.createdAt).toBe(source.createdAt);
    expect(published.updatedAt).toBe(source.updatedAt);
    expect(source.data).toMatchObject({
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
      skinfolds: { biceps: 6 },
      notes: expect.any(String),
    });
    expect(source.results).toEqual(published.results);
    expect(source.pdf).toEqual(published.pdf);
    expect(source.scientificSnapshot).not.toBeNull();
    const reopened = (await detail(a.id, 2).expect(200)).body.assessment;
    expect(reopened).toMatchObject({
      status: 'draft',
      results: null,
      scientificSnapshot: null,
      reopenReason: 'Correção solicitada',
    });
  });
  it('orders by assessment date newest first before pagination, regardless of creation date', async () => {
    const a = (
      await create({ ...input(), assessmentDate: '2026-10-15' }).expect(201)
    ).body.assessment;
    const b = (
      await create({ ...input(), assessmentDate: '2026-10-16' }).expect(201)
    ).body.assessment;
    const c = (
      await create({ ...input(), assessmentDate: '2026-10-15' }).expect(201)
    ).body.assessment;
    await finalize(c.id).expect(200);
    await reopen(c.id).expect(201);
    const first = (await history('?pageSize=2').expect(200)).body;
    const second = (await history('?page=2&pageSize=2').expect(200)).body;
    expect(first.items.map((v) => [v.id, v.version])).toEqual([
      [b.id, 1],
      [c.id, 2],
    ]);
    expect(second.items.map((v) => [v.id, v.version])).toEqual([
      [c.id, 1],
      [a.id, 1],
    ]);
    expect(first.pagination).toEqual({
      page: 1,
      pageSize: 2,
      total: 4,
      totalPages: 2,
    });
    expect(second.pagination).toEqual({
      page: 2,
      pageSize: 2,
      total: 4,
      totalPages: 2,
    });
    expect((await history('?page=3&pageSize=2').expect(200)).body).toEqual({
      items: [],
      pagination: { page: 3, pageSize: 2, total: 4, totalPages: 2 },
    });
  });
  it('filters civil assessment dates inclusively and does not order by publication date', async () => {
    const old = (
      await create({ ...input(), assessmentDate: '2026-10-01' }).expect(201)
    ).body.assessment;
    const middle = (
      await create({ ...input(), assessmentDate: '2026-10-15' }).expect(201)
    ).body.assessment;
    const recent = (
      await create({ ...input(), assessmentDate: '2026-10-31' }).expect(201)
    ).body.assessment;
    await finalize(old.id).expect(200);
    await pdf(old.id).expect(202);
    await publish(old.id).expect(200);
    expect((await history().expect(200)).body.items.map((v) => v.id)).toEqual([
      recent.id,
      middle.id,
      old.id,
    ]);
    expect(
      (
        await history('?from=2026-10-01&to=2026-10-15').expect(200)
      ).body.items.map((v) => v.id),
    ).toEqual([middle.id, old.id]);
    expect(
      (
        await history('?from=2026-10-15&to=2026-10-15').expect(200)
      ).body.items.map((v) => v.id),
    ).toEqual([middle.id]);
    expect(
      (await history('?from=2026-10-31').expect(200)).body.items.map(
        (v) => v.id,
      ),
    ).toEqual([recent.id]);
    expect(
      (await history('?to=2026-10-01').expect(200)).body.items.map((v) => v.id),
    ).toEqual([old.id]);
    expect(
      (await history('?from=2024-02-29&to=2024-02-29').expect(200)).body
        .pagination.total,
    ).toBe(0);
  });
  it('filters status and exact protocol code/version together without collapsing revisions', async () => {
    const a = (await create().expect(201)).body.assessment;
    const other = PROTOCOL_DEFINITIONS.find((p) => p.code !== synthetic.code);
    const b = (
      await create({
        ...input(),
        protocol: { code: other.code, version: other.version },
      }).expect(201)
    ).body.assessment;
    const noProtocol = (
      await create({ customerId: 101, assessmentDate: '2026-10-15' }).expect(
        201,
      )
    ).body.assessment;
    await finalize(a.id).expect(200);
    await pdf(a.id).expect(202);
    await publish(a.id).expect(200);
    await reopen(a.id, 3).expect(201);
    await finalize(a.id, 1, randomUUID(), 2).expect(200);
    expect(
      (await history('?status=published').expect(200)).body.items.map((v) => [
        v.id,
        v.version,
      ]),
    ).toEqual([[a.id, 1]]);
    expect(
      (await history('?status=finalized').expect(200)).body.items.map((v) => [
        v.id,
        v.version,
      ]),
    ).toEqual([[a.id, 2]]);
    expect(
      (await history('?status=draft').expect(200)).body.items.map((v) => v.id),
    ).toEqual([noProtocol.id, b.id]);
    const all = await history(
      `?protocol=${synthetic.code}&protocolVersion=${synthetic.version}&from=2026-10-15&to=2026-10-15&pageSize=1`,
    ).expect(200);
    expect(all.body.items.map((v) => v.version)).toEqual([2]);
    expect(all.body.pagination).toEqual({
      page: 1,
      pageSize: 1,
      total: 2,
      totalPages: 2,
    });
    expect(
      (
        await history(
          `?protocol=${synthetic.code}&protocolVersion=unknown`,
        ).expect(200)
      ).body.pagination.total,
    ).toBe(0);
    expect(
      (await history('?status=published&to=2026-10-01').expect(200)).body
        .pagination.total,
    ).toBe(0);
    expect(
      (await history().expect(200)).body.items.find(
        (v) => v.id === noProtocol.id,
      ),
    ).toMatchObject({ protocol: null, results: null });
  });
  it('includes substituted publications in admin history but only the current publication is visible to the student', async () => {
    const a = (await create().expect(201)).body.assessment;
    await finalize(a.id).expect(200);
    await pdf(a.id).expect(202);
    await publish(a.id).expect(200);
    await reopen(a.id, 3).expect(201);
    await finalize(a.id, 1, randomUUID(), 2).expect(200);
    await pdf(a.id, 2, 2).expect(202);
    await publish(a.id, 2, 2).expect(200);
    const list = (await history('?status=published').expect(200)).body;
    expect(
      list.items.map((v) => [v.version, v.isVisibleToStudent, v.pdf.status]),
    ).toEqual([
      [2, true, 'ready'],
      [1, false, 'ready'],
    ]);
    const original = await detail(a.id).expect(200);
    expect(original.body.assessment.status).toBe('published');
  });
  it('checks current professional ownership for lists and each version, with no Root bypass', async () => {
    const a = (await create().expect(201)).body.assessment;
    await history('', 202).expect(404);
    await history('', 2147483647).expect(404);
    for (const role of [UserType.Admin, UserType.Root]) {
      await history('', 101, token(role, 8)).expect(404);
      await detail(a.id, 1, token(role, 8)).expect(404);
    }
    await history('', 101, token(UserType.User, 101)).expect(403);
    await detail(a.id, 1, token(UserType.User, 101)).expect(403);
    await request(app.getHttpServer())
      .get('/api/v2/anthropometry/customers/101/assessments')
      .expect(403);
    await history('', 101, token(UserType.Admin, '7')).expect(403);
    await history('', 0).expect(400);
    await history('', 2147483648).expect(400);
    await dataSource.query('UPDATE customer SET user_id=8 WHERE id=101');
    await history().expect(404);
    await detail(a.id).expect(404);
    expect(
      (
        await history('', 101, token(UserType.Admin, 8)).expect(200)
      ).body.items.map((v) => v.id),
    ).toEqual([a.id]);
    await detail(a.id, 1, token(UserType.Admin, 8)).expect(200);
  });
  it.each([
    '?page=0',
    '?page=-1',
    '?page=1.5',
    '?page=1e2',
    '?page=',
    '?page=2147483648',
    '?page=1&page=2',
    '?page[x]=1',
    '?pageSize=0',
    '?pageSize=101',
    '?pageSize=',
    '?pageSize=2&pageSize=3',
    '?pageSize=1.0',
    '?from=2026-02-30',
    '?to=2025-02-29',
    '?from=2026-13-01',
    '?from=2026-10-01T00:00:00Z',
    '?from=0000-01-01',
    '?from=',
    '?from=2026-10-16&to=2026-10-15',
    '?from=2026-10-01&from=2026-10-02',
    '?from[x]=2026-10-01',
    '?status=READY',
    '?status=draft&status=published',
    '?protocol=unknown',
    '?protocolVersion=x',
    '?protocol=jackson-pollock-3&protocolVersion=',
    '?customerId=202',
    '?isVisibleToStudent=true',
    '?sort=publishedAt',
    '?limit=1000',
  ])('rejects malformed or unsupported filters %s', async (query) => {
    const response = await history(query).expect(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(response.body.errors.length).toBeGreaterThan(0);
  });
  it('loads only the selected page with batch results and PDF metadata, without measurements, bytes or long version texts', async () => {
    for (let i = 0; i < 3; i++) {
      const a = (await create().expect(201)).body.assessment;
      await finalize(a.id).expect(200);
    }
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
    const list = await history('?pageSize=1').expect(200);
    spy.mockRestore();
    expect(list.body.items).toHaveLength(1);
    expect(list.body.pagination.total).toBe(3);
    const selects = queries.filter((q) => /^SELECT/.test(q));
    expect(
      selects.some((q) =>
        /anthropometric_measurements|anthropometry_pdf_files/.test(q),
      ),
    ).toBe(false);
    expect(
      selects.some((q) =>
        /scientific_snapshot|interpretation|conclusion|storage_key|storage_provider/.test(
          q,
        ),
      ),
    ).toBe(false);
    expect(
      selects.filter((q) =>
        /FROM (?:"[^"]+"\.)?"anthropometric_results"/.test(q),
      ),
    ).toHaveLength(1);
    expect(
      selects.filter((q) =>
        /FROM (?:"[^"]+"\.)?"anthropometric_documents"/.test(q),
      ),
    ).toHaveLength(1);
    expect(selects.length).toBeLessThanOrEqual(5);
  });
});
