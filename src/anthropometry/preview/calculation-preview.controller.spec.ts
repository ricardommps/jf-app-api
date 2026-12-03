import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
import { AnthropometryEvolutionService } from '../evolution/evolution.service';
import { StudentAnthropometryService } from '../student/student.service';
import { AdminHistoryService } from '../history/admin-history.service';
import { AssessmentPublicationService } from '../publication/publication.service';
import { AnthropometryPdfService } from '../pdf/pdf.service';
import { AssessmentFinalizationService } from '../finalization/finalization.service';
import { AssessmentDraftService } from '../drafts/draft.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { CustomerEntity } from '../../entities/customer.entity';
import { RolesGuard } from '../../guards/roles.guard';
import { UserType } from '../../utils/user-type.enum';
import { AnthropometryModule } from '../anthropometry.module';
import { ANTHROPOMETRY_CLOCK } from '../calculation/calculation-methods';
import { CalculationEngineService } from '../calculation/calculation-engine.service';

describe('Anthropometry calculation preview HTTP', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let engine: CalculationEngineService;
  const previousSecret = process.env.JWT_SECRET;
  const endpoint = '/api/v2/anthropometry/preview';
  const selectionQuery = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(null),
  };
  const customers = {
    manager: {
      getRepository: () => ({ createQueryBuilder: () => selectionQuery }),
    },
    existsBy: jest.fn(),
    save: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const body = () => ({ customerId: 101, assessmentDate: '2026-10-15' });
  const measures = () => ({
    ...body(),
    birthDate: '1990-06-10',
    equationSex: 'male',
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
  });
  const token = (typeUser: number = UserType.Admin, userId: unknown = 7) =>
    jwt.sign({ userId, typeUser });

  beforeAll(async () => {
    process.env.JWT_SECRET = 'anthropometry-preview-test-only';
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
      .useValue(customers)
      .overrideProvider(ANTHROPOMETRY_CLOCK)
      .useValue(() => new Date('2026-11-02T12:00:00Z'))
      .compile();
    app = module.createNestApplication();
    jwt = module.get(JwtService);
    engine = module.get(CalculationEngineService);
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
  beforeEach(() => {
    jest.clearAllMocks();
    customers.existsBy.mockImplementation(
      async (where) => where.id === 101 && where.userId === 7,
    );
  });
  afterEach(() => {
    expect(customers.save).not.toHaveBeenCalled();
    expect(customers.insert).not.toHaveBeenCalled();
    expect(customers.update).not.toHaveBeenCalled();
    expect(customers.delete).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });
  afterAll(async () => {
    await app?.close();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  it.each([UserType.Admin, UserType.Root])(
    'accepts partial data for a linked student, role %s',
    async (role) => {
      const response = await request(app.getHttpServer())
        .post(endpoint)
        .set('Authorization', `Bearer ${token(role)}`)
        .send(body())
        .expect(200);
      expect(customers.existsBy).toHaveBeenCalledWith({ id: 101, userId: 7 });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        ageYears: null,
        protocol: null,
        canFinalize: false,
      });
      expect(response.body.missingFields).toContain('weightKg');
      expect(
        Object.values(response.body.results).every(
          (r: { value: unknown }) => r.value === null,
        ),
      ).toBe(true);
      expect(Object.keys(response.body).sort()).toEqual(
        [
          'ageYears',
          'alternatives',
          'selection',
          'canFinalize',
          'issues',
          'missingFields',
          'protocol',
          'results',
        ].sort(),
      );
    },
  );

  it('reuses the real engine, returns rounded available results and never exposes the scientific snapshot', async () => {
    const calculate = jest.spyOn(engine, 'calculate');
    const input = {
      ...measures(),
      notes: 'Texto de relatório',
      interpretation: 'Interpretação',
      conclusion: 'Conclusão',
    };
    const response = await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${token()}`)
      .send(input)
      .expect(200);
    expect(calculate).toHaveBeenCalledTimes(6);
    expect(calculate.mock.calls[0][0]).not.toHaveProperty('customerId');
    expect(calculate.mock.calls[0][0]).not.toHaveProperty('notes');
    expect(response.body.results.bmi).toMatchObject({
      value: 24.69,
      status: 'ready',
      unit: 'kg/m2',
    });
    expect(response.body.results.waistHipRatio.value).toBe(0.8);
    expect(response.body.results.waistHeightRatio.value).toBe(0.444);
    expect(response.body.ageYears).toBe(36);
    expect(response.body).not.toHaveProperty('scientificSnapshot');
    expect(response.body).not.toHaveProperty('customer');
    expect(response.body).not.toHaveProperty('id');
    expect(response.body).not.toHaveProperty('notes');
  });

  it('keeps pending protocols as partial HTTP 200, not a fabricated fat calculation', async () => {
    const protocol = { code: 'jackson-pollock-3', version: 'pending-v1' };
    const response = await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${token()}`)
      .send({
        ...measures(),
        protocol,
        skinfolds: { chest: 8, abdominal: 15, thigh: 18 },
      })
      .expect(200);
    expect(response.body.protocol).toEqual(protocol);
    expect(response.body.results.bmi.status).toBe('ready');
    expect(response.body.results.bodyFatPercentage).toMatchObject({
      status: 'pending-validation',
      value: null,
    });
    expect(response.body.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'PROTOCOL_NOT_VALIDATED' }),
      ]),
    );
    expect(response.body.canFinalize).toBe(false);
  });

  it('is deterministic for repeated valid input and recalculates changed measurements', async () => {
    const calculate = (data: object) =>
      request(app.getHttpServer())
        .post(endpoint)
        .set('Authorization', `Bearer ${token()}`)
        .send(data)
        .expect(200);
    const first = await calculate(measures()),
      again = await calculate(measures());
    expect(again.body).toEqual(first.body);
    const changed = await calculate({ ...measures(), weightKg: 90 });
    expect(changed.body.results.bmi.value).toBe(27.78);
    expect(changed.body.results.bmi.value).not.toBe(
      first.body.results.bmi.value,
    );
  });

  it.each([UserType.Admin, UserType.Root])(
    'hides missing and foreign students equally for role %s',
    async (role) => {
      const calculate = jest.spyOn(engine, 'calculate');
      const foreign = await request(app.getHttpServer())
        .post(endpoint)
        .set('Authorization', `Bearer ${token(role, 8)}`)
        .send(body())
        .expect(404);
      const missing = await request(app.getHttpServer())
        .post(endpoint)
        .set('Authorization', `Bearer ${token(role)}`)
        .send({ ...body(), customerId: 999 })
        .expect(404);
      expect(foreign.body).toMatchObject({
        code: 'NOT_FOUND',
        message: 'Aluno não encontrado.',
      });
      expect(missing.body.message).toBe(foreign.body.message);
      expect(calculate).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, 0, -1, '7', 2147483648])(
    'rejects invalid identities from signed staff JWTs: %s',
    async (id) => {
      const response = await request(app.getHttpServer())
        .post(endpoint)
        .set(
          'Authorization',
          `Bearer ${jwt.sign({ typeUser: UserType.Admin, userId: id })}`,
        )
        .send(body())
        .expect(403);
      expect(response.body.code).toBe('ACCESS_DENIED');
      expect(customers.existsBy).not.toHaveBeenCalled();
    },
  );

  it.each(['missing', 'invalid', 'expired', 'student'])(
    'rejects unauthorized callers before querying students: %s',
    async (kind) => {
      let authorization = '';
      if (kind === 'invalid') authorization = 'Bearer invalid';
      if (kind === 'expired')
        authorization = `Bearer ${jwt.sign({ userId: 7, typeUser: UserType.Admin }, { expiresIn: -1 })}`;
      if (kind === 'student') authorization = `Bearer ${token(UserType.User)}`;
      const call = request(app.getHttpServer()).post(endpoint).send(body());
      if (authorization) call.set('Authorization', authorization);
      const response = await call.expect(403);
      expect(response.body).toMatchObject({
        statusCode: 403,
        code: 'ACCESS_DENIED',
      });
      expect(customers.existsBy).not.toHaveBeenCalled();
    },
  );

  it.each([
    {},
    { customerId: 101 },
    { ...body(), customerId: '101' },
    { ...body(), customerId: 0 },
    { ...body(), customerId: 2147483648 },
    { ...body(), customerId: 1.5 },
    { ...measures(), weightKg: 0 },
    { ...measures(), weightKg: '80' },
    { ...measures(), perimetry: { waist: -1 } },
    { ...measures(), skinfolds: { triceps: 1.123 } },
    { ...body(), assessmentDate: '2026-02-29' },
    { ...body(), assessmentDate: '2026-11-03' },
    { ...measures(), birthDate: '2026-10-16' },
    { ...body(), perimetry: null },
    { ...body(), skinfolds: [] },
    { ...body(), perimetry: { fake: 10 } },
    { ...body(), protocol: { code: 'jackson-pollock-3' } },
    { ...body(), results: { bmi: 1 } },
    { ...body(), ageYears: 20 },
    { ...body(), userId: 999 },
  ])('rejects malformed inputs with field errors: %j', async (input) => {
    const response = await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${token()}`)
      .send(input)
      .expect(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Confira os campos informados.',
    });
    expect(response.body.errors.length).toBeGreaterThan(0);
    expect(response.body.errors[0].field).toEqual(expect.any(String));
    expect(response.body.requestId).toEqual(expect.any(String));
  });

  it('returns null/omitted inputs as missing and does not substitute stored customer profile values', async () => {
    const response = await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${token()}`)
      .send({
        ...body(),
        weightKg: null,
        birthDate: null,
        perimetry: { waist: null },
        protocol: null,
      })
      .expect(200);
    expect(response.body.results.bmi.value).toBeNull();
    expect(response.body.ageYears).toBeNull();
    expect(response.body.missingFields).toEqual(
      expect.arrayContaining([
        'birthDate',
        'weightKg',
        'perimetry.waist',
        'protocol',
      ]),
    );
  });

  it('does not let query or headers replace the student/actor and uses exact protocol versions', async () => {
    await request(app.getHttpServer())
      .post(endpoint + '?customerId=999&userId=999')
      .set('Authorization', `Bearer ${token()}`)
      .set('userId', '999')
      .send(body())
      .expect(200);
    expect(customers.existsBy).toHaveBeenCalledWith({ id: 101, userId: 7 });
    const response = await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${token()}`)
      .send({
        ...measures(),
        protocol: { code: 'jackson-pollock-3', version: 'unknown' },
      })
      .expect(404);
    expect(response.body.code).toBe('NOT_FOUND');
  });

  it('reports the exact nested field path for unknown measurements', async () => {
    const response = await request(app.getHttpServer())
      .post(endpoint)
      .set('Authorization', `Bearer ${token()}`)
      .send({ ...body(), perimetry: { fake: 10 } })
      .expect(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'perimetry.fake' }),
      ]),
    );
  });
});
