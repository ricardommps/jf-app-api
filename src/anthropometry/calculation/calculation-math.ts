import { SkinfoldKey } from '../catalog/protocol-catalog.types';

export class CalculationDomainError extends Error {}

function positive(value: number): number {
  if (!Number.isFinite(value) || value <= 0)
    throw new CalculationDomainError(
      'O cálculo não produziu um valor positivo e finito.',
    );
  return value;
}

export function calculateBmi(weightKg: number, heightCm: number): number {
  positive(weightKg);
  positive(heightCm);
  const heightM = positive(heightCm / 100);
  return positive(weightKg / positive(heightM * heightM));
}

export function calculateRatio(numerator: number, denominator: number): number {
  return positive(positive(numerator) / positive(denominator));
}

export function selectSkinfolds(
  skinfolds: Partial<Record<SkinfoldKey, number>>,
  required: readonly SkinfoldKey[],
) {
  const selected: Partial<Record<SkinfoldKey, number>> = {};
  let sum = 0;
  for (const key of required) {
    selected[key] = positive(skinfolds[key]);
    sum += selected[key];
  }
  return { selected: Object.freeze(selected), sum: positive(sum) };
}

export function validateDensity(density: number): number {
  return positive(density);
}

export function validateFatPercentage(percentage: number): number {
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    throw new CalculationDomainError(
      'O percentual de gordura calculado está fora do domínio válido.',
    );
  }
  return percentage;
}

// Algebraic mass balance, independent of the scientific density/conversion equation.
export function calculateMasses(weightKg: number, fatPercentage: number) {
  positive(weightKg);
  validateFatPercentage(fatPercentage);
  const fatMassKg = weightKg * (fatPercentage / 100);
  const fatFreeMassKg = weightKg - fatMassKg;
  if (
    ![fatMassKg, fatFreeMassKg].every((v) => Number.isFinite(v) && v >= 0) ||
    (fatPercentage > 0 && fatMassKg === 0) ||
    (fatPercentage < 100 && fatFreeMassKg === 0)
  ) {
    throw new CalculationDomainError(
      'O cálculo das massas está fora do domínio válido.',
    );
  }
  return { fatMassKg, fatFreeMassKg };
}
