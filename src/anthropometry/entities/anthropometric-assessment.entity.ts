import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { CustomerEntity } from '../../entities/customer.entity';
import { UserEntity } from '../../entities/user.entity';
import { AnthropometricAssessmentVersionEntity } from './anthropometric-assessment-version.entity';

@Entity({ name: 'anthropometric_assessments' })
@Unique('uq_anthropometric_assessment_customer', ['id', 'customerId'])
@Index('idx_anthropometric_assessment_customer', ['customerId'])
export class AnthropometricAssessmentEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'customer_id', type: 'integer' })
  customerId: number;

  @Column({ name: 'created_by_id', type: 'integer' })
  createdById: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => CustomerEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'customer_id',
    foreignKeyConstraintName: 'fk_anthropometric_assessment_customer',
  })
  customer?: CustomerEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'created_by_id',
    foreignKeyConstraintName: 'fk_anthropometric_assessment_creator',
  })
  createdBy?: UserEntity;

  @OneToMany(
    () => AnthropometricAssessmentVersionEntity,
    (version) => version.assessment,
  )
  versions?: AnthropometricAssessmentVersionEntity[];
}
