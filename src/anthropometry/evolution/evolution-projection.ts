import { idempotencyHash } from '../drafts/assessment-idempotency';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { RESULT_UNITS, ResultKey } from '../entities/anthropometry.enums';
export const SCIENTIFIC_METRICS = [
  'skinfoldSumMm',
  'bodyDensity',
  'bodyFatPercentage',
  'fatMassKg',
  'fatFreeMassKg',
];
export function metricUnit(metric: string): string {
  return metric === 'weightKg'
    ? 'kg'
    : metric === 'heightCm' || metric.startsWith('perimetry.')
      ? 'cm'
      : metric.startsWith('skinfolds.')
        ? 'mm'
        : RESULT_UNITS[metric];
}
export function metricDigits(metric: string) {
  return metric === 'bodyDensity'
    ? 5
    : ['waistHipRatio', 'waistHeightRatio'].includes(metric)
      ? 3
      : 2;
}
export function presentNumber(value: number, digits: number) {
  if (!Number.isFinite(value)) return null;
  const rounded = Number(value.toFixed(digits));
  return rounded === 0 ? 0 : rounded;
}
export function storedNumber(value: string | number | null | undefined) {
  return value === null ||
    value === undefined ||
    value === '' ||
    !Number.isFinite(Number(value))
    ? null
    : Number(value);
}
// PostgreSQL persists at most 15 decimal places. Preserve them for difference arithmetic.
// BigInt is internal only: API outputs remain finite JSON numbers.
const DECIMAL_SCALE = 10n ** 15n;
function scaledDecimal(
  value: string | number | null | undefined,
): bigint | null {
  if (storedNumber(value) === null) return null;
  let decimal = String(value);
  if (!/^-?\d+(?:\.\d{1,15})?$/.test(decimal))
    decimal = Number(value).toFixed(15);
  if (!/^-?\d+(?:\.\d{1,15})?$/.test(decimal)) return null;
  const negative = decimal.startsWith('-');
  const [integer, fraction = ''] = (
    negative ? decimal.slice(1) : decimal
  ).split('.');
  return (
    (BigInt(integer) * DECIMAL_SCALE + BigInt(fraction.padEnd(15, '0'))) *
    (negative ? -1n : 1n)
  );
}
function roundFraction(numerator: bigint, denominator: bigint): bigint {
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const sign = numerator < 0n ? -1n : 1n,
    absolute = numerator < 0n ? -numerator : numerator;
  return sign * ((2n * absolute + denominator) / (2n * denominator));
}
function decimalDifference(value: bigint, digits: number): number {
  const result =
    Number(roundFraction(value, 10n ** BigInt(15 - digits))) / 10 ** digits;
  return result === 0 ? 0 : result;
}
const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v : null;
export interface EvolutionPoint {
  assessmentId: number;
  version: number;
  assessmentDate: string;
  value: number | null;
  protocol: { code: string; version: string } | null;
  methodVersion: string | null;
}
export interface MetricReading {
  point: EvolutionPoint;
  raw: number | null;
  decimal: bigint | null;
  seriesKey: string;
  knownMethod: boolean;
  metadata: {
    protocol: EvolutionPoint['protocol'];
    methodVersion: string | null;
    densityConversionVersion: string | null;
    calculationEngineVersion: string | null;
  };
}
export function metricReading(
  metric: string,
  v: AnthropometricAssessmentVersionEntity,
  value: string | number | null | undefined,
  resultMethod: string | null,
): MetricReading {
  const decimal = scaledDecimal(value),
    raw = decimal === null ? null : storedNumber(value);
  const direct =
    metric === 'weightKg' || metric === 'heightCm' || metric.includes('.');
  const scientific = SCIENTIFIC_METRICS.includes(metric);
  const methodVersion = direct ? 'direct-measurement-v1' : text(resultMethod);
  const protocol =
    v.protocolCode && v.protocolVersion
      ? { code: v.protocolCode, version: v.protocolVersion }
      : null;
  const s = v.scientificSnapshot;
  const metadata = {
    protocol: scientific ? protocol : null,
    methodVersion,
    densityConversionVersion: scientific
      ? text(s?.densityConversionVersion)
      : null,
    calculationEngineVersion: scientific
      ? text(s?.calculationEngineVersion)
      : null,
  };
  const densityMethod = scientific ? text(s?.methodVersion) : null;
  const criteriaVersion = scientific ? text(s?.criteriaVersion) : null;
  const equationSex = scientific ? text(s?.equationSex) : null;
  const knownMethod =
    !!methodVersion &&
    (!scientific ||
      !!(
        protocol &&
        metadata.densityConversionVersion &&
        metadata.calculationEngineVersion &&
        densityMethod &&
        criteriaVersion &&
        equationSex
      ));
  const compatibility = {
    metric,
    unit: metricUnit(metric),
    ...metadata,
    densityMethod,
    criteriaVersion,
    equationSex,
    // Missing metadata cannot accidentally join two unidentified historical methods.
    unknown: knownMethod
      ? null
      : { assessmentId: v.assessmentId, version: v.version },
  };
  return {
    raw,
    decimal,
    knownMethod,
    metadata,
    seriesKey: 'anthro-' + idempotencyHash(compatibility),
    point: {
      assessmentId: v.assessmentId,
      version: v.version,
      assessmentDate: v.assessmentDate,
      value: raw === null ? null : presentNumber(raw, metricDigits(metric)),
      protocol,
      methodVersion,
    },
  };
}
export function evolutionSeries(readings: MetricReading[]) {
  const groups = new Map<
    string,
    MetricReading['metadata'] & { seriesKey: string; points: EvolutionPoint[] }
  >();
  for (const reading of readings) {
    let series = groups.get(reading.seriesKey);
    if (!series) {
      series = {
        seriesKey: reading.seriesKey,
        ...reading.metadata,
        points: [],
      };
      groups.set(reading.seriesKey, series);
    }
    series.points.push(reading.point);
  }
  return [...groups.values()];
}
export function comparisonDifference(
  metric: string,
  reference: MetricReading,
  current: MetricReading,
) {
  let reason: string | null = null;
  if (reference.raw === null || current.raw === null) reason = 'MISSING_VALUE';
  else if (!reference.knownMethod || !current.knownMethod)
    reason = 'METHOD_METADATA_UNAVAILABLE';
  else if (reference.seriesKey !== current.seriesKey)
    reason = 'INCOMPATIBLE_METHODS';
  const comparable = reason === null;
  const delta = comparable ? current.decimal - reference.decimal : null;
  const absolute =
    delta === null ? null : decimalDifference(delta, metricDigits(metric));
  const relativeRaw =
    !comparable || reference.decimal === 0n
      ? null
      : Number(roundFraction(delta * 10000n, reference.decimal)) / 100;
  const relativePercentage =
    relativeRaw === null || !Number.isFinite(relativeRaw)
      ? null
      : relativeRaw === 0
        ? 0
        : relativeRaw;
  if (comparable && reference.raw === 0) reason = 'ZERO_REFERENCE';
  else if (comparable && relativePercentage === null)
    reason = 'NUMERIC_OVERFLOW';
  return {
    assessmentId: current.point.assessmentId,
    version: current.point.version,
    comparable,
    reason,
    absolute,
    absoluteUnit:
      metric === 'bodyFatPercentage' ? 'percentage-points' : metricUnit(metric),
    relativePercentage,
  };
}
export function isResultMetric(metric: string): metric is ResultKey {
  return Object.prototype.hasOwnProperty.call(RESULT_UNITS, metric);
}

