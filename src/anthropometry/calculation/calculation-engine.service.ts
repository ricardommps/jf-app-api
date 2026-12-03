import { classifyResult } from './classification';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import {
  CalculationStatus,
  ResultKey,
  RESULT_UNITS,
  PERIMETRY_KEYS,
  SKINFOLD_KEYS,
} from '../entities/anthropometry.enums';
import {
  ANTHROPOMETRY_CALCULATION_METHODS,
  ANTHROPOMETRY_CLOCK,
  CALCULATION_ENGINE_VERSION,
} from './calculation-methods';
import {
  ageOnDate,
  CalculationInputError,
  normalizeCalculationInput,
  saoPauloDate,
} from './calculation-input';
import {
  calculateBmi,
  calculateMasses,
  calculateRatio,
  CalculationDomainError,
  selectSkinfolds,
  validateDensity,
  validateFatPercentage,
} from './calculation-math';
import {
  CalculationInput,
  CalculationIssue,
  CalculationMethods,
  CalculationOutput,
  CalculationResult,
  CalculationResults,
} from './calculation.types';

const protocolResults: ResultKey[] = [
  'skinfoldSumMm',
  'bodyDensity',
  'bodyFatPercentage',
  'fatMassKg',
  'fatFreeMassKg',
];
const independentVersions = {
  bmi: 'bmi-kg-cm-v1',
  waistHipRatio: 'waist-hip-cm-v1',
  waistHeightRatio: 'waist-height-cm-v1',
};

@Injectable()
export class CalculationEngineService {
  private readonly densityMethods: Map<
    string,
    CalculationMethods['density'][number]['calculate']
  >;
  private readonly conversions: Map<
    string,
    CalculationMethods['conversion'][number]['calculate']
  >;

  constructor(
    private readonly catalog: ProtocolCatalogService,
    @Inject(ANTHROPOMETRY_CALCULATION_METHODS) methods: CalculationMethods,
    @Inject(ANTHROPOMETRY_CLOCK) private readonly clock: () => Date,
  ) {
    this.densityMethods = new Map(
      methods.density.map((m) => [m.version, m.calculate]),
    );
    this.conversions = new Map(
      methods.conversion.map((m) => [m.version, m.calculate]),
    );
    if (
      this.densityMethods.size !== methods.density.length ||
      this.conversions.size !== methods.conversion.length
    )
      throw new Error('Duplicate anthropometry calculation method version');
  }

