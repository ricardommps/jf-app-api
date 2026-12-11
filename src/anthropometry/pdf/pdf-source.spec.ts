import { EntityManager } from 'typeorm';
import PDFDocument = require('pdfkit');
import { readPdfSource } from './pdf-source';
import {
  AnthropometryPdfRenderer,
  PDF_TEMPLATE_VERSION,
} from './pdf-renderer.service';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricMeasurementEntity } from '../entities/anthropometric-measurement.entity';
import { RESULT_UNITS } from '../entities/anthropometry.enums';

// This snapshot is synthetic: it does not approve or implement any clinical method.
function fixture() {
  return {
    v: {
      id: 1,
      assessmentId: 5,
      version: 1,
      status: 'finalized',
      customerName: 'Aluno sintético',
      evaluatorName: 'Profissional sintético',
      finalizedAt: new Date('2026-11-02T12:00:00Z'),
      assessmentDate: '2026-10-15',
      birthDate: '1990-01-01',
      ageYears: 36,
      equationSex: 'male',
      weightKg: '80.00',
      heightCm: '180.00',
      protocolCode: 'synthetic',
      protocolVersion: 'test-only',
      scientificSnapshot: {
        protocol: { code: 'synthetic', version: 'test-only' },
        equationSex: 'male',
        methodVersion: 'test-density',
        densityConversionVersion: 'test-conversion',
        calculationEngineVersion: 'test-engine',
        criteriaVersion: 'test-evidence',
        appliedRules: {
          requiredSkinfolds: ['chest'],
          requiresAge: true,
          criteria: 'Synthetic only',
          methodVersion: 'test-density',
          densityConversionVersion: 'test-conversion',
        },
        references: [
          { title: 'Synthetic', citation: 'Not clinical evidence', url: null },
        ],
      },
    },
    measurements: [
      { key: 'perimetry.waist', value: '80.00', unit: 'cm' },
      { key: 'perimetry.hip', value: '100.00', unit: 'cm' },
      { key: 'skinfolds.chest', value: '8.00', unit: 'mm' },
    ],
    results: Object.entries(RESULT_UNITS).map(([key, unit]) => ({
      key,
      unit,
      value: '1.234567891234567',
      status: 'ready',
      methodVersion: 'synthetic',
      classification: null,
    })),
  };
}
function read(f: ReturnType<typeof fixture>) {
  const manager = {
    getRepository: (entity: unknown) => ({
      find: jest
        .fn()
        .mockResolvedValue(
          entity === AnthropometricMeasurementEntity
            ? f.measurements
            : f.results,
        ),
    }),
  } as unknown as EntityManager;
  return readPdfSource(
    manager,
    f.v as unknown as AnthropometricAssessmentVersionEntity,
  );
}
describe('PDF consolidated source validation', () => {
  it('preserves stored numeric precision, criteria and identity without recalculation', async () => {
    const f = fixture();
    const source = await read(f);
    expect(source.results[0].value).toBe('1.234567891234567');
    expect(source.scientificSnapshot).toEqual(f.v.scientificSnapshot);
    expect(source).not.toHaveProperty('revision');
    expect(source).not.toHaveProperty('status');
  });
  it.each([
    [
      'draft',
      (f) => {
        f.v.status = 'draft';
      },
    ],
    [
      'missing result',
      (f) => {
        f.results.pop();
      },
    ],
    [
      'invalid result',
      (f) => {
        f.results[0].value = 'NaN';
      },
    ],
    [
      'wrong unit',
      (f) => {
        f.results[0].unit = 'mm';
      },
    ],
    [
      'result pending',
      (f) => {
        f.results[0].status = 'pending-validation';
      },
    ],
    [
      'missing required skinfold',
      (f) => {
        f.measurements.pop();
      },
    ],
    [
      'missing waist',
      (f) => {
        f.measurements.shift();
      },
    ],
    [
      'missing criteria',
      (f) => {
        f.v.scientificSnapshot.appliedRules = null;
      },
    ],
    [
      'mismatched protocol',
      (f) => {
        f.v.scientificSnapshot.protocol.version = 'other';
      },
    ],
    [
      'missing method',
      (f) => {
        f.v.scientificSnapshot.methodVersion = null;
      },
    ],
    [
      'missing references',
      (f) => {
        f.v.scientificSnapshot.references = [];
      },
    ],
    [
      'missing birth date',
      (f) => {
        f.v.birthDate = null;
      },
    ],
  ])(
    'rejects %s with a safe 422 error',
    async (_label, mutate: (f: ReturnType<typeof fixture>) => void) => {
      const f = fixture();
      mutate(f);
      await expect(read(f)).rejects.toMatchObject({
        status: 422,
        response: { code: 'INCOMPLETE_ASSESSMENT' },
      });
    },
  );
  it('embeds the original logo in the current template and preserves the historical template', async () => {
    const source = await read(fixture());
    const renderer = new AnthropometryPdfRenderer();
    const current = await renderer.render(source, PDF_TEMPLATE_VERSION);
    expect(current.subarray(0, 5).toString()).toBe('%PDF-');
    expect(current.toString('latin1')).toContain('/Subtype /Image');
    const historical = await renderer.render(source, 'foltz-anthropometry-2');
    expect(historical.subarray(0, 5).toString()).toBe('%PDF-');
    expect(historical.toString('latin1')).not.toContain('/Subtype /Image');
  });
  it('prints the catalog protocol name without the technical version', async () => {
    const source = await read(fixture());
    source.protocolCode = 'jackson-pollock-3';
    source.protocolVersion = 'foltz-2026-12-02-v1';
    const text = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      await new AnthropometryPdfRenderer().render(source, PDF_TEMPLATE_VERSION);
      expect(
        text.mock.calls.some(
          ([value]) => value === 'Jackson & Pollock — 3 dobras',
        ),
      ).toBe(true);
      expect(
        text.mock.calls.some(
          ([value]) =>
            value === 'jackson-pollock-3 - versão foltz-2026-12-02-v1',
        ),
      ).toBe(false);
    } finally {
      text.mockRestore();
    }
  });
  it('prints risk wording in new PDFs while preserving historical wording and frozen results', async () => {
    const source = await read(fixture());
    source.results.find((r) => r.key === 'waistHipRatio').classification = {
      code: 'moderate',
      label: 'Moderado',
    };
    source.results.find((r) => r.key === 'waistHeightRatio').classification = {
      code: 'lower-risk',
      label: 'Menor risco',
    };
    const original = JSON.stringify(source);
    const text = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      const renderer = new AnthropometryPdfRenderer();
      await renderer.render(source, PDF_TEMPLATE_VERSION);
      expect(
        text.mock.calls.some(([value]) => value === 'Risco moderado'),
      ).toBe(true);
      expect(text.mock.calls.some(([value]) => value === 'Baixo risco')).toBe(
        true,
      );
      text.mockClear();
      await renderer.render(source, 'foltz-anthropometry-5');
      expect(text.mock.calls.some(([value]) => value === 'Moderado')).toBe(
        true,
      );
      expect(JSON.stringify(source)).toBe(original);
    } finally {
      text.mockRestore();
    }
  });
  it('does not silently substitute unavailable historical templates', async () => {
    const source = await read(fixture());
    await expect(
      new AnthropometryPdfRenderer().render(source, 'unavailable-template'),
    ).rejects.toThrow('TEMPLATE_UNAVAILABLE');
  });
});
