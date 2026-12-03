import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { UserEntity } from '../../entities/user.entity';

@Entity({ name: 'anthropometry_requests' })
@Unique('uq_anthropometry_request', ['actorId', 'scope', 'key'])
@Index('idx_anthropometry_request_expiry', ['expiresAt'])
export class AnthropometryRequestEntity {
  @PrimaryGeneratedColumn()
  id: number;
  @Column({ name: 'actor_id', type: 'integer' })
  actorId: number;
  @Column({ type: 'varchar', length: 200 })
  scope: string;
  @Column({ type: 'varchar', length: 128 })
  key: string;
  @Column({ name: 'payload_hash', type: 'varchar', length: 64, select: false })
  payloadHash: string;
  @Column({ type: 'jsonb', select: false })
  response: Record<string, unknown>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
  @Column({
    name: 'expires_at',
    type: 'timestamptz',
    default: () => "now() + interval '24 hours'",
  })
  expiresAt: Date;
  @ManyToOne(() => UserEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'actor_id',
    foreignKeyConstraintName: 'fk_anthropometry_request_actor',
  })
  actor?: UserEntity;
}
