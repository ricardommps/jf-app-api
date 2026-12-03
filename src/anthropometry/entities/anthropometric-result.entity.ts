import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import {
  CalculationStatus,
  ResultKey,
  RESULT_UNITS,
} from './anthropometry.enums';
import { AnthropometricAssessmentVersionEntity } from './anthropometric-assessment-version.entity';

@Entity({ name: 'anthropometric_results' })
@Unique('uq_anthropometric_result', ['assessmentVersionId', 'key'])
export class AnthropometricResultEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'assessment_version_id', type: 'integer' })
  assessmentVersionId: number;

  @Column({ type: 'varchar', length: 40 })
  key: ResultKey;

  @Column({ type: 'numeric', precision: 30, scale: 15, nullable: true })
  value: string | null;

  @Column({ type: 'varchar', length: 10 })
  unit: (typeof RESULT_UNITS)[ResultKey];

  @Column({
    type: 'enum',
    enum: CalculationStatus,
    enumName: 'anthropometry_calculation_status',
  })
  status: CalculationStatus;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({
    name: 'method_version',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  methodVersion: string | null;

  @Column({ type: 'jsonb', nullable: true })
  classification: Record<string, unknown> | null;

  @ManyToOne(
    () => AnthropometricAssessmentVersionEntity,
    (version) => version.results,
    { onDelete: 'RESTRICT' },
  )
  @JoinColumn({
    name: 'assessment_version_id',
    foreignKeyConstraintName: 'fk_anthropometric_result_version',
  })
  assessmentVersion?: AnthropometricAssessmentVersionEntity;
}
