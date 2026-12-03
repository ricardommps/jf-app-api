import { HttpException } from '@nestjs/common';
import {
  AnthropometryProtocol,
  EquationSex,
  SKINFOLD_KEYS,
} from '../entities/anthropometry.enums';
import { PENDING_PROTOCOL_DEFINITIONS as PROTOCOL_DEFINITIONS } from './protocol-definitions';
import { ProtocolCatalogService } from './protocol-catalog.service';
import {
  ProtocolCalculationInput,
  ProtocolDefinition,
} from './protocol-catalog.types';

// Test-only approval: this version is NEVER registered in the production module.
const fixture: ProtocolDefinition = {
  code: AnthropometryProtocol.JACKSON_POLLOCK_3,
  version: 'synthetic-test-only',
  name: 'Synthetic test',
  active: true,
  skinfoldCount: 3,
  variants: [EquationSex.MALE, EquationSex.FEMALE].map((equationSex) => ({
    equationSex,
    validationStatus: 'approved',
    validationMessage: null,
    references: [
      {
        title: 'Synthetic fixture',
        citation: 'Not a scientific approval.',
        url: null,
      },
    ],
    approval: {
      approvedBy: 'synthetic reviewer',
      approvedAt: '2026-11-02T00:00:00Z',
      evidenceVersion: 'test-only',
    },
    rules: {
      requiredSkinfolds: ['chest', 'abdominal', 'thigh'],
      requiresAge: true,
      minAgeYears: 18,
      maxAgeYears: 61,
      requiredInputs: ['ageYears', 'weightKg', 'heightCm'],
      criteria: 'Synthetic applicability fixture.',
      methodVersion: 'test-only',
      densityConversionVersion: 'test-only',
    },
  })),
};
function fixtureInput(): ProtocolCalculationInput {
  return {
    protocol: { code: fixture.code, version: fixture.version },
    equationSex: EquationSex.MALE,
    ageYears: 30,
    weightKg: 70,
    heightCm: 175,
    skinfolds: { chest: 10, abdominal: 15, thigh: 20, biceps: 5 },
  };
}
function errorCode(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof HttpException)
      return (error.getResponse() as { code: string }).code;
    throw error;
  }
  throw new Error('Expected an exception');
}

