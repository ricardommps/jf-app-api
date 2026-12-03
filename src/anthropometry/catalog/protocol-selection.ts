import { UnprocessableEntityException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { CalculationInput } from '../calculation/calculation.types';
import { ageOnDate } from '../calculation/calculation-input';
import { ProtocolCatalogService } from './protocol-catalog.service';

// The last consolidation is the durable selection, including an unpublished assessment.
// Callers that write already hold the customer lock; finalization rechecks the selection.
export async function protocolSelection(
  manager: EntityManager,
  catalog: ProtocolCatalogService,
  customerId: number,
  input: CalculationInput,
) {
  const previous = await manager
    .getRepository(AnthropometricAssessmentVersionEntity)
    .createQueryBuilder('v')
    .where('v.customerId = :customerId', { customerId })
    .andWhere('v.status IN (:...statuses)', {
      statuses: ['finalized', 'published'],
    })
    .orderBy('v.finalizedAt', 'DESC')
    .addOrderBy('v.id', 'DESC')
    .getOne();
  if (!previous?.protocolCode)
    return {
      preferredProtocol: null,
      selectionRequired: true,
      reason: 'first-assessment',
    };
  const preferredProtocol = {
    code: previous.protocolCode,
    version: previous.protocolVersion,
  };
  const definition = catalog
    .list(true)
    .items.find(
      (p) =>
        p.code === preferredProtocol.code &&
        p.version === preferredProtocol.version,
    );
  const variant = definition?.variants.find(
    (v) => v.equationSex === input.equationSex,
  );
  const age =
    input.birthDate && input.assessmentDate
      ? ageOnDate(input.birthDate, input.assessmentDate)
      : null;
  if (age == null || !input.equationSex)
    return {
      preferredProtocol,
      selectionRequired: false,
      reason: 'missing-demographics',
    };
  const applicable =
    variant?.usable &&
    age >= variant.minAgeYears &&
    age <= variant.maxAgeYears &&
    previous.equationSex === input.equationSex;
  return applicable
    ? {
        preferredProtocol,
        selectionRequired: false,
        reason: 'continue-selected-protocol',
      }
    : {
        preferredProtocol,
        selectionRequired: true,
        reason: 'previous-protocol-not-applicable',
      };
}

export function enforceProtocolSelection(
  selection: Awaited<ReturnType<typeof protocolSelection>>,
  input: CalculationInput,
): void {
  if (
    !selection.selectionRequired &&
    input.protocol &&
    selection.preferredProtocol &&
    (input.protocol.code !== selection.preferredProtocol.code ||
      input.protocol.version !== selection.preferredProtocol.version)
  ) {
    throw new UnprocessableEntityException({
      code: 'PROTOCOL_SELECTION_LOCKED',
      message: 'Continue com o protocolo escolhido para este aluno.',
      errors: [
        {
          field: 'protocol',
          code: 'PROTOCOL_SELECTION_LOCKED',
          message:
            'Uma nova escolha é permitida quando o protocolo anterior deixar de ser aplicável.',
        },
      ],
    });
  }
}
