import { CalculationMethods } from './calculation.types';

export const ANTHROPOMETRY_CALCULATION_METHODS = Symbol(
  'ANTHROPOMETRY_CALCULATION_METHODS',
);
export const ANTHROPOMETRY_CLOCK = Symbol('ANTHROPOMETRY_CLOCK');
export const CALCULATION_ENGINE_VERSION = 'anthropometry-engine-v2';

// Versioned functions matched to the article/thesis equation identities in the catalog.
// S is the SUM in mm; S² is the square of that sum. Never round intermediates.
export const CALCULATION_METHODS: CalculationMethods = {
  density: [
    {
      version: 'jp1978-m-eq5-v1',
      calculate: ({ skinfoldSumMm: s, ageYears: age }) =>
        1.10938 - 0.0008267 * s + 0.0000016 * s * s - 0.0002574 * age,
    },
    {
      version: 'jp1978-m-eq1-v1',
      calculate: ({ skinfoldSumMm: s, ageYears: age }) =>
        1.112 - 0.00043499 * s + 0.00000055 * s * s - 0.00028826 * age,
    },
    {
      version: 'jpw1980-f-3-v1',
      calculate: ({ skinfoldSumMm: s, ageYears: age }) =>
        1.0994921 - 0.0009929 * s + 0.0000023 * s * s - 0.0001392 * age,
    },
    {
      version: 'jpw1980-f-7-v1',
      calculate: ({ skinfoldSumMm: s, ageYears: age }) =>
        1.097 - 0.00046971 * s + 0.00000056 * s * s - 0.00012828 * age,
    },
    {
      version: 'guedes1985-m-3-v1',
      calculate: ({ skinfoldSumMm: s }) => 1.17136 - 0.06706 * Math.log10(s),
    },
    {
      version: 'guedes1985-f-3-v1',
      calculate: ({ skinfoldSumMm: s }) => 1.1665 - 0.07063 * Math.log10(s),
    },
    {
      version: 'petroski1995-m7-v1',
      calculate: ({ skinfoldSumMm: s, ageYears: age }) =>
        1.10726863 - 0.00081201 * s + 0.00000212 * s * s - 0.00041761 * age,
    },
    {
      version: 'petroski1995-f9-v1',
      calculate: ({
        skinfoldSumMm: s,
        ageYears: age,
        weightKg: weight,
        heightCm: height,
      }) =>
        1.02902361 -
        0.00067159 * s +
        0.00000242 * s * s -
        0.00026073 * age -
        0.00056009 * weight +
        0.00054649 * height,
    },
  ],
  conversion: [
    {
      version: 'siri1961-eq10-v1',
      calculate: (density) => 495 / density - 450,
    },
  ],
};
