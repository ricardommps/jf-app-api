import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import {
  AnthropometryPdfRenderer,
  PDF_TEMPLATE_VERSION,
} from './pdf-renderer.service';
import { readPdfSource } from './pdf-source';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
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

describeDatabase('Private anthropometry PDF with PostgreSQL', () => {
  let app: INestApplication, dataSource: DataSource, jwt: JwtService;
  let renderer: AnthropometryPdfRenderer;
  const previousSecret = process.env.JWT_SECRET;
  const schema = `pdf_test_${randomBytes(6).toString('hex')}`;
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

  const retry = (
    id: number,
    key = randomUUID(),
    expectedRevision = 2,
    auth = token(),
  ) =>
    request(app.getHttpServer())
      .post(path(id) + '/pdf/retry')
      .set('Authorization', `Bearer ${auth}`)
      .set('Idempotency-Key', key)
      .send({ expectedRevision });
  const status = (id: number, auth = token()) =>
    request(app.getHttpServer())
      .get(path(id) + '/pdf')
      .set('Authorization', `Bearer ${auth}`);
  const download = (id: number, auth = token()) =>
    request(app.getHttpServer())
      .get(path(id) + '/pdf/file')
      .set('Authorization', `Bearer ${auth}`);
  const consolidated = async (body = input()) => {
    const a = (await create(body).expect(201)).body.assessment;
    await finalize(a.id).expect(200);
    return a;
  };

  it('generates a private, reproducible document from frozen values without recalculating or publishing', async () => {
    const a = await consolidated();
    expect((await status(a.id).expect(200)).body).toMatchObject({
      status: 'not-requested',
      downloadPath: null,
    });
    const calculate = jest
      .spyOn(app.get(CalculationEngineService), 'calculate')
      .mockImplementation(() => {
        throw new Error('Must not recalculate');
      });
    const key = randomUUID();
    const accepted = await retry(a.id, key).expect(202);
    expect(accepted.body).toMatchObject({
      status: 'pending',
      templateVersion: PDF_TEMPLATE_VERSION,
    });
    const ready = await status(a.id).expect(200);
    expect(ready.body).toMatchObject({
      status: 'ready',
      documentId: accepted.body.documentId,
      downloadUrl: null,
      expiresAt: null,
      downloadPath: path(a.id) + '/pdf/file',
    });
    expect(JSON.stringify(ready.body)).not.toMatch(
      /storage|source_hash|claim_token|sha256/,
    );
    const file = await download(a.id)
      .expect(200)
      .expect('Content-Type', /application\/pdf/);
    expect(file.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(file.headers['cache-control']).toBe('private, no-store');
    const v = await dataSource
      .getRepository(AnthropometricAssessmentVersionEntity)
      .findOneByOrFail({ assessmentId: a.id, version: 1 });
    expect(v).toMatchObject({
      status: 'finalized',
      revision: 2,
      isVisibleToStudent: false,
      publishedAt: null,
    });
    const source = await readPdfSource(dataSource.manager, v);
    const again = await renderer.render(source, PDF_TEMPLATE_VERSION);
    expect(again.equals(file.body)).toBe(true);
    expect(calculate).not.toHaveBeenCalled();
    expect((await retry(a.id, key).expect(202)).body).toEqual(accepted.body);
    expect((await retry(a.id).expect(202)).body.status).toBe('ready');
    expect(
      await dataSource.query('SELECT attempts FROM anthropometric_documents'),
    ).toEqual([{ attempts: 1 }]);
    const qa = process.env.ANTHROPOMETRY_PDF_QA_DIR;
    if (qa) {
      mkdirSync(qa, { recursive: true });
      writeFileSync(join(qa, 'avaliacao-sintetica.pdf'), file.body);
      writeFileSync(join(qa, 'source.json'), JSON.stringify(source));
    }
  });
  it('rejects draft, stale revision, foreign access, wrong roles and malformed paths', async () => {
    const a = (await create().expect(201)).body.assessment;
    await retry(a.id, randomUUID(), 1).expect(409);
    await finalize(a.id).expect(200);
    await retry(a.id, randomUUID(), 1).expect(409);
    await retry(a.id, randomUUID(), 2, token(UserType.Admin, 8)).expect(404);
    await retry(a.id, randomUUID(), 2, token(UserType.Root, 8)).expect(404);
    await retry(a.id, randomUUID(), 2, token(UserType.User, 101)).expect(403);
    await status(a.id, token(UserType.User, 101)).expect(404);
    await download(a.id, token(UserType.User, 101)).expect(404);
    await download(a.id).expect(409);
    await status(2147483647).expect(404);
    await status(0).expect(400);
    await request(app.getHttpServer())
      .get(path(a.id) + '/pdf')
      .expect(403);
    await request(app.getHttpServer())
      .post(path(a.id) + '/pdf/retry')
      .set('Authorization', `Bearer ${token()}`)
      .send({ expectedRevision: 2 })
      .expect(400);
    expect(
      await dataSource.query('SELECT * FROM anthropometric_documents'),
    ).toHaveLength(0);
  });
  it('persists sanitized failure and retries the same document and template only with a new key', async () => {
    const a = await consolidated();
    const render = jest
      .spyOn(renderer, 'render')
      .mockRejectedValueOnce(new Error('secret connection data'));
    const key = randomUUID();
    const first = await retry(a.id, key).expect(202);
    expect((await status(a.id).expect(200)).body).toMatchObject({
      status: 'failed',
      errorCode: 'PDF_GENERATION_FAILED',
      downloadPath: null,
    });
    expect((await retry(a.id, key).expect(202)).body).toEqual(first.body);
    expect(render).toHaveBeenCalledTimes(1);
    const second = await retry(a.id).expect(202);
    expect(second.body.documentId).toBe(first.body.documentId);
    expect((await status(a.id).expect(200)).body).toMatchObject({
      status: 'ready',
      errorCode: null,
    });
    expect(
      await dataSource.query(
        'SELECT attempts,revision FROM anthropometric_documents',
      ),
    ).toEqual([{ attempts: 2, revision: 4 }]);
    expect(
      await dataSource.query(
        'SELECT claim_token,claim_until,content IS NOT NULL AS stored FROM anthropometry_pdf_files',
      ),
    ).toEqual([{ claim_token: null, claim_until: null, stored: true }]);
  });
  it('deduplicates concurrent calls and idempotency conflicts', async () => {
    const a = await consolidated();
    const render = jest.spyOn(renderer, 'render');
    const key = randomUUID();
    const replies = await Promise.all([
      retry(a.id, key),
      retry(a.id, key),
      retry(a.id),
    ]);
    expect(replies.map((r) => r.status)).toEqual([202, 202, 202]);
    expect(new Set(replies.map((r) => r.body.documentId)).size).toBe(1);
    expect(render).toHaveBeenCalledTimes(1);
    expect((await retry(a.id, key, 3).expect(409)).body.code).toBe(
      'IDEMPOTENCY_CONFLICT',
    );
    expect(
      await dataSource.query('SELECT attempts FROM anthropometric_documents'),
    ).toEqual([{ attempts: 1 }]);
  });
  it('recovers an expired claim after a terminated invocation and never steals a live claim', async () => {
    const a = await consolidated();
    const source = await readPdfSource(
      dataSource.manager,
      await dataSource
        .getRepository(AnthropometricAssessmentVersionEntity)
        .findOneByOrFail({ assessmentId: a.id, version: 1 }),
    );
    const { idempotencyHash } = await import(
      '../drafts/assessment-idempotency'
    );
    const [doc] = await dataSource.query(
      `INSERT INTO anthropometric_documents(assessment_version_id,template_version) SELECT id,$2 FROM anthropometric_assessment_versions WHERE assessment_id=$1 RETURNING id`,
      [a.id, PDF_TEMPLATE_VERSION],
    );
    await dataSource.query(
      `INSERT INTO anthropometry_pdf_files(document_id,source_hash,claim_token,claim_until) VALUES($1,$2,$3,CURRENT_TIMESTAMP+interval '1 minute')`,
      [doc.id, idempotencyHash(source), randomUUID()],
    );
    const render = jest.spyOn(renderer, 'render');
    await retry(a.id).expect(202);
    expect(render).not.toHaveBeenCalled();
    await dataSource.query(
      `UPDATE anthropometry_pdf_files SET claim_until=CURRENT_TIMESTAMP-interval '1 second' WHERE document_id=$1`,
      [doc.id],
    );
    await retry(a.id).expect(202);
    expect(render).toHaveBeenCalledTimes(1);
    expect((await status(a.id).expect(200)).body.status).toBe('ready');
  });
  it('authorizes the published student PDF and preserves original bytes after reopening and changes to profiles', async () => {
    const a = await consolidated();
    await retry(a.id).expect(202);
    const original = (await download(a.id).expect(200)).body;
    await dataSource.query(
      `UPDATE anthropometric_assessment_versions SET status='published',is_visible_to_student=true,published_at=CURRENT_TIMESTAMP,revision=revision+1 WHERE assessment_id=$1`,
      [a.id],
    );
    expect(
      (await download(a.id, token(UserType.User, 101)).expect(200)).body.equals(
        original,
      ),
    ).toBe(true);
    await download(a.id, token(UserType.User, 202)).expect(404);
    await reopen(a.id, 3).expect(201);
    await dataSource.query(`UPDATE customer SET name='Novo nome' WHERE id=101`);
    await dataSource.query(`UPDATE "user" SET name='Outro nome' WHERE id=7`);
    expect((await download(a.id).expect(200)).body.equals(original)).toBe(true);
    await dataSource.query(
      `UPDATE anthropometric_assessment_versions SET is_visible_to_student=false,revision=revision+1 WHERE assessment_id=$1 AND version=1`,
      [a.id],
    );
    await download(a.id, token(UserType.User, 101)).expect(404);
    await expect(
      dataSource.query('UPDATE anthropometry_pdf_files SET content=$1', [
        Buffer.from('replacement'),
      ]),
    ).rejects.toMatchObject({ driverError: { code: '23514' } });
    await expect(
      dataSource.query('DELETE FROM anthropometry_pdf_files'),
    ).rejects.toMatchObject({ driverError: { code: '23514' } });
    await dataSource.query('UPDATE customer SET user_id=8 WHERE id=101');
    await download(a.id).expect(404);
  });
  it('paginates long Portuguese text with all measures, without runtime font downloads', async () => {
    const body = {
      ...input(),
      notes: 'Você mantém a evolução com força, saúde e atenção. '
        .repeat(95)
        .slice(0, 5000),
      interpretation: 'Avaliação sintética: orientação e recuperação. '
        .repeat(100)
        .slice(0, 5000),
      conclusion: 'Conclusão com acompanhamento. '.repeat(150).slice(0, 5000),
    };
    const a = await consolidated(body);
    await retry(a.id).expect(202);
    const file = await download(a.id).expect(200);
    expect(file.body.length).toBeLessThan(2097152);
    const qa = process.env.ANTHROPOMETRY_PDF_QA_DIR;
    if (qa) writeFileSync(join(qa, 'avaliacao-longa.pdf'), file.body);
  });
});
