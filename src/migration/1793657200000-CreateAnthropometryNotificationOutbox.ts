import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateAnthropometryNotificationOutbox1793657200000
  implements MigrationInterface
{
  async up(q: QueryRunner): Promise<void> {
    const columns = await q.query(
      "SELECT attname FROM pg_attribute WHERE attrelid=to_regclass('notifications') AND attnum>0 AND NOT attisdropped",
    );
    const existing = new Set(columns.map((c) => c.attname));
    if (
      [
        'id',
        'recipient_id',
        'recipient_user_id',
        'title',
        'content',
        'type',
        'link',
        'metadata',
        'read_at',
        'created_at',
        'updated_at',
      ].some((c) => !existing.has(c))
    )
      throw new Error(
        'Aplique as migrations existentes de notificações V2 antes da BACK-15.',
      );
    await q.query(`CREATE TABLE anthropometry_notification_outbox (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      assessment_version_id integer NOT NULL UNIQUE REFERENCES anthropometric_assessment_versions(id) ON DELETE RESTRICT,
      customer_id integer NOT NULL REFERENCES customer(id) ON DELETE RESTRICT,
      notification_id integer UNIQUE REFERENCES notifications(id) ON DELETE SET NULL,
      event_key varchar(160) NOT NULL UNIQUE,
      push_status varchar(20) NOT NULL DEFAULT 'pending' CHECK (push_status IN ('pending','sending','sent','failed','suppressed','uncertain')),
      attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
      error_code varchar(100), claim_token uuid, claim_until timestamptz, dispatch_started_at timestamptz,
      completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK ((claim_token IS NULL) = (claim_until IS NULL)),
      CHECK ((push_status = 'sending') = (claim_token IS NOT NULL))
    )`);
    await q.query(`CREATE FUNCTION anthropometry_guard_publication_event() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE v anthropometric_assessment_versions%ROWTYPE;
    BEGIN
      IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Publication event deduplication cannot be deleted' USING ERRCODE='23514'; END IF;
      IF TG_OP='INSERT' THEN
        SELECT * INTO v FROM anthropometric_assessment_versions WHERE id=NEW.assessment_version_id FOR UPDATE;
        IF v.status IS DISTINCT FROM 'published' OR NOT v.is_visible_to_student OR v.customer_id<>NEW.customer_id OR
           NEW.event_key<>('anthropometry:'||v.assessment_id||':v'||v.version||':published') OR
           NEW.push_status<>'pending' OR NEW.attempts<>0 OR
           NOT EXISTS(SELECT 1 FROM anthropometric_documents WHERE assessment_version_id=v.id AND status='ready') OR
           NOT EXISTS(SELECT 1 FROM notifications WHERE id=NEW.notification_id AND recipient_id=NEW.customer_id AND recipient_user_id IS NULL AND
             type='anthropometric-assessment' AND metadata->>'assessmentId'=v.assessment_id::text AND metadata->>'assessmentVersion'=v.version::text AND metadata->>'publicationEventId'=NEW.id::text) THEN
          RAISE EXCEPTION 'Publication event requires the own published snapshot and notification' USING ERRCODE='23514';
        END IF;
      ELSE
        IF NEW.id<>OLD.id OR NEW.assessment_version_id<>OLD.assessment_version_id OR NEW.customer_id<>OLD.customer_id OR NEW.event_key<>OLD.event_key OR NEW.created_at<>OLD.created_at OR
          (NEW.notification_id IS DISTINCT FROM OLD.notification_id AND NEW.notification_id IS NOT NULL) OR
          NEW.attempts<OLD.attempts OR (OLD.dispatch_started_at IS NOT NULL AND NEW.dispatch_started_at IS DISTINCT FROM OLD.dispatch_started_at) THEN
          RAISE EXCEPTION 'Publication event identity and dispatch boundary are immutable' USING ERRCODE='23514';
        END IF;
      END IF;
      RETURN NEW;
    END; $$`);
    await q.query(
      `CREATE TRIGGER trg_anthropometry_publication_event BEFORE INSERT OR UPDATE OR DELETE ON anthropometry_notification_outbox FOR EACH ROW EXECUTE FUNCTION anthropometry_guard_publication_event()`,
    );
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE anthropometry_notification_outbox');
    await q.query('DROP FUNCTION anthropometry_guard_publication_event()');
  }
}
