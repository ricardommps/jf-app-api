import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { LoginPayload } from '../../dtos/loginPayload.dto';
import { CustomerEntity } from '../../entities/customer.entity';
import { UserType } from '../../utils/user-type.enum';
import { AnthropometricAssessmentEntity } from '../entities/anthropometric-assessment.entity';
import { AnthropometricAssessmentVersionEntity } from '../entities/anthropometric-assessment-version.entity';
import { AnthropometricDocumentEntity } from '../entities/anthropometric-document.entity';
import {
  AssessmentStatus,
  AnthropometryPdfStatus,
} from '../entities/anthropometry.enums';
import { AssessmentRevisionActionDto } from '../finalization/finalization.dto';
import {
  idempotencyHash,
  validateIdempotencyKey,
  withAssessmentIdempotency,
} from '../drafts/assessment-idempotency';
import {
  AnthropometryPdfRenderer,
  PDF_TEMPLATE_VERSION,
  PDF_MAX_BYTES,
} from './pdf-renderer.service';
import { readPdfSource } from './pdf-source';
import { assessmentPdfFilename } from './pdf-filename';

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
export function pdfSummary(doc: AnthropometricDocumentEntity | null) {
  return {
    status: doc?.status ?? 'not-requested',
    documentId: doc?.id ?? null,
    templateVersion: doc?.templateVersion ?? null,
    generatedAt: doc?.generatedAt?.toISOString() ?? null,
    errorCode: doc?.errorCode ?? null,
  };
}
@Injectable()
export class AnthropometryPdfService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly renderer: AnthropometryPdfRenderer,
  ) {}
  private missing(): never {
    throw new NotFoundException({
      code: 'NOT_FOUND',
      message: 'Avaliação não encontrada.',
    });
  }
  private async authorize(
    m: EntityManager,
    id: number,
    version: number,
    actor: LoginPayload,
  ) {
    if (
      !Number.isSafeInteger(actor?.userId) ||
      actor.userId <= 0 ||
      actor.userId > 2147483647 ||
      ![UserType.Admin, UserType.Root, UserType.User].includes(actor.typeUser)
    )
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    const root = await m
      .getRepository(AnthropometricAssessmentEntity)
      .findOneBy({ id });
    if (!root) this.missing();
    const student = actor.typeUser === UserType.User;
    if (version === undefined && !student)
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    const customer = await m
      .getRepository(CustomerEntity)
      .createQueryBuilder('c')
      .select(['c.id'])
      .where(
        student
          ? 'c.id = :customerId AND c.id = :actorId'
          : 'c.id = :customerId AND c.userId = :actorId',
        { customerId: root.customerId, actorId: actor.userId },
      )
      .setLock('pessimistic_write')
      .getOne();
    if (!customer) this.missing();
    const v = await m
      .getRepository(AnthropometricAssessmentVersionEntity)
      .findOne({
        where:
          version === undefined
            ? {
                assessmentId: id,
                status: AssessmentStatus.PUBLISHED,
                isVisibleToStudent: true,
              }
            : { assessmentId: id, version },
        lock: { mode: 'pessimistic_write' },
      });
    if (
      !v ||
      (student &&
        (v.status !== AssessmentStatus.PUBLISHED || !v.isVisibleToStudent))
    )
      this.missing();
    return v;
  }
  async status(id: number, version: number, actor: LoginPayload) {
    return this.dataSource.transaction(async (m) => {
      const v = await this.authorize(m, id, version, actor);
      const doc = await m
        .getRepository(AnthropometricDocumentEntity)
        .findOneBy({ assessmentVersionId: v.id });
      return {
        ...pdfSummary(doc),
        downloadUrl: null,
        expiresAt: null,
        downloadPath:
          doc?.status === AnthropometryPdfStatus.READY
            ? version === undefined
              ? `/api/v2/anthropometry/me/assessments/${id}/pdf/file`
              : `/api/v2/anthropometry/assessments/${id}/versions/${v.version}/pdf/file`
            : null,
      };
    });
  }
  async retry(
    id: number,
    version: number,
    input: AssessmentRevisionActionDto,
    actor: LoginPayload,
    key: string,
  ) {
    validateIdempotencyKey(key);
    if (actor?.typeUser === UserType.User)
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    const summary = await this.dataSource.transaction(async (m) => {
      const v = await this.authorize(m, id, version, actor);
      return withAssessmentIdempotency(
        m,
        actor.userId,
        `POST /api/v2/anthropometry/assessments/${id}/versions/${version}/pdf/retry`,
        key,
        idempotencyHash(input),
        async () => {
          if (v.revision !== input.expectedRevision)
            throw new ConflictException({
              code: 'REVISION_CONFLICT',
              message: 'A avaliação foi alterada. Atualize a página.',
            });
          if (v.status === AssessmentStatus.DRAFT)
            throw new ConflictException({
              code: 'INVALID_STATE',
              message: 'Finalize a avaliação antes de gerar o PDF.',
            });
          const source = await readPdfSource(m, v);
          const docs = m.getRepository(AnthropometricDocumentEntity);
          let doc = await docs.findOneBy({ assessmentVersionId: v.id });
          if (!doc) {
            doc = await docs.save({
              assessmentVersionId: v.id,
              templateVersion: PDF_TEMPLATE_VERSION,
              status: AnthropometryPdfStatus.PENDING,
              attempts: 1,
              revision: 1,
            });
            await m.query(
              'INSERT INTO anthropometry_pdf_files(document_id,source_hash) VALUES ($1,$2)',
              [doc.id, idempotencyHash(source)],
            );
          } else if (doc.status === AnthropometryPdfStatus.FAILED) {
            await docs
              .createQueryBuilder()
              .update()
              .set({
                status: AnthropometryPdfStatus.PENDING,
                errorCode: null,
                attempts: () => 'attempts + 1',
                revision: () => 'revision + 1',
                updatedAt: () => 'CURRENT_TIMESTAMP',
              })
              .where('id = :id', { id: doc.id })
              .execute();
            doc = await docs.findOneByOrFail({ id: doc.id });
          }
          return pdfSummary(doc);
        },
      );
    });
    // Await execution: detached work is not durable in a serverless invocation.
    // Replay may recover a still-pending claim, but never resets a failed or ready document.
    if (summary.status === AnthropometryPdfStatus.PENDING)
      await this.process(summary.documentId);
    return summary;
  }
  private async lockedDocument(m: EntityManager, id: string) {
    const initial = await m
      .getRepository(AnthropometricDocumentEntity)
      .findOneBy({ id });
    if (!initial) return null;
    await m.getRepository(AnthropometricAssessmentVersionEntity).findOne({
      where: { id: initial.assessmentVersionId },
      lock: { mode: 'pessimistic_write' },
    });
    return m
      .getRepository(AnthropometricDocumentEntity)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }
  private async process(id: string) {
    const token = randomUUID();
    const job = await this.dataSource.transaction(async (m) => {
      const doc = await this.lockedDocument(m, id);
      if (doc?.status !== AnthropometryPdfStatus.PENDING) return null;
      const rows = await m.query(
        `UPDATE anthropometry_pdf_files SET claim_token=$2,claim_until=CURRENT_TIMESTAMP + interval '20 seconds'
        WHERE document_id=$1 AND content IS NULL AND (claim_token IS NULL OR claim_until<=CURRENT_TIMESTAMP) RETURNING source_hash`,
        [id, token],
      );
      return rows[1] === 1 ? { doc, sourceHash: rows[0][0].source_hash } : null;
    });
    if (!job) return;
    let bytes: Buffer;
    let errorCode: string;
    try {
      const source = await this.dataSource.transaction(async (m) => {
        const v = await m
          .getRepository(AnthropometricAssessmentVersionEntity)
          .findOneByOrFail({ id: job.doc.assessmentVersionId });
        return readPdfSource(m, v);
      });
      if (idempotencyHash(source) !== job.sourceHash)
        throw new Error('SNAPSHOT_CHANGED');
      bytes = await this.renderer.render(source, job.doc.templateVersion);
      if (
        !Buffer.isBuffer(bytes) ||
        bytes.length === 0 ||
        bytes.length > PDF_MAX_BYTES ||
        bytes.subarray(0, 5).toString() !== '%PDF-'
      )
        throw new Error('PDF_GENERATION_FAILED');
    } catch (error) {
      errorCode = [
        'TEMPLATE_UNAVAILABLE',
        'SNAPSHOT_CHANGED',
        'PDF_SIZE_LIMIT',
        'PDF_LIMIT',
        'PDF_TIMEOUT',
      ].includes(error?.message)
        ? error.message
        : 'PDF_GENERATION_FAILED';
    }
    await this.dataSource.transaction(async (m) => {
      const doc = await this.lockedDocument(m, id);
      if (doc?.status !== AnthropometryPdfStatus.PENDING) return;
      const [file] = await m.query(
        'SELECT claim_token FROM anthropometry_pdf_files WHERE document_id=$1 FOR UPDATE',
        [id],
      );
      if (file?.claim_token !== token) return; // Fence a worker replaced after its lease expired.
      await m.query(
        'UPDATE anthropometry_pdf_files SET content=$2,claim_token=NULL,claim_until=NULL WHERE document_id=$1',
        [id, errorCode ? null : bytes],
      );
      await m
        .getRepository(AnthropometricDocumentEntity)
        .createQueryBuilder()
        .update()
        .set(
          errorCode
            ? {
                status: AnthropometryPdfStatus.FAILED,
                errorCode,
                revision: () => 'revision + 1',
                updatedAt: () => 'CURRENT_TIMESTAMP',
              }
            : {
                status: AnthropometryPdfStatus.READY,
                errorCode: null,
                storageProvider: 'postgres',
                storageKey: id,
                sha256: sha(bytes),
                byteSize: String(bytes.length),
                generatedAt: () => 'CURRENT_TIMESTAMP',
                revision: () => 'revision + 1',
                updatedAt: () => 'CURRENT_TIMESTAMP',
              },
        )
        .where('id = :id', { id })
        .execute();
    });
  }
  async download(
    id: number,
    version: number,
    actor: LoginPayload,
  ): Promise<StreamableFile> {
    const fileData = await this.dataSource.transaction(async (m) => {
      const v = await this.authorize(m, id, version, actor);
      const doc = await m
        .getRepository(AnthropometricDocumentEntity)
        .createQueryBuilder('doc')
        .addSelect(['doc.storageProvider', 'doc.storageKey'])
        .where('doc.assessmentVersionId = :id', { id: v.id })
        .getOne();
      if (doc?.status !== AnthropometryPdfStatus.READY)
        throw new ConflictException({
          code: 'PDF_NOT_READY',
          message: 'O PDF ainda não está disponível.',
        });
      const [file] = await m.query(
        'SELECT content FROM anthropometry_pdf_files WHERE document_id=$1',
        [doc.id],
      );
      if (
        doc.storageProvider !== 'postgres' ||
        doc.storageKey !== doc.id ||
        !Buffer.isBuffer(file?.content) ||
        file.content.length !== Number(doc.byteSize) ||
        sha(file.content) !== doc.sha256
      )
        throw new ServiceUnavailableException({
          code: 'PDF_UNAVAILABLE',
          message: 'Não foi possível acessar o PDF.',
        });
      return {
        bytes: file.content as Buffer,
        filename: assessmentPdfFilename(
          v.customerName,
          v.assessmentDate,
          v.version,
        ),
      };
    });
    const { bytes, filename } = fileData;
    return new StreamableFile(bytes, {
      type: 'application/pdf',
      disposition: `attachment; filename="${filename}"`,
      length: bytes.length,
    });
  }
}
