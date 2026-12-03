import { readFileSync } from 'fs';
import { resolve } from 'path';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import {
  PROTOCOL_DEFINITIONS,
  APPROVED_PROTOCOL_DEFINITIONS,
  CLINICAL_PROTOCOL_VERSION,
} from '../catalog/protocol-definitions';
import {
  PERIMETRY_KEYS,
  SKINFOLD_KEYS,
  EquationSex,
  AnthropometryProtocol,
} from '../entities/anthropometry.enums';
import { CalculationEngineService } from './calculation-engine.service';
import { CALCULATION_METHODS } from './calculation-methods';
import { CalculationInput } from './calculation.types';
import { classifyResult, roundRcq } from './classification';
import {
  enforceProtocolSelection,
  protocolSelection,
} from '../catalog/protocol-selection';

const catalog = new ProtocolCatalogService(PROTOCOL_DEFINITIONS);
const engine = new CalculationEngineService(
  catalog,
  CALCULATION_METHODS,
  () => new Date('2026-12-02T12:00:00Z'),
);
const refs = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../docs/anthropometry/reference-cases.json'),
    'utf8',
  ),
).cases;
const codes = [
  AnthropometryProtocol.JACKSON_POLLOCK_3,
  AnthropometryProtocol.JACKSON_POLLOCK_7,
  AnthropometryProtocol.GUEDES_1985,
  AnthropometryProtocol.PETROSKI_1995,
];
function input(code = codes[0], sex = EquationSex.MALE): CalculationInput {
  return {
    assessmentDate: '2026-10-01',
    birthDate: '2003-01-01',
    equationSex: sex,
    weightKg: 70,
    heightCm: 175,
    protocol: { code, version: CLINICAL_PROTOCOL_VERSION },
    perimetry: {
      ...Object.fromEntries(PERIMETRY_KEYS.map((k) => [k, 30])),
      waist: 80,
      hip: 100,
    },
    skinfolds: { ...refs[0].input.skinfolds },
  };
}
describe('Clinical release matched to the approved Foltz decisions', () => {
  it.each(
    refs.slice(0, 8).map((reference, i) => ({
      reference,
      code: codes[Math.floor(i / 2)],
      sex: i % 2 ? EquationSex.FEMALE : EquationSex.MALE,
    })),
  )(
    'matches the independently calculated Decimal reference $reference.candidateId',
    ({ reference, code, sex }) => {
      const result = engine.calculate(input(code, sex));
      expect(result.canFinalize).toBe(true);
      for (const [key, value] of Object.entries(reference.expectedUnrounded))
        expect(
          Math.abs(result.results[key].value - Number(value)),
        ).toBeLessThan(
          key === 'bodyDensity' || key === 'skinfoldSumMm' ? 1e-10 : 1e-8,
        );
      expect(result.results.bodyFatPercentage.classification).toBeNull();
      expect(result.results.bmi.classification).not.toBeNull();
      expect(
        result.results.fatMassKg.value + result.results.fatFreeMassKg.value,
      ).toBeCloseTo(70, 12);
    },
  );
  it.each([
    ...PERIMETRY_KEYS.map((key) => `perimetry.${key}`),
    ...SKINFOLD_KEYS.map((key) => `skinfolds.${key}`),
  ])(
    'refuses finalization when mandatory %s is missing, including extra folds',
    (path) => {
      const data = input();
      const [group, key] = path.split('.');
      delete data[group][key];
      const result = engine.calculate(data);
      expect(result.canFinalize).toBe(false);
      expect(result.missingFields).toContain(path);
    },
  );
  it.each(
    APPROVED_PROTOCOL_DEFINITIONS.flatMap((p) =>
      p.variants.map((v) => ({ p, v })),
    ),
  )(
    'enforces inclusive whole-year limits for $p.code/$v.equationSex',
    ({ p, v }) => {
      const rules = v.rules;
      for (const age of [rules.minAgeYears, rules.maxAgeYears]) {
        const result = engine.calculate({
          ...input(p.code, v.equationSex),
          birthDate: `${2026 - age}-10-01`,
        });
        expect(result.ageYears).toBe(age);
        expect(result.results.bodyDensity.status).toBe('ready');
      }
      for (const age of [rules.minAgeYears - 1, rules.maxAgeYears + 1]) {
        const result = engine.calculate({
          ...input(p.code, v.equationSex),
          birthDate: `${2026 - age}-10-01`,
        });
        expect(result.canFinalize).toBe(false);
        expect(
          result.issues.some((i) => i.code === 'OUTSIDE_PROTOCOL_RANGE'),
        ).toBe(true);
      }
    },
  );
  it('retains legacy pending-v1 without approving or upgrading historical selections', () => {
    expect(catalog.list().items).toHaveLength(4);
    expect(catalog.list(true).items).toHaveLength(8);
    const result = engine.calculate({
      ...input(),
      protocol: { code: codes[0], version: 'pending-v1' },
    });
    expect(result.canFinalize).toBe(false);
    expect(result.results.bodyDensity.status).toBe('pending-validation');
    expect(
      CALCULATION_METHODS.density.some((m) => m.version.includes('f11')),
    ).toBe(false);
  });
  it('matches the worked example republished by Guedes and Guedes, rather than only synthetic vectors', () => {
    const data = input(AnthropometryProtocol.GUEDES_1985);
    data.weightKg = 74.8;
    data.skinfolds = {
      ...data.skinfolds,
      triceps: 10.2,
      suprailiac: 9.3,
      abdominal: 12.9,
    };
    const out = engine.calculate(data);
    expect(out.results.skinfoldSumMm.value).toBeCloseTo(32.4, 12);
    expect(Number(out.results.bodyFatPercentage.value.toFixed(1))).toBe(12.6);
    expect(Number(out.results.fatMassKg.value.toFixed(1))).toBe(9.4);
    expect(Number(out.results.fatFreeMassKg.value.toFixed(1))).toBe(65.4);
  });
  it('Petroski F9 uses weight and height as well as age, without substituting F11', () => {
    const data = input(codes[3], EquationSex.FEMALE),
      base = engine.calculate(data);
    expect(
      engine.calculate({ ...data, weightKg: 71 }).results.bodyDensity.value -
        base.results.bodyDensity.value,
    ).toBeCloseTo(-0.00056009, 12);
    expect(
      engine.calculate({ ...data, heightCm: 176 }).results.bodyDensity.value -
        base.results.bodyDensity.value,
    ).toBeCloseTo(0.00054649, 12);
  });
  it.each([
    [18.49, 'underweight'],
    [18.5, 'normal'],
    [24.999, 'normal'],
    [25, 'overweight'],
    [30, 'obesity-i'],
    [35, 'obesity-ii'],
    [40, 'obesity-iii'],
  ])('classifies BMI %s at exact boundaries', (value, code) =>
    expect(classifyResult('bmi', Number(value)).code).toBe(code),
  );
  it('classifies RCE using raw values, with exactly 0.50 in attention', () => {
    expect(classifyResult('waistHeightRatio', 0.499999).code).toBe(
      'lower-risk',
    );
    expect(classifyResult('waistHeightRatio', 0.5).code).toBe('attention');
    expect(classifyResult('waistHeightRatio', 0.6).code).toBe('attention');
  });
  it('rounds RCQ half-up and resolves the female 40–49 overlap explicitly', () => {
    expect(roundRcq(0.885)).toBe(0.89);
    expect(
      classifyResult('waistHipRatio', 0.734, EquationSex.FEMALE, 40).code,
    ).toBe('low');
    expect(
      classifyResult('waistHipRatio', 0.735, EquationSex.FEMALE, 49).code,
    ).toBe('moderate');
    expect(
      classifyResult('waistHipRatio', 0.8, EquationSex.FEMALE, 49).code,
    ).toBe('high');
    expect(
      classifyResult('waistHipRatio', 0.88, EquationSex.FEMALE, 49).code,
    ).toBe('very-high');
  });
  it.each([29, 30, 39, 40, 49, 50, 59, 60])(
    'selects the correct male and female RCQ age group at age %s',
    (age) => {
      expect(
        classifyResult('waistHipRatio', 0.9, EquationSex.MALE, age)
          .criteriaVersion,
      ).toBeDefined();
      expect(
        classifyResult('waistHipRatio', 0.8, EquationSex.FEMALE, age)
          .criteriaVersion,
      ).toBeDefined();
    },
  );
  it('does not fabricate classifications for body fat, density, masses, or unsupported RCQ age', () => {
    expect(classifyResult('bodyFatPercentage', 20)).toBeNull();
    expect(classifyResult('bodyDensity', 1.05)).toBeNull();
    expect(
      classifyResult('waistHipRatio', 0.8, EquationSex.MALE, 17),
    ).toBeNull();
  });
});