describe('ProtocolCatalogService', () => {
  const catalog = new ProtocolCatalogService(PROTOCOL_DEFINITIONS);

  it('exposes all four pending protocols with unknown scientific rules left null', () => {
    const {
      items,
      availableSkinfolds,
      measurementUnits,
      allowsAdditionalSkinfolds,
    } = catalog.list();
    expect(items.map((p) => p.code)).toEqual(
      Object.values(AnthropometryProtocol),
    );
    expect(items.map((p) => p.skinfoldCount)).toEqual([3, 7, 3, 4]);
    expect(availableSkinfolds.map((f) => f.key)).toEqual([...SKINFOLD_KEYS]);
    expect(availableSkinfolds.every((f) => f.unit === 'mm')).toBe(true);
    expect(measurementUnits).toEqual({
      weightKg: 'kg',
      heightCm: 'cm',
      perimetry: 'cm',
      skinfolds: 'mm',
      ageYears: 'years',
    });
    expect(allowsAdditionalSkinfolds).toBe(true);
    for (const protocol of items) {
      expect(protocol.variants.map((v) => v.equationSex)).toEqual([
        EquationSex.MALE,
        EquationSex.FEMALE,
      ]);
      for (const variant of protocol.variants) {
        expect(variant).toMatchObject({
          validationStatus: 'pending',
          usable: false,
          requiredSkinfolds: null,
          requiresAge: null,
          minAgeYears: null,
          maxAgeYears: null,
          requiredInputs: null,
          methodVersion: null,
          densityConversionVersion: null,
          criteria: null,
        });
        expect(variant.validationMessage.length).toBeGreaterThan(0);
        expect(variant.references.length).toBeGreaterThan(0);
      }
    }
    expect(JSON.stringify(items)).not.toMatch(
      /coefficients|candidateId|formula|approval/,
    );
  });

  it('blocks every production variant before any calculation, regardless of supplied measurements', () => {
    for (const protocol of catalog.list().items)
      for (const variant of protocol.variants) {
        expect(
          errorCode(() =>
            catalog.resolveForCalculation({
              ...fixtureInput(),
              protocol: { code: protocol.code, version: protocol.version },
              equationSex: variant.equationSex,
            }),
          ),
        ).toBe('PROTOCOL_NOT_VALIDATED');
      }
  });

  it('does not accept mutation of returned rules, references or injected definitions as approval', () => {
    const input = JSON.parse(JSON.stringify(PROTOCOL_DEFINITIONS));
    const isolated = new ProtocolCatalogService(input);
    input[0].variants[0].validationStatus = 'approved';
    const first = isolated.list();
    first.items[0].variants[0].validationStatus = 'approved';
    first.items[0].variants[0].references[0] = {
      ...first.items[0].variants[0].references[0],
      title: 'Changed',
    };
    first.availableSkinfolds.pop();
    expect(isolated.list()).toEqual(catalog.list());
  });

  it('retains explicitly requested inactive versions without silently replacing them', () => {
    const archived = { ...fixture, active: false };
    const service = new ProtocolCatalogService([
      ...PROTOCOL_DEFINITIONS,
      archived,
    ]);
    expect(service.list().items).toHaveLength(4);
    expect(service.list(true).items).toHaveLength(5);
    expect(service.resolveForCalculation(fixtureInput()).methodVersion).toBe(
      'test-only',
    );
    expect(
      errorCode(() =>
        service.resolveForCalculation({
          ...fixtureInput(),
          protocol: { code: fixture.code, version: 'unknown' },
        }),
      ),
    ).toBe('NOT_FOUND');
  });

  it('uses approved rules for age limits, required folds and additional folds (synthetic fixture only)', () => {
    const service = new ProtocolCatalogService([fixture]);
    const rules = service.resolveForCalculation(fixtureInput());
    expect(rules.requiredSkinfolds).toEqual(['chest', 'abdominal', 'thigh']);
    expect(service.list().items[0].variants[0].requiredSkinfolds).toEqual(
      rules.requiredSkinfolds,
    );
    for (const ageYears of [18, 61])
      expect(
        service.resolveForCalculation({ ...fixtureInput(), ageYears }),
      ).toEqual(rules);
    for (const ageYears of [17, 62])
      expect(
        errorCode(() =>
          service.resolveForCalculation({ ...fixtureInput(), ageYears }),
        ),
      ).toBe('PROTOCOL_NOT_APPLICABLE');
    expect(
      errorCode(() =>
        service.resolveForCalculation({
          ...fixtureInput(),
          skinfolds: { biceps: 5 },
        }),
      ),
    ).toBe('INCOMPLETE_ASSESSMENT');
    expect(
      errorCode(() =>
        service.resolveForCalculation({
          ...fixtureInput(),
          weightKg: undefined,
        }),
      ),
    ).toBe('INCOMPLETE_ASSESSMENT');
    expect(
      errorCode(() =>
        service.resolveForCalculation({
          ...fixtureInput(),
          equationSex: 'unknown' as EquationSex,
        }),
      ),
    ).toBe('VALIDATION_ERROR');
    expect(
      errorCode(() =>
        service.resolveForCalculation({ ...fixtureInput(), ageYears: 30.5 }),
      ),
    ).toBe('VALIDATION_ERROR');
    expect(
      errorCode(() =>
        service.resolveForCalculation({
          ...fixtureInput(),
          skinfolds: { ...fixtureInput().skinfolds, biceps: NaN },
        }),
      ),
    ).toBe('VALIDATION_ERROR');
    expect(
      errorCode(() =>
        service.resolveForCalculation({
          ...fixtureInput(),
          skinfolds: { ...fixtureInput().skinfolds, biceps: 0 },
        }),
      ),
    ).toBe('VALIDATION_ERROR');
  });

  it('does not confuse age in the equation with age needed to assess applicability', () => {
    const withoutAgeTerm: ProtocolDefinition = {
      ...fixture,
      variants: fixture.variants.map((v) =>
        v.validationStatus === 'approved'
          ? { ...v, rules: { ...v.rules, requiresAge: false } }
          : v,
      ),
    };
    const service = new ProtocolCatalogService([withoutAgeTerm]);
    expect(service.list().items[0].variants[0].requiresAge).toBe(false);
    expect(
      errorCode(() =>
        service.resolveForCalculation({
          ...fixtureInput(),
          ageYears: undefined,
        }),
      ),
    ).toBe('INCOMPLETE_ASSESSMENT');
    expect(
      errorCode(() =>
        service.resolveForCalculation({ ...fixtureInput(), ageYears: 90 }),
      ),
    ).toBe('PROTOCOL_NOT_APPLICABLE');
  });

  it('rejects duplicate versions and incomplete approvals at startup', () => {
    expect(() => new ProtocolCatalogService([fixture, fixture])).toThrow(
      'Duplicate',
    );
    const incomplete: ProtocolDefinition = {
      ...fixture,
      variants: fixture.variants.map((v) => ({
        ...v,
        approval: null,
      })) as ProtocolDefinition['variants'],
    };
    expect(() => new ProtocolCatalogService([incomplete])).toThrow(
      'professional approval',
    );
    expect(
      () =>
        new ProtocolCatalogService([
          { ...fixture, variants: [fixture.variants[0]] },
        ]),
    ).toThrow('both equation sexes');
    const withoutReferences: ProtocolDefinition = {
      ...fixture,
      variants: fixture.variants.map((v) => ({ ...v, references: [] })),
    };
    expect(() => new ProtocolCatalogService([withoutReferences])).toThrow(
      'professional approval',
    );
  });
});
