import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Brackets, DataSource, EntityManager, In } from 'typeorm';
import { LoginPayload } from '../../dtos/loginPayload.dto';
import { UserType } from '../../utils/user-type.enum';
import { CustomerEntity } from '../../entities/customer.entity';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricMeasurementEntity } from '../entities/anthropometric-measurement.entity';
import { AnthropometricResultEntity } from '../entities/anthropometric-result.entity';
import {
  AssessmentStatus,
  CalculationStatus,
  MeasurementKey,
} from '../entities/anthropometry.enums';
import { ComparisonInputDto, EvolutionQueryDto } from './evolution.dto';
import {
  comparisonDifference,
  evolutionSeries,
  isResultMetric,
  metricReading,
  metricUnit,
  SCIENTIFIC_METRICS,
} from './evolution-projection';

@Injectable()
export class AnthropometryEvolutionService {
  constructor(private readonly dataSource: DataSource) {}
  private async authorize(
    m: EntityManager,
    actor: LoginPayload,
    customerId?: number,
  ) {
    const student = customerId === undefined;
    if (
      !Number.isSafeInteger(actor?.userId) ||
      actor.userId <= 0 ||
      actor.userId > 2147483647 ||
      (student
        ? actor.typeUser !== UserType.User
        : ![UserType.Admin, UserType.Root].includes(actor.typeUser))
    )
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    const id = student ? actor.userId : customerId;
    const found = await m
      .getRepository(CustomerEntity)
      .existsBy(student ? { id } : { id, userId: actor.userId });
    if (!found)
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Aluno não encontrado.',
      });
    return { id, student };
  }
  private versions(
    m: EntityManager,
    scope: { id: number; student: boolean },
    metric: string,
  ) {
    const q = m
      .getRepository(AnthropometricAssessmentVersionEntity)
      .createQueryBuilder('v')
      .select([
        'v.id',
        'v.assessmentId',
        'v.version',
        'v.assessmentDate',
        'v.protocolCode',
        'v.protocolVersion',
        'v.weightKg',
        'v.heightCm',
      ])
      .where('v.customerId = :customerId', { customerId: scope.id });
    if (SCIENTIFIC_METRICS.includes(metric))
      q.addSelect('v.scientificSnapshot');
    if (scope.student)
      q.andWhere('v.status = :published AND v.isVisibleToStudent = true', {
        published: AssessmentStatus.PUBLISHED,
      });
    else
      q.andWhere('v.status IN (:...consolidated)', {
        consolidated: [AssessmentStatus.FINALIZED, AssessmentStatus.PUBLISHED],
      });
    return q;
  }
  private async readings(
    m: EntityManager,
    versions: AnthropometricAssessmentVersionEntity[],
    metric: string,
  ) {
    const ids = versions.map((v) => v.id);
    if (!ids.length) return [];
    if (isResultMetric(metric)) {
      const rows = await m.getRepository(AnthropometricResultEntity).find({
        where: { assessmentVersionId: In(ids), key: metric },
        select: [
          'assessmentVersionId',
          'value',
          'unit',
          'status',
          'methodVersion',
        ],
      });
      const map = new Map(rows.map((r) => [r.assessmentVersionId, r]));
      return versions.map((v) => {
        const r = map.get(v.id);
        return metricReading(
          metric,
          v,
          r?.status === CalculationStatus.READY && r.unit === metricUnit(metric)
            ? r.value
            : null,
          r?.methodVersion ?? null,
        );
      });
    }
    if (metric === 'weightKg' || metric === 'heightCm')
      return versions.map((v) => metricReading(metric, v, v[metric], null));
    const rows = await m.getRepository(AnthropometricMeasurementEntity).find({
      where: { assessmentVersionId: In(ids), key: metric as MeasurementKey },
      select: ['assessmentVersionId', 'value', 'unit'],
    });
    const map = new Map(rows.map((r) => [r.assessmentVersionId, r]));
    return versions.map((v) => {
      const r = map.get(v.id);
      return metricReading(
        metric,
        v,
        r?.unit === metricUnit(metric) ? r.value : null,
        null,
      );
    });
  }
  async evolution(
    query: EvolutionQueryDto,
    actor: LoginPayload,
    customerId?: number,
  ) {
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
      const scope = await this.authorize(m, actor, customerId);
      const q = this.versions(m, scope, query.metric);
      if (!scope.student)
        q.andWhere(
          (qb) =>
            'NOT EXISTS ' +
            qb
              .subQuery()
              .select('1')
              .from(AnthropometricAssessmentVersionEntity, 'newer')
              .where(
                'newer.assessmentId = v.assessmentId AND newer.version > v.version',
              )
              .andWhere('newer.status IN (:...consolidated)')
              .getQuery(),
        );
      if (query.from)
        q.andWhere('v.assessmentDate >= :from', { from: query.from });
      if (query.to) q.andWhere('v.assessmentDate <= :to', { to: query.to });
      const total = await q.getCount();
      const versions = await q
        .orderBy('v.assessmentDate', 'ASC')
        .addOrderBy('v.assessmentId', 'ASC')
        .addOrderBy('v.version', 'ASC')
        .offset((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .getMany();
      const readings = await this.readings(m, versions, query.metric);
      return {
        metric: query.metric,
        unit: metricUnit(query.metric),
        series: evolutionSeries(readings),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      };
    });
  }
  async compare(
    input: ComparisonInputDto,
    actor: LoginPayload,
    customerId?: number,
  ) {
    return this.dataSource.transaction('REPEATABLE READ', async (m) => {
      const scope = await this.authorize(m, actor, customerId);
      const q = this.versions(m, scope, input.metric).andWhere(
        new Brackets((qb) =>
          input.assessments.forEach((v, i) =>
            qb.orWhere(
              `v.assessmentId = :id${i} AND v.version = :version${i}`,
              { ['id' + i]: v.id, ['version' + i]: v.version },
            ),
          ),
        ),
      );
      const versions = await q
        .orderBy('v.assessmentDate', 'ASC')
        .addOrderBy('v.assessmentId', 'ASC')
        .addOrderBy('v.version', 'ASC')
        .getMany();
      if (versions.length !== input.assessments.length)
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: 'Avaliações não encontradas.',
        });
      const readings = await this.readings(m, versions, input.metric);
      return {
        metric: input.metric,
        unit: metricUnit(input.metric),
        reference: {
          id: readings[0].point.assessmentId,
          version: readings[0].point.version,
        },
        values: readings.map((r) => r.point),
        differences: readings
          .slice(1)
          .map((r) => comparisonDifference(input.metric, readings[0], r)),
      };
    });
  }
}