describe('Protocol continuity before writes and at finalization', () => {
  function manager(previous: object | null) {
    const q = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(previous),
    };
    return { getRepository: () => ({ createQueryBuilder: () => q }) } as any;
  }
  it('offers the initial choice only when no consolidated evaluation exists', async () => {
    expect(
      await protocolSelection(manager(null), catalog, 101, input()),
    ).toMatchObject({
      preferredProtocol: null,
      selectionRequired: true,
      reason: 'first-assessment',
    });
  });
  it('requires the same exact protocol after selection, and allows a new choice after leaving its age range', async () => {
    const previous = {
      protocolCode: codes[2],
      protocolVersion: CLINICAL_PROTOCOL_VERSION,
      equationSex: EquationSex.MALE,
    };
    const initial = await protocolSelection(
      manager(previous),
      catalog,
      101,
      input(codes[2]),
    );
    expect(initial.selectionRequired).toBe(false);
    expect(() => enforceProtocolSelection(initial, input(codes[0]))).toThrow(
      'Continue com o protocolo',
    );
    const change = await protocolSelection(manager(previous), catalog, 101, {
      ...input(),
      birthDate: '1998-10-01',
    });
    expect(change).toMatchObject({
      selectionRequired: true,
      reason: 'previous-protocol-not-applicable',
    });
    expect(() => enforceProtocolSelection(change, input())).not.toThrow();
  });
});
