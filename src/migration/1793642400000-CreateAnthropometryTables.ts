import { MigrationInterface, QueryRunner } from 'typeorm';

// Frozen schema snapshot: do not import mutable catalog/equation definitions.
export class CreateAnthropometryTables1793642400000
  implements MigrationInterface
{
  name = 'CreateAnthropometryTables1793642400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE TYPE anthropometry_assessment_status AS ENUM ('draft', 'finalized', 'published')
    `);

    await queryRunner.query(`
CREATE TYPE anthropometry_equation_sex AS ENUM ('male', 'female')
    `);

    await queryRunner.query(`
CREATE TYPE anthropometry_protocol AS ENUM ('jackson-pollock-3', 'jackson-pollock-7', 'guedes-1985', 'petroski-1995')
    `);

    await queryRunner.query(`
CREATE TYPE anthropometry_calculation_status AS ENUM ('ready', 'missing-input', 'pending-validation', 'not-applicable', 'invalid')
    `);

    await queryRunner.query(`
CREATE TYPE anthropometry_pdf_status AS ENUM ('pending', 'ready', 'failed')
    `);

    await queryRunner.query(`
CREATE TABLE anthropometric_assessments (
 id SERIAL PRIMARY KEY,
 customer_id integer NOT NULL,
 created_by_id integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT uq_anthropometric_assessment_customer UNIQUE (id, customer_id),
 CONSTRAINT fk_anthropometric_assessment_customer FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE RESTRICT,
 CONSTRAINT fk_anthropometric_assessment_creator FOREIGN KEY (created_by_id) REFERENCES "user"(id) ON DELETE RESTRICT
)
    `);

    await queryRunner.query(`
CREATE TABLE anthropometric_assessment_versions (
 id SERIAL PRIMARY KEY,
 assessment_id integer NOT NULL,
 customer_id integer NOT NULL,
 version integer NOT NULL,
 revision integer NOT NULL DEFAULT 1,
 status anthropometry_assessment_status NOT NULL DEFAULT 'draft',
 is_visible_to_student boolean NOT NULL DEFAULT false,
 assessment_date date NOT NULL,
 customer_name varchar(255) NOT NULL,
 evaluator_id integer NOT NULL,
 evaluator_name varchar(255) NOT NULL,
 birth_date date,
 age_years integer,
 equation_sex anthropometry_equation_sex,
 weight_kg numeric(12,2),
 height_cm numeric(12,2),
 protocol_code anthropometry_protocol,
 protocol_version varchar(100),
 notes varchar(5000), interpretation varchar(5000), conclusion varchar(5000),
 scientific_snapshot jsonb,
 reopen_reason varchar(1000),
 source_version_id integer,
 finalized_at timestamptz,
 published_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT uq_anthropometric_assessment_version UNIQUE (assessment_id, version),
 CONSTRAINT fk_anthropometric_version_assessment FOREIGN KEY (assessment_id, customer_id)
   REFERENCES anthropometric_assessments(id, customer_id) ON DELETE RESTRICT,
 CONSTRAINT fk_anthropometric_version_evaluator FOREIGN KEY (evaluator_id) REFERENCES "user"(id) ON DELETE RESTRICT,
 CONSTRAINT fk_anthropometric_version_source FOREIGN KEY (source_version_id) REFERENCES anthropometric_assessment_versions(id) ON DELETE RESTRICT,
 CONSTRAINT ck_anthropometric_version_positive CHECK (version > 0 AND revision > 0),
 CONSTRAINT ck_anthropometric_version_names CHECK (length(trim(customer_name)) > 0 AND length(trim(evaluator_name)) > 0),
 CONSTRAINT ck_anthropometric_version_birth CHECK (birth_date IS NULL OR birth_date <= assessment_date),
 CONSTRAINT ck_anthropometric_version_age CHECK (age_years IS NULL OR
   (birth_date IS NOT NULL AND age_years >= 0 AND age_years = extract(year FROM age(assessment_date::timestamp, birth_date::timestamp)))),
 CONSTRAINT ck_anthropometric_version_weight CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg::text NOT IN ('NaN','Infinity','-Infinity'))),
 CONSTRAINT ck_anthropometric_version_height CHECK (height_cm IS NULL OR (height_cm > 0 AND height_cm::text NOT IN ('NaN','Infinity','-Infinity'))),
 CONSTRAINT ck_anthropometric_version_protocol CHECK ((protocol_code IS NULL AND protocol_version IS NULL)
   OR (protocol_code IS NOT NULL AND protocol_version IS NOT NULL AND length(trim(protocol_version)) > 0)),
 CONSTRAINT ck_anthropometric_version_snapshot CHECK (scientific_snapshot IS NULL OR
   (jsonb_typeof(scientific_snapshot) = 'object' AND scientific_snapshot <> '{}'::jsonb)),
 CONSTRAINT ck_anthropometric_version_source CHECK (
   (version = 1 AND source_version_id IS NULL AND reopen_reason IS NULL) OR
   (version > 1 AND source_version_id IS NOT NULL AND reopen_reason IS NOT NULL AND length(trim(reopen_reason)) > 0)),
 CONSTRAINT ck_anthropometric_version_state CHECK (
   (status = 'draft' AND finalized_at IS NULL AND published_at IS NULL AND NOT is_visible_to_student AND scientific_snapshot IS NULL) OR
   (status = 'finalized' AND finalized_at IS NOT NULL AND published_at IS NULL AND NOT is_visible_to_student) OR
   (status = 'published' AND finalized_at IS NOT NULL AND published_at IS NOT NULL AND published_at >= finalized_at)),
 CONSTRAINT ck_anthropometric_version_consolidated CHECK (status = 'draft' OR
   (birth_date IS NOT NULL AND age_years IS NOT NULL AND equation_sex IS NOT NULL AND
    weight_kg IS NOT NULL AND height_cm IS NOT NULL AND protocol_code IS NOT NULL AND scientific_snapshot IS NOT NULL))
)
    `);

    await queryRunner.query(`
