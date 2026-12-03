import { BadRequestException } from '@nestjs/common';
import {
  AnthropometryProtocol,
  EquationSex,
  CalculationStatus,
} from '../entities/anthropometry.enums';
import { ProtocolDefinition } from '../catalog/protocol-catalog.types';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import { PENDING_PROTOCOL_DEFINITIONS as PROTOCOL_DEFINITIONS } from '../catalog/protocol-definitions';
import { CalculationEngineService } from './calculation-engine.service';
import { CALCULATION_METHODS } from './calculation-methods';
import {
  ageOnDate,
  normalizeCalculationInput,
  saoPauloDate,
} from './calculation-input';
import { calculateMasses, selectSkinfolds } from './calculation-math';
import { presentCalculation } from './calculation-presentation';
import { CalculationInput, CalculationMethods } from './calculation.types';

const clock = () => new Date('2026-11-02T12:00:00Z');
const base = (): CalculationInput => ({
  assessmentDate: '2026-10-15',
  birthDate: '1990-06-10',
  equationSex: EquationSex.MALE,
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
});
const pendingProtocol = {
  code: AnthropometryProtocol.JACKSON_POLLOCK_3,
  version: 'pending-v1',
};

// Entirely artificial equation, used to test dispatch/precision. No clinical protocol is approved here.
const synthetic: ProtocolDefinition = {
  code: AnthropometryProtocol.JACKSON_POLLOCK_3,
  version: 'synthetic-engine-test-only',
  name: 'Synthetic test',
  active: true,
  skinfoldCount: 3,
  variants: [EquationSex.MALE, EquationSex.FEMALE].map((equationSex) => ({
    equationSex,
    validationStatus: 'approved',
    validationMessage: null,
    references: [
      {
        title: 'Synthetic',
        citation: 'Test fixture, not scientific evidence.',
        url: null,
      },
    ],
    approval: {
      approvedBy: 'Synthetic test fixture',
      approvedAt: '2026-11-02T00:00:00Z',
      evidenceVersion: 'test-criteria-only',
    },
    rules: {
      requiredSkinfolds: ['chest', 'abdominal', 'thigh'],
      requiresAge: true,
      minAgeYears: 18,
      maxAgeYears: 61,
      requiredInputs: ['ageYears'],
      criteria: 'Synthetic test criteria only.',
      methodVersion: 'test-density-only',
      densityConversionVersion: 'test-conversion-only',
    },
  })),
};
function syntheticEngine(
  methods: CalculationMethods = {
    density: [
      {
        version: 'test-density-only',
        calculate: (ctx) =>
          1 + ctx.skinfoldSumMm / 1000 + ctx.ageYears / 100000,
      },
    ],
    conversion: [{ version: 'test-conversion-only', calculate: (d) => d * 10 }],
  },
) {
  return new CalculationEngineService(
    new ProtocolCatalogService([synthetic]),
    methods,
    clock,
  );
}
function syntheticInput(): CalculationInput {
  return {
    ...base(),
    protocol: { code: synthetic.code, version: synthetic.version },
  };
}

