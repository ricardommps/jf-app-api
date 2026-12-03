import { EquationSex, ResultKey } from '../entities/anthropometry.enums';

export interface ResultClassification extends Record<string, unknown> {
  code: string;
  label: string;
  description: string;
  criteriaVersion: string;
}
export const CLASSIFICATION_VERSION = 'foltz-classification-2026-12-02-v1';
const classification = (
  code: string,
  label: string,
  description = '',
): ResultClassification => ({
  code,
  label,
  description,
  criteriaVersion: CLASSIFICATION_VERSION,
});

// Decimal half-up, explicit because RCQ categories use the rounded two-place ratio.
export function roundRcq(value: number): number {
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER / 100) return value;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Thresholds supplied/confirmed by Joana; no ACSM table provenance is fabricated.
export function classifyResult(
  key: ResultKey,
  value: number,
  sex?: EquationSex,
  age?: number | null,
): ResultClassification | null {
  if (!Number.isFinite(value)) return null;
  if (key === 'bmi') {
    const limits = [18.5, 25, 30, 35, 40];
    const labels = [
      'Baixo peso',
      'Peso normal',
      'Sobrepeso',
      'Obesidade grau I',
      'Obesidade grau II',
      'Obesidade grau III',
    ];
    const codes = [
      'underweight',
      'normal',
      'overweight',
      'obesity-i',
      'obesity-ii',
      'obesity-iii',
    ];
    const index = limits.findIndex((limit) => value < limit);
    const bucket = index === -1 ? 5 : index;
    return classification(codes[bucket], labels[bucket]);
  }
  if (key === 'waistHeightRatio')
    return value < 0.5
      ? classification(
          'lower-risk',
          'Menor risco',
          'Geralmente indica menor risco associado à gordura abdominal.',
        )
      : classification(
          'attention',
          'Atenção',
          'Sinal de atenção para maior acúmulo de gordura abdominal e aumento do risco cardiovascular e metabólico.',
        );
  if (key !== 'waistHipRatio' || !sex || age == null || age < 18) return null;
  const index =
    age <= 29 ? 0 : age <= 39 ? 1 : age <= 49 ? 2 : age <= 59 ? 3 : 4;
  // Each row: highest LOW, MODERATE and HIGH value at precision 0.01.
  const male = [
    [0.82, 0.88, 0.94],
    [0.83, 0.91, 0.96],
    [0.87, 0.95, 1],
    [0.89, 0.96, 1.02],
    [0.9, 0.98, 1.03],
  ];
  const female = [
    [0.7, 0.77, 0.82],
    [0.71, 0.78, 0.84],
    [0.73, 0.79, 0.87],
    [0.73, 0.81, 0.88],
    [0.75, 0.83, 0.9],
  ];
  const limits = (sex === EquationSex.MALE ? male : female)[index];
  const rounded = roundRcq(value);
  const found = limits.findIndex((limit) => rounded <= limit);
  const bucket = found === -1 ? 3 : found;
  return classification(
    ['low', 'moderate', 'high', 'very-high'][bucket],
    ['Baixo', 'Moderado', 'Alto', 'Muito alto'][bucket],
    'RCQ: relação cintura/quadril, indicador associado ao risco de doença cardiovascular.',
  );
}