// Streaming accumulation keeps summaries independent from the returned chart page.
export class EvolutionSummary {
  private first: MetricReading | null = null;
  private latest: MetricReading | null = null;
  private measuredCount = 0;
  private allKnown = true;
  private compatible = true;
  constructor(private readonly metric: string) {}
  add(reading: MetricReading) {
    if (reading.raw === null) return;
    if (!this.first) this.first = reading;
    this.latest = reading;
    this.measuredCount++;
    this.allKnown = this.allKnown && reading.knownMethod;
    this.compatible =
      this.compatible && reading.seriesKey === this.first.seriesKey;
  }
  result(assessmentCount: number) {
    const reason =
      this.measuredCount < 2
        ? 'INSUFFICIENT_DATA'
        : !this.allKnown
          ? 'METHOD_METADATA_UNAVAILABLE'
          : !this.compatible
            ? 'INCOMPATIBLE_METHODS'
            : null;
    const difference =
      reason === null
        ? comparisonDifference(this.metric, this.first, this.latest)
        : null;
    return {
      scope: 'window',
      assessmentCount,
      measuredCount: this.measuredCount,
      missingCount: assessmentCount - this.measuredCount,
      first: this.first?.point ?? null,
      latest: this.latest?.point ?? null,
      variation: {
        comparable: difference?.comparable ?? false,
        reason: difference?.reason ?? reason,
        absolute: difference?.absolute ?? null,
        absoluteUnit:
          this.metric === 'bodyFatPercentage'
            ? 'percentage-points'
            : metricUnit(this.metric),
        relativePercentage: difference?.relativePercentage ?? null,
      },
    };
  }
}
