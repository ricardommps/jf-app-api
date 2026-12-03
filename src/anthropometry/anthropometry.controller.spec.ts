import { AnthropometryPublicationNotifications } from '../notification/anthropometry-publication-notifications.service';
import { AnthropometryEvolutionService } from './evolution/evolution.service';
import { StudentAnthropometryService } from './student/student.service';
import { AdminHistoryService } from './history/admin-history.service';
import { AssessmentPublicationService } from './publication/publication.service';
import { AnthropometryPdfService } from './pdf/pdf.service';
import { AssessmentFinalizationService } from './finalization/finalization.service';
import { AssessmentDraftService } from './drafts/draft.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CustomerEntity } from '../entities/customer.entity';
import * as request from 'supertest';
import { RolesGuard } from '../guards/roles.guard';
import { UserType } from '../utils/user-type.enum';
import { AnthropometryModule } from './anthropometry.module';
import { ProtocolCatalogService } from './catalog/protocol-catalog.service';

describe('Anthropometry protocol catalog HTTP', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let service: ProtocolCatalogService;
  const previousSecret = process.env.JWT_SECRET;
  const endpoint = '/api/v2/anthropometry/protocols';

  beforeAll(async () => {
    process.env.JWT_SECRET = 'anthropometry-catalog-test-only';
    const module = await Test.createTestingModule({
      imports: [
        AnthropometryModule,
        JwtModule.register({ secret: process.env.JWT_SECRET }),
      ],
    })
      .overrideProvider(AnthropometryPublicationNotifications)
      .useValue({
        enqueue: jest.fn().mockResolvedValue(undefined),
        deliverAfterCommit: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(AnthropometryEvolutionService)
      .useValue({})
      .overrideProvider(StudentAnthropometryService)
      .useValue({})
      .overrideProvider(AdminHistoryService)
      .useValue({})
      .overrideProvider(AssessmentPublicationService)
      .useValue({})
      .overrideProvider(AnthropometryPdfService)
      .useValue({})
      .overrideProvider(AssessmentFinalizationService)
      .useValue({})
      .overrideProvider(AssessmentDraftService)
      .useValue({})
      .overrideProvider(getRepositoryToken(CustomerEntity))
      .useValue({ existsBy: jest.fn() })
      .compile();
    app = module.createNestApplication();
    jwt = module.get(JwtService);
    service = module.get(ProtocolCatalogService);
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
  });
  afterAll(async () => {
    await app?.close();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  afterEach(() => jest.restoreAllMocks());
  const token = (typeUser: number = UserType.User) =>
    jwt.sign({ userId: 7, typeUser });

  it.each([UserType.User, UserType.Admin, UserType.Root])(
    'returns the catalog with a verified token for role %s',
    async (role) => {
      const response = await request(app.getHttpServer())
        .get(endpoint)
        .set('Authorization', `Bearer ${token(role)}`)
        .expect(200);
      expect(response.body.items).toHaveLength(4);
      expect(response.body.availableSkinfolds).toHaveLength(9);
      expect(
        response.body.items
          .flatMap((p) => p.variants)
          .every((v) => v.validationStatus === 'approved' && v.usable === true),
      ).toBe(true);
    },
  );

  it.each(['', 'Bearer invalid', 'wrong-role', 'expired'])(
    'rejects invalid authentication: %s',
    async (kind) => {
      let authorization = kind;
      if (kind === 'wrong-role') authorization = `Bearer ${token(99)}`;
      if (kind === 'expired')
        authorization = `Bearer ${jwt.sign({ userId: 7, typeUser: UserType.User }, { expiresIn: -1 })}`;
      const call = request(app.getHttpServer()).get(endpoint);
      if (authorization) call.set('Authorization', authorization);
      const response = await call.expect(403);
      expect(response.body).toMatchObject({
        statusCode: 403,
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
        errors: [],
      });
      expect(response.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  it.each([
    ['', false],
    ['?includeInactive=false', false],
    ['?includeInactive=true', true],
  ] as const)('parses boolean query strictly: %s', async (query, expected) => {
    const spy = jest.spyOn(service, 'list');
    await request(app.getHttpServer())
      .get(endpoint + query)
      .set('Authorization', `Bearer ${token()}`)
      .expect(200);
    expect(spy).toHaveBeenCalledWith(expected);
  });

  it.each([
    '?includeInactive=1',
    '?includeInactive=False',
    '?includeInactive=',
    '?includeInactive=true&includeInactive=false',
    '?customerId=1',
    '?includeInactive[x]=true',
  ])('rejects malformed or unknown parameters: %s', async (query) => {
    const spy = jest.spyOn(service, 'list');
    const response = await request(app.getHttpServer())
      .get(endpoint + query)
      .set('Authorization', `Bearer ${token()}`)
      .expect(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Confira os campos informados.',
    });
    expect(response.body.errors.length).toBeGreaterThan(0);
    expect(response.body.errors[0].field).toEqual(expect.any(String));
    expect(spy).not.toHaveBeenCalled();
  });
});
