export enum AssessmentStatus {
  DRAFT = 'draft',
  FINALIZED = 'finalized',
  PUBLISHED = 'published',
}

export enum EquationSex {
  MALE = 'male',
  FEMALE = 'female',
}

export enum AnthropometryProtocol {
  JACKSON_POLLOCK_3 = 'jackson-pollock-3',
  JACKSON_POLLOCK_7 = 'jackson-pollock-7',
  GUEDES_1985 = 'guedes-1985',
  PETROSKI_1995 = 'petroski-1995',
}

export enum CalculationStatus {
  READY = 'ready',
  MISSING_INPUT = 'missing-input',
  PENDING_VALIDATION = 'pending-validation',
  NOT_APPLICABLE = 'not-applicable',
  INVALID = 'invalid',
}

export enum AnthropometryPdfStatus {
  PENDING = 'pending',
  READY = 'ready',
  FAILED = 'failed',
}

export const PERIMETRY_KEYS = [
  'shoulders',
  'chest',
  'abdomen',
  'waist',
  'hip',
  'neck',
  'wrist',
  'rightArmRelaxed',
  'leftArmRelaxed',
  'rightArmContracted',
  'leftArmContracted',
  'rightThigh',
  'leftThigh',
  'rightCalf',
  'leftCalf',
] as const;

export const SKINFOLD_KEYS = [
  'subscapular',
  'triceps',
  'biceps',
  'chest',
  'midaxillary',
  'abdominal',
  'suprailiac',
  'thigh',
  'calf',
] as const;

export type MeasurementKey =
  | `perimetry.${(typeof PERIMETRY_KEYS)[number]}`
  | `skinfolds.${(typeof SKINFOLD_KEYS)[number]}`;

export const RESULT_UNITS = {
  bmi: 'kg/m2',
  waistHipRatio: 'ratio',
  waistHeightRatio: 'ratio',
  skinfoldSumMm: 'mm',
  bodyDensity: 'g/cm3',
  bodyFatPercentage: '%',
  fatMassKg: 'kg',
  fatFreeMassKg: 'kg',
} as const;

export type ResultKey = keyof typeof RESULT_UNITS;
