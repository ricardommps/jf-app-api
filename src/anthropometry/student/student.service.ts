import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { CustomerEntity } from '../../entities/customer.entity';
import { LoginPayload } from '../../dtos/loginPayload.dto';
import { UserType } from '../../utils/user-type.enum';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricDocumentEntity } from '../entities/anthropometric-document.entity';
import { AnthropometricResultEntity } from '../entities/anthropometric-result.entity';
import { AssessmentStatus } from '../entities/anthropometry.enums';
import { draftDetail, storedResultsSummary } from '../drafts/draft-response';
import { pdfSummary } from '../pdf/pdf.service';
import { StudentHistoryQueryDto } from './student.dto';
import { CalculationScientificSnapshot } from '../calculation/calculation.types';

// Explicit public scientific projection: never spread arbitrary stored JSON into the app DTO.
function scientificProjection(snapshot: Record<string, unknown>) {
  const s = snapshot as unknown as CalculationScientificSnapshot;
  return {
    protocol: { code: s.protocol.code, version: s.protocol.version },
    equationSex: s.equationSex,
    methodVersion: s.methodVersion,
    densityConversionVersion: s.densityConversionVersion,
    calculationEngineVersion: s.calculationEngineVersion,
    criteriaVersion: s.criteriaVersion,
    appliedRules: {
      requiredSkinfolds: s.appliedRules.requiredSkinfolds,
      requiresAge: s.appliedRules.requiresAge,
      minAgeYears: s.appliedRules.minAgeYears,
      maxAgeYears: s.appliedRules.maxAgeYears,
      requiredInputs: s.appliedRules.requiredInputs,
      criteria: s.appliedRules.criteria,
      methodVersion: s.appliedRules.methodVersion,
      densityConversionVersion: s.appliedRules.densityConversionVersion,
    },
    references: s.references.map((r) => ({
      title: r.title,
      citation: r.citation,
      url: r.url,
    })),
  };
}
@Injectable()
export class StudentAnthropometryService {
  constructor(private readonly dataSource: DataSource) {}
  private async identify(m: EntityManager, actor: LoginPayload) {
    if (
      actor?.typeUser !== UserType.User ||
      !Number.isSafeInteger(actor.userId) ||
      actor.userId <= 0 ||
      actor.userId > 2147483647
    )
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    if (!(await m.getRepository(CustomerEntity).existsBy({ id: actor.userId })))
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Aluno não encontrado.',
      });
    return actor.userId;
  }
  private visible(m: EntityManager, customerId: number) {
    return m
      .getRepository(AnthropometricAssessmentVersionEntity)
      .createQueryBuilder('v')
      .where(
        'v.customerId = :customerId AND v.status = :status AND v.isVisibleToStudent = true',
        { customerId, status: AssessmentStatus.PUBLISHED },
      );
  }
  private async detail(
    m: EntityManager,
    v: AnthropometricAssessmentVersionEntity,
  ) {
    const { assessment: a } = await draftDetail(m, v);
    return {
      assessment: {
        id: a.id,
        version: a.version,
        status: AssessmentStatus.PUBLISHED,
        customer: a.customer,
        evaluator: a.evaluator,
        data: a.data,
        ageYears: a.ageYears,
        results: a.results,
        scientificSnapshot: scientificProjection(a.scientificSnapshot),
        pdf: a.pdf,
        finalizedAt: a.finalizedAt,
        publishedAt: a.publishedAt,
      },
    };
  }
  async latest(actor: LoginPayload) {
    return this.dataSource.transaction('REPEATABLE READ', async (m) => {
      const customerId = await this.identify(m, actor);
      const v = await this.visible(m, customerId)
        .orderBy('v.assessmentDate', 'DESC')
        .addOrderBy('v.assessmentId', 'DESC')
        .addOrderBy('v.version', 'DESC')
        .getOne();
      return v ? this.detail(m, v) : { assessment: null };
    });
  }
  async get(id: number, actor: LoginPayload) {
    return this.dataSource.transaction('REPEATABLE READ', async (m) => {
      const customerId = await this.identify(m, actor);
      const v = await this.visible(m, customerId)
        .andWhere('v.assessmentId = :id', { id })
        .getOne();
      if (!v)
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: 'Avaliação não encontrada.',
        });
      return this.detail(m, v);
    });
  }
  async list(query: StudentHistoryQueryDto, actor: LoginPayload) {
    if (query.from && query.to && query.from > query.to)
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Confira os filtros informados.',
        errors: [
          {
            field: 'to',
            code: 'INVALID_VALUE',
            message: 'A data final deve ser igual ou posterior à inicial.',
          },
        ],
      });
    return this.dataSource.transaction('REPEATABLE READ', async (m) => {
      const customerId = await this.identify(m, actor);
      const q = this.visible(m, customerId).select([
        'v.id',
        'v.assessmentId',
        'v.version',
        'v.assessmentDate',
        'v.customerId',
        'v.customerName',
        'v.status',
        'v.weightKg',
        'v.protocolCode',
        'v.protocolVersion',
      ]);
      if (query.from)
        q.andWhere('v.assessmentDate >= :from', { from: query.from });
      if (query.to) q.andWhere('v.assessmentDate <= :to', { to: query.to });
      const total = await q.getCount();
      const versions = await q
        .orderBy('v.assessmentDate', 'DESC')
        .addOrderBy('v.assessmentId', 'DESC')
        .addOrderBy('v.version', 'DESC')
        .offset((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .getMany();
      const ids = versions.map((v) => v.id);
      const results = ids.length
        ? await m
            .getRepository(AnthropometricResultEntity)
            .findBy({ assessmentVersionId: In(ids) })
        : [];
      const docs = ids.length
        ? await m.getRepository(AnthropometricDocumentEntity).find({
            where: { assessmentVersionId: In(ids) },
            select: [
              'id',
              'assessmentVersionId',
              'status',
              'templateVersion',
              'generatedAt',
              'errorCode',
            ],
          })
        : [];
      const resultMap = new Map<number, AnthropometricResultEntity[]>();
      for (const result of results) {
        const group = resultMap.get(result.assessmentVersionId) ?? [];
        group.push(result);
        resultMap.set(result.assessmentVersionId, group);
      }
      const docMap = new Map(docs.map((d) => [d.assessmentVersionId, d]));
      return {
        items: versions.map((v) => ({
          id: v.assessmentId,
          version: v.version,
          assessmentDate: v.assessmentDate,
          weightKg: v.weightKg === null ? null : Number(v.weightKg),
          status: AssessmentStatus.PUBLISHED,
          customer: { id: v.customerId, name: v.customerName },
          protocol: v.protocolCode
            ? { code: v.protocolCode, version: v.protocolVersion }
            : null,
          results: storedResultsSummary(resultMap.get(v.id) ?? []),
          pdf: pdfSummary(docMap.get(v.id) ?? null),
        })),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      };
    });
  }
}
