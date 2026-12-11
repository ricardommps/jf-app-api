import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
import { CreateAnthropometryPdfFiles1793653600000 } from '../../migration/1793653600000-CreateAnthropometryPdfFiles';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { SKINFOLD_KEYS } from '../entities/anthropometry.enums';
import { assertResponse } from '../../../test/anthropometry/openapi-contract';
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
  'Anthropometry evolution and comparison with PostgreSQL',
  () => {
    let app: INestApplication, dataSource: DataSource, jwt: JwtService;
    const previousSecret = process.env.JWT_SECRET;
    const schema = `evolution_test_${randomBytes(6).toString('hex')}`;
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
        .useValue([...PROTOCOL_DEFINITIONS, synthetic, alternate])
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

    const admin = (
      metric = 'weightKg',
      query = '',
      customerId = 101,
      auth = token(),
    ) =>
      request(app.getHttpServer())
        .get(
          `/api/v2/anthropometry/customers/${customerId}/evolution?metric=${metric}${query}`,
        )
        .set('Authorization', `Bearer ${auth}`);
    const student = (metric = 'weightKg', query = '', id = 101) =>
      request(app.getHttpServer())
        .get(`/api/v2/anthropometry/me/evolution?metric=${metric}${query}`)
        .set('Authorization', `Bearer ${token(UserType.User, id)}`);
    const compare = (
      assessments: { id: number; version: number }[],
      metric = 'weightKg',
      isStudent = false,
      customerId = 101,
      auth = token(),
    ) =>
      request(app.getHttpServer())
        .post(
          isStudent
            ? '/api/v2/anthropometry/me/comparison'
            : `/api/v2/anthropometry/customers/${customerId}/comparison`,
        )
        .set(
          'Authorization',
          `Bearer ${isStudent ? token(UserType.User, customerId) : auth}`,
        )
        .send({ assessments, metric });
    const pdf = (id: number, version = 1, revision = 2) =>
      request(app.getHttpServer())
        .post(path(id, version) + '/pdf/retry')
        .set('Authorization', `Bearer ${token()}`)
        .set('Idempotency-Key', randomUUID())
        .send({ expectedRevision: revision });
    const publish = (id: number, version = 1) =>
      request(app.getHttpServer())
        .post(path(id, version) + '/publish')
        .set('Authorization', `Bearer ${token()}`)
        .set('Idempotency-Key', randomUUID())
        .send({ expectedRevision: 2 });
    const consolidated = async (body = input(), visible = false) => {
      const a = (await create(body).expect(201)).body.assessment;
      await finalize(a.id).expect(200);
      if (visible) {
        await pdf(a.id).expect(202);
        await publish(a.id).expect(200);
      }
      return { id: a.id, version: 1 };
    };
    const points = (body) => body.series.flatMap((s) => s.points);

    const batch = (
      body: object,
      isStudent = false,
      customerId = 101,
      auth?: string,
    ) =>
      request(app.getHttpServer())
        .post(
          isStudent
            ? '/api/v2/anthropometry/me/evolution/batch'
            : `/api/v2/anthropometry/customers/${customerId}/evolution/batch`,
        )
        .set(
          'Authorization',
          `Bearer ${auth ?? token(isStudent ? UserType.User : UserType.Admin, isStudent ? customerId : 7)}`,
        )
        .send(body);

    it('returns independent empty summaries and documents both batch routes', async () => {
      for (const isStudent of [false, true]) {
        const response = await batch(
          { metrics: ['weightKg', 'skinfolds.triceps'] },
          isStudent,
        ).expect(200);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.body.pagination).toEqual({
          page: 1,
          pageSize: 20,
          total: 0,
          totalPages: 0,
        });
        expect(response.body.items).toHaveLength(2);
        expect(response.body.items[0]).toMatchObject({
          metric: 'weightKg',
          series: [],
          summary: {
            assessmentCount: 0,
            measuredCount: 0,
            missingCount: 0,
            first: null,
            latest: null,
            variation: {
              comparable: false,
              reason: 'INSUFFICIENT_DATA',
              absolute: null,
            },
          },
        });
        assertResponse(
          isStudent
            ? '/me/evolution/batch'
            : '/customers/{customerId}/evolution/batch',
          'post',
          response,
        );
      }
    });
    it('selects the latest assessments before pagination and returns every series chronologically', async () => {
      await consolidated(
        { ...input(), assessmentDate: '2026-10-01', weightKg: 90 },
        true,
      );
      const b = await consolidated(
        { ...input(), assessmentDate: '2026-10-10', weightKg: 85 },
        true,
      );
      const c = await consolidated(
        { ...input(), assessmentDate: '2026-10-20', weightKg: 80 },
        true,
      );
      for (const read of [admin, student]) {
        const selected = (
          await read('weightKg', '&last=2&pageSize=1').expect(200)
        ).body;
        expect(points(selected).map((p) => p.assessmentId)).toEqual([b.id]);
        expect(selected.pagination).toMatchObject({ total: 2, totalPages: 2 });
        expect(
          points(
            (await read('weightKg', '&last=2&pageSize=1&page=2').expect(200))
              .body,
          ).map((p) => p.assessmentId),
        ).toEqual([c.id]);
        expect(
          points((await read('weightKg', '&last=2&page=3').expect(200)).body),
        ).toEqual([]);
      }
      for (const isStudent of [false, true]) {
        const response = await batch(
          {
            metrics: ['weightKg', 'skinfolds.triceps', 'bodyFatPercentage'],
            last: 2,
            pageSize: 1,
          },
          isStudent,
        ).expect(200);
        const mass = response.body.items[0];
        expect(points(mass).map((p) => p.assessmentId)).toEqual([b.id]);
        expect(mass.summary).toMatchObject({
          assessmentCount: 2,
          measuredCount: 2,
          first: { assessmentId: b.id, value: 85 },
          latest: { assessmentId: c.id, value: 80 },
          variation: { comparable: true, absolute: -5, absoluteUnit: 'kg' },
        });
        assertResponse(
          isStudent
            ? '/me/evolution/batch'
            : '/customers/{customerId}/evolution/batch',
          'post',
          response,
        );
        const next = await batch(
          { metrics: ['weightKg'], last: 2, pageSize: 1, page: 2 },
          isStudent,
        ).expect(200);
        expect(next.body.items[0].summary).toEqual(mass.summary);
        const older = await batch(
          { metrics: ['weightKg'], last: 2, to: '2026-10-10' },
          isStudent,
        ).expect(200);
        expect(older.body.items[0].summary.latest.assessmentId).toBe(b.id);
      }
    });
    it('keeps incompatible scientific series visible but blocks their aggregate variation', async () => {
      await consolidated({ ...input(), assessmentDate: '2026-10-01' });
      await consolidated({
        ...input(),
        assessmentDate: '2026-10-15',
        birthDate: '1964-01-01',
        protocol: { code: alternate.code, version: alternate.version },
      });
      const response = await batch({
        metrics: ['bodyFatPercentage', 'weightKg'],
      }).expect(200);
      expect(response.body.items[0].series).toHaveLength(2);
      expect(response.body.items[0].summary.variation).toMatchObject({
        comparable: false,
        reason: 'INCOMPATIBLE_METHODS',
        absolute: null,
        absoluteUnit: 'percentage-points',
      });
      expect(response.body.items[1].summary.variation).toMatchObject({
        comparable: true,
        absolute: 0,
      });
    });
    it('keeps publication and ownership scope identical to the existing student endpoints', async () => {
      const a = await consolidated(input(), true);
      await consolidated({
        ...input(),
        assessmentDate: '2026-10-20',
        weightKg: 75,
      });
      const visible = await batch({ metrics: ['weightKg'] }, true).expect(200);
      expect(visible.body.items[0].summary.assessmentCount).toBe(1);
      expect(visible.body.items[0].summary.latest.assessmentId).toBe(a.id);
      expect(
        (await batch({ metrics: ['weightKg'] }).expect(200)).body.items[0]
          .summary.assessmentCount,
      ).toBe(2);
      expect(
        (await batch({ metrics: ['weightKg'] }, true, 202).expect(200)).body
          .items[0].summary.assessmentCount,
      ).toBe(0);
      await batch({ metrics: ['weightKg'] }, false, 202).expect(404);
      await batch(
        { metrics: ['weightKg'] },
        false,
        202,
        token(UserType.Root, 7),
      ).expect(404);
      await batch({ metrics: ['weightKg'] }, true, 101, token()).expect(403);
      await batch(
        { metrics: ['weightKg'] },
        false,
        101,
        token(UserType.User, 101),
      ).expect(403);
    });
    it.each([
      {},
      { metrics: [] },
      { metrics: 'weightKg' },
      { metrics: ['invalid'] },
      { metrics: ['weightKg', 'weightKg'] },
      { metrics: ['weightKg'], last: 0 },
      { metrics: ['weightKg'], last: 101 },
      { metrics: ['weightKg'], last: 2.5 },
      { metrics: ['weightKg'], last: null },
      { metrics: ['weightKg'], pageSize: 101 },
      { metrics: ['weightKg'], from: '2026-02-30' },
      { metrics: ['weightKg'], from: '2026-10-15', to: '2026-10-01' },
      { metrics: ['weightKg'], customerId: 202 },
      { metrics: ['weightKg'], version: 1 },
    ])('rejects invalid or unauthorized batch selectors %j', async (body) => {
      await batch(body).expect(400);
      await batch(body, true).expect(400);
    });
    it.each(['0', '101', '2.5', '-1', '2e0', '', '2&last=3'])(
      'rejects invalid last query %s',
      async (value) => {
        await admin('weightKg', `&last=${value}`).expect(400);
        await student('weightKg', `&last=${value}`).expect(400);
      },
    );
    it('scans a full window in bounded batches while returning only the requested page', async () => {
      for (let i = 0; i < 101; i++)
        await consolidated({
          ...input(),
          assessmentDate: new Date(Date.UTC(2026, 0, 1 + i))
            .toISOString()
            .slice(0, 10),
        });
      const querySpy = jest.spyOn(dataSource.logger, 'logQuery');
      try {
        const response = await batch({
          metrics: SKINFOLD_KEYS.map((key) => `skinfolds.${key}`),
          pageSize: 5,
        }).expect(200);
        expect(response.body.items).toHaveLength(9);
        for (const item of response.body.items) {
          expect(points(item)).toHaveLength(5);
          expect(item.summary).toMatchObject({
            assessmentCount: 101,
            measuredCount: 101,
            missingCount: 0,
            variation: { comparable: true, absolute: 0 },
          });
          expect(item.summary.latest.assessmentDate).toBe('2026-04-11');
        }
        const selects = querySpy.mock.calls.filter(([query]) =>
          query.startsWith('SELECT'),
        );
        expect(selects.length).toBeLessThanOrEqual(10);
      } finally {
        querySpy.mockRestore();
      }
    }, 60000);

    it('returns empty series and paginated metadata without inventing measurements', async () => {
      const r = await admin().expect(200);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.body).toEqual({
        metric: 'weightKg',
        unit: 'kg',
        series: [],
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
      });
      expect((await student().expect(200)).body).toEqual(r.body);
    });
    it('selects the latest consolidated version before period filtering, ignores drafts and keeps student publication separate', async () => {
      const a = await consolidated(input(), true);
      await reopen(a.id, 3).expect(201);
      expect(
        points((await admin().expect(200)).body).map((p) => p.version),
      ).toEqual([1]);
      await request(app.getHttpServer())
        .patch(path(a.id, 2))
        .set('Authorization', `Bearer ${token()}`)
        .send({
          expectedRevision: 1,
          assessmentDate: '2026-10-25',
          weightKg: 75,
        })
        .expect(200);
      await finalize(a.id, 2, randomUUID(), 2).expect(200);
      expect(points((await admin().expect(200)).body)).toMatchObject([
        {
          assessmentId: a.id,
          version: 2,
          value: 75,
          assessmentDate: '2026-10-25',
        },
      ]);
      expect(points((await student().expect(200)).body)).toMatchObject([
        { assessmentId: a.id, version: 1, value: 80 },
      ]);
      expect(
        (await admin('weightKg', '&to=2026-10-15').expect(200)).body.pagination
          .total,
      ).toBe(0);
      expect(
        (await student('weightKg', '&to=2026-10-15').expect(200)).body
          .pagination.total,
      ).toBe(1);
      await pdf(a.id, 2, 3).expect(202);
      await request(app.getHttpServer())
        .post(path(a.id, 2) + '/publish')
        .set('Authorization', `Bearer ${token()}`)
        .set('Idempotency-Key', randomUUID())
        .send({ expectedRevision: 3 })
        .expect(200);
      expect(
        points((await student().expect(200)).body).map((p) => p.version),
      ).toEqual([2]);
    });
    it('orders by date/id ascending and paginates before grouping compatible scientific series', async () => {
      const a = await consolidated({
        ...input(),
        assessmentDate: '2026-10-01',
      });
      const b = await consolidated({
        ...input(),
        assessmentDate: '2026-10-01',
        birthDate: '1964-01-01',
        protocol: { code: alternate.code, version: alternate.version },
      });
      const c = await consolidated({
        ...input(),
        assessmentDate: '2026-10-15',
      });
      const first = (
        await admin('bodyFatPercentage', '&pageSize=2').expect(200)
      ).body;
      expect(first.series).toHaveLength(2);
      expect(points(first).map((p) => p.assessmentId)).toEqual([a.id, b.id]);
      expect(first.pagination).toEqual({
        page: 1,
        pageSize: 2,
        total: 3,
        totalPages: 2,
      });
      const second = (
        await admin('bodyFatPercentage', '&pageSize=2&page=2').expect(200)
      ).body;
      expect(points(second).map((p) => p.assessmentId)).toEqual([c.id]);
      expect(second.series[0].seriesKey).toBe(first.series[0].seriesKey);
      const all = (await admin('weightKg').expect(200)).body;
      expect(all.series).toHaveLength(1);
      expect(points(all).map((p) => p.assessmentId)).toEqual([
        a.id,
        b.id,
        c.id,
      ]);
      expect(
        (await admin('weightKg', '&from=2026-10-01&to=2026-10-01').expect(200))
          .body.pagination.total,
      ).toBe(2);
      expect(
        (await admin('weightKg', '&page=9').expect(200)).body,
      ).toMatchObject({ series: [], pagination: { total: 3, totalPages: 1 } });
    });
    it('returns direct measures, standard ratios and scientific results with stored units and null gaps', async () => {
      const a = await consolidated();
      expect(
        points((await admin('perimetry.waist').expect(200)).body)[0],
      ).toMatchObject({
        assessmentId: a.id,
        value: 80,
        methodVersion: 'direct-measurement-v1',
      });
      expect((await admin('perimetry.waist').expect(200)).body.unit).toBe('cm');
      expect(
        points((await admin('skinfolds.biceps').expect(200)).body)[0].value,
      ).toBe(6);
      expect((await admin('skinfolds.biceps').expect(200)).body.unit).toBe(
        'mm',
      );
      expect(
        points((await admin('perimetry.neck').expect(200)).body)[0].value,
      ).toBe(37);
      expect(points((await admin('bmi').expect(200)).body)[0].value).toBe(
        24.69,
      );
      expect(
        points((await admin('waistHipRatio').expect(200)).body)[0].value,
      ).toBe(0.8);
      expect(
        points((await admin('waistHeightRatio').expect(200)).body)[0].value,
      ).toBe(0.444);
      expect(points((await admin('heightCm').expect(200)).body)[0].value).toBe(
        180,
      );
      expect(
        points((await admin('skinfoldSumMm').expect(200)).body)[0].value,
      ).toBe(41);
    });
    it('compares unrounded stored percentages as percentage points and relative variation in chronological order', async () => {
      const a = await consolidated({
        ...input(),
        assessmentDate: '2026-10-01',
        skinfolds: {
          ...input().skinfolds,
          chest: 50,
          abdominal: 50,
          thigh: 52,
          biceps: 6,
        },
      });
      const b = await consolidated({
        ...input(),
        assessmentDate: '2026-10-15',
        skinfolds: {
          ...input().skinfolds,
          chest: 30,
          abdominal: 40,
          thigh: 43,
          biceps: 6,
        },
      });
      const result = await compare([b, a], 'bodyFatPercentage').expect(200);
      expect(result.headers['cache-control']).toBe('no-store');
      expect(result.body.reference).toEqual(a);
      expect(result.body.values.map((v) => v.value)).toEqual([15.2, 11.3]);
      expect(result.body.differences).toEqual([
        {
          assessmentId: b.id,
          version: 1,
          comparable: true,
          reason: null,
          absolute: -3.9,
          absoluteUnit: 'percentage-points',
          relativePercentage: -25.66,
        },
      ]);
    });
    it('shows incompatible values side by side without deltas, while allowing direct and standard-index comparisons across protocols', async () => {
      const a = await consolidated();
      const b = await consolidated({
        ...input(),
        weightKg: 75,
        birthDate: '1964-01-01',
        protocol: { code: alternate.code, version: alternate.version },
      });
      const incompatible = (
        await compare([a, b], 'bodyFatPercentage').expect(200)
      ).body;
      expect(incompatible.values).toHaveLength(2);
      expect(incompatible.differences[0]).toMatchObject({
        comparable: false,
        reason: 'INCOMPATIBLE_METHODS',
        absolute: null,
        relativePercentage: null,
      });
      expect(
        (await compare([a, b]).expect(200)).body.differences[0],
      ).toMatchObject({
        comparable: true,
        absolute: -5,
        relativePercentage: -6.25,
      });
      expect(
        (await compare([a, b], 'bmi').expect(200)).body.differences[0]
          .comparable,
      ).toBe(true);
      expect(
        (await compare([a, b], 'perimetry.neck').expect(200)).body
          .differences[0],
      ).toMatchObject({
        comparable: true,
        reason: null,
        absolute: 0,
        relativePercentage: 0,
      });
    });
    it('permits consolidated historical admin comparisons but never two versions of the same logical assessment', async () => {
      const a = await consolidated();
      await reopen(a.id).expect(201);
      await finalize(a.id, 1, randomUUID(), 2).expect(200);
      const b = await consolidated();
      expect(
        (await compare([a, b]).expect(200)).body.values.map((v) => v.version),
      ).toEqual([1, 1]);
      expect(
        (
          await compare([{ id: a.id, version: 2 }, b]).expect(200)
        ).body.values.map((v) => v.version),
      ).toEqual([2, 1]);
      await compare([a, { id: a.id, version: 2 }]).expect(400);
    });
    it('requires own visible publications for every student reference and never returns partial comparisons', async () => {
      const a = await consolidated(input(), true),
        b = await consolidated();
      await compare([a, b], 'weightKg', true).expect(404);
      await pdf(b.id).expect(202);
      await publish(b.id).expect(200);
      await compare([b, a], 'weightKg', true).expect(200);
      await reopen(a.id, 3).expect(201);
      await finalize(a.id, 1, randomUUID(), 2).expect(200);
      await pdf(a.id, 2).expect(202);
      await publish(a.id, 2).expect(200);
      await compare([a, b], 'weightKg', true).expect(404);
      await compare([{ id: a.id, version: 2 }, b], 'weightKg', true).expect(
        200,
      );
      await dataSource.query('UPDATE customer SET user_id=7 WHERE id=202');
      const foreign = await consolidated({ ...input(), customerId: 202 }, true);
      await compare([b, foreign], 'weightKg', true).expect(404);
      await compare([b, foreign]).expect(404);
      const studentIds = points((await student().expect(200)).body).map(
        (p) => p.assessmentId,
      );
      expect(studentIds).not.toContain(foreign.id);
    });
    it('enforces professional binding, role, verified student identity and read-only comparison semantics', async () => {
      const a = await consolidated(),
        b = await consolidated();
      await admin('weightKg', '', 101, token(UserType.Admin, 8)).expect(404);
      await admin('weightKg', '', 101, token(UserType.Root, 8)).expect(404);
      await compare(
        [a, b],
        'weightKg',
        false,
        101,
        token(UserType.Admin, 8),
      ).expect(404);
      await admin('weightKg', '', 101, token(UserType.User, 101)).expect(403);
      await request(app.getHttpServer())
        .get('/api/v2/anthropometry/me/evolution?metric=weightKg')
        .set('Authorization', `Bearer ${token()}`)
        .expect(403);
      await student('weightKg', '', 202).expect(200);
      await student('weightKg', '', 999).expect(404);
      await request(app.getHttpServer())
        .get('/api/v2/anthropometry/me/evolution?metric=weightKg')
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v2/anthropometry/me/comparison')
        .send({ metric: 'weightKg', assessments: [a, b] })
        .expect(403);
      const before = await dataSource.query(
        'SELECT COUNT(*)::int AS total FROM anthropometry_requests',
      );
      await compare([a, b]).expect(200);
      expect(
        await dataSource.query(
          'SELECT COUNT(*)::int AS total FROM anthropometry_requests',
        ),
      ).toEqual(before);
    });
    it.each([
      'unknown',
      'perimetry.unknown',
      'skinfolds.unknown',
      'weightKg&metric=bmi',
      'weightKg&from=2026-02-30',
      'weightKg&from=2026-10-02&to=2026-10-01',
      'weightKg&pageSize=101',
      'weightKg&page=1.5',
      'weightKg&customerId=202',
      'weightKg&status=draft',
      'weightKg&protocol=jackson-pollock-3',
    ])('rejects invalid or extra evolution selectors %s', async (metric) => {
      expect((await admin(metric).expect(400)).body.code).toBe(
        'VALIDATION_ERROR',
      );
      await student(metric).expect(400);
    });
    it.each([
      {
        metric: 'unknown',
        assessments: [
          { id: 1, version: 1 },
          { id: 2, version: 1 },
        ],
      },
      { metric: 'weightKg', assessments: [] },
      { metric: 'weightKg', assessments: [{ id: 1, version: 1 }] },
      {
        metric: 'weightKg',
        assessments: [
          { id: 1, version: 1 },
          { id: 1, version: 1 },
        ],
      },
      {
        metric: 'weightKg',
        assessments: [
          { id: 1, version: 1 },
          { id: 1, version: 2 },
        ],
      },
      {
        metric: 'weightKg',
        assessments: [
          { id: '1', version: 1 },
          { id: 2, version: 1 },
        ],
      },
      {
        metric: 'weightKg',
        assessments: [
          { id: 1, version: 0 },
          { id: 2, version: 1 },
        ],
      },
      {
        metric: 'weightKg',
        assessments: [
          { id: 1, version: 1, customerId: 202 },
          { id: 2, version: 1 },
        ],
      },
      { metric: 'weightKg', assessments: [null, null] },
      {
        metric: 'weightKg',
        assessments: Array.from({ length: 11 }, (_, i) => ({
          id: i + 1,
          version: 1,
        })),
      },
    ])('rejects malformed comparison input %j', async (body) => {
      for (const route of [
        '/api/v2/anthropometry/customers/101/comparison',
        '/api/v2/anthropometry/me/comparison',
      ])
        await request(app.getHttpServer())
          .post(route)
          .set(
            'Authorization',
            `Bearer ${route.includes('/me/') ? token(UserType.User, 101) : token()}`,
          )
          .send(body)
          .expect(400);
    });
    it('fetches only the requested metric for the selected page without writing or loading private data', async () => {
      await consolidated();
      await consolidated();
      const queries: { sql: string; params: unknown[] }[] = [];
      const factory = dataSource.createQueryRunner.bind(dataSource);
      const spy = jest
        .spyOn(dataSource, 'createQueryRunner')
        .mockImplementation((mode) => {
          const runner = factory(mode),
            original = runner.query.bind(runner);
          jest
            .spyOn(runner, 'query')
            .mockImplementation((sql: string, ...args: unknown[]) => {
              queries.push({
                sql,
                params: Array.isArray(args[0]) ? args[0] : [],
              });
              return original(sql, ...args);
            });
          return runner;
        });
      const result = await admin('perimetry.waist', '&pageSize=1').expect(200);
      spy.mockRestore();
      expect(points(result.body)).toHaveLength(1);
      expect(result.body.pagination.total).toBe(2);
      expect(
        queries.filter((q) => /^SELECT/.test(q.sql)).length,
      ).toBeLessThanOrEqual(4);
      expect(
        queries.some((q) =>
          /anthropometric_results|anthropometric_documents|anthropometry_pdf_files|scientific_snapshot|interpretation|conclusion/.test(
            q.sql,
          ),
        ),
      ).toBe(false);
      const measurements = queries.filter((q) =>
        /FROM (?:"[^"]+"\.)?"anthropometric_measurements"/.test(q.sql),
      );
      expect(measurements).toHaveLength(1);
      expect(measurements[0].params).toContain('perimetry.waist');
      expect(measurements[0].params).toHaveLength(2);
      expect(queries.some((q) => /^(INSERT|UPDATE|DELETE)/.test(q.sql))).toBe(
        false,
      );
      await request(app.getHttpServer())
        .get('/api/v2/anthropometry/me/evolution')
        .set('Authorization', `Bearer ${token(UserType.User, 101)}`)
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/v2/anthropometry/me/comparison?customerId=202')
        .set('Authorization', `Bearer ${token(UserType.User, 101)}`)
        .send({
          metric: 'weightKg',
          assessments: [
            { id: 1, version: 1 },
            { id: 2, version: 1 },
          ],
        })
        .expect(400);
    });
  },
);
