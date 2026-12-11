import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import {
  comparisonDifference,
  evolutionSeries,
  metricReading,
  metricUnit,
  EvolutionSummary,
} from './evolution-projection';
function version(id: number) {
  return {
    assessmentId: id,
    version: 1,
    assessmentDate: '2026-10-01',
    protocolCode: 'synthetic',
    protocolVersion: 'test-only',
    scientificSnapshot: {
      methodVersion: 'test-density',
      densityConversionVersion: 'test-conversion',
      calculationEngineVersion: 'test-engine',
      criteriaVersion: 'test-evidence',
      equationSex: 'male',
    },
  } as unknown as AnthropometricAssessmentVersionEntity;
}
const read = (
  value: number | null,
  id = 1,
  metric = 'bodyFatPercentage',
  v = version(id),
  method = 'test-result',
) => metricReading(metric, v, value, method);
describe('Frozen metric compatibility and comparison arithmetic', () => {
  it('distinguishes percentage points from relative percentage using unrounded values', () => {
    expect(
      comparisonDifference('bodyFatPercentage', read(15.2), read(11.3, 2)),
    ).toMatchObject({
      comparable: true,
      reason: null,
      absolute: -3.9,
      absoluteUnit: 'percentage-points',
      relativePercentage: -25.66,
    });
    expect(
      comparisonDifference('bodyFatPercentage', read(15.204), read(11.305, 2))
        .relativePercentage,
    ).toBe(-25.64);
  });
  it('rounds exact persisted decimal ties and tiny baselines without binary subtraction errors', () => {
    expect(
      comparisonDifference('bodyFatPercentage', read(15.2), read(11.305, 2)),
    ).toMatchObject({ absolute: -3.9, relativePercentage: -25.63 });
    const a = metricReading(
      'bodyDensity',
      version(1),
      '0.000000000000001',
      'test-density',
    );
    const b = metricReading(
      'bodyDensity',
      version(2),
      '0.000000000000002',
      'test-density',
    );
    expect(comparisonDifference('bodyDensity', a, b)).toMatchObject({
      comparable: true,
      relativePercentage: 100,
    });
  });
  it('preserves zero as a value and avoids division by zero', () => {
    expect(
      comparisonDifference('bodyFatPercentage', read(0), read(5, 2)),
    ).toMatchObject({
      comparable: true,
      reason: 'ZERO_REFERENCE',
      absolute: 5,
      relativePercentage: null,
    });
  });
  it.each([
    [null, 5],
    [5, null],
    [null, null],
  ])('keeps absent values null (%s,%s)', (a, b) => {
    expect(
      comparisonDifference('bodyFatPercentage', read(a), read(b, 2)),
    ).toMatchObject({
      comparable: false,
      reason: 'MISSING_VALUE',
      absolute: null,
      relativePercentage: null,
    });
    expect(read(a).point.value).toBe(a);
  });
  it.each([
    'protocolVersion',
    'densityConversionVersion',
    'calculationEngineVersion',
    'methodVersion',
    'criteriaVersion',
    'equationSex',
  ])('separates incompatible scientific %s metadata', (field) => {
    const v = version(2);
    if (field === 'protocolVersion') v.protocolVersion = 'other';
    else v.scientificSnapshot[field] = 'other';
    const a = read(15.2),
      b = read(11.3, 2, 'bodyFatPercentage', v);
    expect(evolutionSeries([a, b])).toHaveLength(2);
    expect(comparisonDifference('bodyFatPercentage', a, b)).toMatchObject({
      comparable: false,
      reason: 'INCOMPATIBLE_METHODS',
      absolute: null,
      relativePercentage: null,
    });
  });
  it('compares direct measurements across protocols and groups standard indices by their own method', () => {
    const v = version(2);
    v.protocolVersion = 'different';
    expect(
      evolutionSeries([read(80, 1, 'weightKg'), read(75, 2, 'weightKg', v)]),
    ).toHaveLength(1);
    expect(
      comparisonDifference(
        'weightKg',
        read(80, 1, 'weightKg'),
        read(75, 2, 'weightKg', v),
      ),
    ).toMatchObject({
      absolute: -5,
      absoluteUnit: 'kg',
      relativePercentage: -6.25,
    });
    expect(
      evolutionSeries([
        read(24, 1, 'bmi', version(1), 'bmi-v1'),
        read(23, 2, 'bmi', v, 'bmi-v1'),
      ]),
    ).toHaveLength(1);
    expect(
      evolutionSeries([
        read(24, 1, 'bmi', version(1), 'bmi-v1'),
        read(23, 2, 'bmi', v, 'bmi-v2'),
      ]),
    ).toHaveLength(2);
  });
  it('does not join unidentified methods and keeps their values visible', () => {
    const v = version(2);
    v.scientificSnapshot = null;
    const a = read(15.2),
      b = read(11.3, 2, 'bodyFatPercentage', v);
    expect(b.point.value).toBe(11.3);
    expect(evolutionSeries([a, b])).toHaveLength(2);
    expect(comparisonDifference('bodyFatPercentage', a, b)).toMatchObject({
      comparable: false,
      reason: 'METHOD_METADATA_UNAVAILABLE',
    });
    expect(
      comparisonDifference(
        'bmi',
        read(24, 1, 'bmi', version(1), null),
        read(23, 2, 'bmi', version(2), null),
      ).comparable,
    ).toBe(false);
  });
  it('uses stable opaque keys for the same method and correct units for all metric groups', () => {
    expect(read(15.2).seriesKey).toBe(read(11.3, 2).seriesKey);
    expect(read(15.2).seriesKey).toMatch(/^anthro-[a-f0-9]{64}$/);
    expect(metricUnit('perimetry.waist')).toBe('cm');
    expect(metricUnit('skinfolds.chest')).toBe('mm');
    expect(metricUnit('waistHipRatio')).toBe('ratio');
  });
});

