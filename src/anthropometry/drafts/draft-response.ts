import { EntityManager } from 'typeorm';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricDocumentEntity } from '../entities/anthropometric-document.entity';
import { AnthropometricMeasurementEntity } from '../entities/anthropometric-measurement.entity';
import { AnthropometricResultEntity } from '../entities/anthropometric-result.entity';
import {
  AssessmentStatus,
  PERIMETRY_KEYS,
  SKINFOLD_KEYS,
  ResultKey,
} from '../entities/anthropometry.enums';
import { CalculationInput } from '../calculation/calculation.types';
import { roundCalculationValue } from '../calculation/calculation-presentation';

export function versionData(
  version: AnthropometricAssessmentVersionEntity,
  measures: AnthropometricMeasurementEntity[],
) {
  const data = {
    assessmentDate: version.assessmentDate,
    birthDate: version.birthDate,
    equationSex: version.equationSex,
    weightKg: version.weightKg === null ? null : Number(version.weightKg),
    heightCm: version.heightCm === null ? null : Number(version.heightCm),
    protocol: version.protocolCode
      ? { code: version.protocolCode, version: version.protocolVersion }
      : null,
    perimetry: Object.fromEntries(PERIMETRY_KEYS.map((key) => [key, null])),
    skinfolds: Object.fromEntries(SKINFOLD_KEYS.map((key) => [key, null])),
    notes: version.notes,
    interpretation: version.interpretation,
    conclusion: version.conclusion,
  };
  for (const measure of measures) {
    const [group, key] = measure.key.split('.');
    data[group][key] = Number(measure.value);
  }
  return data;
}

export function calculationFields(data: CalculationInput): CalculationInput {
  return {
    assessmentDate: data.assessmentDate,
    birthDate: data.birthDate,
    equationSex: data.equationSex,
    weightKg: data.weightKg,
    heightCm: data.heightCm,
    protocol: data.protocol,
    ...(data.perimetry !== undefined ? { perimetry: data.perimetry } : {}),
    ...(data.skinfolds !== undefined ? { skinfolds: data.skinfolds } : {}),
  };
}

export async function draftDetail(
  manager: EntityManager,
  version: AnthropometricAssessmentVersionEntity,
) {
  const measures = await manager
    .getRepository(AnthropometricMeasurementEntity)
    .findBy({ assessmentVersionId: version.id });
  const storedResults =
    version.status === AssessmentStatus.DRAFT
      ? []
      : await manager
          .getRepository(AnthropometricResultEntity)
          .findBy({ assessmentVersionId: version.id });
  const document = await manager
    .getRepository(AnthropometricDocumentEntity)
    .findOneBy({ assessmentVersionId: version.id });
  return {
    assessment: {
      id: version.assessmentId,
      version: version.version,
      revision: version.revision,
      status: version.status,
      isVisibleToStudent: version.isVisibleToStudent,
      customer: { id: version.customerId, name: version.customerName },
      evaluator: { id: version.evaluatorId, name: version.evaluatorName },
      data: versionData(version, measures),
      ageYears: version.ageYears,
      results:
        version.status === AssessmentStatus.DRAFT
          ? null
          : storedResultsSummary(storedResults),
      scientificSnapshot:
        version.status === AssessmentStatus.DRAFT
          ? null
          : version.scientificSnapshot,
      reopenReason: version.reopenReason,
      createdAt: version.createdAt.toISOString(),
      updatedAt: version.updatedAt.toISOString(),
      finalizedAt: version.finalizedAt?.toISOString() ?? null,
      publishedAt: version.publishedAt?.toISOString() ?? null,
      pdf: document
        ? {
            status: document.status,
            documentId: document.id,
            templateVersion: document.templateVersion,
            generatedAt: document.generatedAt?.toISOString() ?? null,
            errorCode: document.errorCode,
          }
        : {
            status: 'not-requested',
            documentId: null,
            templateVersion: null,
            generatedAt: null,
            errorCode: null,
          },
    },
  };
}
export type AssessmentDetailResponse = Awaited<ReturnType<typeof draftDetail>>;

// Shared projection for administrative details and paginated history; never recalculates.
export function storedResultsSummary(results: AnthropometricResultEntity[]) {
  return Object.fromEntries(
    results.map((result) => [
      result.key,
      {
        value: roundCalculationValue(
          result.key as ResultKey,
          result.value === null ? null : Number(result.value),
        ),
        unit: result.unit,
        status: result.status,
        reason: result.reason,
        methodVersion: result.methodVersion,
        classification: result.classification,
      },
    ]),
  );
}
