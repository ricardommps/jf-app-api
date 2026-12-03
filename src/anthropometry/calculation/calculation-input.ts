import { isNumber } from 'class-validator';
import {
  AnthropometryProtocol,
  EquationSex,
  PERIMETRY_KEYS,
  SKINFOLD_KEYS,
} from '../entities/anthropometry.enums';
import {
  CalculationIssue,
  NormalizedCalculationInput,
} from './calculation.types';

export class CalculationInputError extends Error {
  constructor(public readonly issues: CalculationIssue[]) {
    super('Confira os campos informados.');
  }
}

export function saoPauloDate(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function validCivilDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    year > 0 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function ageOnDate(birthDate: string, assessmentDate: string): number {
  if (
    !validCivilDate(birthDate) ||
    !validCivilDate(assessmentDate) ||
    birthDate > assessmentDate
  ) {
    throw new CalculationInputError([
      {
        field: 'birthDate',
        code: 'INVALID_DATE',
        message: 'Confira as datas de nascimento e avaliação.',
      },
    ]);
  }
  const years =
    Number(assessmentDate.slice(0, 4)) - Number(birthDate.slice(0, 4));
  // Feb 29 completes a year on Mar 1 in non-leap years, matching the database age check.
  return years - (assessmentDate.slice(5) < birthDate.slice(5) ? 1 : 0);
}

export function normalizeCalculationInput(
  value: unknown,
  today: string,
): NormalizedCalculationInput {
  const issues: CalculationIssue[] = [];
  const issue = (field: string, message: string) =>
    issues.push({ field, code: 'INVALID_VALUE', message });
  function object(input: unknown, field: string): Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      issue(field, 'Informe um objeto válido.');
      return {};
    }
    return input as Record<string, unknown>;
  }
  function unknownKeys(
    input: Record<string, unknown>,
    allowed: readonly string[],
    prefix = '',
  ) {
    for (const key of Object.keys(input))
      if (!allowed.includes(key)) issue(prefix + key, 'Campo não permitido.');
  }
  function measure(input: unknown, field: string): number | undefined {
    if (input == null) return undefined;
    if (
      !isNumber(input, {
        allowNaN: false,
        allowInfinity: false,
        maxDecimalPlaces: 2,
      }) ||
      (input as number) <= 0
    ) {
      issue(field, 'Informe um número positivo com até duas casas decimais.');
      return undefined;
    }
    return input as number;
  }
  const input = object(value, 'data');
  unknownKeys(input, [
    'assessmentDate',
    'birthDate',
    'equationSex',
    'weightKg',
    'heightCm',
    'protocol',
    'perimetry',
    'skinfolds',
  ]);
  const result: NormalizedCalculationInput = { perimetry: {}, skinfolds: {} };
  for (const key of ['assessmentDate', 'birthDate'] as const) {
    if (input[key] == null) continue;
    if (!validCivilDate(input[key]) || input[key] > today)
      issue(key, 'Informe uma data válida, sem horário e não futura.');
    else result[key] = input[key];
  }
  if (
    result.birthDate &&
    result.assessmentDate &&
    result.birthDate > result.assessmentDate
  )
    issue('birthDate', 'O nascimento não pode ser posterior à avaliação.');
  if (input.equationSex != null) {
    if (!Object.values(EquationSex).includes(input.equationSex as EquationSex))
      issue('equationSex', 'Sexo da equação inválido.');
    else result.equationSex = input.equationSex as EquationSex;
  }
  result.weightKg = measure(input.weightKg, 'weightKg');
  result.heightCm = measure(input.heightCm, 'heightCm');
  if (input.protocol != null) {
    const protocol = object(input.protocol, 'protocol');
    unknownKeys(protocol, ['code', 'version'], 'protocol.');
    if (
      !Object.values(AnthropometryProtocol).includes(
        protocol.code as AnthropometryProtocol,
      )
    )
      issue('protocol.code', 'Protocolo inválido.');
    if (
      typeof protocol.version !== 'string' ||
      !protocol.version.trim() ||
      protocol.version.length > 100
    )
      issue('protocol.version', 'Informe a versão do protocolo.');
    else
      result.protocol = {
        code: protocol.code as AnthropometryProtocol,
        version: protocol.version,
      };
  }
  for (const [group, keys] of [
    ['perimetry', PERIMETRY_KEYS],
    ['skinfolds', SKINFOLD_KEYS],
  ] as const) {
    if (input[group] === undefined) continue;
    const measures = object(input[group], group);
    unknownKeys(measures, keys, group + '.');
    for (const key of keys) {
      const normalized = measure(measures[key], `${group}.${key}`);
      if (normalized !== undefined) result[group][key] = normalized;
    }
  }
  if (issues.length) throw new CalculationInputError(issues);
  return result;
}
