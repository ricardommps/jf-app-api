import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { ConfigService } from '@nestjs/config';
import { RolesGuard } from '../guards/roles.guard';
import { GarminConfig } from './garmin.config';
import { GarminController } from './garmin.controller';
import { GarminService } from './garmin.service';

const secret = 'test-webhook-secret-with-at-least-32-characters';
const state = 'x'.repeat(43);

describe('Garmin HTTP authorization and callbacks', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const service = {
    connect: jest.fn(),
    callback: jest.fn(),
    status: jest.fn(),
    refreshStatus: jest.fn(),
    disconnect: jest.fn(),
    notification: jest.fn(),
  };
  const originalSecret = process.env.JWT_SECRET;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'garmin-tests-only';
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: process.env.JWT_SECRET })],
      controllers: [GarminController],
      providers: [
        { provide: GarminService, useValue: service },
        {
          provide: GarminConfig,
          useValue: new GarminConfig(
            new ConfigService({ GARMIN_WEBHOOK_SECRET: secret }),
          ),
        },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    jwt = module.get(JwtService);
    app = module.createNestApplication();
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
  beforeEach(() => jest.resetAllMocks());
  afterAll(async () => {
    await app.close();
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });
  const auth = (id = 2, role = 1) =>
    `Bearer ${jwt.sign({ userId: id, typeUser: role })}`;

  it.each([
    ['post', 'connect'],
    ['get', 'status'],
    ['post', 'refresh'],
    ['delete', 'disconnect'],
  ])('requires verified student JWT on %s %s', async (method, path) => {
    const http = request(app.getHttpServer());
    await http[method](`/api/v2/garmin/${path}`).expect(403);
    await http[method](`/api/v2/garmin/${path}`)
      .set('Authorization', 'Bearer fake')
      .expect(403);
    await http[method](`/api/v2/garmin/${path}`)
      .set('Authorization', auth(2, 3))
      .expect(403);
    await http[method](`/api/v2/garmin/${path}`)
      .set('Authorization', auth(2, 2))
      .expect(403);
  });

  it('derives ownership from the verified JWT rather than a supplied customer id', async () => {
    service.connect.mockResolvedValue({
      url: 'https://connect.garmin.com/oauth2Confirm',
      expiresAt: 'test',
    });
    await request(app.getHttpServer())
      .post('/api/v2/garmin/connect?customerId=999')
      .set('Authorization', auth())
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(service.connect).toHaveBeenCalledWith(2);
  });

  it('allows the provider callback without JWT but rejects malformed states', async () => {
    await request(app.getHttpServer())
      .get('/api/v2/garmin/callback?state=bad&code=abc')
      .expect(400);
    expect(service.callback).not.toHaveBeenCalled();
    service.callback.mockResolvedValue({ connected: true, returnUri: null });
    const response = await request(app.getHttpServer())
      .get(`/api/v2/garmin/callback?state=${state}&code=abc`)
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect('Referrer-Policy', 'no-referrer');
    expect(response.body).toEqual({ connected: true });
  });

  it('redirects using only the stored return URI and never tokens/codes', async () => {
    service.callback.mockResolvedValue({
      connected: true,
      returnUri: 'jfapp:///garmin',
    });
    const response = await request(app.getHttpServer())
      .get(`/api/v2/garmin/callback?state=${state}&code=abc`)
      .expect(302);
    expect(response.headers.location).toBe(
      'jfapp:///garmin?provider=garmin&connected=true',
    );
    expect(response.headers.location).not.toContain('abc');
    await request(app.getHttpServer())
      .get(
        `/api/v2/garmin/callback?state=${state}&code=abc&redirectUri=https://evil.test`,
      )
      .expect(400);
  });

  it('accepts valid consent notifications only through the configured secret URL', async () => {
    const body = { deregistrations: [{ userId: 'garmin-user-1' }] };
    await request(app.getHttpServer())
      .post('/api/v2/garmin/webhooks/incorrect')
      .send(body)
      .expect(401);
    expect(service.notification).not.toHaveBeenCalled();
    service.notification.mockResolvedValue({ received: true });
    await request(app.getHttpServer())
      .post(`/api/v2/garmin/webhooks/${secret}`)
      .send(body)
      .expect(200);
    expect(service.notification).toHaveBeenCalledWith(body);
  });

  it('rejects malformed/oversized permissions before processing', async () => {
    await request(app.getHttpServer())
      .post(`/api/v2/garmin/webhooks/${secret}`)
      .send({
        userPermissionsChange: [
          { userId: 'id', permissions: [5], changeTimeInSeconds: -1 },
        ],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v2/garmin/webhooks/${secret}`)
      .send({
        deregistrations: Array.from({ length: 201 }, () => ({ userId: 'id' })),
      })
      .expect(400);
    expect(service.notification).not.toHaveBeenCalled();
  });
});
