import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { UserEntity } from '../../entities/user.entity';
import {
  AssessmentStatus,
  AnthropometryProtocol,
  EquationSex,
} from './anthropometry.enums';
import { AnthropometricAssessmentEntity } from './anthropometric-assessment.entity';
import { AnthropometricMeasurementEntity } from './anthropometric-measurement.entity';
import { AnthropometricResultEntity } from './anthropometric-result.entity';
import { AnthropometricDocumentEntity } from './anthropometric-document.entity';

@Entity({ name: 'anthropometric_assessment_versions' })
@Unique('uq_anthropometric_assessment_version', ['assessmentId', 'version'])
@Index('uq_anthropometric_active_draft', ['assessmentId'], {
  unique: true,
  where: `"status" = 'draft'`,
})
@Index('uq_anthropometric_visible_publication', ['assessmentId'], {
  unique: true,
  where: '"is_visible_to_student" = true',
})
@Index('idx_anthropometric_version_customer_date', [
  'customerId',
  'assessmentDate',
  'assessmentId',
  'version',
])
@Index('idx_anthropometric_version_customer_status_date', [
  'customerId',
  'status',
  'assessmentDate',
])
export class AnthropometricAssessmentVersionEntity {
  // Internal row identifier; the API exposes assessmentId + version.
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'assessment_id', type: 'integer' })
  assessmentId: number;

  @Column({ name: 'customer_id', type: 'integer' })
  customerId: number;

  @Column({ type: 'integer' })
  version: number;

  @VersionColumn({ type: 'integer' })
  revision: number;

  @Column({
    type: 'enum',
    enum: AssessmentStatus,
    enumName: 'anthropometry_assessment_status',
    default: AssessmentStatus.DRAFT,
  })
  status: AssessmentStatus;

  @Column({ name: 'is_visible_to_student', default: false })
  isVisibleToStudent: boolean;

  @Column({ name: 'assessment_date', type: 'date' })
  assessmentDate: string;

  @Column({ name: 'customer_name', type: 'varchar', length: 255 })
  customerName: string;

  @Column({ name: 'evaluator_id', type: 'integer' })
  evaluatorId: number;

  @Column({ name: 'evaluator_name', type: 'varchar', length: 255 })
  evaluatorName: string;

  @Column({ name: 'birth_date', type: 'date', nullable: true })
  birthDate: string | null;

  @Column({ name: 'age_years', type: 'integer', nullable: true })
  ageYears: number | null;

  @Column({
    name: 'equation_sex',
    type: 'enum',
    enum: EquationSex,
    enumName: 'anthropometry_equation_sex',
    nullable: true,
  })
  equationSex: EquationSex | null;

  // PostgreSQL numeric remains a string: no implicit binary64 conversion.
  @Column({
    name: 'weight_kg',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  weightKg: string | null;

  @Column({
    name: 'height_cm',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  heightCm: string | null;

  @Column({
    name: 'protocol_code',
    type: 'enum',
    enum: AnthropometryProtocol,
    enumName: 'anthropometry_protocol',
    nullable: true,
  })
  protocolCode: AnthropometryProtocol | null;

  @Column({
    name: 'protocol_version',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  protocolVersion: string | null;

  @Column({ type: 'varchar', length: 5000, nullable: true })
  notes: string | null;

  @Column({ type: 'varchar', length: 5000, nullable: true })
  interpretation: string | null;

  @Column({ type: 'varchar', length: 5000, nullable: true })
  conclusion: string | null;

  @Column({ name: 'scientific_snapshot', type: 'jsonb', nullable: true })
  scientificSnapshot: Record<string, unknown> | null;

  @Column({
    name: 'reopen_reason',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  reopenReason: string | null;

  @Column({ name: 'source_version_id', type: 'integer', nullable: true })
  sourceVersionId: number | null;

  @Column({ name: 'finalized_at', type: 'timestamptz', nullable: true })
  finalizedAt: Date | null;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @ManyToOne(
    () => AnthropometricAssessmentEntity,
    (assessment) => assessment.versions,
    { onDelete: 'RESTRICT' },
  )
  @JoinColumn([
    {
      name: 'assessment_id',
      referencedColumnName: 'id',
      foreignKeyConstraintName: 'fk_anthropometric_version_assessment',
    },
    { name: 'customer_id', referencedColumnName: 'customerId' },
  ])
  assessment?: AnthropometricAssessmentEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'evaluator_id',
    foreignKeyConstraintName: 'fk_anthropometric_version_evaluator',
  })
  evaluator?: UserEntity;

  @ManyToOne(() => AnthropometricAssessmentVersionEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'source_version_id',
    foreignKeyConstraintName: 'fk_anthropometric_version_source',
  })
  sourceVersion?: AnthropometricAssessmentVersionEntity;

  @OneToMany(
    () => AnthropometricMeasurementEntity,
    (measurement) => measurement.assessmentVersion,
  )
  measurements?: AnthropometricMeasurementEntity[];

  @OneToMany(
    () => AnthropometricResultEntity,
    (result) => result.assessmentVersion,
  )
  results?: AnthropometricResultEntity[];

  @OneToOne(
    () => AnthropometricDocumentEntity,
    (document) => document.assessmentVersion,
  )
  document?: AnthropometricDocumentEntity;
}
