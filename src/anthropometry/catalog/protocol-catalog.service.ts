import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SKINFOLD_KEYS, PERIMETRY_KEYS } from '../entities/anthropometry.enums';
import { ANTHROPOMETRY_PROTOCOL_DEFINITIONS } from './protocol-definitions';
import {
  ApprovedProtocolRules,
  ProtocolCalculationInput,
  ProtocolCatalogResponse,
  ProtocolDefinition,
  ProtocolVariantResponse,
} from './protocol-catalog.types';

const labels: Record<(typeof SKINFOLD_KEYS)[number], string> = {
  subscapular: 'Subescapular',
  triceps: 'Tríceps',
  biceps: 'Bíceps',
  chest: 'Peitoral',
  midaxillary: 'Axilar média',
  abdominal: 'Abdominal',
  suprailiac: 'Suprailíaca',
  thigh: 'Coxa',
  calf: 'Panturrilha',
};

@Injectable()
export class ProtocolCatalogService {
  private readonly definitions: readonly ProtocolDefinition[];

  constructor(
    @Inject(ANTHROPOMETRY_PROTOCOL_DEFINITIONS)
    definitions: readonly ProtocolDefinition[],
  ) {
    // Own the registry: callers cannot approve a version by mutating a shared response/provider.
    this.definitions = JSON.parse(JSON.stringify(definitions));
    const keys = this.definitions.map((d) => `${d.code}:${d.version}`);
    if (new Set(keys).size !== keys.length)
      throw new Error('Duplicate anthropometry protocol version');
    for (const definition of this.definitions) {
      if (
        definition.variants.length !== 2 ||
        new Set(definition.variants.map((v) => v.equationSex)).size !== 2 ||
        !definition.variants.every((v) =>
          ['male', 'female'].includes(v.equationSex),
        )
      ) {
        throw new Error(
          'Every protocol version must define both equation sexes',
        );
      }
      for (const variant of definition.variants) {
        if (
          variant.validationStatus === 'approved' &&
          (!variant.references.length ||
            !variant.references.every(
              (r) => r.title?.trim() && r.citation?.trim(),
            ) ||
            !this.hasCompleteApproval(
              variant.rules,
              variant.approval,
              definition.skinfoldCount,
            ))
        ) {
          throw new Error(
            'Approved anthropometry protocol requires complete rules and professional approval',
          );
        }
      }
    }
  }

  private hasCompleteApproval(
    rules: ApprovedProtocolRules,
    approval: {
      approvedBy: string;
      approvedAt: string;
      evidenceVersion: string;
    },
    count: number,
  ): boolean {
    return (
      !!rules &&
      !!approval &&
      !!approval.approvedBy?.trim() &&
      !!approval.evidenceVersion?.trim() &&
      !!approval.approvedAt &&
      Number.isFinite(Date.parse(approval.approvedAt)) &&
      rules.requiredSkinfolds.length === count &&
      new Set(rules.requiredSkinfolds).size === count &&
      rules.requiredSkinfolds.every((k) => SKINFOLD_KEYS.includes(k)) &&
      typeof rules.requiresAge === 'boolean' &&
      Number.isInteger(rules.minAgeYears) &&
      Number.isInteger(rules.maxAgeYears) &&
      rules.minAgeYears >= 0 &&
      rules.maxAgeYears >= rules.minAgeYears &&
      rules.requiredInputs.includes('ageYears') &&
      rules.requiredInputs.every((k) =>
        ['ageYears', 'weightKg', 'heightCm'].includes(k),
      ) &&
      !!rules.criteria?.trim() &&
      !!rules.methodVersion?.trim() &&
      !!rules.densityConversionVersion?.trim()
    );
  }

  list(includeInactive = false): ProtocolCatalogResponse {
    return {
      items: this.definitions
        .filter((d) => includeInactive || d.active)
        .map((d) => ({
          code: d.code,
          version: d.version,
          name: d.name,
          skinfoldCount: d.skinfoldCount,
          active: d.active,
          variants: d.variants.map((v): ProtocolVariantResponse => {
            const rules = v.validationStatus === 'approved' ? v.rules : null;
            return {
              equationSex: v.equationSex,
              validationStatus: v.validationStatus,
              validationMessage: v.validationMessage,
              requiredSkinfolds: rules ? [...rules.requiredSkinfolds] : null,
              requiresAge: rules?.requiresAge ?? null,
              minAgeYears: rules?.minAgeYears ?? null,
              maxAgeYears: rules?.maxAgeYears ?? null,
              requiredInputs: rules ? [...rules.requiredInputs] : null,
              criteria: rules?.criteria ?? null,
              methodVersion: rules?.methodVersion ?? null,
              densityConversionVersion: rules?.densityConversionVersion ?? null,
              usable: !!rules,
              references: v.references.map((r) => ({ ...r })),
            };
          }),
        })),
      availableSkinfolds: SKINFOLD_KEYS.map((key) => ({
        key,
        label: labels[key],
        unit: 'mm',
      })),
      measurementUnits: {
        weightKg: 'kg',
        heightCm: 'cm',
        perimetry: 'cm',
        skinfolds: 'mm',
        ageYears: 'years',
      },
      allowsAdditionalSkinfolds: true,
      requiredForFinalization: [
        ...PERIMETRY_KEYS.map((k) => `perimetry.${k}`),
        ...SKINFOLD_KEYS.map((k) => `skinfolds.${k}`),
      ],
      collection: {
        side: 'right',
        initialReadings: 2,
        thirdReadingOnDifference: true,
        consolidation: 'equal-pair-or-median-of-three',
        storage: 'final-value-only',
      },
    };
  }

