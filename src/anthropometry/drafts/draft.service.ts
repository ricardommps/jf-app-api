import {
  protocolSelection,
  enforceProtocolSelection,
} from '../catalog/protocol-selection';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  idempotencyHash,
  withAssessmentIdempotency,
} from './assessment-idempotency';
import { DataSource, EntityManager } from 'typeorm';
import { CustomerEntity } from '../../entities/customer.entity';
import { UserEntity } from '../../entities/user.entity';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import { ANTHROPOMETRY_CLOCK } from '../calculation/calculation-methods';
import {
  ageOnDate,
  CalculationInputError,
  normalizeCalculationInput,
  saoPauloDate,
} from '../calculation/calculation-input';
import {
  CalculationInput,
  NormalizedCalculationInput,
} from '../calculation/calculation.types';
import { AnthropometricAssessmentEntity } from '../entities/anthropometric-assessment.entity';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricMeasurementEntity } from '../entities/anthropometric-measurement.entity';
import { AnthropometricResultEntity } from '../entities/anthropometric-result.entity';
import {
  AssessmentStatus,
  MeasurementKey,
} from '../entities/anthropometry.enums';
import {
  AssessmentDetailResponse,
  calculationFields,
  draftDetail,
  versionData,
} from './draft-response';
import {
  CreateAssessmentDraftDto,
  UpdateAssessmentDraftDto,
} from './draft.dto';

const CREATE_SCOPE = 'POST /api/v2/anthropometry/assessments';
const MAX_MEASURE = 9999999999.99;