  calculate(input: CalculationInput): CalculationOutput {
    let data: ReturnType<typeof normalizeCalculationInput>;
    try {
      data = normalizeCalculationInput(input, saoPauloDate(this.clock()));
    } catch (error) {
      if (error instanceof CalculationInputError)
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: error.message,
          errors: error.issues,
        });
      throw error;
    }
    const missing = new Set<string>();
    const issues: CalculationIssue[] = [];
    const results = {} as CalculationResults;
    const output: CalculationOutput = {
      ageYears:
        data.birthDate && data.assessmentDate
          ? ageOnDate(data.birthDate, data.assessmentDate)
          : null,
      canFinalize: false,
      results,
      issues,
      missingFields: [],
      scientificSnapshot: null,
    };
    for (const key of Object.keys(RESULT_UNITS) as ResultKey[])
      results[key] = this.unavailable(
        key,
        CalculationStatus.MISSING_INPUT,
        'Preencha as medidas necessárias para este cálculo.',
      );
    for (const key of [
      'assessmentDate',
      'birthDate',
      'equationSex',
      'weightKg',
      'heightCm',
      'protocol',
    ] as const)
      if (data[key] == null) missing.add(key);
    for (const key of PERIMETRY_KEYS)
      if (data.perimetry[key] == null) missing.add(`perimetry.${key}`);
    for (const key of SKINFOLD_KEYS)
      if (data.skinfolds[key] == null) missing.add(`skinfolds.${key}`);
    const finish = () => {
      for (const key of [
        'bmi',
        'waistHipRatio',
        'waistHeightRatio',
      ] as ResultKey[]) {
        if (results[key].status === CalculationStatus.READY)
          results[key].classification = classifyResult(
            key,
            results[key].value,
            data.equationSex,
            output.ageYears,
          );
      }
      output.missingFields = [...missing];
      output.canFinalize =
        missing.size === 0 &&
        !!output.scientificSnapshot &&
        Object.values(results).every(
          (r) => r.status === CalculationStatus.READY,
        );
      return output;
    };
    const unavailable = (
      keys: ResultKey[],
      status: CalculationStatus,
      reason: string,
    ) => {
      for (const key of keys)
        results[key] = this.unavailable(key, status, reason);
    };
    const invalid = (keys: ResultKey[], error: CalculationDomainError) => {
      unavailable(keys, CalculationStatus.INVALID, error.message);
      issues.push({
        field: `results.${keys[0]}`,
        code: 'CALCULATION_INVALID',
        message: error.message,
      });
    };
    const computeIndex = (
      key: keyof typeof independentVersions,
      inputs: (number | null | undefined)[],
      calculation: () => number,
    ) => {
      if (inputs.some((v) => v == null)) return;
      try {
        results[key] = this.ready(key, calculation(), independentVersions[key]);
      } catch (error) {
        if (error instanceof CalculationDomainError) invalid([key], error);
        else throw error;
      }
    };
    computeIndex('bmi', [data.weightKg, data.heightCm], () =>
      calculateBmi(data.weightKg, data.heightCm),
    );
    computeIndex(
      'waistHipRatio',
      [data.perimetry.waist, data.perimetry.hip],
      () => calculateRatio(data.perimetry.waist, data.perimetry.hip),
    );
    computeIndex(
      'waistHeightRatio',
      [data.perimetry.waist, data.heightCm],
      () => calculateRatio(data.perimetry.waist, data.heightCm),
    );
    if (!data.protocol) {
      unavailable(
        protocolResults,
        CalculationStatus.MISSING_INPUT,
        'Selecione um protocolo validado.',
      );
      return finish();
    }
    let context: ReturnType<
      ProtocolCatalogService['resolveCalculationContext']
    >;
    try {
      context = this.catalog.resolveCalculationContext({
        protocol: data.protocol,
        equationSex: data.equationSex,
        ageYears: output.ageYears ?? undefined,
        weightKg: data.weightKg,
        heightCm: data.heightCm,
        skinfolds: data.skinfolds,
      });
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      const body = error.getResponse() as {
        code: string;
        message: string;
        errors?: CalculationIssue[];
      };
      if (body.code === 'PROTOCOL_NOT_VALIDATED') {
        unavailable(
          protocolResults,
          CalculationStatus.PENDING_VALIDATION,
          body.message,
        );
        issues.push(
          ...(body.errors ?? [
            { field: 'protocol', code: body.code, message: body.message },
          ]),
        );
      } else if (body.code === 'PROTOCOL_NOT_APPLICABLE') {
        unavailable(
          protocolResults,
          CalculationStatus.NOT_APPLICABLE,
          body.message,
        );
        issues.push(
          ...(body.errors ?? [
            { field: 'protocol', code: body.code, message: body.message },
          ]),
        );
      } else if (
        body.code === 'INCOMPLETE_ASSESSMENT' ||
        (body.code === 'VALIDATION_ERROR' && !data.equationSex)
      ) {
        unavailable(
          protocolResults,
          CalculationStatus.MISSING_INPUT,
          'Preencha os dados necessários ao protocolo.',
        );
        for (const fieldError of body.errors ?? []) {
          if (fieldError.field === 'ageYears') {
            if (!data.birthDate) missing.add('birthDate');
            if (!data.assessmentDate) missing.add('assessmentDate');
          } else missing.add(fieldError.field);
        }
      } else throw error;
      return finish();
    }
    const { rules } = context;
    let selected: ReturnType<typeof selectSkinfolds>;
    try {
      selected = selectSkinfolds(data.skinfolds, rules.requiredSkinfolds);
      results.skinfoldSumMm = this.ready(
        'skinfoldSumMm',
        selected.sum,
        rules.methodVersion,
      );
    } catch (error) {
      if (!(error instanceof CalculationDomainError)) throw error;
      invalid(protocolResults, error);
      return finish();
    }
    const densityMethod = this.densityMethods.get(rules.methodVersion);
    const conversion = this.conversions.get(rules.densityConversionVersion);
    if (!densityMethod || !conversion) {
      const absent = !densityMethod
        ? ([
            'bodyDensity',
            'bodyFatPercentage',
            'fatMassKg',
            'fatFreeMassKg',
          ] as ResultKey[])
        : (['bodyFatPercentage', 'fatMassKg', 'fatFreeMassKg'] as ResultKey[]);
      unavailable(
        absent,
        CalculationStatus.PENDING_VALIDATION,
        'A implementação do método ainda não está liberada.',
      );
      issues.push({
        field: 'protocol',
        code: 'CALCULATION_METHOD_UNAVAILABLE',
        message:
          'A implementação da versão aprovada ainda não está disponível.',
      });
    }
    if (!densityMethod) return finish();
    if (conversion)
      output.scientificSnapshot = {
        protocol: { ...data.protocol },
        equationSex: data.equationSex,
        methodVersion: rules.methodVersion,
        densityConversionVersion: rules.densityConversionVersion,
        calculationEngineVersion: CALCULATION_ENGINE_VERSION,
        criteriaVersion: context.criteriaVersion,
        appliedRules: {
          ...rules,
          requiredSkinfolds: [...rules.requiredSkinfolds],
          requiredInputs: [...rules.requiredInputs],
        },
        references: context.references.map((r) => ({ ...r })),
      };
    let density: number;
    try {
      density = validateDensity(
        densityMethod({
          ageYears: output.ageYears,
          equationSex: data.equationSex,
          weightKg: data.weightKg,
          heightCm: data.heightCm,
          skinfolds: selected.selected,
          skinfoldSumMm: selected.sum,
        }),
      );
      results.bodyDensity = this.ready(
        'bodyDensity',
        density,
        rules.methodVersion,
      );
    } catch (error) {
      if (!(error instanceof CalculationDomainError)) throw error;
      invalid(
        ['bodyDensity', 'bodyFatPercentage', 'fatMassKg', 'fatFreeMassKg'],
        error,
      );
      return finish();
    }
    if (!conversion) return finish();
    let percentage: number;
    try {
      percentage = validateFatPercentage(conversion(density));
      results.bodyFatPercentage = this.ready(
        'bodyFatPercentage',
        percentage,
        rules.densityConversionVersion,
      );
    } catch (error) {
      if (!(error instanceof CalculationDomainError)) throw error;
      invalid(['bodyFatPercentage', 'fatMassKg', 'fatFreeMassKg'], error);
      return finish();
    }
    if (data.weightKg == null) {
      unavailable(
        ['fatMassKg', 'fatFreeMassKg'],
        CalculationStatus.MISSING_INPUT,
        'Informe o peso para calcular as massas.',
      );
      return finish();
    }
    try {
      const masses = calculateMasses(data.weightKg, percentage);
      results.fatMassKg = this.ready(
        'fatMassKg',
        masses.fatMassKg,
        'fat-mass-fraction-v1',
      );
      results.fatFreeMassKg = this.ready(
        'fatFreeMassKg',
        masses.fatFreeMassKg,
        'fat-free-mass-balance-v1',
      );
    } catch (error) {
      if (!(error instanceof CalculationDomainError)) throw error;
      invalid(['fatMassKg', 'fatFreeMassKg'], error);
    }
    return finish();
  }

  private unavailable(
    key: ResultKey,
    status: CalculationStatus,
    reason: string,
  ): CalculationResult {
    return {
      value: null,
      unit: RESULT_UNITS[key],
      status,
      reason,
      methodVersion: null,
      classification: null,
    };
  }
  private ready(
    key: ResultKey,
    value: number,
    methodVersion: string,
  ): CalculationResult {
    return {
      value,
      unit: RESULT_UNITS[key],
      status: CalculationStatus.READY,
      reason: null,
      methodVersion,
      classification: null,
    };
  }
}
