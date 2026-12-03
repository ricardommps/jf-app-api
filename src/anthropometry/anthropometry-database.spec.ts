import { randomBytes } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateAnthropometryTables1793642400000 } from '../migration/1793642400000-CreateAnthropometryTables';
import { AnthropometricAssessmentEntity } from './entities/anthropometric-assessment.entity';
import { AnthropometricAssessmentVersionEntity } from './entities/anthropometric-assessment-version.entity';
import { AnthropometricMeasurementEntity } from './entities/anthropometric-measurement.entity';
import { AnthropometricResultEntity } from './entities/anthropometric-result.entity';
import { AnthropometricDocumentEntity } from './entities/anthropometric-document.entity';
import {
  AnthropometryPdfStatus,
  PERIMETRY_KEYS,
  RESULT_UNITS,
  SKINFOLD_KEYS,
} from './entities/anthropometry.enums';

// Opt-in real PostgreSQL integration test. Never loads the application's .env files.
const databaseUrl = process.env.ANTHROPOMETRY_TEST_DATABASE_URL;
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase('Anthropometry database (isolated PostgreSQL schema)', () => {
  let dataSource: DataSource;
  let runner: QueryRunner;
  const schema = `anthropometry_test_${randomBytes(8).toString('hex')}`;
  const migration = new CreateAnthropometryTables1793642400000();
  const entities = [
    AnthropometricAssessmentEntity,
    AnthropometricAssessmentVersionEntity,
    AnthropometricMeasurementEntity,
    AnthropometricResultEntity,
    AnthropometricDocumentEntity,
  ];

  beforeAll(async () => {
    const url = new URL(databaseUrl);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      throw new Error(
        'Anthropometry integration tests require a local disposable PostgreSQL.',
      );
    }
    dataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      schema,
      entities: [`${__dirname}/../**/*.entity{.ts,.js}`],
      synchronize: false,
      migrationsRun: false,
      installExtensions: false,
    });
    await dataSource.initialize();
    runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.query(`CREATE SCHEMA "${schema}"`);
    await runner.query(`SET search_path TO "${schema}"`);
    await runner.query(
      'CREATE TABLE "user" (id serial PRIMARY KEY, name varchar NOT NULL)',
    );
    await runner.query(
      'CREATE TABLE customer (id serial PRIMARY KEY, name varchar NOT NULL)',
    );
    await migration.up(runner);
  }, 30000);

  afterAll(async () => {
    if (runner) {
      await runner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await runner.release();
    }
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  beforeEach(async () => {
    await runner.startTransaction();
    await runner.query(
      `INSERT INTO "user" (id, name) VALUES (1, 'Avaliador sintético')`,
    );
    await runner.query(
      `INSERT INTO customer (id, name) VALUES (1, 'Aluno sintético'), (2, 'Outro aluno sintético')`,
    );
  });
  afterEach(async () => {
    await runner.rollbackTransaction();
  });

  async function rejectsSql(
    sql: string,
    parameters: unknown[] = [],
    code = '23514',
  ) {
    await runner.query('SAVEPOINT expected_failure');
    let error: { code?: string } | undefined;
    try {
      await runner.query(sql, parameters);
    } catch (caught) {
      error = caught;
    }
    await runner.query('ROLLBACK TO SAVEPOINT expected_failure');
    await runner.query('RELEASE SAVEPOINT expected_failure');
    expect(error?.code).toBe(code);
  }

  async function draft() {
    const [assessment] = await runner.query(
      `INSERT INTO anthropometric_assessments (customer_id, created_by_id) VALUES (1,1) RETURNING id`,
    );
    const [version] = await runner.query(
      `INSERT INTO anthropometric_assessment_versions
      (assessment_id, customer_id, version, assessment_date, customer_name, evaluator_id, evaluator_name)
      VALUES ($1,1,1,'2026-10-15','Aluno sintético',1,'Avaliador sintético') RETURNING *`,
      [assessment.id],
    );
    return version;
  }

  async function values(versionId: number) {
    for (const key of PERIMETRY_KEYS) {
      await runner.query(
        `INSERT INTO anthropometric_measurements (assessment_version_id,key,value,unit) VALUES ($1,$2,70.25,'cm')`,
        [versionId, `perimetry.${key}`],
      );
    }
    for (const key of SKINFOLD_KEYS) {
      await runner.query(
        `INSERT INTO anthropometric_measurements (assessment_version_id,key,value,unit) VALUES ($1,$2,10.50,'mm')`,
        [versionId, `skinfolds.${key}`],
      );
    }
    // Synthetic persistence data only: this is not an approved scientific calculation.
    for (const [key, unit] of Object.entries(RESULT_UNITS)) {
      await runner.query(
        `INSERT INTO anthropometric_results
        (assessment_version_id,key,value,unit,status,method_version) VALUES ($1,$2,1.012345678901234,$3,'ready','test-only')`,
        [versionId, key, unit],
      );
    }
  }

  async function finalize(versionId: number) {
    await values(versionId);
    await runner.query(
      `UPDATE anthropometric_assessment_versions SET
      birth_date='2003-06-10', age_years=23, equation_sex='male', weight_kg=70.25, height_cm=175.50,
      protocol_code='jackson-pollock-3', protocol_version='test-only', scientific_snapshot='{"testOnly":true}',
      finalized_at=now(), status='finalized', revision=revision+1 WHERE id=$1`,
      [versionId],
    );
  }

  async function readyPdf(versionId: number) {
    const repo = runner.manager.getRepository(AnthropometricDocumentEntity);
    const document = await repo.save(
      repo.create({
        assessmentVersionId: versionId,
        templateVersion: 'test-v1',
        status: AnthropometryPdfStatus.PENDING,
      }),
    );
    expect(document.id).toMatch(/^[0-9a-f-]{36}$/);
    await runner.query(
      `UPDATE anthropometric_documents SET status='ready', storage_provider='test-private',
      storage_key='private/test.pdf', sha256=repeat('a',64), byte_size=1234, generated_at=now(), revision=revision+1 WHERE id=$1`,
      [document.id],
    );
    return document.id;
  }

  it('runs down/up and matches all entity columns to the migrated schema', async () => {
    await migration.down(runner);
    expect(
      await runner.query(
        `SELECT tablename FROM pg_tables WHERE schemaname=$1 AND tablename LIKE 'anthropometric_%'`,
        [schema],
      ),
    ).toHaveLength(0);
    expect(
      await runner.query(
        `SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=$1 AND t.typname LIKE 'anthropometry_%'`,
        [schema],
      ),
    ).toHaveLength(0);
    await migration.up(runner);
    for (const entity of entities) {
      const metadata = dataSource.getMetadata(entity);
      const table = await runner.getTable(`${schema}.${metadata.tableName}`);
      expect(table.columns.map((c) => c.name).sort()).toEqual(
        metadata.columns.map((c) => c.databaseName).sort(),
      );
      for (const relation of metadata.foreignKeys) {
        expect(
          table.foreignKeys.some(
            (fk) => fk.name === relation.name && fk.onDelete === 'RESTRICT',
          ),
        ).toBe(true);
      }
    }
  });

  it('stores all 24 measurements independently with numeric precision and civil dates', async () => {
    const version = await draft();
    await values(version.id);
    const rows = await runner.manager
      .getRepository(AnthropometricMeasurementEntity)
      .find({ where: { assessmentVersionId: version.id } });
    expect(rows).toHaveLength(24);
    expect(rows.find((r) => r.key === 'perimetry.waist').value).toBe('70.25');
    expect(rows.find((r) => r.key === 'skinfolds.calf').value).toBe('10.50');
    const result = await runner.manager
      .getRepository(AnthropometricResultEntity)
      .findOneBy({ assessmentVersionId: version.id, key: 'bodyDensity' });
    expect(result.value).toBe('1.012345678901234');
    const stored = await runner.manager
      .getRepository(AnthropometricAssessmentVersionEntity)
      .findOneBy({ id: version.id });
    expect(stored.assessmentDate).toBe('2026-10-15');
    expect(stored.birthDate).toBeNull();
    expect(stored.scientificSnapshot).toBeNull();
  });

  it('rejects zero, NaN, duplicate measurements, unknown keys and incompatible units', async () => {
    const version = await draft();
    for (const [key, value, unit] of [
      ['perimetry.waist', '0', 'cm'],
      ['perimetry.hip', 'NaN', 'cm'],
      ['unknown', '1', 'cm'],
      ['skinfolds.triceps', '10', 'cm'],
    ]) {
      await rejectsSql(
        `INSERT INTO anthropometric_measurements (assessment_version_id,key,value,unit) VALUES ($1,$2,$3,$4)`,
        [version.id, key, value, unit],
      );
    }
    await runner.query(
      `INSERT INTO anthropometric_measurements (assessment_version_id,key,value,unit) VALUES ($1,'perimetry.waist',80,'cm')`,
      [version.id],
    );
    await rejectsSql(
      `INSERT INTO anthropometric_measurements (assessment_version_id,key,value,unit) VALUES ($1,'perimetry.waist',81,'cm')`,
      [version.id],
      '23505',
    );
  });

  it('enforces student ownership, dates, protocol pairing and immutable assessment identity', async () => {
    const version = await draft();
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET customer_id=2, revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    await rejectsSql(
      `UPDATE anthropometric_assessments SET customer_id=2 WHERE id=$1`,
      [version.assessment_id],
    );
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET birth_date='2027-01-01',revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET protocol_code='guedes-1985',revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET birth_date='2003-06-10',age_years=24,revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    const [other] = await runner.query(
      `INSERT INTO anthropometric_assessments (customer_id,created_by_id) VALUES (2,1) RETURNING id`,
    );
    await rejectsSql(
      `INSERT INTO anthropometric_assessment_versions (assessment_id,customer_id,version,assessment_date,customer_name,evaluator_id,evaluator_name)
      VALUES ($1,1,1,'2026-10-15','Teste',1,'Teste')`,
      [other.id],
      '23503',
    );
  });

  it('preserves unavailable results as null and rejects false readiness or invalid units', async () => {
    const version = await draft();
    await runner.query(
      `INSERT INTO anthropometric_results (assessment_version_id,key,unit,status,reason)
      VALUES ($1,'bodyDensity','g/cm3','pending-validation','Protocolo pendente')`,
      [version.id],
    );
    const stored = await runner.manager
      .getRepository(AnthropometricResultEntity)
      .findOneBy({ assessmentVersionId: version.id, key: 'bodyDensity' });
    expect(stored.value).toBeNull();
    await rejectsSql(
      `INSERT INTO anthropometric_results (assessment_version_id,key,unit,status) VALUES ($1,'bmi','kg/m2','ready')`,
      [version.id],
    );
    await rejectsSql(
      `INSERT INTO anthropometric_results (assessment_version_id,key,unit,status,reason) VALUES ($1,'bmi','kg','missing-input','Sem peso')`,
      [version.id],
    );
    await rejectsSql(
      `INSERT INTO anthropometric_results (assessment_version_id,key,value,unit,status,method_version) VALUES ($1,'bodyFatPercentage',101,'%','ready','test')`,
      [version.id],
    );
  });

  it('supports compare-and-swap revisions and rejects an increment omitted by a writer', async () => {
    const version = await draft();
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET notes='Sem revisão' WHERE id=$1`,
      [version.id],
    );
    const updated = await runner.query(
      `UPDATE anthropometric_assessment_versions SET notes='Edição válida',revision=revision+1 WHERE id=$1 AND revision=1 RETURNING id`,
      [version.id],
    );
    expect(updated[0]).toHaveLength(1);
    const stale = await runner.query(
      `UPDATE anthropometric_assessment_versions SET notes='Edição antiga',revision=revision+1 WHERE id=$1 AND revision=1 RETURNING id`,
      [version.id],
    );
    expect(stale[0]).toHaveLength(0);
  });

  it('requires finalization before publication and freezes consolidated inputs and results', async () => {
    const version = await draft();
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET status='published',revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET status='finalized',finalized_at=now(),revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    await finalize(version.id);
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET notes='Alterado',revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    await rejectsSql(
      `UPDATE anthropometric_measurements SET value=99 WHERE assessment_version_id=$1`,
      [version.id],
    );
    await rejectsSql(
      `DELETE FROM anthropometric_results WHERE assessment_version_id=$1`,
      [version.id],
    );
    await rejectsSql(
      `INSERT INTO anthropometric_measurements (assessment_version_id,key,value,unit) VALUES ($1,'perimetry.waist',80,'cm')`,
      [version.id],
    );
    await rejectsSql(
      `DELETE FROM anthropometric_assessment_versions WHERE id=$1`,
      [version.id],
    );
  });

  it('requires its own ready PDF to publish and keeps storage keys out of default selects', async () => {
    const version = await draft();
    await rejectsSql(
      `INSERT INTO anthropometric_documents (assessment_version_id,template_version) VALUES ($1,'test')`,
      [version.id],
    );
    await finalize(version.id);
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET status='published',published_at=now(),is_visible_to_student=true,revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    const documentId = await readyPdf(version.id);
    await runner.query(
      `UPDATE anthropometric_assessment_versions SET status='published',published_at=now(),is_visible_to_student=true,revision=revision+1 WHERE id=$1`,
      [version.id],
    );
    const doc = await runner.manager
      .getRepository(AnthropometricDocumentEntity)
      .findOneBy({ id: documentId });
    expect(doc.storageKey).toBeUndefined();
    expect(doc.storageProvider).toBeUndefined();
    await rejectsSql(
      `UPDATE anthropometric_documents SET storage_key='other.pdf',revision=revision+1 WHERE id=$1`,
      [documentId],
    );
    await rejectsSql(`DELETE FROM anthropometric_documents WHERE id=$1`, [
      documentId,
    ]);
  });

  it('records PDF failure/retry attempts and requires complete ready metadata', async () => {
    const version = await draft();
    await finalize(version.id);
    const [doc] = await runner.query(
      `INSERT INTO anthropometric_documents (assessment_version_id,template_version) VALUES ($1,'test') RETURNING *`,
      [version.id],
    );
    await rejectsSql(
      `UPDATE anthropometric_documents SET status='ready',revision=revision+1 WHERE id=$1`,
      [doc.id],
    );
    await runner.query(
      `UPDATE anthropometric_documents SET status='failed',error_code='TEST_FAILURE',revision=revision+1 WHERE id=$1`,
      [doc.id],
    );
    await rejectsSql(
      `UPDATE anthropometric_documents SET status='pending',error_code=null,revision=revision+1 WHERE id=$1`,
      [doc.id],
    );
    await runner.query(
      `UPDATE anthropometric_documents SET status='pending',error_code=null,attempts=attempts+1,revision=revision+1 WHERE id=$1`,
      [doc.id],
    );
    const [retry] = await runner.query(
      `SELECT * FROM anthropometric_documents WHERE id=$1`,
      [doc.id],
    );
    expect(retry.attempts).toBe(2);
    expect(retry.revision).toBe(3);
  });

  it('preserves publication during reopening and allows only one visible version and one draft', async () => {
    const first = await draft();
    await finalize(first.id);
    await readyPdf(first.id);
    await runner.query(
      `UPDATE anthropometric_assessment_versions SET status='published',published_at=now(),is_visible_to_student=true,revision=revision+1 WHERE id=$1`,
      [first.id],
    );
    await runner.query(`UPDATE customer SET name='Nome novo' WHERE id=1`);
    const [second] = await runner.query(
      `INSERT INTO anthropometric_assessment_versions
      (assessment_id,customer_id,version,assessment_date,customer_name,evaluator_id,evaluator_name,source_version_id,reopen_reason)
      VALUES ($1,1,2,'2026-10-15','Nome novo',1,'Avaliador sintético',$2,'Correção sintética') RETURNING *`,
      [first.assessment_id, first.id],
    );
    await rejectsSql(
      `INSERT INTO anthropometric_assessment_versions
      (assessment_id,customer_id,version,assessment_date,customer_name,evaluator_id,evaluator_name,source_version_id,reopen_reason)
      VALUES ($1,1,3,'2026-10-15','Teste',1,'Teste',$2,'Teste')`,
      [first.assessment_id, first.id],
      '23505',
    );
    const [previous] = await runner.query(
      `SELECT customer_name,is_visible_to_student FROM anthropometric_assessment_versions WHERE id=$1`,
      [first.id],
    );
    expect(previous.customer_name).toBe('Aluno sintético');
    expect(previous.is_visible_to_student).toBe(true);
    await finalize(second.id);
    await readyPdf(second.id);
    await rejectsSql(
      `UPDATE anthropometric_assessment_versions SET status='published',published_at=now(),is_visible_to_student=true,revision=revision+1 WHERE id=$1`,
      [second.id],
      '23505',
    );
    await runner.query(
      `UPDATE anthropometric_assessment_versions SET is_visible_to_student=false,revision=revision+1 WHERE id=$1`,
      [first.id],
    );
    await runner.query(
      `UPDATE anthropometric_assessment_versions SET status='published',published_at=now(),is_visible_to_student=true,revision=revision+1 WHERE id=$1`,
      [second.id],
    );
    expect(
      await runner.query(
        `SELECT id FROM anthropometric_assessment_versions WHERE assessment_id=$1 AND is_visible_to_student=true`,
        [first.assessment_id],
      ),
    ).toEqual([{ id: second.id }]);
  });

  it('rejects reopening from another assessment and deletion of historical parents', async () => {
    const first = await draft();
    const second = await draft();
    await finalize(first.id);
    await finalize(second.id);
    await rejectsSql(
      `INSERT INTO anthropometric_assessment_versions
      (assessment_id,customer_id,version,assessment_date,customer_name,evaluator_id,evaluator_name,source_version_id,reopen_reason)
      VALUES ($1,1,2,'2026-10-15','Teste',1,'Teste',$2,'Teste')`,
      [second.assessment_id, first.id],
    );
    await rejectsSql(`DELETE FROM customer WHERE id=1`, [], '23503');
    await rejectsSql(`DELETE FROM "user" WHERE id=1`, [], '23503');
    await rejectsSql(
      `DELETE FROM anthropometric_assessments WHERE id=$1`,
      [first.assessment_id],
      '23503',
    );
  });
});