CREATE TABLE anthropometric_measurements (
 id SERIAL PRIMARY KEY,
 assessment_version_id integer NOT NULL,
 key varchar(40) NOT NULL,
 value numeric(12,2) NOT NULL,
 unit varchar(10) NOT NULL,
 CONSTRAINT uq_anthropometric_measurement UNIQUE (assessment_version_id, key),
 CONSTRAINT fk_anthropometric_measurement_version FOREIGN KEY (assessment_version_id) REFERENCES anthropometric_assessment_versions(id) ON DELETE RESTRICT,
 CONSTRAINT ck_anthropometric_measurement_value CHECK (value > 0 AND value::text NOT IN ('NaN','Infinity','-Infinity')),
 CONSTRAINT ck_anthropometric_measurement_unit CHECK ((unit = 'cm' AND key IN ('perimetry.shoulders', 'perimetry.chest', 'perimetry.abdomen', 'perimetry.waist', 'perimetry.hip', 'perimetry.neck', 'perimetry.wrist', 'perimetry.rightArmRelaxed', 'perimetry.leftArmRelaxed', 'perimetry.rightArmContracted', 'perimetry.leftArmContracted', 'perimetry.rightThigh', 'perimetry.leftThigh', 'perimetry.rightCalf', 'perimetry.leftCalf')) OR (unit = 'mm' AND key IN ('skinfolds.subscapular', 'skinfolds.triceps', 'skinfolds.biceps', 'skinfolds.chest', 'skinfolds.midaxillary', 'skinfolds.abdominal', 'skinfolds.suprailiac', 'skinfolds.thigh', 'skinfolds.calf')))
)
    `);

    await queryRunner.query(`
