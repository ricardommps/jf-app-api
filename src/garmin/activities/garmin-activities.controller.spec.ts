import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { RolesGuard } from '../../guards/roles.guard';
import { GarminConfig } from '../garmin.config';
import { GarminActivitiesController } from './garmin-activities.controller';
import { GarminActivitiesService } from './garmin-activities.service';
import { GarminActivityFiles } from './garmin-files.service';
import { GarminActivityIngestion } from './garmin-ingestion.service';

const id = 'aaaaaaaa-1111-4111-8111-111111111111';
const secret = 'synthetic-webhook-secret-with-at-least-32-chars';
describe('Garmin activity endpoints', () => {
  let app: INestApplication, jwt: JwtService;
  const service = {
    list: jest.fn(),
    get: jest.fn(),
    match: jest.fn(),
    finalize: jest.fn(),
  };
  const files = { schedule: jest.fn(), process: jest.fn() };
  const ingestion = { ingest: jest.fn() };
  const original = process.env.JWT_SECRET;
  beforeAll(async () => {
    process.env.JWT_SECRET = 'synthetic-auth-only';
    const mod = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: process.env.JWT_SECRET })],
      controllers: [GarminActivitiesController],
      providers: [
        { provide: GarminActivitiesService, useValue: service },
        { provide: GarminActivityFiles, useValue: files },
        { provide: GarminActivityIngestion, useValue: ingestion },
        { provide: GarminConfig, useValue: { webhookSecret: () => secret } },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    jwt = mod.get(JwtService);
    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v2');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  });
  beforeEach(() => jest.resetAllMocks());
  const auth = (role = 1) =>
    'Bearer ' + jwt.sign({ userId: 2, typeUser: role });
  it.each([
    ['get', 'activities'],
    ['get', `activities/${id}`],
    ['post', 'activities/match'],
    ['post', `activities/${id}/finalize`],
  ])('requires student JWT for %s %s', async (method, path) => {
    await request(app.getHttpServer())
      [method]('/api/v2/garmin/' + path)
      .expect(403);
    await request(app.getHttpServer())
      [method]('/api/v2/garmin/' + path)
      .set('Authorization', auth(3))
      .expect(403);
  });
  it('takes owner only from verified JWT and rejects spoofed customer ID', async () => {
    service.match.mockResolvedValue({ items: [] });
    await request(app.getHttpServer())
      .post('/api/v2/garmin/activities/match')
      .set('Authorization', auth())
      .send({
        workoutId: id,
        workoutSource: 'workouts',
        outdoor: true,
        customerId: 3,
      })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v2/garmin/activities/match')
      .set('Authorization', auth())
      .send({ workoutId: id, workoutSource: 'workouts', outdoor: true })
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(service.match).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ workoutId: id, outdoor: true }),
    );
  });
  it('schedules due FIT retries only for the authenticated student, including an already-finished workout', async () => {
    service.match.mockResolvedValue({ connected: true, items: [], total: 0 });
    await request(app.getHttpServer())
      .post('/api/v2/garmin/activities/match')
      .set('Authorization', auth())
      .send({ workoutId: id, workoutSource: 'workouts', outdoor: true })
      .expect(200);
    expect(files.schedule).toHaveBeenCalledWith(2);
    expect(service.match.mock.invocationCallOrder[0]).toBeLessThan(
      files.schedule.mock.invocationCallOrder[0],
    );
    files.schedule.mockClear();
    service.match.mockResolvedValue({ connected: false, items: [], total: 0 });
    await request(app.getHttpServer())
      .post('/api/v2/garmin/activities/match')
      .set('Authorization', auth())
      .send({ workoutId: id, workoutSource: 'workouts', outdoor: true })
      .expect(200);
    expect(files.schedule).not.toHaveBeenCalled();
  });
  it('validates pagination, UUID and subjective scale', async () => {
    await request(app.getHttpServer())
      .get('/api/v2/garmin/activities?pageSize=1000')
      .set('Authorization', auth())
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v2/garmin/activities/not-uuid')
      .set('Authorization', auth())
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v2/garmin/activities/${id}/finalize`)
      .set('Authorization', auth())
      .send({ workoutId: id, workoutSource: 'workouts', rpe: 11 })
      .expect(400);
    service.finalize.mockResolvedValue({ finishedId: 1 });
    await request(app.getHttpServer())
      .post(`/api/v2/garmin/activities/${id}/finalize`)
      .set('Authorization', auth())
      .send({
        workoutId: id,
        workoutSource: 'workouts',
        rpe: null,
        timerSeconds: null,
      })
      .expect(200);
    expect(service.finalize.mock.calls[0][2]).toMatchObject({
      rpe: null,
      timerSeconds: null,
    });
  });
  it.each(['2026-02-30', '16/12/2026', '2026-12-16T10:00:00Z'])(
    'rejects an invalid selected date: %s',
    async (executionDate) => {
      await request(app.getHttpServer())
        .post('/api/v2/garmin/activities/match')
        .set('Authorization', auth())
        .send({
          workoutId: id,
          workoutSource: 'workouts',
          outdoor: false,
          executionDate,
        })
        .expect(400);
    },
  );
  it('removes the old sharing endpoints', async () => {
    await request(app.getHttpServer())
      .post('/api/v2/garmin/activities/resolve')
      .set('Authorization', auth())
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v2/garmin/activities/${id}/candidates`)
      .set('Authorization', auth())
      .expect(404);
  });
  it('requires webhook secret, persists before scheduling files and acknowledges only success', async () => {
    await request(app.getHttpServer())
      .post('/api/v2/garmin/webhooks/wrong/activities')
      .send({ activities: [] })
      .expect(401);
    ingestion.ingest.mockResolvedValue({ received: true });
    await request(app.getHttpServer())
      .post(`/api/v2/garmin/webhooks/${secret}/activities`)
      .send({ activities: [] })
      .expect(200);
    expect(files.schedule).toHaveBeenCalledTimes(1);
    expect(ingestion.ingest.mock.invocationCallOrder[0]).toBeLessThan(
      files.schedule.mock.invocationCallOrder[0],
    );
  });
  it('protects the bounded persistent worker with the secret', async () => {
    await request(app.getHttpServer())
      .post('/api/v2/garmin/webhooks/wrong/process-files')
      .expect(401);
    files.process.mockResolvedValue({ processed: 0 });
    await request(app.getHttpServer())
      .post(`/api/v2/garmin/webhooks/${secret}/process-files`)
      .expect(200);
    expect(files.process).toHaveBeenCalledWith(2);
  });
});
