import { AnthropometryPublicationNotifications } from '../../notification/anthropometry-publication-notifications.service';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { CustomerEntity } from '../../entities/customer.entity';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import {
  idempotencyHash,
  validateIdempotencyKey,
  withAssessmentIdempotency,
} from '../drafts/assessment-idempotency';
import {
  draftDetail,
  AssessmentDetailResponse,
} from '../drafts/draft-response';
import { AnthropometricAssessmentEntity } from '../entities/anthropometric-assessment.entity';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricDocumentEntity } from '../entities/anthropometric-document.entity';
import {
  AssessmentStatus,
  AnthropometryPdfStatus,
  EquationSex,
} from '../entities/anthropometry.enums';
import { AssessmentRevisionActionDto } from '../finalization/finalization.dto';
import { readPdfSource, PdfSource } from '../pdf/pdf-source';
import { PDF_MAX_BYTES } from '../pdf/pdf-renderer.service';

@Injectable()
export class AssessmentPublicationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly catalog: ProtocolCatalogService,
    private readonly notifications: AnthropometryPublicationNotifications,
  ) {}
  private missing(): never {
    throw new NotFoundException({
      code: 'NOT_FOUND',
      message: 'Avaliação não encontrada.',
    });
  }
  private async authorize(m: EntityManager, id: number, actorId: number) {
    if (!Number.isSafeInteger(actorId) || actorId <= 0 || actorId > 2147483647)
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    const root = await m
      .getRepository(AnthropometricAssessmentEntity)
      .findOneBy({ id });
    if (!root) this.missing();
    const customer = await m
      .getRepository(CustomerEntity)
      .createQueryBuilder('c')
      .select(['c.id'])
      .where('c.id = :customerId AND c.userId = :actorId', {
        customerId: root.customerId,
        actorId,
      })
      .setLock('pessimistic_write')
      .getOne();
    if (!customer) this.missing();
    // Serialize all publications of the logical assessment, not just one version.
    await m
      .getRepository(AnthropometricAssessmentEntity)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }
  private validateApproval(source: PdfSource) {
    const s = source.scientificSnapshot;
    const context = this.catalog.resolveCalculationContext({
      protocol: s.protocol,
      equationSex: source.equationSex as EquationSex,
      ageYears: source.ageYears,
      weightKg: Number(source.weightKg),
      heightCm: Number(source.heightCm),
      skinfolds: Object.fromEntries(
        source.measurements
          .filter((m) => m.key.startsWith('skinfolds.'))
          .map((m) => [m.key.split('.')[1], Number(m.value)]),
      ),
    });
    // Revalidate the exact registered approval; never recalculate frozen historical results.
    if (
      context.criteriaVersion !== s.criteriaVersion ||
      idempotencyHash(context.rules) !== idempotencyHash(s.appliedRules) ||
      idempotencyHash(context.references) !== idempotencyHash(s.references)
    )
      throw new UnprocessableEntityException({
        code: 'PROTOCOL_NOT_VALIDATED',
        message: 'A validação do protocolo diverge da avaliação finalizada.',
      });
  }
  private async validatePdf(
    m: EntityManager,
    versionId: number,
    source: PdfSource,
  ) {
    const doc = await m
      .getRepository(AnthropometricDocumentEntity)
      .createQueryBuilder('d')
      .addSelect(['d.storageProvider', 'd.storageKey'])
      .where('d.assessmentVersionId = :versionId', { versionId })
      .setLock('pessimistic_write')
      .getOne();
    if (doc?.status !== AnthropometryPdfStatus.READY)
      throw new ConflictException({
        code: 'PDF_NOT_READY',
        message: 'O PDF precisa estar pronto para publicar.',
      });
    const [file] = await m.query(
      'SELECT source_hash,content FROM anthropometry_pdf_files WHERE document_id=$1',
      [doc.id],
    );
    if (
      doc.storageProvider !== 'postgres' ||
      doc.storageKey !== doc.id ||
      !Buffer.isBuffer(file?.content) ||
      file.content.length < 1 ||
      file.content.length > PDF_MAX_BYTES ||
      file.content.length !== Number(doc.byteSize) ||
      createHash('sha256').update(file.content).digest('hex') !== doc.sha256 ||
      file.source_hash !== idempotencyHash(source)
    )
      throw new ServiceUnavailableException({
        code: 'PDF_UNAVAILABLE',
        message: 'Não foi possível validar o PDF da avaliação.',
      });
  }
  async publish(
    id: number,
    version: number,
    input: AssessmentRevisionActionDto,
    actorId: number,
    key: string,
  ): Promise<AssessmentDetailResponse> {
    validateIdempotencyKey(key);
    const response = await this.dataSource.transaction(async (m) => {
      await this.authorize(m, id, actorId);
      return withAssessmentIdempotency(
        m,
        actorId,
        `POST /api/v2/anthropometry/assessments/${id}/versions/${version}/publish`,
        key,
        idempotencyHash(input),
        async () => {
          const versions = m.getRepository(
            AnthropometricAssessmentVersionEntity,
          );
          const current = await versions.findOne({
            where: { assessmentId: id, version },
            lock: { mode: 'pessimistic_write' },
          });
          if (!current) this.missing();
          // Durable version-level idempotency survives ledger expiry and never reactivates old history.
          if (current.status === AssessmentStatus.PUBLISHED)
            return draftDetail(m, current);
          if (current.revision !== input.expectedRevision)
            throw new ConflictException({
              code: 'REVISION_CONFLICT',
              message: 'A avaliação foi alterada. Atualize a página.',
            });
          if (current.status !== AssessmentStatus.FINALIZED)
            throw new ConflictException({
              code: 'INVALID_STATE',
              message: 'Finalize a avaliação antes de publicar.',
            });
          const visible = await versions.findOne({
            where: { assessmentId: id, isVisibleToStudent: true },
            lock: { mode: 'pessimistic_write' },
          });
          if (visible && visible.version > current.version)
            throw new ConflictException({
              code: 'NEWER_VERSION_PUBLISHED',
              message: 'Já existe uma versão mais recente publicada.',
            });
          const source = await readPdfSource(m, current);
          this.validateApproval(source);
          await this.validatePdf(m, current.id, source);
          if (visible)
            await versions
              .createQueryBuilder()
              .update()
              .set({
                isVisibleToStudent: false,
                revision: () => 'revision + 1',
                updatedAt: () => 'CURRENT_TIMESTAMP',
              })
              .where('id = :id', { id: visible.id })
              .execute();
          const update = await versions
            .createQueryBuilder()
            .update()
            .set({
              status: AssessmentStatus.PUBLISHED,
              isVisibleToStudent: true,
              publishedAt: () => 'CURRENT_TIMESTAMP',
              revision: () => 'revision + 1',
              updatedAt: () => 'CURRENT_TIMESTAMP',
            })
            .where('id = :id AND revision = :revision AND status = :status', {
              id: current.id,
              revision: input.expectedRevision,
              status: AssessmentStatus.FINALIZED,
            })
            .execute();
          if (update.affected !== 1)
            throw new ConflictException({
              code: 'REVISION_CONFLICT',
              message: 'A avaliação foi alterada. Atualize a página.',
            });
          const published = await versions.findOneByOrFail({ id: current.id });
          await this.notifications.enqueue(m, published);
          return draftDetail(m, published);
        },
      );
    });
    await this.notifications.deliverAfterCommit(id, version);
    return response;
  }
}