CREATE TABLE anthropometric_results (
 id SERIAL PRIMARY KEY,
 assessment_version_id integer NOT NULL,
 key varchar(40) NOT NULL,
 value numeric(30,15),
 unit varchar(10) NOT NULL,
 status anthropometry_calculation_status NOT NULL,
 reason text,
 method_version varchar(100),
 classification jsonb,
 CONSTRAINT uq_anthropometric_result UNIQUE (assessment_version_id, key),
 CONSTRAINT fk_anthropometric_result_version FOREIGN KEY (assessment_version_id) REFERENCES anthropometric_assessment_versions(id) ON DELETE RESTRICT,
 CONSTRAINT ck_anthropometric_result_unit CHECK (
   (key = 'bmi' AND unit = 'kg/m2') OR
   (key IN ('waistHipRatio','waistHeightRatio') AND unit = 'ratio') OR
   (key = 'skinfoldSumMm' AND unit = 'mm') OR
   (key = 'bodyDensity' AND unit = 'g/cm3') OR
   (key = 'bodyFatPercentage' AND unit = '%') OR
   (key IN ('fatMassKg','fatFreeMassKg') AND unit = 'kg')),
 CONSTRAINT ck_anthropometric_result_value CHECK (value IS NULL OR value::text NOT IN ('NaN','Infinity','-Infinity')),
 CONSTRAINT ck_anthropometric_result_ready CHECK (
   (status = 'ready' AND value IS NOT NULL AND reason IS NULL AND method_version IS NOT NULL AND length(trim(method_version)) > 0) OR
   (status <> 'ready' AND value IS NULL AND reason IS NOT NULL AND length(trim(reason)) > 0 AND classification IS NULL)),
 CONSTRAINT ck_anthropometric_result_classification CHECK (classification IS NULL OR jsonb_typeof(classification) = 'object'),
 CONSTRAINT ck_anthropometric_result_domain CHECK (value IS NULL OR
   (key = 'bodyFatPercentage' AND value >= 0 AND value <= 100) OR
   (key IN ('fatMassKg','fatFreeMassKg') AND value >= 0) OR
   (key NOT IN ('bodyFatPercentage','fatMassKg','fatFreeMassKg') AND value > 0))
)
    `);

    await queryRunner.query(`
CREATE TABLE anthropometric_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 assessment_version_id integer NOT NULL UNIQUE,
 status anthropometry_pdf_status NOT NULL DEFAULT 'pending',
 template_version varchar(100) NOT NULL,
 storage_provider varchar(40), storage_key text,
 sha256 varchar(64), byte_size bigint,
 generated_at timestamptz,
 error_code varchar(100),
 attempts integer NOT NULL DEFAULT 1,
 revision integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT fk_anthropometric_document_version FOREIGN KEY (assessment_version_id) REFERENCES anthropometric_assessment_versions(id) ON DELETE RESTRICT,
 CONSTRAINT ck_anthropometric_document_revision CHECK (revision > 0 AND attempts > 0),
 CONSTRAINT ck_anthropometric_document_template CHECK (length(trim(template_version)) > 0),
 CONSTRAINT ck_anthropometric_document_size CHECK (byte_size IS NULL OR byte_size > 0),
 CONSTRAINT ck_anthropometric_document_checksum CHECK (sha256 IS NULL OR sha256 ~ '^[a-f0-9]{64}$'),
 CONSTRAINT ck_anthropometric_document_ready CHECK (status <> 'ready' OR
   (storage_provider IS NOT NULL AND length(trim(storage_provider)) > 0 AND
    storage_key IS NOT NULL AND length(trim(storage_key)) > 0 AND
    sha256 IS NOT NULL AND byte_size IS NOT NULL AND generated_at IS NOT NULL)),
 CONSTRAINT ck_anthropometric_document_error CHECK (
   (status = 'failed' AND error_code IS NOT NULL AND length(trim(error_code)) > 0) OR
   (status <> 'failed' AND error_code IS NULL))
)
    `);

    await queryRunner.query(`
CREATE INDEX idx_anthropometric_assessment_customer ON anthropometric_assessments(customer_id)
    `);

    await queryRunner.query(`
CREATE UNIQUE INDEX uq_anthropometric_active_draft ON anthropometric_assessment_versions(assessment_id) WHERE status = 'draft'
    `);

    await queryRunner.query(`
CREATE UNIQUE INDEX uq_anthropometric_visible_publication ON anthropometric_assessment_versions(assessment_id) WHERE is_visible_to_student = true
    `);

    await queryRunner.query(`
CREATE INDEX idx_anthropometric_version_customer_date ON anthropometric_assessment_versions(customer_id, assessment_date, assessment_id, version)
    `);

    await queryRunner.query(`
CREATE INDEX idx_anthropometric_version_customer_status_date ON anthropometric_assessment_versions(customer_id, status, assessment_date)
    `);

    await queryRunner.query(`
CREATE FUNCTION anthropometry_guard_assessment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW IS DISTINCT FROM OLD THEN
   RAISE EXCEPTION 'Anthropometric assessment identity is immutable' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END;
$$
    `);

    await queryRunner.query(`
