import { ResultClassification } from './classification';
import {
  AnthropometryProtocol,
  CalculationStatus,
  EquationSex,
  PERIMETRY_KEYS,
  ResultKey,
  RESULT_UNITS,
} from '../entities/anthropometry.enums';
import {
  ApprovedProtocolRules,
  ProtocolReference,
  SkinfoldKey,
} from '../catalog/protocol-catalog.types';

export interface CalculationInput {
  assessmentDate?: string | null;
  birthDate?: string | null;
  equationSex?: EquationSex | null;
  weightKg?: number | null;
  heightCm?: number | null;
  protocol?: { code: AnthropometryProtocol; version: string } | null;
  perimetry?: Partial<Record<(typeof PERIMETRY_KEYS)[number], number | null>>;
  skinfolds?: Partial<Record<SkinfoldKey, number | null>>;
}

export interface NormalizedCalculationInput
  extends Omit<CalculationInput, 'perimetry' | 'skinfolds'> {
  perimetry: Partial<Record<(typeof PERIMETRY_KEYS)[number], number>>;
  skinfolds: Partial<Record<SkinfoldKey, number>>;
}

export interface CalculationIssue {
  field: string;
  code: string;
  message: string;
}
export interface CalculationResult {
  value: number | null;
  unit: (typeof RESULT_UNITS)[ResultKey];
  status: CalculationStatus;
  reason: string | null;
  methodVersion: string | null;
  classification: ResultClassification | null;
}
export type CalculationResults = Record<ResultKey, CalculationResult>;

export interface CalculationScientificSnapshot {
  protocol: { code: AnthropometryProtocol; version: string };
  equationSex: EquationSex;
  methodVersion: string;
  densityConversionVersion: string;
  calculationEngineVersion: string;
  criteriaVersion: string;
  appliedRules: ApprovedProtocolRules;
  references: ProtocolReference[];
}

export interface CalculationOutput {
  ageYears: number | null;
  canFinalize: boolean;
  results: CalculationResults;
  issues: CalculationIssue[];
  missingFields: string[];
  scientificSnapshot: CalculationScientificSnapshot | null;
}

export interface DensityCalculationContext {
  ageYears: number;
  equationSex: EquationSex;
  weightKg?: number;
  heightCm?: number;
  skinfolds: Readonly<Partial<Record<SkinfoldKey, number>>>;
  skinfoldSumMm: number;
}

export interface CalculationMethods {
  readonly density: readonly {
    version: string;
    calculate: (context: DensityCalculationContext) => number;
  }[];
  readonly conversion: readonly {
    version: string;
    calculate: (density: number) => number;
  }[];
}
