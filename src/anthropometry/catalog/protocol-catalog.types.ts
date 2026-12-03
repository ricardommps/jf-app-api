import {
  AnthropometryProtocol,
  EquationSex,
  SKINFOLD_KEYS,
} from '../entities/anthropometry.enums';

export type SkinfoldKey = (typeof SKINFOLD_KEYS)[number];
export type BasicInputKey = 'ageYears' | 'weightKg' | 'heightCm';

export interface ProtocolReference {
  readonly title: string;
  readonly citation: string;
  readonly url: string | null;
}

export interface ApprovedProtocolRules {
  readonly requiredSkinfolds: readonly SkinfoldKey[];
  readonly requiresAge: boolean;
  readonly minAgeYears: number;
  readonly maxAgeYears: number;
  readonly requiredInputs: readonly BasicInputKey[];
  readonly criteria: string;
  readonly methodVersion: string;
  readonly densityConversionVersion: string;
}

export type ProtocolVariantDefinition = {
  readonly equationSex: EquationSex;
  readonly references: readonly ProtocolReference[];
} & (
  | {
      readonly validationStatus: 'pending';
      readonly validationMessage: string;
      readonly rules: null;
      readonly approval: null;
    }
  | {
      readonly validationStatus: 'approved';
      readonly validationMessage: null;
      readonly rules: ApprovedProtocolRules;
      readonly approval: {
        readonly approvedBy: string;
        readonly approvedAt: string;
        readonly evidenceVersion: string;
      };
    }
);

export interface ProtocolDefinition {
  readonly code: AnthropometryProtocol;
  readonly version: string;
  readonly name: string;
  readonly skinfoldCount: number;
  readonly active: boolean;
  readonly variants: readonly ProtocolVariantDefinition[];
}

export interface ProtocolVariantResponse {
  equationSex: EquationSex;
  validationStatus: 'pending' | 'approved';
  validationMessage: string | null;
  requiredSkinfolds: SkinfoldKey[] | null;
  requiresAge: boolean | null;
  minAgeYears: number | null;
  maxAgeYears: number | null;
  requiredInputs: BasicInputKey[] | null;
  criteria: string | null;
  methodVersion: string | null;
  densityConversionVersion: string | null;
  usable: boolean;
  references: ProtocolReference[];
}

export interface ProtocolCatalogResponse {
  items: {
    code: AnthropometryProtocol;
    version: string;
    name: string;
    skinfoldCount: number;
    active: boolean;
    variants: ProtocolVariantResponse[];
  }[];
  availableSkinfolds: { key: SkinfoldKey; label: string; unit: 'mm' }[];
  measurementUnits: {
    weightKg: 'kg';
    heightCm: 'cm';
    perimetry: 'cm';
    skinfolds: 'mm';
    ageYears: 'years';
  };
  allowsAdditionalSkinfolds: true;
  requiredForFinalization: string[];
  collection: {
    side: 'right';
    initialReadings: 2;
    thirdReadingOnDifference: true;
    consolidation: 'equal-pair-or-median-of-three';
    storage: 'final-value-only';
  };
}

export interface ProtocolCalculationInput {
  protocol: { code: AnthropometryProtocol; version: string };
  equationSex: EquationSex;
  ageYears?: number;
  weightKg?: number;
  heightCm?: number;
  skinfolds?: Partial<Record<SkinfoldKey, number>>;
}