describe('Evolution period summary', () => {
  it('compares first and last valid readings, preserves gaps and counts measured values', () => {
    const summary = new EvolutionSummary('skinfolds.midaxillary');
    for (const [i, value] of [null, 13, null, 10].entries())
      summary.add(read(value, i + 1, 'skinfolds.midaxillary'));
    expect(summary.result(4)).toMatchObject({
      scope: 'window',
      assessmentCount: 4,
      measuredCount: 2,
      missingCount: 2,
      first: { assessmentId: 2, value: 13 },
      latest: { assessmentId: 4, value: 10 },
      variation: { comparable: true, absolute: -3, absoluteUnit: 'mm' },
    });
  });
  it('does not invent a comparison with fewer than two valid values', () => {
    for (const values of [[], [null], [10], [null, 10]]) {
      const summary = new EvolutionSummary('weightKg');
      values.forEach((value, index) =>
        summary.add(read(value, index + 1, 'weightKg')),
      );
      expect(summary.result(values.length).variation).toMatchObject({
        comparable: false,
        reason: 'INSUFFICIENT_DATA',
        absolute: null,
      });
    }
  });
  it('returns percentage points and refuses a mixed method inside the window even when endpoints match', () => {
    const summary = new EvolutionSummary('bodyFatPercentage');
    summary.add(read(15.2));
    summary.add(read(11.3, 2));
    expect(summary.result(2).variation).toMatchObject({
      absolute: -3.9,
      absoluteUnit: 'percentage-points',
    });
    const mixed = new EvolutionSummary('bodyFatPercentage');
    mixed.add(read(15.2));
    const other = version(2);
    other.protocolVersion = 'different';
    mixed.add(read(14, 2, 'bodyFatPercentage', other));
    mixed.add(read(11.3, 3));
    expect(mixed.result(3).variation).toMatchObject({
      comparable: false,
      reason: 'INCOMPATIBLE_METHODS',
      absolute: null,
    });
  });
  it('retains zero and blocks unidentified scientific metadata', () => {
    const zero = new EvolutionSummary('bodyFatPercentage');
    zero.add(read(0));
    zero.add(read(5, 2));
    expect(zero.result(2).variation).toMatchObject({
      comparable: true,
      reason: 'ZERO_REFERENCE',
      absolute: 5,
      relativePercentage: null,
    });
    const unknown = new EvolutionSummary('bodyFatPercentage');
    const v = version(1);
    v.scientificSnapshot = null;
    unknown.add(read(15, 1, 'bodyFatPercentage', v));
    unknown.add(read(12, 2));
    expect(unknown.result(2).variation.reason).toBe(
      'METHOD_METADATA_UNAVAILABLE',
    );
  });
});
