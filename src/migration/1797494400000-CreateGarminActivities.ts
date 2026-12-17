import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateGarminActivities1797494400000 implements MigrationInterface {
  name = 'CreateGarminActivities1797494400000';
  async up(r: QueryRunner): Promise<void> {
    await r.query(`CREATE TABLE garmin_activities (
      id uuid PRIMARY KEY,
      customer_id integer NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
      garmin_user_id varchar(128) NOT NULL,
      provider_activity_id varchar(32) NOT NULL,
      summary_id varchar(256),
      activity_type varchar(128), activity_name varchar(512), device_name varchar(256),
      started_at timestamptz, activity_date date, utc_offset_seconds integer,
      summary_metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
      fit_metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
      recorded_rpe numeric(3,1), workout_feel numeric(5,2),
      summary_received_at timestamptz, summary_revision_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (customer_id, provider_activity_id),
      CHECK (recorded_rpe BETWEEN 0 AND 10), CHECK (workout_feel BETWEEN 0 AND 100)
    )`);
    await r.query(`CREATE INDEX garmin_activities_customer_date_idx
      ON garmin_activities(customer_id, started_at DESC, id)`);
    await r.query(`CREATE TABLE garmin_activity_file_jobs (
      id uuid PRIMARY KEY, activity_id uuid NOT NULL UNIQUE REFERENCES garmin_activities(id) ON DELETE CASCADE,
      callback_encrypted text NOT NULL, file_encrypted text,
      state varchar(24) NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending','processing','retry','ready','failed','unavailable')),
      attempts integer NOT NULL DEFAULT 0,
      lease_id uuid, leased_until timestamptz,
      retry_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
      last_attempt_at timestamptz, error_code varchar(64),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await r.query(
      'CREATE INDEX garmin_file_jobs_pending_idx ON garmin_activity_file_jobs(state, retry_at)',
    );
    await r.query(`ALTER TABLE finished
      ADD COLUMN garmin_activity_id uuid UNIQUE REFERENCES garmin_activities(id) ON DELETE RESTRICT,
      ADD COLUMN garmin_device_name varchar(256),
      ADD COLUMN garmin_recorded_rpe numeric(3,1),
      ADD COLUMN garmin_workout_feel numeric(5,2)`);
    await r.query(
      'ALTER TABLE finished ALTER COLUMN rpe TYPE numeric(3,1) USING rpe::numeric',
    );
  }
  async down(r: QueryRunner): Promise<void> {
    // Do not silently round an athlete's saved subjective score on rollback.
    await r.query(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM finished WHERE rpe <> trunc(rpe))
      THEN RAISE EXCEPTION 'Fractional PSE values must be handled before rollback'; END IF; END $$`);
    await r.query(
      'ALTER TABLE finished ALTER COLUMN rpe TYPE integer USING rpe::integer',
    );
    await r.query(`ALTER TABLE finished DROP COLUMN garmin_activity_id,
      DROP COLUMN garmin_device_name, DROP COLUMN garmin_recorded_rpe, DROP COLUMN garmin_workout_feel`);
    await r.query('DROP TABLE garmin_activity_file_jobs');
    await r.query('DROP TABLE garmin_activities');
  }
}