describe('Anthropometry calculation engine', () => {
  const engine = new CalculationEngineService(
    new ProtocolCatalogService(PROTOCOL_DEFINITIONS),
    CALCULATION_METHODS,
    clock,
  );

  it('computes independent indicators without a protocol and preserves full internal precision', () => {
    const raw = engine.calculate(base());
    expect(raw.ageYears).toBe(36);
    expect(raw.results.bmi.value).toBeCloseTo(24.691358024691358, 12);
    expect(raw.results.waistHipRatio.value).toBe(0.8);
    expect(raw.results.waistHeightRatio.value).toBeCloseTo(
      0.4444444444444444,
      14,
    );
    expect(raw.canFinalize).toBe(false);
    expect(raw.missingFields).toEqual(['protocol']);
    expect(raw.results.bodyDensity).toMatchObject({
      status: 'missing-input',
      value: null,
    });
    const shown = presentCalculation(raw);
    expect(shown.results.bmi.value).toBe(24.69);
    expect(shown.results.waistHeightRatio.value).toBe(0.444);
    expect(raw.results.bmi.value).not.toBe(shown.results.bmi.value);
    shown.issues.push({ field: 'test', code: 'test', message: 'test' });
    expect(raw.issues).toHaveLength(0);
  });

  it('does not require dates or demographic inputs for independent indicators', () => {
    const output = engine.calculate({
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
    expect(output.results.bmi.status).toBe(CalculationStatus.READY);
    expect(output.ageYears).toBeNull();
    expect(output.canFinalize).toBe(false);
    expect(output.missingFields).toEqual(
      expect.arrayContaining([
        'birthDate',
        'assessmentDate',
        'equationSex',
        'protocol',
      ]),
    );
  });

  it('keeps all eight production variants pending even if methods are injected', () => {
    const density = jest.fn(() => 1.05),
      conversion = jest.fn(() => 20);
    const guarded = new CalculationEngineService(
      new ProtocolCatalogService(PROTOCOL_DEFINITIONS),
      {
        density: [{ version: 'pending-v1', calculate: density }],
        conversion: [{ version: 'pending-v1', calculate: conversion }],
      },
      clock,
    );
    for (const protocol of PROTOCOL_DEFINITIONS)
      for (const variant of protocol.variants) {
        const output = guarded.calculate({
          ...base(),
          protocol: { code: protocol.code, version: protocol.version },
          equationSex: variant.equationSex,
        });
        for (const key of [
          'skinfoldSumMm',
          'bodyDensity',
          'bodyFatPercentage',
          'fatMassKg',
          'fatFreeMassKg',
        ] as const)
          expect(output.results[key]).toMatchObject({
            status: 'pending-validation',
            value: null,
          });
        expect(output.results.bmi.status).toBe('ready');
        expect(output.canFinalize).toBe(false);
        expect(output.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ code: 'PROTOCOL_NOT_VALIDATED' }),
          ]),
        );
        expect(output.scientificSnapshot).toBeNull();
      }
    expect(density).not.toHaveBeenCalled();
    expect(conversion).not.toHaveBeenCalled();
  });

  it('treats null/omitted measurements as absent and never replaces them with zero', () => {
    const empty = engine.calculate({
      weightKg: null,
      heightCm: null,
      perimetry: { waist: null },
    });
    expect(
      Object.values(empty.results).every(
        (r) => r.value === null && r.status === 'missing-input',
      ),
    ).toBe(true);
    expect(empty.missingFields).toContain('weightKg');
    expect(empty.missingFields).toContain('perimetry.waist');
    expect(
      engine.calculate({
        weightKg: 80,
        heightCm: 180,
        perimetry: { abdomen: 80, hip: 100 },
      }).results.waistHipRatio.value,
    ).toBeNull();
  });

  it.each([0, -1, NaN, Infinity, '80', 80.123, true])(
    'rejects invalid provided weights: %s',
    (weightKg) => {
      expect(() =>
        engine.calculate({ ...base(), weightKg } as CalculationInput),
      ).toThrow(BadRequestException);
    },
  );

  it.each([
    { results: { bmi: 1 } },
    { ageYears: 20 },
    { perimetry: null },
    { skinfolds: [] },
    { skinfolds: { unknown: 10 } },
    { perimetry: { waist: 0 } },
    { protocol: { ...pendingProtocol, coefficient: 1 } },
  ])('rejects forged results or malformed/unknown fields: %j', (value) => {
    expect(() =>
      engine.calculate({ ...base(), ...value } as CalculationInput),
    ).toThrow(BadRequestException);
  });

  it.each([
    '2026-02-29',
    '2026-13-01',
    '2026-10-15T00:00:00Z',
    '0000-01-01',
    '2026-11-03',
  ])('rejects invalid or future assessment dates: %s', (assessmentDate) => {
    expect(() => engine.calculate({ ...base(), assessmentDate })).toThrow(
      BadRequestException,
    );
  });

  it('uses the assessment date for age, including birthdays and leap years', () => {
    expect(ageOnDate('1990-06-10', '2026-06-09')).toBe(35);
    expect(ageOnDate('1990-06-10', '2026-06-10')).toBe(36);
    expect(ageOnDate('2000-02-29', '2021-02-28')).toBe(20);
    expect(ageOnDate('2000-02-29', '2021-03-01')).toBe(21);
    expect(() => ageOnDate('2001-01-01', '2000-01-01')).toThrow();
    expect(() => ageOnDate('1900-02-29', '2026-01-01')).toThrow();
    expect(ageOnDate('2000-02-29', '2024-02-29')).toBe(24);
    expect(
      engine.calculate({ ...base(), assessmentDate: '2025-06-09' }).ageYears,
    ).toBe(34);
  });

  it('validates civil dates against the Sao Paulo day rather than UTC midnight', () => {
    expect(saoPauloDate(new Date('2026-11-03T01:00:00Z'))).toBe('2026-11-02');
    expect(() =>
      normalizeCalculationInput({ assessmentDate: '2026-11-03' }, '2026-11-02'),
    ).toThrow();
  });

  it('keeps domain overflow invalid instead of clamping or returning NaN/Infinity', () => {
    const result = engine.calculate({ weightKg: 1e308, heightCm: 0.01 });
    expect(result.results.bmi).toMatchObject({
      status: 'invalid',
      value: null,
    });
    expect(result.issues[0].code).toBe('CALCULATION_INVALID');
    expect(result.canFinalize).toBe(false);
  });

  it('selects only required skinfolds and dispatches exact approved versions (synthetic methods)', () => {
    const output = syntheticEngine().calculate(syntheticInput());
    expect(output.results.skinfoldSumMm.value).toBe(41);
    expect(output.results.bodyDensity.value).toBeCloseTo(1.04136, 14);
    expect(output.results.bodyFatPercentage.value).toBeCloseTo(10.4136, 12);
    expect(output.results.fatMassKg.value).toBeCloseTo(8.33088, 12);
    expect(
      output.results.fatMassKg.value + output.results.fatFreeMassKg.value,
    ).toBeCloseTo(80, 12);
    expect(output.scientificSnapshot).toMatchObject({
      protocol: { code: synthetic.code, version: synthetic.version },
      criteriaVersion: 'test-criteria-only',
      methodVersion: 'test-density-only',
      densityConversionVersion: 'test-conversion-only',
      appliedRules: expect.objectContaining({
        requiredSkinfolds: ['chest', 'abdominal', 'thigh'],
        minAgeYears: 18,
        maxAgeYears: 61,
        criteria: 'Synthetic test criteria only.',
      }),
    });
    expect(output.canFinalize).toBe(true);
    expect(
      [
        'bodyFatPercentage',
        'bodyDensity',
        'fatMassKg',
        'fatFreeMassKg',
        'skinfoldSumMm',
      ].every((key) => output.results[key].classification === null),
    ).toBe(true);
    const more = syntheticEngine().calculate({
      ...syntheticInput(),
      skinfolds: { ...base().skinfolds, biceps: 99 },
    });
    expect(more.results.bodyDensity).toEqual(output.results.bodyDensity);
    expect(
      selectSkinfolds({ chest: 8, abdominal: 15, thigh: 18, biceps: 99 }, [
        'chest',
        'abdominal',
        'thigh',
      ]).selected,
    ).toEqual({ chest: 8, abdominal: 15, thigh: 18 });
    expect(output.scientificSnapshot.appliedRules).toEqual(
      synthetic.variants[0].validationStatus === 'approved'
        ? synthetic.variants[0].rules
        : null,
    );
    const shown = presentCalculation(output);
    expect(shown.scientificSnapshot.appliedRules).not.toBe(
      output.scientificSnapshot.appliedRules,
    );
    expect(shown.scientificSnapshot.appliedRules.requiredSkinfolds).not.toBe(
      output.scientificSnapshot.appliedRules.requiredSkinfolds,
    );
    expect(shown.results.bodyDensity.value).toBe(1.04136);
    expect(shown.results.bodyFatPercentage.value).toBe(10.41);
    expect(shown.results.fatMassKg.value).toBe(8.33);
    expect(output.results.fatMassKg.value).not.toBe(
      shown.results.fatMassKg.value,
    );
  });

  it('recalculates when dates or required measures change', () => {
    const service = syntheticEngine();
    const baseline = service.calculate(syntheticInput());
    const older = service.calculate({
      ...syntheticInput(),
      assessmentDate: '2025-06-09',
    });
    expect(older.ageYears).toBe(34);
    expect(older.results.bodyDensity.value).not.toBe(
      baseline.results.bodyDensity.value,
    );
    const changed = service.calculate({
      ...syntheticInput(),
      skinfolds: { ...base().skinfolds, chest: 12 },
    });
    expect(changed.results.bodyDensity.value).not.toBe(
      baseline.results.bodyDensity.value,
    );
  });

  it('leaves dependent results missing without enough inputs and marks out-of-range as not applicable', () => {
    const service = syntheticEngine();
    expect(
      service.calculate({ ...syntheticInput(), skinfolds: { chest: 8 } })
        .missingFields,
    ).toEqual(
      expect.arrayContaining(['skinfolds.abdominal', 'skinfolds.thigh']),
    );
    const noBirth = service.calculate({ ...syntheticInput(), birthDate: null });
    expect(noBirth.missingFields).toContain('birthDate');
    expect(noBirth.missingFields).not.toContain('ageYears');
    expect(
      service.calculate({ ...syntheticInput(), equationSex: null }).results
        .bodyDensity.status,
    ).toBe('missing-input');
    const out = service.calculate({
      ...syntheticInput(),
      birthDate: '1950-01-01',
    });
    expect(out.results.bodyDensity.status).toBe('not-applicable');
    expect(out.results.bmi.status).toBe('ready');
    expect(out.canFinalize).toBe(false);
    expect(() =>
      service.calculate({
        ...syntheticInput(),
        protocol: { code: synthetic.code, version: 'unknown' },
      }),
    ).toThrow('Protocolo não encontrado.');
  });

  it('can compute density and percentage without weight when the method does not require it', () => {
    const output = syntheticEngine().calculate({
      ...syntheticInput(),
      weightKg: null,
    });
    expect(output.results.bodyDensity.status).toBe('ready');
    expect(output.results.bodyFatPercentage.status).toBe('ready');
    expect(output.results.fatMassKg).toMatchObject({
      status: 'missing-input',
      value: null,
    });
    expect(output.canFinalize).toBe(false);
  });

  it('does not resolve an absent method to a different version or to a fallback formula', () => {
    const wrongVersion: CalculationMethods = {
      density: [{ version: 'other-version', calculate: () => 1 }],
      conversion: [],
    };
    const output = syntheticEngine(wrongVersion).calculate(syntheticInput());
    expect(output.results.skinfoldSumMm.status).toBe('ready');
    expect(output.results.bodyDensity).toMatchObject({
      status: 'pending-validation',
      value: null,
    });
    expect(output.issues[0].code).toBe('CALCULATION_METHOD_UNAVAILABLE');
    expect(output.canFinalize).toBe(false);
    const withoutConversion = syntheticEngine({
      density: [{ version: 'test-density-only', calculate: () => 1 }],
      conversion: [],
    }).calculate(syntheticInput());
    expect(withoutConversion.results.bodyDensity.status).toBe('ready');
    expect(withoutConversion.results.bodyFatPercentage.status).toBe(
      'pending-validation',
    );
  });

  it.each([NaN, Infinity, 0, -1])(
    'rejects an invalid density produced by a registered method: %s',
    (density) => {
      const output = syntheticEngine({
        density: [{ version: 'test-density-only', calculate: () => density }],
        conversion: [{ version: 'test-conversion-only', calculate: () => 20 }],
      }).calculate(syntheticInput());
      expect(output.results.bodyDensity).toMatchObject({
        status: 'invalid',
        value: null,
      });
      expect(output.results.fatMassKg.value).toBeNull();
      expect(output.canFinalize).toBe(false);
    },
  );

  it.each([NaN, Infinity, -0.1, 100.1])(
    'rejects invalid fat percentages instead of silently clamping: %s',
    (fat) => {
      const output = syntheticEngine({
        density: [{ version: 'test-density-only', calculate: () => 1 }],
        conversion: [{ version: 'test-conversion-only', calculate: () => fat }],
      }).calculate(syntheticInput());
      expect(output.results.bodyDensity.status).toBe('ready');
      expect(output.results.bodyFatPercentage).toMatchObject({
        status: 'invalid',
        value: null,
      });
      expect(output.results.fatMassKg.value).toBeNull();
    },
  );

  it('supports zero and 100 percent as arithmetic boundaries without inventing classifications', () => {
    expect(calculateMasses(80, 0)).toEqual({ fatMassKg: 0, fatFreeMassKg: 80 });
    expect(calculateMasses(80, 100)).toEqual({
      fatMassKg: 80,
      fatFreeMassKg: 0,
    });
    expect(() => calculateMasses(80, -1)).toThrow();
    expect(() => calculateMasses(0, 20)).toThrow();
  });

  it('normalizes valid decimal measures without losing their declared units', () => {
    const output = engine.calculate({
      weightKg: 70.1,
      heightCm: 175.3,
      perimetry: { waist: 80.1, hip: 99.9 },
    });
    expect(output.results.bmi.value).toBeCloseTo(70.1 / (1.753 * 1.753), 12);
    expect(output.results.waistHipRatio.value).toBeCloseTo(80.1 / 99.9, 12);
    expect(() =>
      engine.calculate({ ...base(), birthDate: '2026-10-16' }),
    ).toThrow(BadRequestException);
  });

  it('rejects duplicate method IDs instead of choosing a calculation implicitly', () => {
    expect(() =>
      syntheticEngine({
        density: [
          { version: 'same', calculate: () => 1 },
          { version: 'same', calculate: () => 2 },
        ],
        conversion: [],
      }),
    ).toThrow('Duplicate anthropometry calculation method version');
  });
});
