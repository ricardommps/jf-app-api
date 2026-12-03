import {
  ANTHROPOMETRY_PROTOCOL_DEFINITIONS,
  PENDING_PROTOCOL_DEFINITIONS,
} from '../catalog/protocol-definitions';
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
import { ANTHROPOMETRY_CLOCK } from '../calculation/calculation-methods';
import { AssessmentDraftService } from './draft.service';
import { CreateAssessmentDraftDto } from './draft.dto';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import { RESULT_UNITS } from '../entities/anthropometry.enums';

const databaseUrl = process.env.ANTHROPOMETRY_TEST_DATABASE_URL;
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase('Assessment drafts HTTP with real isolated PostgreSQL', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let jwt: JwtService;
  const previousSecret = process.env.JWT_SECRET;
  const schema = `draft_test_${randomBytes(8).toString('hex')}`;
  const endpoint = '/api/v2/anthropometry/assessments';
  const protocol = { code: 'jackson-pollock-3', version: 'pending-v1' };
  const minimal = () => ({ customerId: 101, assessmentDate: '2026-10-15' });
  const full = () => ({
    ...minimal(),
    birthDate: '1990-06-10',
    equationSex: 'male',
    weightKg: 80,
    heightCm: 180,
    protocol,
    perimetry: {
      waist: 80,
      hip: 100,
      abdomen: 85,
      rightArmContracted: 35,
      leftArmRelaxed: 30,
    },
    skinfolds: { chest: 8, abdominal: 15, thigh: 18, biceps: 6 },
    notes: 'Observação sintética',
    interpretation: 'Interpretação',
    conclusion: 'Conclusão',
  });
  const token = (role: number = UserType.Admin, userId: unknown = 7) =>
    jwt.sign({ userId, typeUser: role });
  const path = (id: number, version = 1) =>
    `${endpoint}/${id}/versions/${version}`;
  const create = (
    body: object = minimal(),
    key = randomUUID(),
    authorization?: string,
  ) =>
    request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', authorization ?? `Bearer ${token()}`)
      .set('Idempotency-Key', key)
      .send(body);
  const patch = (id: number, body: object, authorization?: string) =>
    request(app.getHttpServer())
      .patch(path(id))
      .set('Authorization', authorization ?? `Bearer ${token()}`)
      .send(body);
  const get = (id: number, authorization?: string) =>
    request(app.getHttpServer())
      .get(path(id))
      .set('Authorization', authorization ?? `Bearer ${token()}`);

  beforeAll(async () => {
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(
        new URL(databaseUrl).hostname,
      )
    )
      throw new Error('Draft tests require a disposable local PostgreSQL.');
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
      'CREATE TABLE "user" (id serial PRIMARY KEY, name varchar NOT NULL)',
    );
    await runner.query(
      'CREATE TABLE customer (id serial PRIMARY KEY, name varchar NOT NULL, user_id integer NOT NULL)',
    );
    await new CreateAnthropometryTables1793642400000().up(runner);
    const migration = new CreateAnthropometryRequests1793650000000();
    await migration.up(runner);
    await migration.down(runner);
    await migration.up(runner);
    await runner.release();
    process.env.JWT_SECRET = 'drafts-test-only-secret';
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
      .useValue(PENDING_PROTOCOL_DEFINITIONS)
      .overrideProvider(ANTHROPOMETRY_CLOCK)
      .useValue(() => new Date('2026-11-02T12:00:00Z'))
      .compile();
    app = module.createNestApplication();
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
      `TRUNCATE "${schema}".customer, "${schema}"."user" RESTART IDENTITY CASCADE`,
    );
    await dataSource.query(
      `INSERT INTO "user"(id,name) VALUES (7,'Profissional sintético'),(8,'Outro profissional')`,
    );
    await dataSource.query(
      `INSERT INTO customer(id,name,user_id) VALUES (101,'Aluno sintético',7),(202,'Aluno de terceiro',8)`,
    );
  });
  afterAll(async () => {
    if (dataSource?.isInitialized)
      await dataSource.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    if (app) await app.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  it('creates, resumes and returns only the administrative projection without persisted calculations', async () => {
    const made = await create(full()).expect(201);
    const a = made.body.assessment;
    expect(a).toMatchObject({
      id: 1,
      version: 1,
      revision: 1,
      status: 'draft',
      isVisibleToStudent: false,
      customer: { id: 101, name: 'Aluno sintético' },
      evaluator: { id: 7, name: 'Profissional sintético' },
      ageYears: 36,
      results: null,
      scientificSnapshot: null,
      pdf: { status: 'not-requested' },
    });
    expect(a.data).toMatchObject(
      Object.fromEntries(
        Object.entries(full()).filter(([key]) => key !== 'customerId'),
      ),
    );
    const loaded = await get(a.id).expect(200);
    expect(loaded.body).toEqual(made.body);
    expect(loaded.headers['cache-control']).toBe('no-store');
    expect(a.data.perimetry.neck).toBeNull();
    expect(a.data.skinfolds.calf).toBeNull();
    expect(JSON.stringify(a)).not.toMatch(
      /password|cpf|storageKey|storage_key/,
    );
    expect(
      await dataSource.query('SELECT * FROM anthropometric_results'),
    ).toHaveLength(0);
    expect(
      await dataSource.query('SELECT * FROM anthropometric_documents'),
    ).toHaveLength(0);
  });

  it('allows incomplete basic data and all additional folds/perimetry without approval', async () => {
    const first = await create().expect(201);
    const a = first.body.assessment;
    expect(a.ageYears).toBeNull();
    expect(a.data.weightKg).toBeNull();
    expect(a.data.protocol).toBeNull();
    const modified = await patch(a.id, {
      expectedRevision: 1,
      perimetry: { rightCalf: 36.25, leftCalf: 35.5, neck: 38 },
      skinfolds: { calf: 12, biceps: 7 },
      notes: 'Parecer',
    }).expect(200);
    expect(modified.body.assessment.data.perimetry).toMatchObject({
      rightCalf: 36.25,
      leftCalf: 35.5,
      neck: 38,
    });
    expect(modified.body.assessment.data.skinfolds).toMatchObject({
      calf: 12,
      biceps: 7,
    });
    const rows = await dataSource.query(
      'SELECT key,value,unit FROM anthropometric_measurements ORDER BY key',
    );
    expect(rows).toContainEqual({
      key: 'skinfolds.calf',
      value: '12.00',
      unit: 'mm',
    });
    expect(rows).toContainEqual({
      key: 'perimetry.rightCalf',
      value: '36.25',
      unit: 'cm',
    });
  });

  it('merges PATCH by field, preserves omission and clears explicit nulls without losing extras', async () => {
    const a = (await create(full()).expect(201)).body.assessment;
    const updated = (
      await patch(a.id, {
        expectedRevision: 1,
        weightKg: null,
        birthDate: null,
        protocol: null,
        perimetry: { waist: 79.5, hip: null },
        skinfolds: { chest: null },
        notes: null,
      }).expect(200)
    ).body.assessment;
    expect(updated.revision).toBe(2);
    expect(updated.ageYears).toBeNull();
    expect(updated.data.protocol).toBeNull();
    expect(updated.data.heightCm).toBe(180);
    expect(updated.data.weightKg).toBeNull();
    expect(updated.data.perimetry).toMatchObject({
      waist: 79.5,
      hip: null,
      abdomen: 85,
      rightArmContracted: 35,
      leftArmRelaxed: 30,
    });
    expect(updated.data.skinfolds).toMatchObject({
      chest: null,
      biceps: 6,
      abdominal: 15,
      thigh: 18,
    });
    expect(updated.data.notes).toBeNull();
    expect(updated.data.conclusion).toBe('Conclusão');
    expect((await get(a.id).expect(200)).body.assessment).toEqual(updated);
  });

  it('rejects cross-field invalid edits atomically and recomputes age from merged dates', async () => {
    const a = (await create(full()).expect(201)).body.assessment;
    await patch(a.id, {
      expectedRevision: 1,
      assessmentDate: '1980-01-01',
      notes: 'Não salvar',
    }).expect(400);
    expect((await get(a.id).expect(200)).body.assessment).toEqual(a);
    const updated = (
      await patch(a.id, {
        expectedRevision: 1,
        assessmentDate: '2025-06-09',
      }).expect(200)
    ).body.assessment;
    expect(updated.ageYears).toBe(34);
    expect(updated.revision).toBe(2);
  });

  it('detects stale edits and concurrent writes, applying only one patch', async () => {
    const a = (await create(full()).expect(201)).body.assessment;
    const [one, two] = await Promise.all([
      patch(a.id, {
        expectedRevision: 1,
        perimetry: { waist: 75 },
        notes: 'A',
      }),
      patch(a.id, {
        expectedRevision: 1,
        perimetry: { waist: 77 },
        notes: 'B',
      }),
    ]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const failed = one.status === 409 ? one : two,
      success = one.status === 200 ? one : two;
    expect(failed.body.code).toBe('REVISION_CONFLICT');
    const current = (await get(a.id).expect(200)).body.assessment;
    expect(current.revision).toBe(2);
    expect(current).toEqual(success.body.assessment);
    await patch(a.id, { expectedRevision: 1, notes: 'Antigo' }).expect(409);
  });

  it('persists idempotency across service instances and concurrent create retries', async () => {
    const key = randomUUID();
    const input = full();
    const [first, second] = await Promise.all([
      create(input, key),
      create(input, key),
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    const another = new AssessmentDraftService(
      dataSource,
      app.get(ProtocolCatalogService),
      () => new Date('2026-11-02T12:00:00Z'),
    );
    expect(
      await another.create(input as CreateAssessmentDraftDto, 7, key),
    ).toEqual(first.body);
    expect(
      await dataSource.query('SELECT id FROM anthropometric_assessments'),
    ).toHaveLength(1);
    expect(
      await dataSource.query('SELECT id FROM anthropometry_requests'),
    ).toHaveLength(1);
    await patch(first.body.assessment.id, {
      expectedRevision: 1,
      notes: 'Edição posterior',
    }).expect(200);
    const replay = await create(
      { ...input, perimetry: { ...input.perimetry } },
      key,
    ).expect(201);
    expect(replay.body).toEqual(first.body); // Original response, not silently replaced by revision two.
    const changed = await create({ ...input, weightKg: 81 }, key).expect(409);
    expect(changed.body.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(
      await dataSource.query('SELECT id FROM anthropometric_assessments'),
    ).toHaveLength(1);
  });

  it('expires create request keys after 24 hours without deleting the original evaluation', async () => {
    const key = randomUUID();
    const first = await create(minimal(), key).expect(201);
    await dataSource.query(
      `UPDATE anthropometry_requests SET created_at=now()-interval '2 days', expires_at=now()-interval '1 hour'`,
    );
    const second = await create(minimal(), key).expect(201);
    expect(second.body.assessment.id).not.toBe(first.body.assessment.id);
    expect(
      await dataSource.query('SELECT id FROM anthropometric_assessments'),
    ).toHaveLength(2);
  });

  it.each([UserType.Admin, UserType.Root])(
    'restricts every operation and idempotent replay to the current owner, role %s',
    async (role) => {
      const key = randomUUID();
      const a = (await create(full(), key).expect(201)).body.assessment;
      const other = `Bearer ${token(role, 8)}`;
      await get(a.id, other).expect(404);
      await patch(
        a.id,
        { expectedRevision: 1, notes: 'Não salvar' },
        other,
      ).expect(404);
      await create(minimal(), randomUUID(), other).expect(404);
      await dataSource.query('UPDATE customer SET user_id=8 WHERE id=101');
      await get(a.id).expect(404);
      await patch(a.id, { expectedRevision: 1, notes: 'Não salvar' }).expect(
        404,
      );
      await create(full(), key).expect(404);
      const allowed = await patch(
        a.id,
        { expectedRevision: 1, notes: 'Novo responsável' },
        other,
      ).expect(200);
      expect(allowed.body.assessment.evaluator.id).toBe(8);
      expect(
        (
          await dataSource.query(
            'SELECT created_by_id FROM anthropometric_assessments',
          )
        )[0].created_by_id,
      ).toBe(7);
    },
  );

  it('blocks students, missing/invalid tokens and forged actor/body fields', async () => {
    const a = (await create().expect(201)).body.assessment;
    for (const auth of [`Bearer ${token(UserType.User)}`, 'Bearer invalid']) {
      await create(minimal(), randomUUID(), auth).expect(403);
      await get(a.id, auth).expect(403);
      await patch(a.id, { expectedRevision: 1 }, auth).expect(403);
    }
    await request(app.getHttpServer())
      .post(endpoint)
      .send(minimal())
      .expect(403);
    const invalidActor = jwt.sign({ typeUser: UserType.Admin });
    await create(minimal(), randomUUID(), `Bearer ${invalidActor}`).expect(403);
    for (const payload of [
      { createdById: 8 },
      { evaluatorId: 8 },
      { results: { bmi: 1 } },
      { status: 'published' },
    ])
      await create({ ...minimal(), ...payload }).expect(400);
    for (const payload of [
      { customerId: 202 },
      { status: 'published' },
      { scientificSnapshot: {} },
      { revision: 99 },
    ])
      await patch(a.id, { expectedRevision: 1, ...payload }).expect(400);
  });

  it('rejects malformed inputs, missing keys and invalid IDs without creating partial data', async () => {
    await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${token()}`)
      .send(minimal())
      .expect(400);
    await create({ ...minimal(), weightKg: 0 }).expect(400);
    await create({ ...minimal(), heightCm: 10000000000 }).expect(400);
    await create({ ...minimal(), assessmentDate: '2026-02-29' }).expect(400);
    await create({
      ...minimal(),
      protocol: { code: protocol.code, version: 'unknown' },
    }).expect(404);
    expect(
      await dataSource.query('SELECT id FROM anthropometric_assessments'),
    ).toHaveLength(0);
    const a = (await create().expect(201)).body.assessment;
    for (const payload of [
      { notes: 'Sem revisão' },
      { expectedRevision: 1, perimetry: null },
      { expectedRevision: 1, assessmentDate: null },
      { expectedRevision: 1, skinfolds: { calf: 0 } },
    ])
      await patch(a.id, payload).expect(400);
    await request(app.getHttpServer())
      .get(`${endpoint}/abc/versions/1`)
      .set('Authorization', `Bearer ${token()}`)
      .expect(400);
    await request(app.getHttpServer())
      .get(`${endpoint}/${a.id}/versions/0`)
      .set('Authorization', `Bearer ${token()}`)
      .expect(400);
    expect((await get(a.id).expect(200)).body.assessment.revision).toBe(1);
  });

  it('rolls back creation if a dependent write fails', async () => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.query(
      `ALTER TABLE anthropometric_measurements ADD CONSTRAINT test_failure CHECK (key <> 'skinfolds.biceps')`,
    );
    try {
      await create({ ...minimal(), skinfolds: { biceps: 10 } }).expect(500);
      expect(
        await dataSource.query('SELECT id FROM anthropometric_assessments'),
      ).toHaveLength(0);
      expect(
        await dataSource.query(
          'SELECT id FROM anthropometric_assessment_versions',
        ),
      ).toHaveLength(0);
      expect(
        await dataSource.query('SELECT id FROM anthropometry_requests'),
      ).toHaveLength(0);
    } finally {
      await runner.query(
        'ALTER TABLE anthropometric_measurements DROP CONSTRAINT test_failure',
      );
      await runner.release();
    }
  });

  it('refuses editing finalized versions instead of reopening them implicitly', async () => {
    const a = (await create(full()).expect(201)).body.assessment;
    const [version] = await dataSource.query(
      'SELECT id FROM anthropometric_assessment_versions',
    );
    for (const [key, unit] of Object.entries(RESULT_UNITS))
      await dataSource.query(
        `INSERT INTO anthropometric_results (assessment_version_id,key,value,unit,status,method_version) VALUES ($1,$2,1,$3,'ready','test-only')`,
        [version.id, key, unit],
      );
    await dataSource.query(
      `UPDATE anthropometric_assessment_versions SET status='finalized', finalized_at=now(), scientific_snapshot='{"testOnly":true}',revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    const response = await patch(a.id, {
      expectedRevision: 2,
      notes: 'Não salvar',
    }).expect(409);
    expect(response.body.code).toBe('INVALID_STATE');
    expect(
      (
        await dataSource.query(
          'SELECT notes FROM anthropometric_assessment_versions',
        )
      )[0].notes,
    ).toBe('Observação sintética');
  });

  it('replays an existing create even if its catalog version was subsequently archived', async () => {
    const key = randomUUID();
    const input = full();
    const first = await create(input, key).expect(201);
    const catalog = app.get(ProtocolCatalogService);
    const all = catalog.list(true);
    const spy = jest.spyOn(catalog, 'list').mockReturnValue({
      ...all,
      items: all.items.map((item) => ({ ...item, active: false })),
    });
    try {
      expect((await create(input, key).expect(201)).body).toEqual(first.body);
      const fresh = await create(input).expect(422);
      expect(fresh.body.code).toBe('PROTOCOL_NOT_APPLICABLE');
    } finally {
      spy.mockRestore();
    }
  });

  it('rolls back the revision, text and all measurements if a PATCH write fails', async () => {
    const before = (
      await create({ ...minimal(), perimetry: { waist: 80, hip: 100 } }).expect(
        201,
      )
    ).body;
    await dataSource.query(
      `ALTER TABLE anthropometric_measurements ADD CONSTRAINT test_patch_failure CHECK (key <> 'skinfolds.biceps')`,
    );
    try {
      await patch(before.assessment.id, {
        expectedRevision: 1,
        notes: 'Não salvar',
        perimetry: { waist: 75 },
        skinfolds: { biceps: 10 },
      }).expect(500);
      expect((await get(before.assessment.id).expect(200)).body).toEqual(
        before,
      );
    } finally {
      await dataSource.query(
        'ALTER TABLE anthropometric_measurements DROP CONSTRAINT test_patch_failure',
      );
    }
  });
});
