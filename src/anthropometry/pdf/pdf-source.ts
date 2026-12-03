import { UnprocessableEntityException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricMeasurementEntity } from '../entities/anthropometric-measurement.entity';
import { AnthropometricResultEntity } from '../entities/anthropometric-result.entity';
import {
  AssessmentStatus,
  CalculationStatus,
  RESULT_UNITS,
  SKINFOLD_KEYS,
  PERIMETRY_KEYS,
} from '../entities/anthropometry.enums';
import { CalculationScientificSnapshot } from '../calculation/calculation.types';

export interface PdfSource {
  assessmentId: number;
  version: number;
  customerName: string;
  evaluatorName: string;
  assessmentDate: string;
  birthDate: string | null;
  ageYears: number;
  equationSex: string;
  weightKg: string;
  heightCm: string;
  finalizedAt: string;
  protocolCode: string;
  protocolVersion: string;
  notes: string | null;
  interpretation: string | null;
  conclusion: string | null;
  scientificSnapshot: CalculationScientificSnapshot;
  measurements: { key: string; value: string; unit: string }[];
  results: {
    key: string;
    value: string;
    unit: string;
    methodVersion: string;
    classification: Record<string, unknown> | null;
  }[];
}
export async function readPdfSource(
  manager: EntityManager,
  v: AnthropometricAssessmentVersionEntity,
): Promise<PdfSource> {
  const measurements = await manager
    .getRepository(AnthropometricMeasurementEntity)
    .find({ where: { assessmentVersionId: v.id }, order: { key: 'ASC' } });
  const results = await manager
    .getRepository(AnthropometricResultEntity)
    .find({ where: { assessmentVersionId: v.id }, order: { key: 'ASC' } });
  const s = v.scientificSnapshot as unknown as CalculationScientificSnapshot;
  const positive = (x: unknown) =>
    x !== null &&
    x !== undefined &&
    Number.isFinite(Number(x)) &&
    Number(x) > 0;
  const hasMeasure = (key: string) =>
    measurements.some((m) => m.key === key && positive(m.value));
  const required = s?.appliedRules?.requiredSkinfolds;
  if (
    v.status === AssessmentStatus.DRAFT ||
    !v.finalizedAt ||
    !v.customerName?.trim() ||
    !v.evaluatorName?.trim() ||
    !v.assessmentDate ||
    !v.equationSex ||
    !positive(v.weightKg) ||
    !positive(v.heightCm) ||
    !Number.isInteger(v.ageYears) ||
    v.ageYears < 0 ||
    s?.protocol?.code !== v.protocolCode ||
    s?.protocol?.version !== v.protocolVersion ||
    s?.equationSex !== v.equationSex ||
    !s?.methodVersion ||
    !s?.densityConversionVersion ||
    !s?.calculationEngineVersion ||
    !s?.criteriaVersion ||
    !s?.appliedRules?.criteria ||
    s?.appliedRules?.methodVersion !== s?.methodVersion ||
    s?.appliedRules?.densityConversionVersion !== s?.densityConversionVersion ||
    typeof s?.appliedRules?.requiresAge !== 'boolean' ||
    (s?.appliedRules?.requiresAge && !v.birthDate) ||
    !Array.isArray(s?.references) ||
    !s.references.length ||
    s.references.some((r) => !r?.title || !r?.citation) ||
    !Array.isArray(required) ||
    !required.length ||
    required.some(
      (k) => !SKINFOLD_KEYS.includes(k) || !hasMeasure(`skinfolds.${k}`),
    ) ||
    (v.protocolVersion === 'foltz-2026-12-02-v1' &&
      (PERIMETRY_KEYS.some((k) => !hasMeasure(`perimetry.${k}`)) ||
        SKINFOLD_KEYS.some((k) => !hasMeasure(`skinfolds.${k}`)))) ||
    !hasMeasure('perimetry.waist') ||
    !hasMeasure('perimetry.hip') ||
    measurements.some(
      (m) =>
        !positive(m.value) ||
        m.unit !== (m.key.startsWith('skinfolds.') ? 'mm' : 'cm'),
    ) ||
    results.length !== Object.keys(RESULT_UNITS).length ||
    Object.entries(RESULT_UNITS).some(([key, unit]) => {
      const r = results.find((r) => r.key === key);
      return (
        !r ||
        r.status !== CalculationStatus.READY ||
        r.unit !== unit ||
        r.value === null ||
        !Number.isFinite(Number(r.value)) ||
        Number(r.value) < 0
      );
    })
  ) {
    throw new UnprocessableEntityException({
      code: 'INCOMPLETE_ASSESSMENT',
      message: 'A versão consolidada está incompleta para gerar o PDF.',
    });
  }
  return {
    assessmentId: v.assessmentId,
    version: v.version,
    customerName: v.customerName,
    evaluatorName: v.evaluatorName,
    assessmentDate: v.assessmentDate,
    birthDate: v.birthDate,
    ageYears: v.ageYears,
    equationSex: v.equationSex,
    weightKg: v.weightKg,
    heightCm: v.heightCm,
    finalizedAt: v.finalizedAt.toISOString(),
    protocolCode: v.protocolCode,
    protocolVersion: v.protocolVersion,
    notes: v.notes,
    interpretation: v.interpretation,
    conclusion: v.conclusion,
    scientificSnapshot: s,
    measurements: measurements.map(({ key, value, unit }) => ({
      key,
      value,
      unit,
    })),
    results: results.map(
      ({ key, value, unit, methodVersion, classification }) => ({
        key,
        value,
        unit,
        methodVersion,
        classification,
      }),
    ),
  };
}
