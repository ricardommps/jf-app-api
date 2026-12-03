import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAnthropometryPdfFiles1793653600000
  implements MigrationInterface
{
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE anthropometry_pdf_files (
      document_id uuid PRIMARY KEY REFERENCES anthropometric_documents(id) ON DELETE RESTRICT,
      source_hash varchar(64) NOT NULL CHECK (source_hash ~ '^[a-f0-9]{64}$'),
      content bytea CHECK (octet_length(content) BETWEEN 1 AND 2097152),
      claim_token uuid, claim_until timestamptz,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK ((claim_token IS NULL) = (claim_until IS NULL)),
      CHECK (content IS NULL OR claim_token IS NULL)
    )`);
    await runner.query(`CREATE FUNCTION anthropometry_guard_pdf_file() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE doc_status anthropometry_pdf_status; version_id integer;
    BEGIN
      IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'PDF history cannot be deleted' USING ERRCODE='23514'; END IF;
      SELECT assessment_version_id INTO version_id FROM anthropometric_documents WHERE id = NEW.document_id;
      PERFORM 1 FROM anthropometric_assessment_versions WHERE id = version_id FOR UPDATE;
      SELECT status INTO doc_status FROM anthropometric_documents WHERE id = NEW.document_id FOR UPDATE;
      IF doc_status IS DISTINCT FROM 'pending'::anthropometry_pdf_status THEN
        RAISE EXCEPTION 'Only pending PDFs can be stored or claimed' USING ERRCODE='23514';
      END IF;
      IF TG_OP = 'INSERT' AND NEW.content IS NOT NULL THEN
        RAISE EXCEPTION 'PDF storage must start empty' USING ERRCODE='23514';
      END IF;
      IF TG_OP = 'UPDATE' AND (OLD.content IS NOT NULL OR NEW.document_id <> OLD.document_id OR
         NEW.source_hash <> OLD.source_hash OR NEW.created_at <> OLD.created_at) THEN
        RAISE EXCEPTION 'PDF identity and stored bytes are immutable' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END; $$`);
    await runner.query(`CREATE TRIGGER trg_anthropometry_pdf_file_guard BEFORE INSERT OR UPDATE OR DELETE
      ON anthropometry_pdf_files FOR EACH ROW EXECUTE FUNCTION anthropometry_guard_pdf_file()`);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE anthropometry_pdf_files');
    await runner.query('DROP FUNCTION anthropometry_guard_pdf_file()');
  }
}
