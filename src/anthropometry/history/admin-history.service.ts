import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { CustomerEntity } from '../../entities/customer.entity';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricDocumentEntity } from '../entities/anthropometric-document.entity';
import { AnthropometricResultEntity } from '../entities/anthropometric-result.entity';
import { AssessmentStatus } from '../entities/anthropometry.enums';
import { storedResultsSummary } from '../drafts/draft-response';
import { pdfSummary } from '../pdf/pdf.service';
import { AdminHistoryQueryDto } from './admin-history.dto';

@Injectable()
export class AdminHistoryService {
  constructor(private readonly dataSource: DataSource) {}
  async list(customerId: number, query: AdminHistoryQueryDto, actorId: number) {
    if (!Number.isSafeInteger(actorId) || actorId <= 0 || actorId > 2147483647)
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    if (
      (query.from && query.to && query.from > query.to) ||
      (query.protocolVersion !== undefined && !query.protocol)
    )
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Confira os filtros informados.',
        errors: [
          {
            field:
              query.protocolVersion !== undefined && !query.protocol
                ? 'protocolVersion'
                : 'to',
            code: 'INVALID_VALUE',
            message:
              query.protocolVersion !== undefined && !query.protocol
                ? 'Informe o protocolo para filtrar sua versão.'
                : 'A data final deve ser igual ou posterior à inicial.',
          },
        ],
      });
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      const customer = await manager.getRepository(CustomerEntity).findOne({
        where: { id: customerId, userId: actorId },
        select: ['id'],
      });
      if (!customer)
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: 'Aluno não encontrado.',
        });
      const versions = manager
        .getRepository(AnthropometricAssessmentVersionEntity)
        .createQueryBuilder('v')
        .select([
          'v.id',
          'v.assessmentId',
          'v.version',
          'v.revision',
          'v.customerId',
          'v.customerName',
          'v.assessmentDate',
          'v.createdAt',
          'v.updatedAt',
          'v.status',
          'v.isVisibleToStudent',
          'v.protocolCode',
          'v.protocolVersion',
        ])
        .where('v.customerId = :customerId', { customerId });
      if (query.from)
        versions.andWhere('v.assessmentDate >= :from', { from: query.from });
      if (query.to)
        versions.andWhere('v.assessmentDate <= :to', { to: query.to });
      if (query.status)
        versions.andWhere('v.status = :status', { status: query.status });
      if (query.protocol)
        versions.andWhere('v.protocolCode = :protocol', {
          protocol: query.protocol,
        });
      if (query.protocolVersion)
        versions.andWhere('v.protocolVersion = :protocolVersion', {
          protocolVersion: query.protocolVersion,
        });
      const total = await versions.getCount();
      const page = await versions
        .orderBy('v.assessmentDate', 'DESC')
        .addOrderBy('v.assessmentId', 'DESC')
        .addOrderBy('v.version', 'DESC')
        .offset((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .getMany();
      const ids = page.map((v) => v.id),
        consolidatedIds = page
          .filter((v) => v.status !== AssessmentStatus.DRAFT)
          .map((v) => v.id);
      // Bounded batch reads after pagination: never load all customer measurements or PDF bytes.
      const results = consolidatedIds.length
        ? await manager
            .getRepository(AnthropometricResultEntity)
            .findBy({ assessmentVersionId: In(consolidatedIds) })
        : [];
      const documents = ids.length
        ? await manager.getRepository(AnthropometricDocumentEntity).find({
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
      const documentMap = new Map(
        documents.map((d) => [d.assessmentVersionId, d]),
      );
      return {
        items: page.map((v) => ({
          id: v.assessmentId,
          version: v.version,
          revision: v.revision,
          assessmentDate: v.assessmentDate,
          createdAt: v.createdAt.toISOString(),
          updatedAt: v.updatedAt.toISOString(),
          status: v.status,
          isVisibleToStudent: v.isVisibleToStudent,
          customer: { id: v.customerId, name: v.customerName },
          protocol: v.protocolCode
            ? { code: v.protocolCode, version: v.protocolVersion }
            : null,
          results:
            v.status === AssessmentStatus.DRAFT
              ? null
              : storedResultsSummary(resultMap.get(v.id) ?? []),
          pdf: pdfSummary(documentMap.get(v.id) ?? null),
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
