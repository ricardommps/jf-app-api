import { roundRcq } from './classification';
import { ResultKey } from '../entities/anthropometry.enums';
import { CalculationOutput, CalculationResults } from './calculation.types';

const digits: Record<ResultKey, number> = {
  bmi: 2,
  waistHipRatio: 2,
  waistHeightRatio: 3,
  skinfoldSumMm: 2,
  bodyDensity: 5,
  bodyFatPercentage: 2,
  fatMassKg: 2,
  fatFreeMassKg: 2,
};

export function roundCalculationValue(
  key: ResultKey,
  value: number | null,
): number | null {
  return value == null
    ? null
    : key === 'waistHipRatio'
      ? roundRcq(value)
      : Number(value.toFixed(digits[key]));
}

// Presentation only. Persistence and subsequent calculations must use the original output.
export function presentCalculation(
  output: CalculationOutput,
): CalculationOutput {
  const results = {} as CalculationResults;
  for (const key of Object.keys(output.results) as ResultKey[]) {
    const result = output.results[key];
    results[key] = {
      ...result,
      value: roundCalculationValue(key, result.value),
    };
  }
  return {
    ...output,
    results,
    issues: output.issues.map((i) => ({ ...i })),
    missingFields: [...output.missingFields],
    scientificSnapshot: output.scientificSnapshot
      ? {
          ...output.scientificSnapshot,
          protocol: { ...output.scientificSnapshot.protocol },
          appliedRules: {
            ...output.scientificSnapshot.appliedRules,
            requiredSkinfolds: [
              ...output.scientificSnapshot.appliedRules.requiredSkinfolds,
            ],
            requiredInputs: [
              ...output.scientificSnapshot.appliedRules.requiredInputs,
            ],
          },
          references: output.scientificSnapshot.references.map((r) => ({
            ...r,
          })),
        }
      : null,
  };
}
