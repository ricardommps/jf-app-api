import { assertContractSchema } from '../../../test/anthropometry/openapi-contract';
import {
  AnthropometryPublicationNotifications,
  ANTHROPOMETRY_PUSH_TRANSPORT,
  ANTHROPOMETRY_PUSH_TIMEOUT_MS,
} from '../../notification/anthropometry-publication-notifications.service';
import { CreateAnthropometryNotificationOutbox1793657200000 } from '../../migration/1793657200000-CreateAnthropometryNotificationOutbox';
import { NotificationEntity } from '../../entities/notification.entity';
import { NotificationService } from '../../notification/notification.service';
import { NotificationController } from '../../notification/notification.controller';
jest.mock('../../customer/customer.service', () => ({
  CustomerService: class {},
}));
jest.mock('../../user/user.service', () => ({ UserService: class {} }));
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

describeDatabase(
  'Transactional anthropometry notifications V2 with PostgreSQL',
  () => {
    let app: INestApplication, dataSource: DataSource, jwt: JwtService;
    const previousSecret = process.env.JWT_SECRET;
    const schema = `notification_test_${randomBytes(6).toString('hex')}`;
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

    const savedEnv = {
      NODE_ENV: process.env.NODE_ENV,
      DISABLE_PUSH_NOTIFICATIONS: process.env.DISABLE_PUSH_NOTIFICATIONS,
      ENV_FILE_PATH: process.env.ENV_FILE_PATH,
    };
    const transport = { send: jest.fn() };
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
      await runner.query(
        `CREATE TABLE notifications(id serial PRIMARY KEY,recipient_id integer REFERENCES customer(id) ON DELETE CASCADE,recipient_user_id integer REFERENCES "user"(id),title varchar(255) NOT NULL,content text NOT NULL,type varchar NOT NULL,link varchar,metadata jsonb,read_at timestamp,created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      );
      await new CreateAnthropometryTables1793642400000().up(runner);
      await new CreateAnthropometryRequests1793650000000().up(runner);
      const pdfMigration = new CreateAnthropometryPdfFiles1793653600000();
      await pdfMigration.up(runner);
      await pdfMigration.down(runner);
      await pdfMigration.up(runner);
      const outboxMigration =
        new CreateAnthropometryNotificationOutbox1793657200000();
      await runner.query(
        'ALTER TABLE notifications RENAME COLUMN metadata TO legacy_metadata',
      );
      await expect(outboxMigration.up(runner)).rejects.toThrow(
        'notificações V2',
      );
      await runner.query(
        'ALTER TABLE notifications RENAME COLUMN legacy_metadata TO metadata',
      );
      await outboxMigration.up(runner);
      await outboxMigration.down(runner);
      await outboxMigration.up(runner);
      await runner.release();
      process.env.JWT_SECRET = 'finalization-test-secret';
      const module = await Test.createTestingModule({
        controllers: [NotificationController],
        providers: [
          {
            provide: NotificationService,
            inject: [DataSource],
            useFactory: (db: DataSource) =>
              new NotificationService(
                db.getRepository(NotificationEntity),
                {} as any,
                {} as any,
                {} as any,
                {} as any,
                {} as any,
                {} as any,
              ),
          },
        ],
        imports: [
          TypeOrmModule.forRootAsync({
            useFactory: () => ({ ...options, retryAttempts: 1 }),
            dataSourceFactory: async () => dataSource,
          }),
          AnthropometryModule,
          JwtModule.register({ secret: process.env.JWT_SECRET }),
        ],
      })
        .overrideProvider(ANTHROPOMETRY_PUSH_TRANSPORT)
        .useValue(transport)
        .overrideProvider(ANTHROPOMETRY_PUSH_TIMEOUT_MS)
        .useValue(150)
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
      process.env.NODE_ENV = 'production';
      process.env.DISABLE_PUSH_NOTIFICATIONS = 'false';
      process.env.ENV_FILE_PATH = '/synthetic/production.env';
      transport.send
        .mockReset()
        .mockImplementation(async (_id, _message, boundary) => {
          await boundary();
          return 200;
        });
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
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      if (previousSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = previousSecret;
    });

    const publish = (
      id: number,
      key = randomUUID(),
      revision = 2,
      version = 1,
      auth = token(),
    ) =>
      request(app.getHttpServer())
        .post(path(id, version) + '/publish')
        .set('Authorization', `Bearer ${auth}`)
        .set('Idempotency-Key', key)
        .send({ expectedRevision: revision });
    const pdf = (id: number, version = 1) =>
      request(app.getHttpServer())
        .post(path(id, version) + '/pdf/retry')
        .set('Authorization', `Bearer ${token()}`)
        .set('Idempotency-Key', randomUUID())
        .send({ expectedRevision: 2 });
    const ready = async () => {
      const a = (await create().expect(201)).body.assessment;
      await finalize(a.id).expect(200);
      await pdf(a.id).expect(202);
      return a;
    };
    const inbox = (student = 101) =>
      request(app.getHttpServer())
        .get('/api/v2/notification/v2')
        .set('Authorization', `Bearer ${token(UserType.User, student)}`);
    const events = () =>
      dataSource.query('SELECT * FROM anthropometry_notification_outbox');

    it('persists one V2 notification atomically and sends only after commit, exclusively to its student', async () => {
      const a = await ready();
      transport.send.mockImplementation(async (id, message, boundary) => {
        expect(id).toBe('101');
        expect(
          (
            await dataSource.query(
              'SELECT status FROM anthropometric_assessment_versions',
            )
          )[0].status,
        ).toBe('published');
        expect(await events()).toHaveLength(1);
        await boundary();
        return 200;
      });
      await publish(a.id).expect(200);
      expect(transport.send).toHaveBeenCalledTimes(1);
      const [e] = await events();
      expect(e).toMatchObject({
        push_status: 'sent',
        attempts: 1,
        customer_id: 101,
      });
      expect(e.dispatch_started_at).not.toBeNull();
      const items = (await inbox().expect(200)).body;
      expect(items).toHaveLength(1);
      assertContractSchema(
        { $ref: '#/components/schemas/AnthropometryNotificationMetadata' },
        items[0].metadata,
      );
      expect(items[0]).toMatchObject({
        type: 'anthropometric-assessment',
        variant: 'anthropometric-assessment-published',
        title: 'Avaliação disponível',
        navigation: null,
        link: null,
        action: { kind: 'mark-as-read' },
        metadata: {
          assessmentId: a.id,
          assessmentVersion: 1,
          publicationEventId: e.id,
          openingContract: {
            status: 'pending-app-support',
            resourcePath: `/api/v2/anthropometry/me/assessments/${a.id}`,
          },
        },
      });
      expect(JSON.stringify(items)).not.toMatch(
        /feedback|lessonPackage|finishedId|workoutId|weightKg|bodyFatPercentage|downloadUrl|storageKey/,
      );
      expect((await inbox(202).expect(200)).body).toEqual([]);
      const params = JSON.parse(transport.send.mock.calls[0][1].data.params);
      expect(params).toMatchObject({
        type: 'anthropometric-assessment',
        assessmentId: a.id,
        assessmentVersion: 1,
        notificationId: items[0].id,
      });
    });
    it('deduplicates concurrent calls, replays, new keys and ledger expiry durably', async () => {
      const a = await ready(),
        key = randomUUID();
      const results = await Promise.all([
        publish(a.id, key),
        publish(a.id, key),
        publish(a.id),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      await dataSource.query(
        "UPDATE anthropometry_requests SET created_at=CURRENT_TIMESTAMP-interval '2 days',expires_at=CURRENT_TIMESTAMP-interval '1 day' WHERE key=$1",
        [key],
      );
      await publish(a.id, key).expect(200);
      expect(await events()).toHaveLength(1);
      expect((await inbox().expect(200)).body).toHaveLength(1);
      expect(transport.send).toHaveBeenCalledTimes(1);
    });
    it('does not notify drafts, finalization, PDF retries, failed publication or unauthorized calls', async () => {
      const a = (await create().expect(201)).body.assessment;
      await publish(a.id, randomUUID(), 1).expect(409);
      await finalize(a.id).expect(200);
      await publish(a.id).expect(409);
      await pdf(a.id).expect(202);
      await pdf(a.id).expect(202);
      await publish(a.id, randomUUID(), 2, 1, token(UserType.Admin, 8)).expect(
        404,
      );
      await publish(a.id, randomUUID(), 2, 1, token(UserType.User, 101)).expect(
        403,
      );
      expect(await events()).toEqual([]);
      expect((await inbox().expect(200)).body).toEqual([]);
      expect(transport.send).not.toHaveBeenCalled();
    });
    it('rolls back notification and event together when enqueue fails, without sending', async () => {
      const a = await ready();
      await dataSource.query(
        'ALTER TABLE anthropometry_notification_outbox ADD CONSTRAINT test_outbox_failure CHECK(false)',
      );
      try {
        await publish(a.id).expect(500);
        expect(await events()).toEqual([]);
        expect((await inbox().expect(200)).body).toEqual([]);
        expect(transport.send).not.toHaveBeenCalled();
        expect(
          (
            await dataSource.query(
              'SELECT status,is_visible_to_student FROM anthropometric_assessment_versions',
            )
          )[0],
        ).toEqual({ status: 'finalized', is_visible_to_student: false });
      } finally {
        await dataSource.query(
          'ALTER TABLE anthropometry_notification_outbox DROP CONSTRAINT test_outbox_failure',
        );
      }
      await publish(a.id).expect(200);
      expect(await events()).toHaveLength(1);
    });
    it('preserves a successful publication and same inbox row across safe pre-dispatch failure and recovery', async () => {
      const a = await ready();
      transport.send.mockRejectedValueOnce(
        new Error('synthetic preparation failure'),
      );
      await publish(a.id).expect(200);
      expect((await events())[0]).toMatchObject({
        push_status: 'failed',
        error_code: 'PUSH_PREPARATION_FAILED',
        attempts: 1,
      });
      const original = (await inbox().expect(200)).body[0].id;
      await publish(a.id).expect(200);
      expect((await events())[0]).toMatchObject({
        push_status: 'sent',
        attempts: 2,
      });
      expect((await inbox().expect(200)).body[0].id).toBe(original);
    });
    it('does not resend an ambiguous push failure after dispatch or an expired dispatched claim', async () => {
      const a = await ready();
      transport.send.mockImplementationOnce(async (_id, _m, boundary) => {
        await boundary();
        throw new Error('provider acknowledgement lost');
      });
      await publish(a.id).expect(200);
      expect((await events())[0]).toMatchObject({
        push_status: 'uncertain',
        error_code: 'PUSH_OUTCOME_UNKNOWN',
      });
      await publish(a.id).expect(200);
      expect(transport.send).toHaveBeenCalledTimes(1);
      const b = await ready();
      const service = app.get(AnthropometryPublicationNotifications);
      const deliver = jest
        .spyOn(service, 'deliverAfterCommit')
        .mockResolvedValueOnce(undefined);
      await publish(b.id).expect(200);
      deliver.mockRestore();
      await dataSource.query(
        "UPDATE anthropometry_notification_outbox SET push_status='sending',attempts=1,claim_token=gen_random_uuid(),claim_until=CURRENT_TIMESTAMP-interval '1 second',dispatch_started_at=CURRENT_TIMESTAMP WHERE assessment_version_id=(SELECT id FROM anthropometric_assessment_versions WHERE assessment_id=$1)",
        [b.id],
      );
      await publish(b.id).expect(200);
      expect(
        (await events()).find((e) => e.assessment_version_id !== 1).push_status,
      ).toBe('uncertain');
      expect(transport.send).toHaveBeenCalledTimes(1);
    });
    it('recovers committed pending events and expired claims that never crossed the transport boundary', async () => {
      const a = await ready(),
        service = app.get(AnthropometryPublicationNotifications);
      const deliver = jest
        .spyOn(service, 'deliverAfterCommit')
        .mockResolvedValueOnce(undefined);
      await publish(a.id).expect(200);
      deliver.mockRestore();
      expect((await events())[0].push_status).toBe('pending');
      expect(transport.send).not.toHaveBeenCalled();
      await dataSource.query(
        "UPDATE anthropometry_notification_outbox SET push_status='sending',attempts=1,claim_token=gen_random_uuid(),claim_until=CURRENT_TIMESTAMP-interval '1 second'",
      );
      await publish(a.id).expect(200);
      expect((await events())[0]).toMatchObject({
        push_status: 'sent',
        attempts: 2,
      });
      expect(transport.send).toHaveBeenCalledTimes(1);
    });
    it('fences a delayed pre-dispatch task after timeout, allowing safe recovery without a late send', async () => {
      const a = await ready();
      let release: () => void;
      let late: Promise<unknown>;
      transport.send.mockImplementationOnce((_id, _m, boundary) => {
        late = new Promise<void>((resolve) => {
          release = resolve;
        }).then(() => boundary());
        return late;
      });
      await publish(a.id).expect(200);
      expect((await events())[0].push_status).toBe('failed');
      await publish(a.id).expect(200);
      release();
      await expect(late).rejects.toThrow();
      expect((await events())[0]).toMatchObject({
        push_status: 'sent',
        attempts: 2,
      });
      expect((await inbox().expect(200)).body).toHaveLength(1);
    });
    it.each([
      { NODE_ENV: 'development' },
      { NODE_ENV: 'local' },
      { NODE_ENV: 'test' },
      { DISABLE_PUSH_NOTIFICATIONS: 'true' },
      { ENV_FILE_PATH: '/test/.env.development.local' },
    ])(
      'records inbox without device lookup or push when blocked by %j',
      async (env) => {
        Object.assign(process.env, env);
        const a = await ready();
        await publish(a.id).expect(200);
        expect((await events())[0]).toMatchObject({
          push_status: 'suppressed',
          error_code: 'PUSH_DISABLED',
          attempts: 0,
        });
        expect((await inbox().expect(200)).body).toHaveLength(1);
        expect(transport.send).not.toHaveBeenCalled();
      },
    );
    it('does not recreate a read or deleted notification and persists deduplication independently of the inbox row', async () => {
      const a = await ready();
      await publish(a.id).expect(200);
      const notification = (await inbox().expect(200)).body[0];
      await request(app.getHttpServer())
        .get(`/api/v2/notification/v2/readAt/${notification.id}`)
        .set('Authorization', `Bearer ${token(UserType.User, 101)}`)
        .expect(200);
      await publish(a.id).expect(200);
      expect((await inbox().expect(200)).body).toEqual([]);
      await dataSource.query('DELETE FROM notifications WHERE id=$1', [
        notification.id,
      ]);
      await publish(a.id).expect(200);
      expect((await events())[0].notification_id).toBeNull();
      expect(transport.send).toHaveBeenCalledTimes(1);
      await expect(
        dataSource.query('DELETE FROM anthropometry_notification_outbox'),
      ).rejects.toMatchObject({ driverError: { code: '23514' } });
    });
    it('creates a new event only for a new published version and suppresses stale pending dispatch', async () => {
      const a = await ready(),
        service = app.get(AnthropometryPublicationNotifications);
      const deliver = jest
        .spyOn(service, 'deliverAfterCommit')
        .mockResolvedValueOnce(undefined);
      await publish(a.id).expect(200);
      deliver.mockRestore();
      await reopen(a.id, 3).expect(201);
      expect(await events()).toHaveLength(1);
      await finalize(a.id, 1, randomUUID(), 2).expect(200);
      await pdf(a.id, 2).expect(202);
      await publish(a.id, randomUUID(), 2, 2).expect(200);
      await publish(a.id).expect(200);
      expect(await events()).toHaveLength(2);
      expect(
        (await events()).some((e) => e.error_code === 'PUBLICATION_SUPERSEDED'),
      ).toBe(true);
      expect(transport.send).toHaveBeenCalledTimes(1);
      expect(
        (await inbox().expect(200)).body
          .map((n) => n.metadata.assessmentVersion)
          .sort(),
      ).toEqual([1, 2]);
    });
    it('limits safe preparation retries and keeps the valid publication unchanged when dispatch remains unavailable', async () => {
      const a = await ready();
      transport.send.mockRejectedValue(
        new Error('synthetic unavailable transport'),
      );
      for (let i = 0; i < 5; i++) await publish(a.id).expect(200);
      expect(transport.send).toHaveBeenCalledTimes(3);
      expect((await events())[0]).toMatchObject({
        push_status: 'failed',
        attempts: 3,
      });
      expect((await inbox().expect(200)).body).toHaveLength(1);
    });
    it('reserves the publication type and target against generic send/update APIs', async () => {
      for (const route of [
        '/api/v2/notification/send',
        '/api/v2/notification/v2/send',
      ])
        await request(app.getHttpServer())
          .post(route)
          .set('Authorization', `Bearer ${token()}`)
          .send({
            recipientId: 202,
            title: 'Fake',
            content: 'Fake',
            type: 'anthropometric-assessment',
          })
          .expect(400);
      const a = await ready();
      await publish(a.id).expect(200);
      const original = (await inbox().expect(200)).body[0];
      await request(app.getHttpServer())
        .put(`/api/v2/notification/v2/${original.id}`)
        .set('Authorization', `Bearer ${token()}`)
        .send({ recipientId: 202, type: 'feedback' })
        .expect(400);
      expect((await inbox().expect(200)).body[0].id).toBe(original.id);
      expect((await inbox(202).expect(200)).body).toEqual([]);
    });
    it('records no-device delivery without deleting the inbox notification or replaying a send', async () => {
      const a = await ready();
      transport.send.mockResolvedValueOnce(undefined);
      await publish(a.id).expect(200);
      await publish(a.id).expect(200);
      expect((await events())[0]).toMatchObject({
        push_status: 'suppressed',
        error_code: 'NO_DEVICE_TOKENS',
      });
      expect(transport.send).toHaveBeenCalledTimes(1);
      expect((await inbox().expect(200)).body).toHaveLength(1);
    });
    it('closes an expired third preparation claim as failed rather than leaving sending stuck', async () => {
      const a = await ready(),
        service = app.get(AnthropometryPublicationNotifications);
      const deliver = jest
        .spyOn(service, 'deliverAfterCommit')
        .mockResolvedValueOnce(undefined);
      await publish(a.id).expect(200);
      deliver.mockRestore();
      await dataSource.query(
        "UPDATE anthropometry_notification_outbox SET push_status='sending',attempts=3,claim_token=gen_random_uuid(),claim_until=CURRENT_TIMESTAMP-interval '1 second'",
      );
      await publish(a.id).expect(200);
      expect((await events())[0]).toMatchObject({
        push_status: 'failed',
        attempts: 3,
        claim_token: null,
        error_code: 'PUSH_PREPARATION_FAILED',
      });
      expect(transport.send).not.toHaveBeenCalled();
      expect((await inbox().expect(200)).body).toHaveLength(1);
    });
  },
);
