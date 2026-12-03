import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import {
  protocolSelection,
  enforceProtocolSelection,
} from '../catalog/protocol-selection';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CustomerEntity } from '../../entities/customer.entity';
import { UserEntity } from '../../entities/user.entity';
import { CalculationEngineService } from '../calculation/calculation-engine.service';
import { CalculationOutput } from '../calculation/calculation.types';
import {
  AssessmentDetailResponse,
  calculationFields,
  draftDetail,
  versionData,
} from '../drafts/draft-response';
import {
  idempotencyHash,
  validateIdempotencyKey,
  withAssessmentIdempotency,
} from '../drafts/assessment-idempotency';
import { AnthropometricAssessmentEntity } from '../entities/anthropometric-assessment.entity';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricMeasurementEntity } from '../entities/anthropometric-measurement.entity';
import { AnthropometricResultEntity } from '../entities/anthropometric-result.entity';
import {
  AssessmentStatus,
  CalculationStatus,
  ResultKey,
} from '../entities/anthropometry.enums';
import {
  AssessmentRevisionActionDto,
  ReopenAssessmentDto,
} from './finalization.dto';

@Injectable()
export class AssessmentFinalizationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly engine: CalculationEngineService,
    private readonly catalog: ProtocolCatalogService,
  ) {}

  private actor(actorId: number) {
    if (!Number.isSafeInteger(actorId) || actorId <= 0 || actorId > 2147483647)
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
  }
  private notFound(): never {
    throw new NotFoundException({
      code: 'NOT_FOUND',
      message: 'Avaliação não encontrada.',
    });
  }
  private async authorize(manager: EntityManager, id: number, actorId: number) {
    const root = await manager
      .getRepository(AnthropometricAssessmentEntity)
      .findOne({ where: { id }, select: ['id', 'customerId'] });
    if (!root) this.notFound();
    const customer = await manager
      .getRepository(CustomerEntity)
      .createQueryBuilder('customer')
      .select(['customer.id'])
      .where('customer.id = :customerId AND customer.userId = :actorId', {
        customerId: root.customerId,
        actorId,
      })
      .setLock('pessimistic_write')
      .getOne();
    if (!customer) this.notFound();
    return root;
  }
  private async evaluator(manager: EntityManager, actorId: number) {
    const user = await manager
      .getRepository(UserEntity)
      .findOne({ where: { id: actorId }, select: ['id', 'name'] });
    if (!user)
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    if (!user.name?.trim() || user.name.length > 255)
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Confira o nome do avaliador no cadastro.',
      });
    return user;
  }
  private async lockedVersion(
    manager: EntityManager,
    id: number,
    version: number,
    expectedRevision: number,
  ) {
    const current = await manager
      .getRepository(AnthropometricAssessmentVersionEntity)
      .findOne({
        where: { assessmentId: id, version },
        lock: { mode: 'pessimistic_write' },
      });
    if (!current) this.notFound();
    if (current.revision !== expectedRevision)
      throw new ConflictException({
        code: 'REVISION_CONFLICT',
        message: 'A avaliação foi alterada. Atualize a página.',
      });
    return current;
  }
  private validateCalculation(output: CalculationOutput) {
    if (output.missingFields.length)
      throw new UnprocessableEntityException({
        code: 'INCOMPLETE_ASSESSMENT',
        message: 'Preencha os campos obrigatórios.',
        errors: output.missingFields.map((field) => ({
          field,
          code: 'REQUIRED',
          message: 'Campo obrigatório para finalizar.',
        })),
      });
    if (
      !output.canFinalize ||
      !output.scientificSnapshot ||
      Object.values(output.results).some(
        (result) => result.status !== CalculationStatus.READY,
      )
    ) {
      const pending = output.issues.some(
        (i) => i.code === 'PROTOCOL_NOT_VALIDATED',
      );
      const inapplicable = output.issues.some(
        (i) =>
          i.code === 'OUTSIDE_PROTOCOL_RANGE' ||
          i.code === 'PROTOCOL_NOT_APPLICABLE',
      );
      throw new UnprocessableEntityException({
        code: pending
          ? 'PROTOCOL_NOT_VALIDATED'
          : inapplicable
            ? 'PROTOCOL_NOT_APPLICABLE'
            : 'CALCULATION_INVALID',
        message: pending
          ? 'O protocolo ainda não está liberado.'
          : inapplicable
            ? 'O protocolo não se aplica aos dados informados.'
            : 'Revise as medidas da avaliação.',
        errors: output.issues,
      });
    }
  }
  private resultValue(key: ResultKey, value: number): string {
    const text =
      Number.isFinite(value) && Math.abs(value) < 1e15
        ? value.toFixed(15)
        : null;
    const positive = ![
      'bodyFatPercentage',
      'fatMassKg',
      'fatFreeMassKg',
    ].includes(key);
    if (
      text === null ||
      (value !== 0 && Number(text) === 0) ||
      (positive && Number(text) <= 0)
    )
      throw new UnprocessableEntityException({
        code: 'CALCULATION_INVALID',
        message: 'O resultado excede a precisão de armazenamento.',
        errors: [
          {
            field: `results.${key}`,
            code: 'STORAGE_PRECISION',
            message: 'Revise as medidas antes de finalizar.',
          },
        ],
      });
    return text;
  }

  async finalize(
    id: number,
    version: number,
    input: AssessmentRevisionActionDto,
    actorId: number,
    key: string,
  ): Promise<AssessmentDetailResponse> {
    this.actor(actorId);
    validateIdempotencyKey(key);
    const scope = `POST /api/v2/anthropometry/assessments/${id}/versions/${version}/finalize`;
    return this.dataSource.transaction(async (manager) => {
      await this.authorize(manager, id, actorId);
      await this.evaluator(manager, actorId);
      return withAssessmentIdempotency(
        manager,
        actorId,
        scope,
        key,
        idempotencyHash(input),
        async () => {
          const current = await this.lockedVersion(
            manager,
            id,
            version,
            input.expectedRevision,
          );
          if (current.status !== AssessmentStatus.DRAFT)
            throw new ConflictException({
              code: 'INVALID_STATE',
              message: 'Somente rascunhos podem ser finalizados.',
            });
          const measures = await manager
            .getRepository(AnthropometricMeasurementEntity)
            .findBy({ assessmentVersionId: current.id });
          const data = calculationFields(versionData(current, measures));
          enforceProtocolSelection(
            await protocolSelection(
              manager,
              this.catalog,
              current.customerId,
              data,
            ),
            data,
          );
          const output = this.engine.calculate(data);
          this.validateCalculation(output);
          const evaluator = await this.evaluator(manager, actorId);
          const results = manager.getRepository(AnthropometricResultEntity);
          // Results are written while draft, then frozen atomically by the version transition.
          await results.delete({ assessmentVersionId: current.id });
          await results.insert(
            (
              Object.entries(output.results) as [
                ResultKey,
                CalculationOutput['results'][ResultKey],
              ][]
            ).map(([resultKey, result]) => ({
              assessmentVersionId: current.id,
              key: resultKey,
              value: this.resultValue(resultKey, result.value),
              unit: result.unit,
              status: result.status,
              reason: result.reason,
              methodVersion: result.methodVersion,
              classification: result.classification,
            })),
          );
          const versions = manager.getRepository(
            AnthropometricAssessmentVersionEntity,
          );
          const update = await versions
            .createQueryBuilder()
            .update()
            .set({
              status: AssessmentStatus.FINALIZED,
              ageYears: output.ageYears,
              scientificSnapshot:
                output.scientificSnapshot as unknown as Record<string, unknown>,
              evaluatorId: actorId,
              evaluatorName: evaluator.name,
              finalizedAt: () => 'CURRENT_TIMESTAMP',
              revision: () => 'revision + 1',
              updatedAt: () => 'CURRENT_TIMESTAMP',
            })
            .where('id = :id AND revision = :revision AND status = :status', {
              id: current.id,
              revision: input.expectedRevision,
              status: AssessmentStatus.DRAFT,
            })
            .execute();
          if (update.affected !== 1)
            throw new ConflictException({
              code: 'REVISION_CONFLICT',
              message: 'A avaliação foi alterada. Atualize a página.',
            });
          return draftDetail(
            manager,
            await versions.findOneByOrFail({ id: current.id }),
          );
        },
      );
    });
  }

  async reopen(
    id: number,
    version: number,
    input: ReopenAssessmentDto,
    actorId: number,
    key: string,
  ): Promise<AssessmentDetailResponse> {
    this.actor(actorId);
    validateIdempotencyKey(key);
    const scope = `POST /api/v2/anthropometry/assessments/${id}/versions/${version}/reopen`;
    return this.dataSource.transaction(async (manager) => {
      const root = await this.authorize(manager, id, actorId);
      await this.evaluator(manager, actorId);
      return withAssessmentIdempotency(
        manager,
        actorId,
        scope,
        key,
        idempotencyHash(input),
        async () => {
          await manager
            .getRepository(AnthropometricAssessmentEntity)
            .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
          const current = await this.lockedVersion(
            manager,
            id,
            version,
            input.expectedRevision,
          );
          if (current.status === AssessmentStatus.DRAFT)
            throw new ConflictException({
              code: 'INVALID_STATE',
              message: 'Somente avaliações consolidadas podem ser reabertas.',
            });
          const versions = manager.getRepository(
            AnthropometricAssessmentVersionEntity,
          );
          if (
            await versions.existsBy({
              assessmentId: id,
              status: AssessmentStatus.DRAFT,
            })
          )
            throw new ConflictException({
              code: 'DRAFT_ALREADY_EXISTS',
              message: 'Já existe uma edição em andamento.',
            });
          const max = await versions
            .createQueryBuilder('version')
            .select('MAX(version.version)', 'max')
            .where('version.assessmentId = :id', { id })
            .getRawOne<{ max: number }>();
          const evaluator = await this.evaluator(manager, actorId);
          const saved = await versions.save({
            assessmentId: id,
            customerId: root.customerId,
            version: Number(max.max) + 1,
            revision: 1,
            status: AssessmentStatus.DRAFT,
            customerName: current.customerName,
            evaluatorId: actorId,
            evaluatorName: evaluator.name,
            assessmentDate: current.assessmentDate,
            birthDate: current.birthDate,
            ageYears: current.ageYears,
            equationSex: current.equationSex,
            weightKg: current.weightKg,
            heightCm: current.heightCm,
            protocolCode: current.protocolCode,
            protocolVersion: current.protocolVersion,
            notes: current.notes,
            interpretation: current.interpretation,
            conclusion: current.conclusion,
            sourceVersionId: current.id,
            reopenReason: input.reason,
            scientificSnapshot: null,
            isVisibleToStudent: false,
            finalizedAt: null,
            publishedAt: null,
          });
          const measurements = manager.getRepository(
            AnthropometricMeasurementEntity,
          );
          const source = await measurements.findBy({
            assessmentVersionId: current.id,
          });
          if (source.length)
            await measurements.insert(
              source.map((m) => ({
                assessmentVersionId: saved.id,
                key: m.key,
                value: m.value,
                unit: m.unit,
              })),
            );
          return draftDetail(
            manager,
            await versions.findOneByOrFail({ id: saved.id }),
          );
        },
      );
    });
  }
}