@Injectable()
export class AssessmentDraftService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly catalog: ProtocolCatalogService,
    @Inject(ANTHROPOMETRY_CLOCK) private readonly clock: () => Date,
  ) {}

  private actor(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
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
  private invalid(field: string, message: string): never {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Confira os campos informados.',
      errors: [{ field, code: 'INVALID_VALUE', message }],
    });
  }

  private normalize(data: CalculationInput): NormalizedCalculationInput {
    let normalized: NormalizedCalculationInput;
    try {
      normalized = normalizeCalculationInput(
        calculationFields(data),
        saoPauloDate(this.clock()),
      );
    } catch (error) {
      if (error instanceof CalculationInputError)
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: error.message,
          errors: error.issues,
        });
      throw error;
    }
    for (const key of ['weightKg', 'heightCm'] as const)
      if (normalized[key] > MAX_MEASURE)
        this.invalid(key, 'Valor acima do limite de armazenamento.');
    for (const group of ['perimetry', 'skinfolds'] as const)
      for (const [key, value] of Object.entries(normalized[group]))
        if (value > MAX_MEASURE)
          this.invalid(
            `${group}.${key}`,
            'Valor acima do limite de armazenamento.',
          );
    return normalized;
  }

  private checkSelection(
    data: NormalizedCalculationInput,
    previous?: CalculationInput['protocol'],
  ) {
    if (!data.protocol) return;
    const definition = this.catalog
      .list(true)
      .items.find(
        (p) =>
          p.code === data.protocol.code && p.version === data.protocol.version,
      );
    if (!definition)
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Protocolo não encontrado.',
      });
    const unchanged =
      previous?.code === data.protocol.code &&
      previous?.version === data.protocol.version;
    if (!definition.active && !unchanged)
      throw new UnprocessableEntityException({
        code: 'PROTOCOL_NOT_APPLICABLE',
        message: 'Selecione um protocolo ativo.',
        errors: [
          {
            field: 'protocol',
            code: 'INACTIVE_PROTOCOL',
            message: 'Esta versão não está disponível para uma nova seleção.',
          },
        ],
      });
  }

  private async customer(
    manager: EntityManager,
    customerId: number,
    actorId: number,
  ) {
    const customer = await manager
      .getRepository(CustomerEntity)
      .createQueryBuilder('customer')
      .select(['customer.id', 'customer.name'])
      .where('customer.id = :customerId AND customer.userId = :actorId', {
        customerId,
        actorId,
      })
      .setLock('pessimistic_write')
      .getOne();
    if (!customer) this.notFound();
    return customer;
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
    return user;
  }
  private snapshotName(value: string, field: string) {
    if (!value?.trim() || value.length > 255)
      this.invalid(
        field,
        'Confira o nome no cadastro (máximo de 255 caracteres).',
      );
    return value;
  }
  private columns(data: NormalizedCalculationInput) {
    return {
      assessmentDate: data.assessmentDate,
      birthDate: data.birthDate ?? null,
      ageYears: data.birthDate
        ? ageOnDate(data.birthDate, data.assessmentDate)
        : null,
      equationSex: data.equationSex ?? null,
      weightKg: data.weightKg == null ? null : String(data.weightKg),
      heightCm: data.heightCm == null ? null : String(data.heightCm),
      protocolCode: data.protocol?.code ?? null,
      protocolVersion: data.protocol?.version ?? null,
    };
  }
  private async saveMeasures(
    manager: EntityManager,
    versionId: number,
    data: NormalizedCalculationInput,
  ) {
    const repo = manager.getRepository(AnthropometricMeasurementEntity);
    const rows = ['perimetry', 'skinfolds'].flatMap((group) =>
      Object.entries(data[group]).map(([key, value]) => ({
        assessmentVersionId: versionId,
        key: `${group}.${key}` as MeasurementKey,
        value: String(value),
        unit: group === 'perimetry' ? ('cm' as const) : ('mm' as const),
      })),
    );
    await repo.delete({ assessmentVersionId: versionId });
    if (rows.length) await repo.insert(rows);
  }

  async create(
    input: CreateAssessmentDraftDto,
    actorId: number,
    idempotencyKey: string,
  ): Promise<AssessmentDetailResponse> {
    this.actor(actorId);
    if (
      typeof idempotencyKey !== 'string' ||
      !idempotencyKey.trim() ||
      idempotencyKey.length > 128
    )
      this.invalid(
        'Idempotency-Key',
        'Informe uma chave de idempotência de 1 a 128 caracteres.',
      );
    const data = this.normalize(input);
    const texts = {
      notes: input.notes ?? null,
      interpretation: input.interpretation ?? null,
      conclusion: input.conclusion ?? null,
    };
    const hash = idempotencyHash({
      customerId: input.customerId,
      ...data,
      ...texts,
    });
    return this.dataSource.transaction(async (manager) => {
      const customer = await this.customer(manager, input.customerId, actorId);
      const evaluator = await this.evaluator(manager, actorId);
      return withAssessmentIdempotency(
        manager,
        actorId,
        CREATE_SCOPE,
        idempotencyKey,
        hash,
        async () => {
          const selection = await protocolSelection(
            manager,
            this.catalog,
            customer.id,
            data,
          );
          if (
            !data.protocol &&
            !selection.selectionRequired &&
            selection.preferredProtocol
          )
            data.protocol = selection.preferredProtocol;
          enforceProtocolSelection(selection, data);
          this.checkSelection(data);
          const assessment = await manager
            .getRepository(AnthropometricAssessmentEntity)
            .save({ customerId: customer.id, createdById: actorId });
          const versions = manager.getRepository(
            AnthropometricAssessmentVersionEntity,
          );
          const saved = await versions.save({
            assessmentId: assessment.id,
            customerId: customer.id,
            version: 1,
            revision: 1,
            status: AssessmentStatus.DRAFT,
            customerName: this.snapshotName(customer.name, 'customer.name'),
            evaluatorId: actorId,
            evaluatorName: this.snapshotName(evaluator.name, 'evaluator.name'),
            ...this.columns(data),
            ...texts,
          });
          await this.saveMeasures(manager, saved.id, data);
          const version = await versions.findOneByOrFail({ id: saved.id });
          const response = await draftDetail(manager, version);

          return response;
        },
      );
    });
  }

  async get(
    id: number,
    version: number,
    actorId: number,
  ): Promise<AssessmentDetailResponse> {
    this.actor(actorId);
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      const entity = await manager
        .getRepository(AnthropometricAssessmentVersionEntity)
        .createQueryBuilder('version')
        .innerJoin(
          CustomerEntity,
          'customer',
          'customer.id = version.customerId AND customer.userId = :actorId',
          { actorId },
        )
        .where('version.assessmentId = :id AND version.version = :version', {
          id,
          version,
        })
        .getOne();
      if (!entity) this.notFound();
      return draftDetail(manager, entity);
    });
  }

  async update(
    id: number,
    version: number,
    input: UpdateAssessmentDraftDto,
    actorId: number,
  ): Promise<AssessmentDetailResponse> {
    this.actor(actorId);
    return this.dataSource.transaction(async (manager) => {
      const root = await manager
        .getRepository(AnthropometricAssessmentEntity)
        .findOne({ where: { id }, select: ['id', 'customerId'] });
      if (!root) this.notFound();
      await this.customer(manager, root.customerId, actorId);
      const versions = manager.getRepository(
        AnthropometricAssessmentVersionEntity,
      );
      const current = await versions.findOne({
        where: { assessmentId: id, version },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current) this.notFound();
      if (current.status !== AssessmentStatus.DRAFT)
        throw new ConflictException({
          code: 'INVALID_STATE',
          message: 'Esta avaliação não pode ser editada.',
        });
      if (current.revision !== input.expectedRevision)
        throw new ConflictException({
          code: 'REVISION_CONFLICT',
          message: 'A avaliação foi alterada. Atualize a página.',
        });
      const stored = await manager
        .getRepository(AnthropometricMeasurementEntity)
        .findBy({ assessmentVersionId: current.id });
      const before = versionData(current, stored);
      const { expectedRevision, ...patch } = input;
      const merged = {
        ...before,
        ...patch,
        perimetry: { ...before.perimetry, ...patch.perimetry },
        skinfolds: { ...before.skinfolds, ...patch.skinfolds },
      };
      const data = this.normalize(merged);
      const selection = await protocolSelection(
        manager,
        this.catalog,
        current.customerId,
        data,
      );
      enforceProtocolSelection(selection, data);
      this.checkSelection(data, before.protocol);
      const evaluator = await this.evaluator(manager, actorId);
      const result = await versions
        .createQueryBuilder()
        .update()
        .set({
          ...this.columns(data),
          notes: merged.notes,
          interpretation: merged.interpretation,
          conclusion: merged.conclusion,
          evaluatorId: actorId,
          evaluatorName: this.snapshotName(evaluator.name, 'evaluator.name'),
          revision: () => 'revision + 1',
          updatedAt: () => 'CURRENT_TIMESTAMP',
        })
        .where(
          'id = :id AND revision = :expectedRevision AND status = :status',
          { id: current.id, expectedRevision, status: AssessmentStatus.DRAFT },
        )
        .execute();
      if (result.affected !== 1)
        throw new ConflictException({
          code: 'REVISION_CONFLICT',
          message: 'A avaliação foi alterada. Atualize a página.',
        });
      await this.saveMeasures(manager, current.id, data);
      await manager
        .getRepository(AnthropometricResultEntity)
        .delete({ assessmentVersionId: current.id });
      return draftDetail(
        manager,
        await versions.findOneByOrFail({ id: current.id }),
      );
    });
  }
}