  // Shared entry point for BACK-05/06/08: resolve the EXACT version, never newest-by-code.
  // This validates applicability/required inputs; it does not calculate or approve equations.
  resolveForCalculation(
    input: ProtocolCalculationInput,
  ): ApprovedProtocolRules {
    const definition = this.definitions.find(
      (d) =>
        d.code === input.protocol.code && d.version === input.protocol.version,
    );
    if (!definition)
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Protocolo não encontrado.',
      });
    const variant = definition.variants.find(
      (v) => v.equationSex === input.equationSex,
    );
    if (!variant)
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Confira o sexo utilizado na equação.',
        errors: [
          {
            field: 'equationSex',
            code: 'INVALID_VALUE',
            message: 'Sexo da equação inválido.',
          },
        ],
      });
    if (variant.validationStatus !== 'approved')
      throw new UnprocessableEntityException({
        code: 'PROTOCOL_NOT_VALIDATED',
        message: 'O protocolo ainda não está liberado.',
        errors: [
          {
            field: 'protocol',
            code: 'PROTOCOL_NOT_VALIDATED',
            message: variant.validationMessage,
          },
        ],
      });
    const rules = variant.rules;
    const missing: { field: string; code: string; message: string }[] =
      rules.requiredInputs
        .filter((key) => input[key] == null)
        .map((field) => ({
          field,
          code: 'REQUIRED',
          message: 'Campo obrigatório.',
        }));
    for (const key of rules.requiredSkinfolds) {
      if (input.skinfolds?.[key] == null)
        missing.push({
          field: `skinfolds.${key}`,
          code: 'REQUIRED',
          message: 'Dobra obrigatória para este protocolo.',
        });
    }
    if (missing.length)
      throw new UnprocessableEntityException({
        code: 'INCOMPLETE_ASSESSMENT',
        message: 'Preencha os campos obrigatórios.',
        errors: missing,
      });
    const invalid = Object.entries(input.skinfolds ?? {})
      .filter(
        ([key, value]) =>
          !SKINFOLD_KEYS.includes(key as (typeof SKINFOLD_KEYS)[number]) ||
          !Number.isFinite(value) ||
          value <= 0,
      )
      .map(([key]) => ({
        field: `skinfolds.${key}`,
        code: 'INVALID_VALUE',
        message: 'Informe uma dobra válida em milímetros.',
      }));
    for (const key of rules.requiredInputs) {
      const value = input[key];
      if (
        !Number.isFinite(value) ||
        (key === 'ageYears'
          ? !Number.isInteger(value) || value < 0
          : value <= 0)
      )
        invalid.push({
          field: key,
          code: 'INVALID_VALUE',
          message: 'Informe um valor válido.',
        });
    }
    if (invalid.length)
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Confira os campos informados.',
        errors: invalid,
      });
    if (
      input.ageYears < rules.minAgeYears ||
      input.ageYears > rules.maxAgeYears
    )
      throw new UnprocessableEntityException({
        code: 'PROTOCOL_NOT_APPLICABLE',
        message: 'O protocolo não se aplica aos dados informados.',
        errors: [
          {
            field: 'ageYears',
            code: 'OUTSIDE_PROTOCOL_RANGE',
            message: 'Idade fora da faixa aprovada para o protocolo.',
          },
        ],
      });
    return {
      ...rules,
      requiredSkinfolds: [...rules.requiredSkinfolds],
      requiredInputs: [...rules.requiredInputs],
    };
  }

  resolveCalculationContext(input: ProtocolCalculationInput) {
    const rules = this.resolveForCalculation(input);
    const definition = this.definitions.find(
      (d) =>
        d.code === input.protocol.code && d.version === input.protocol.version,
    );
    const variant = definition.variants.find(
      (v) => v.equationSex === input.equationSex,
    );
    if (variant.validationStatus !== 'approved')
      throw new Error('Expected approved protocol after resolution');
    return {
      rules,
      criteriaVersion: variant.approval.evidenceVersion,
      references: variant.references.map((reference) => ({ ...reference })),
    };
  }
}
