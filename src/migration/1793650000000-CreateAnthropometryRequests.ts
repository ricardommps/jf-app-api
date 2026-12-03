import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAnthropometryRequests1793650000000
  implements MigrationInterface
{
  name = 'CreateAnthropometryRequests1793650000000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE anthropometry_requests (
      id SERIAL PRIMARY KEY,
      actor_id integer NOT NULL,
      scope varchar(200) NOT NULL,
      key varchar(128) NOT NULL,
      payload_hash varchar(64) NOT NULL,
      response jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
      CONSTRAINT uq_anthropometry_request UNIQUE (actor_id,scope,key),
      CONSTRAINT fk_anthropometry_request_actor FOREIGN KEY (actor_id) REFERENCES "user"(id) ON DELETE RESTRICT,
      CONSTRAINT ck_anthropometry_request_fields CHECK (actor_id > 0 AND length(trim(scope)) > 0 AND length(trim(key)) > 0 AND payload_hash ~ '^[a-f0-9]{64}$'),
      CONSTRAINT ck_anthropometry_request_response CHECK (jsonb_typeof(response) = 'object'),
      CONSTRAINT ck_anthropometry_request_expiry CHECK (expires_at > created_at)
    )`);
    await queryRunner.query(
      'CREATE INDEX idx_anthropometry_request_expiry ON anthropometry_requests(expires_at)',
    );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE anthropometry_requests');
  }
}