CREATE TRIGGER trg_anthropometric_assessment_identity BEFORE UPDATE ON anthropometric_assessments FOR EACH ROW EXECUTE FUNCTION anthropometry_guard_assessment()
    `);

    await queryRunner.query(`
CREATE FUNCTION anthropometry_guard_version() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source_assessment integer; source_status anthropometry_assessment_status; next_version integer;
BEGIN
 IF TG_OP = 'DELETE' THEN
   IF OLD.status <> 'draft' THEN
     RAISE EXCEPTION 'Consolidated anthropometric version cannot be deleted' USING ERRCODE = '23514';
   END IF;
   RETURN OLD;
 END IF;
 IF TG_OP = 'INSERT' THEN
   PERFORM 1 FROM anthropometric_assessments WHERE id = NEW.assessment_id FOR UPDATE;
   SELECT coalesce(max(version),0) + 1 INTO next_version FROM anthropometric_assessment_versions WHERE assessment_id = NEW.assessment_id;
   IF NEW.status <> 'draft' OR NEW.revision <> 1 OR NEW.version <> next_version THEN
     RAISE EXCEPTION 'Versions must start as the next draft at revision one' USING ERRCODE = '23514';
   END IF;
   IF NEW.source_version_id IS NOT NULL THEN
     SELECT assessment_id, status INTO source_assessment, source_status FROM anthropometric_assessment_versions WHERE id = NEW.source_version_id;
     IF source_assessment IS DISTINCT FROM NEW.assessment_id OR source_status IS NULL OR source_status = 'draft' THEN
       RAISE EXCEPTION 'Reopened version must reference its own consolidated assessment' USING ERRCODE = '23514';
     END IF;
   END IF;
   RETURN NEW;
 END IF;
 IF NEW.id <> OLD.id OR NEW.assessment_id <> OLD.assessment_id OR NEW.customer_id <> OLD.customer_id OR
    NEW.version <> OLD.version OR NEW.source_version_id IS DISTINCT FROM OLD.source_version_id OR
    NEW.created_at <> OLD.created_at OR NEW.reopen_reason IS DISTINCT FROM OLD.reopen_reason OR NEW.revision <> OLD.revision + 1 THEN
   RAISE EXCEPTION 'Invalid version identity or revision increment' USING ERRCODE = '23514';
 END IF;
 IF OLD.status <> 'draft' THEN
   IF (to_jsonb(NEW) - ARRAY['status','published_at','is_visible_to_student','revision','updated_at'])
       IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','published_at','is_visible_to_student','revision','updated_at']) OR
       NEW.status <> 'published' OR
       (OLD.status = 'published' AND NEW.published_at IS DISTINCT FROM OLD.published_at) THEN
     RAISE EXCEPTION 'Consolidated anthropometric snapshot is immutable' USING ERRCODE = '23514';
   END IF;
 ELSIF NEW.status = 'published' THEN
   RAISE EXCEPTION 'Finalize before publishing' USING ERRCODE = '23514';
 END IF;
 IF OLD.status = 'draft' AND NEW.status = 'finalized' THEN
   IF (SELECT count(*) FROM anthropometric_results WHERE assessment_version_id = NEW.id AND status = 'ready') <> 8 OR
      (SELECT count(*) FROM anthropometric_measurements WHERE assessment_version_id = NEW.id AND key IN ('perimetry.waist','perimetry.hip')) <> 2 THEN
     RAISE EXCEPTION 'Finalization requires consolidated results, waist and hip' USING ERRCODE = '23514';
   END IF;
 END IF;
 IF NEW.status = 'published' AND OLD.status <> 'published' AND NOT EXISTS (
    SELECT 1 FROM anthropometric_documents WHERE assessment_version_id = NEW.id AND status = 'ready') THEN
   RAISE EXCEPTION 'Publication requires the PDF of this version to be ready' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END;
$$
    `);

    await queryRunner.query(`
CREATE TRIGGER trg_anthropometric_version_guard BEFORE INSERT OR UPDATE OR DELETE ON anthropometric_assessment_versions FOR EACH ROW EXECUTE FUNCTION anthropometry_guard_version()
    `);

    await queryRunner.query(`
