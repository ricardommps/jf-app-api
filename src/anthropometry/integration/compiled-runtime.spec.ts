import { readFileSync } from 'fs';
import { createServer } from 'http';
import { resolve } from 'path';
import { compiledRuntime } from '../../../test/anthropometry/compiled-runtime';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import { PROTOCOL_DEFINITIONS } from '../catalog/protocol-definitions';
import { CalculationEngineService } from '../calculation/calculation-engine.service';
import { CALCULATION_METHODS } from '../calculation/calculation-methods';
import request = require('supertest');

const root = resolve(__dirname, '../../..');
const contract = JSON.parse(
  readFileSync(resolve(root, 'docs/anthropometry/openapi.json'), 'utf8'),
);

describe.each([false, true])(
  'Compiled deployment runtime (esModuleInterop=%s)',
  (interop) => {
    it('boots the entrypoint with real Express and serves the exact Swagger contract', async () => {
      const create = jest.fn().mockImplementation(async (_module, adapter) => ({
        getHttpAdapter: () => adapter,
        enableCors: jest.fn(),
        use: (...args: any[]) => adapter.getInstance().use(...args),
        setGlobalPrefix: jest.fn(),
        useGlobalPipes: jest.fn(),
        init: jest.fn().mockResolvedValue(undefined),
      }));
      const load = compiledRuntime(interop, {
        '@nestjs/core': { NestFactory: { create } },
        [resolve(root, 'src/app.module.ts')]: { AppModule: class {} },
      });
      const { default: handler } = load(resolve(root, 'api/index.ts'));
      const errors: Error[] = [];
      const server = createServer((req, res) => {
        handler(req, res).catch((error: Error) => {
          errors.push(error);
          res.statusCode = 500;
          res.end('Cold start failed');
        });
      });
      try {
        await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
        const responses = await Promise.all([
          request(server).get('/api/v2/docs-json'),
          request(server).get('/api/v2/docs-json'),
        ]);
        expect(errors).toEqual([]);
        for (const response of responses) {
          expect(response.status).toBe(200);
          expect(response.body).toEqual(contract);
        }
        expect(create).toHaveBeenCalledTimes(1);
        await request(server).get('/api/v2/docs/swagger-ui.css').expect(200);
      } finally {
        if (server.listening)
          await new Promise<void>((done) => server.close(() => done()));
      }
    });

    it('binds the standalone server to the deployment port on all interfaces', async () => {
      const previousPort = process.env.PORT;
      process.env.PORT = '18081';
      let ready: () => void;
      const started = new Promise<void>((done) => {
        ready = done;
      });
      const listen = jest.fn().mockImplementation(async () => {
        ready();
      });
      const app = {
        getHttpAdapter: () => ({ get: jest.fn() }),
        enableCors: jest.fn(),
        use: jest.fn(),
        setGlobalPrefix: jest.fn(),
        useGlobalPipes: jest.fn(),
        listen,
      };
      const load = compiledRuntime(interop, {
        '@nestjs/core': {
          NestFactory: { create: jest.fn().mockResolvedValue(app) },
        },
        [resolve(root, 'src/app.module.ts')]: { AppModule: class {} },
      });
      try {
        load(resolve(root, 'src/main.ts'));
        await started;
        expect(listen).toHaveBeenCalledWith(18081, '0.0.0.0');
      } finally {
        if (previousPort === undefined) delete process.env.PORT;
        else process.env.PORT = previousPort;
      }
    });

    it('generates a branded PDF with real PDFKit under the deployment compiler options', async () => {
      const input = JSON.parse(
        readFileSync(
          resolve(root, 'docs/anthropometry/examples/clinical-assessment.json'),
          'utf8',
        ),
      );
      const fields = Object.fromEntries(
        Object.entries(input).filter(([key]) =>
          [
            'assessmentDate',
            'birthDate',
            'equationSex',
            'weightKg',
            'heightCm',
            'protocol',
            'perimetry',
            'skinfolds',
          ].includes(key),
        ),
      );
      const result = new CalculationEngineService(
        new ProtocolCatalogService(PROTOCOL_DEFINITIONS),
        CALCULATION_METHODS,
        () => new Date('2026-12-03T12:00:00Z'),
      ).calculate(fields);
      expect(result.canFinalize).toBe(true);
      const source = {
        ...fields,
        assessmentId: 999999,
        version: 1,
        customerName: 'Aluno sintético',
        evaluatorName: 'Profissional sintético',
        ageYears: result.ageYears,
        weightKg: String(input.weightKg),
        heightCm: String(input.heightCm),
        finalizedAt: '2026-12-03T12:00:00Z',
        protocolCode: input.protocol.code,
        protocolVersion: input.protocol.version,
        notes: null,
        interpretation: null,
        conclusion: null,
        scientificSnapshot: result.scientificSnapshot,
        measurements: ['perimetry', 'skinfolds'].flatMap((group) =>
          Object.entries(input[group]).map(([key, value]) => ({
            key: `${group}.${key}`,
            value: String(value),
            unit: group === 'perimetry' ? 'cm' : 'mm',
          })),
        ),
        results: Object.entries(result.results).map(([key, value]) => ({
          key,
          value: String(value.value),
          unit: value.unit,
          methodVersion: value.methodVersion,
          classification: value.classification,
        })),
      };
      const load = compiledRuntime(interop);
      const { AnthropometryPdfRenderer, PDF_TEMPLATE_VERSION } = load(
        resolve(root, 'src/anthropometry/pdf/pdf-renderer.service.ts'),
      );
      const pdf = await new AnthropometryPdfRenderer().render(
        source,
        PDF_TEMPLATE_VERSION,
      );
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.toString('latin1')).toContain('/Subtype /Image');
    });
  },
);
