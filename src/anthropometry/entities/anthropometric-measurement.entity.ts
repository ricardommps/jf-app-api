import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { MeasurementKey } from './anthropometry.enums';
import { AnthropometricAssessmentVersionEntity } from './anthropometric-assessment-version.entity';

@Entity({ name: 'anthropometric_measurements' })
@Unique('uq_anthropometric_measurement', ['assessmentVersionId', 'key'])
export class AnthropometricMeasurementEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'assessment_version_id', type: 'integer' })
  assessmentVersionId: number;

  @Column({ type: 'varchar', length: 40 })
  key: MeasurementKey;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  value: string;

  @Column({ type: 'varchar', length: 10 })
  unit: 'cm' | 'mm';

  @ManyToOne(
    () => AnthropometricAssessmentVersionEntity,
    (version) => version.measurements,
    { onDelete: 'RESTRICT' },
  )
  @JoinColumn({
    name: 'assessment_version_id',
    foreignKeyConstraintName: 'fk_anthropometric_measurement_version',
  })
  assessmentVersion?: AnthropometricAssessmentVersionEntity;
}