CREATE FUNCTION anthropometry_guard_value() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_id integer; parent_status anthropometry_assessment_status;
BEGIN
 IF TG_OP = 'DELETE' THEN target_id := OLD.assessment_version_id;
 ELSE target_id := NEW.assessment_version_id;
 END IF;
 IF TG_OP = 'UPDATE' AND NEW.assessment_version_id <> OLD.assessment_version_id THEN
   RAISE EXCEPTION 'Cannot move measurements or results between versions' USING ERRCODE = '23514';
 END IF;
 SELECT status INTO parent_status FROM anthropometric_assessment_versions WHERE id = target_id FOR UPDATE;
 IF parent_status IS NULL OR parent_status <> 'draft' THEN
   RAISE EXCEPTION 'Measurements and results of consolidated versions are immutable' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$
    `);

    await queryRunner.query(`
CREATE TRIGGER trg_anthropometric_measurements_guard BEFORE INSERT OR UPDATE OR DELETE ON anthropometric_measurements FOR EACH ROW EXECUTE FUNCTION anthropometry_guard_value()
    `);

    await queryRunner.query(`
CREATE TRIGGER trg_anthropometric_results_guard BEFORE INSERT OR UPDATE OR DELETE ON anthropometric_results FOR EACH ROW EXECUTE FUNCTION anthropometry_guard_value()
    `);

    await queryRunner.query(`
CREATE FUNCTION anthropometry_guard_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status anthropometry_assessment_status; target_id integer;
BEGIN
 IF TG_OP = 'DELETE' THEN target_id := OLD.assessment_version_id;
 ELSE target_id := NEW.assessment_version_id;
 END IF;
 SELECT status INTO parent_status FROM anthropometric_assessment_versions WHERE id = target_id FOR UPDATE;
 IF TG_OP = 'DELETE' THEN
   RAISE EXCEPTION 'Anthropometric document history cannot be deleted' USING ERRCODE = '23514';
 END IF;
 IF parent_status IS NULL OR parent_status = 'draft' THEN
   RAISE EXCEPTION 'PDF requires a consolidated version' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'INSERT' THEN
   IF NEW.status <> 'pending' OR NEW.revision <> 1 OR NEW.attempts <> 1 THEN
     RAISE EXCEPTION 'PDF must start pending at revision and attempt one' USING ERRCODE = '23514';
   END IF;
 ELSE
   IF OLD.status = 'ready' OR NEW.id <> OLD.id OR NEW.assessment_version_id <> OLD.assessment_version_id OR
      NEW.template_version <> OLD.template_version OR NEW.created_at <> OLD.created_at OR NEW.revision <> OLD.revision + 1 THEN
     RAISE EXCEPTION 'Ready PDF or document identity is immutable' USING ERRCODE = '23514';
   END IF;
   IF NOT ((OLD.status = 'pending' AND NEW.status IN ('ready','failed') AND NEW.attempts = OLD.attempts) OR
           (OLD.status = 'failed' AND NEW.status = 'pending' AND NEW.attempts = OLD.attempts + 1)) THEN
     RAISE EXCEPTION 'Invalid PDF state transition' USING ERRCODE = '23514';
   END IF;
 END IF;
 RETURN NEW;
END;
$$
    `);

    await queryRunner.query(`
CREATE TRIGGER trg_anthropometric_document_guard BEFORE INSERT OR UPDATE OR DELETE ON anthropometric_documents FOR EACH ROW EXECUTE FUNCTION anthropometry_guard_document()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE anthropometric_documents');
    await queryRunner.query('DROP TABLE anthropometric_results');
    await queryRunner.query('DROP TABLE anthropometric_measurements');
    await queryRunner.query('DROP TABLE anthropometric_assessment_versions');
    await queryRunner.query('DROP TABLE anthropometric_assessments');
    await queryRunner.query('DROP FUNCTION anthropometry_guard_document()');
    await queryRunner.query('DROP FUNCTION anthropometry_guard_value()');
    await queryRunner.query('DROP FUNCTION anthropometry_guard_version()');
    await queryRunner.query('DROP FUNCTION anthropometry_guard_assessment()');
    await queryRunner.query('DROP TYPE anthropometry_pdf_status');
    await queryRunner.query('DROP TYPE anthropometry_calculation_status');
    await queryRunner.query('DROP TYPE anthropometry_protocol');
    await queryRunner.query('DROP TYPE anthropometry_equation_sex');
    await queryRunner.query('DROP TYPE anthropometry_assessment_status');
  }
}
