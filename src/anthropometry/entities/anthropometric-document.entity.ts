import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { AnthropometryPdfStatus } from './anthropometry.enums';
import { AnthropometricAssessmentVersionEntity } from './anthropometric-assessment-version.entity';

@Entity({ name: 'anthropometric_documents' })
export class AnthropometricDocumentEntity {
  @PrimaryColumn({ type: 'uuid', default: () => 'gen_random_uuid()' })
  id: string;

  @Column({ name: 'assessment_version_id', type: 'integer', unique: true })
  assessmentVersionId: number;

  @Column({
    type: 'enum',
    enum: AnthropometryPdfStatus,
    enumName: 'anthropometry_pdf_status',
    default: AnthropometryPdfStatus.PENDING,
  })
  status: AnthropometryPdfStatus;

  @Column({ name: 'template_version', type: 'varchar', length: 100 })
  templateVersion: string;

  @Column({
    name: 'storage_provider',
    type: 'varchar',
    length: 40,
    nullable: true,
    select: false,
  })
  storageProvider: string | null;

  @Column({ name: 'storage_key', type: 'text', nullable: true, select: false })
  storageKey: string | null;

  @Column({ name: 'sha256', type: 'varchar', length: 64, nullable: true })
  sha256: string | null;

  // int8 is also returned as a string by PostgreSQL.
  @Column({ name: 'byte_size', type: 'bigint', nullable: true })
  byteSize: string | null;

  @Column({ name: 'generated_at', type: 'timestamptz', nullable: true })
  generatedAt: Date | null;

  @Column({ name: 'error_code', type: 'varchar', length: 100, nullable: true })
  errorCode: string | null;

  @Column({ type: 'integer', default: 1 })
  attempts: number;

  @VersionColumn({ type: 'integer' })
  revision: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @OneToOne(
    () => AnthropometricAssessmentVersionEntity,
    (version) => version.document,
    { onDelete: 'RESTRICT' },
  )
  @JoinColumn({
    name: 'assessment_version_id',
    foreignKeyConstraintName: 'fk_anthropometric_document_version',
  })
  assessmentVersion?: AnthropometricAssessmentVersionEntity;
}
