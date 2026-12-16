import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateGarminConnections1797408000000
  implements MigrationInterface
{
  name = 'CreateGarminConnections1797408000000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE garmin_connections (
        customer_id integer PRIMARY KEY REFERENCES customer(id) ON DELETE CASCADE,
        garmin_user_id varchar(128) NOT NULL UNIQUE,
        access_token_encrypted text,
        refresh_token_encrypted text,
        access_expires_at timestamptz NOT NULL,
        refresh_expires_at timestamptz NOT NULL,
        permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
        permissions_changed_at bigint NOT NULL DEFAULT 0,
        status varchar(32) NOT NULL DEFAULT 'connected'
          CHECK (status IN ('connected', 'reconnect_required')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await runner.query(`
      CREATE TABLE garmin_oauth_attempts (
        state_hash char(64) PRIMARY KEY,
        customer_id integer NOT NULL UNIQUE REFERENCES customer(id) ON DELETE CASCADE,
        verifier_encrypted text NOT NULL,
        consumed_at timestamptz,
        redirect_uri text NOT NULL,
        return_uri text,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await runner.query(`CREATE INDEX garmin_oauth_attempts_expiry_idx
      ON garmin_oauth_attempts (expires_at)`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE garmin_oauth_attempts');
    await runner.query('DROP TABLE garmin_connections');
  }
}
