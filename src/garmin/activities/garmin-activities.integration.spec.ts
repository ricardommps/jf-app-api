import { FinishedService } from '../../finished/finished.service';
import { ConfigService } from '@nestjs/config';
import { parse } from 'dotenv';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import axios from 'axios';
import { CreateGarminConnections1797408000000 } from '../../migration/1797408000000-CreateGarminConnections';
import { CreateGarminActivities1797494400000 } from '../../migration/1797494400000-CreateGarminActivities';
import { GarminConfig } from '../garmin.config';
import { GarminCrypto } from '../garmin.crypto';
import { GarminActivityIngestion } from './garmin-ingestion.service';
import { GarminActivityFiles } from './garmin-files.service';
import { GarminFitDecoder } from './garmin-fit.decoder';
import { GarminActivitiesService } from './garmin-activities.service';
import { GarminActivityConsent } from './garmin-activity-consent';

const suite = process.env.GARMIN_DB_TEST === '1' ? describe : describe.skip;
suite('Garmin activities PostgreSQL integration (synthetic only)', () => {
  let db: DataSource,
    admin: DataSource,
    ingestion: GarminActivityIngestion,
    service: GarminActivitiesService,
    files: GarminActivityFiles;
  const schema = `garmin_activity_test_${randomBytes(6).toString('hex')}`;
  const decoder = { decode: jest.fn() };
  const finished = {
    notifyTeacherWhenStudentCompletesRunningWorkouts: jest.fn(),
  };
  const day = '2026-12-16';
  const start = Date.parse(day + 'T10:00:00Z') / 1000;
  const summary = {
    userId: 'synthetic-user',
    activityId: '12345678901',
    activityType: 'RUNNING',
    deviceName: 'Synthetic watch',
    startTimeInSeconds: start,
    startTimeOffsetInSeconds: -10800,
    distanceInMeters: 10000,
    durationInSeconds: 3000,
    averagePaceInMinutesPerKilometer: 5,
  };
  const callback =
    'https://apis.garmin.com/wellness-api/rest/activityFile?id=synthetic&token=synthetic';
  beforeAll(async () => {
    const e = parse(
      readFileSync(resolve(__dirname, '../../../.env.development.local')),
    );
    if (!['localhost', '127.0.0.1', '::1'].includes(e.DB_HOST))
      throw Error('LOCAL database required');
    const options = {
      type: 'postgres' as const,
      host: e.DB_HOST,
      port: Number(e.DB_PORT),
      username: e.DB_USERNAME,
      password: e.DB_PASSWORD,
      database: e.DB_DATABASE,
      ssl: false,
    };
    admin = await new DataSource(options).initialize();
    await admin.query(`CREATE SCHEMA ${schema}`);
    db = await new DataSource({
      ...options,
      extra: { options: `-c search_path=${schema}`, max: 6 },
    }).initialize();
    await db.query(
      `CREATE TABLE customer(id integer PRIMARY KEY,active boolean,type_user integer,user_id integer,name text)`,
    );
    // Copy structure, never data; replace ALL serial defaults with isolated sequences.
    for (const table of [
      'finished',
      'workouts',
      'workout',
      'program',
      'comments',
      'notifications',
    ]) {
      await db.query(
        `CREATE TABLE ${schema}.${table} (LIKE public.${table} INCLUDING DEFAULTS)`,
      );
      if (table !== 'workouts') {
        await db.query(`CREATE SEQUENCE ${schema}.${table}_isolated_seq`);
        await db.query(
          `ALTER TABLE ${schema}.${table} ALTER COLUMN id SET DEFAULT nextval('${schema}.${table}_isolated_seq')`,
        );
      }
    }
    // The local database may already have the activity migration applied.
    // Restore only the isolated fixture to its pre-migration shape.
    await db.query(
      `ALTER TABLE ${schema}.finished
       DROP COLUMN IF EXISTS garmin_activity_id,
       DROP COLUMN IF EXISTS garmin_device_name,
       DROP COLUMN IF EXISTS garmin_recorded_rpe,
       DROP COLUMN IF EXISTS garmin_workout_feel`,
    );
    const runner = db.createQueryRunner();
    await runner.connect();
    await new CreateGarminConnections1797408000000().up(runner);
    await new CreateGarminActivities1797494400000().up(runner);
    await runner.release();
    const crypto = new GarminCrypto(
      new GarminConfig(
        new ConfigService({
          GARMIN_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
        }),
      ),
    );
    ingestion = new GarminActivityIngestion(db, crypto);
    files = new GarminActivityFiles(
      db,
      crypto,
      decoder as unknown as GarminFitDecoder,
    );
    service = new GarminActivitiesService(
      db,
      files,
      finished as unknown as FinishedService,
    );
  });
  beforeEach(async () => {
    jest.restoreAllMocks();
    decoder.decode.mockReset();
    finished.notifyTeacherWhenStudentCompletesRunningWorkouts.mockReset();
    await db.query(
      `TRUNCATE ${['finished', 'garmin_activity_file_jobs', 'garmin_activities', 'garmin_connections', 'garmin_oauth_attempts', 'customer', 'workouts', 'workout', 'program', 'comments', 'notifications'].map((t) => schema + '.' + t).join(',')} CASCADE`,
    );
    await db.query(
      "INSERT INTO customer VALUES(2,true,1,10,'Synthetic student'),(3,true,1,11,'Other student')",
    );
    await db.query(
      `INSERT INTO garmin_connections(customer_id,garmin_user_id,access_expires_at,refresh_expires_at,permissions) VALUES(2,'synthetic-user',now(),now(),'["ACTIVITY_EXPORT"]')`,
    );
    await db.query(
      "INSERT INTO program(id,customer_id,name,difficulty_level,active,hide) VALUES(1,2,'Synthetic','test',true,false),(2,3,'Other','test',true,false)",
    );
  });
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.destroy();
    }
  });
  const ingest = () => ingestion.ingest({ activities: [summary] });
  const activity = async () =>
    (await db.query('SELECT * FROM garmin_activities WHERE customer_id=2'))[0];
  async function workout(date = day, programId = 1) {
    const id = randomUUID();
    await db.query(
      "INSERT INTO workouts(id,program_id,title,date_published,published,hide,running,finished) VALUES($1,$2,'Synthetic run',$3,true,false,true,false)",
      [id, programId, date],
    );
    return id;
  }
  async function file() {
    await ingestion.ingest({
      activityFiles: [{ ...summary, fileType: 'FIT', callbackURL: callback }],
    });
  }
  it('normalizes nested details and is idempotent across delivery order', async () => {
    await file();
    await ingestion.ingest({
      activityDetails: [{ userId: summary.userId, summary }],
    });
    await ingest();
    await file();
    const [counts] = await db.query(
      'SELECT (SELECT count(*) FROM garmin_activities)::int AS activities,(SELECT count(*) FROM garmin_activity_file_jobs)::int AS jobs',
    );
    expect(counts).toEqual({ activities: 1, jobs: 1 });
    expect((await activity()).summary_metrics.distanceMeters).toBe(10000);
  });
  it('ignores unknown users and revoked permissions', async () => {
    expect(
      await ingestion.ingest({
        activities: [{ ...summary, userId: 'unknown' }],
      }),
    ).toMatchObject({ accepted: 0, ignored: 1 });
    await db.query("UPDATE garmin_connections SET permissions='[]'");
    expect(await ingest()).toMatchObject({ accepted: 0, ignored: 1 });
  });
  it('keeps measurements absent and does not leak ownership via resolve', async () => {
    await ingestion.ingest({
      activities: [
        {
          userId: summary.userId,
          activityId: summary.activityId,
          activityType: 'RUNNING',
          startTimeInSeconds: start,
        },
      ],
    });
    const a = await activity();
    expect((await service.get(2, a.id)).prefill.rpe).toBeNull();
    expect((await service.get(2, a.id)).metrics.distanceMeters).toBeNull();
    await expect(service.get(3, a.id)).rejects.toThrow(
      'GARMIN_ACTIVITY_NOT_FOUND',
    );
    expect(
      await service.resolve(
        3,
        'https://connect.garmin.com/modern/activity/' + summary.activityId,
      ),
    ).toMatchObject({ status: 'pending_sync' });
  });
  it('offers same-day and overdue, honors rescheduling and excludes hidden/future/other students', async () => {
    await ingest();
    const a = await activity();
    const today = await workout();
    expect(
      (await service.candidates(2, a.id, { page: 1, pageSize: 30 })).autoSelect
        .id,
    ).toBe(today);
    const overdue = await workout('2025-12-31');
    await workout('2026-12-17');
    await workout(day, 2);
    await db.query('UPDATE workouts SET workout_date_other=$2 WHERE id=$1', [
      overdue,
      '2026-12-15',
    ]);
    const result = await service.candidates(2, a.id, { page: 1, pageSize: 30 });
    expect(result.total).toBe(2);
    expect(result.autoSelect).toBeNull();
    expect(result.items[1].date).toBe('2026-12-15');
  });
  it('requires selection for a single overdue workout', async () => {
    await ingest();
    const a = await activity();
    await workout('2026-12-13');
    expect(
      (await service.candidates(2, a.id, { page: 1, pageSize: 30 })).autoSelect,
    ).toBeNull();
  });
  it('finalizes atomically, respects manual RPE, keeps scheduled date and is idempotent under concurrency', async () => {
    await ingest();
    const a = await activity();
    const id = await workout('2026-12-13');
    await db.query(
      'UPDATE garmin_activities SET recorded_rpe=6.5,workout_feel=80 WHERE id=$1',
      [a.id],
    );
    const dto = {
      workoutId: id,
      workoutSource: 'workouts' as const,
      rpe: 4,
      comments: 'Synthetic comment',
    };
    const results = await Promise.all([
      service.finalize(2, a.id, dto),
      service.finalize(2, a.id, dto),
    ]);
    expect(results[0].finishedId).toBe(results[1].finishedId);
    await service.finalize(2, a.id, { ...dto, rpe: 9 });
    const [f] = await db.query('SELECT * FROM finished');
    expect(f.rpe).toBe('4.0');
    expect(Number(f.trimp)).toBe(200);
    expect(f.garmin_recorded_rpe).toBe('6.5');
    expect(f.distance_in_meters).toBe('1000.00');
    expect(f.pace_in_seconds).toBe('500.00');
    expect(f.source).toBe('garmin');
    expect(f.execution_day).toBe(day + 'T10:00:00.000Z');
    expect((await db.query('SELECT count(*)::int n FROM comments'))[0].n).toBe(
      1,
    );
    expect(
      finished.notifyTeacherWhenStudentCompletesRunningWorkouts,
    ).toHaveBeenCalledTimes(1);
    const other = await workout();
    await expect(
      service.finalize(2, a.id, {
        workoutId: other,
        workoutSource: 'workouts',
      }),
    ).rejects.toThrow('GARMIN_ACTIVITY_ALREADY_LINKED');
  });
  it('rejects a workout from another student and future workouts', async () => {
    await ingest();
    const a = await activity();
    const foreign = await workout(day, 2),
      future = await workout('2026-12-17');
    await expect(
      service.finalize(2, a.id, {
        workoutId: foreign,
        workoutSource: 'workouts',
      }),
    ).rejects.toThrow('GARMIN_WORKOUT_NOT_FOUND');
    await expect(
      service.finalize(2, a.id, {
        workoutId: future,
        workoutSource: 'workouts',
      }),
    ).rejects.toThrow('GARMIN_WORKOUT_NOT_ELIGIBLE');
  });
  it('downloads once, saves nullable subjective data and clears one-use credentials', async () => {
    await ingest();
    await file();
    const get = jest
      .spyOn(axios, 'get')
      .mockResolvedValue({ data: Buffer.from('synthetic fit') });
    decoder.decode.mockResolvedValue({
      metrics: { distanceMeters: 10000 },
      rpe: 6.5,
      feel: 80,
    });
    await files.process(2);
    await files.process(2);
    expect(get).toHaveBeenCalledTimes(1);
    expect((await activity()).recorded_rpe).toBe('6.5');
    const [job] = await db.query('SELECT * FROM garmin_activity_file_jobs');
    expect(job).toMatchObject({
      state: 'ready',
      callback_encrypted: '',
      file_encrypted: null,
    });
    expect(get.mock.calls[0][1]).toMatchObject({
      maxRedirects: 0,
      proxy: false,
      timeout: 6000,
    });
  });
  it('revocation clears queued credentials and prevents downloads', async () => {
    await file();
    const get = jest.spyOn(axios, 'get');
    await db.transaction((m) => new GarminActivityConsent().revoke(m, 2));
    await files.process();
    expect(get).not.toHaveBeenCalled();
    expect(
      (
        await db.query(
          'SELECT state,callback_encrypted FROM garmin_activity_file_jobs',
        )
      )[0],
    ).toEqual({ state: 'unavailable', callback_encrypted: '' });
  });
  it('retains encrypted bytes across a parsing retry instead of downloading twice', async () => {
    await ingest();
    await file();
    const get = jest
      .spyOn(axios, 'get')
      .mockResolvedValue({ data: Buffer.from('synthetic fit') });
    decoder.decode
      .mockRejectedValueOnce(new Error('temporary decoder unavailable'))
      .mockResolvedValue({ metrics: {}, rpe: null, feel: null });
    await files.process(1);
    await db.query(
      "UPDATE garmin_activity_file_jobs SET retry_at=now()-interval '1 minute'",
    );
    await files.process(1);
    expect(get).toHaveBeenCalledTimes(1);
    expect(
      (await db.query('SELECT state FROM garmin_activity_file_jobs'))[0].state,
    ).toBe('ready');
  });
  it('marks expired one-use URLs unavailable and exhausts crashed final leases', async () => {
    await file();
    jest
      .spyOn(axios, 'get')
      .mockRejectedValue({ isAxiosError: true, response: { status: 410 } });
    await files.process(1);
    expect(
      (await db.query('SELECT state FROM garmin_activity_file_jobs'))[0].state,
    ).toBe('unavailable');
    await db.query(
      "UPDATE garmin_activity_file_jobs SET state='processing',attempts=5,leased_until=now()-interval '1 minute'",
    );
    await files.process();
    expect(
      (
        await db.query(
          'SELECT state,callback_encrypted FROM garmin_activity_file_jobs',
        )
      )[0],
    ).toMatchObject({ state: 'failed', callback_encrypted: '' });
  });
  it('supports legacy workouts, explicit nulls and a single activity per workout', async () => {
    await ingest();
    const a = await activity();
    await db.query(
      "INSERT INTO workout(id,program_id,name,date_published,published,hide,running,finished) VALUES(12,1,'Legacy run',$1,true,false,true,false)",
      [day],
    );
    await db.query('UPDATE garmin_activities SET recorded_rpe=7 WHERE id=$1', [
      a.id,
    ]);
    await service.finalize(2, a.id, {
      workoutId: '12',
      workoutSource: 'workout',
      rpe: null,
      distanceMeters: null,
    });
    const [f] = await db.query('SELECT * FROM finished');
    expect(f.rpe).toBeNull();
    expect(f.trimp).toBeNull();
    expect(f.distance_in_meters).toBeNull();
    expect(f.garmin_recorded_rpe).toBe('7.0');
    await ingestion.ingest({
      activities: [{ ...summary, activityId: '12345678902' }],
    });
    const [other] = await db.query(
      "SELECT id FROM garmin_activities WHERE provider_activity_id='12345678902'",
    );
    await expect(
      service.finalize(2, other.id, {
        workoutId: '12',
        workoutSource: 'workout',
      }),
    ).rejects.toThrow('GARMIN_WORKOUT_NOT_ELIGIBLE');
  });
  it('applies manual changes only to a known summary and rejects outdated revisions', async () => {
    await ingestion.ingest({
      activities: [
        { ...summary, summaryId: 'known', uploadTimeInSeconds: start + 100 },
      ],
    });
    await ingestion.ingest({
      manuallyUpdatedActivities: [
        {
          userId: summary.userId,
          summaryId: 'known',
          distanceInMeters: 9000,
          uploadTimeInSeconds: start + 200,
        },
      ],
    });
    await ingestion.ingest({
      activities: [
        { ...summary, summaryId: 'known', uploadTimeInSeconds: start + 100 },
      ],
    });
    expect((await activity()).summary_metrics.distanceMeters).toBe(9000);
    expect(
      await ingestion.ingest({
        manuallyUpdatedActivities: [
          {
            userId: summary.userId,
            summaryId: 'unknown',
            distanceInMeters: 8000,
          },
        ],
      }),
    ).toMatchObject({ ignored: 1 });
  });
  it('returns Garmin provenance and correct cadence through the existing activity details endpoint', async () => {
    await ingestion.ingest({
      activities: [{ ...summary, averageRunCadenceInStepsPerMinute: 174 }],
    });
    const a = await activity();
    const w = await workout();
    await db.query(
      'UPDATE garmin_activities SET recorded_rpe=6.5 WHERE id=$1',
      [a.id],
    );
    const saved = await service.finalize(2, a.id, {
      workoutId: w,
      workoutSource: 'workouts',
    });
    const legacy = new FinishedService(
      { manager: db } as any,
      null,
      { find: async () => [] } as any,
      null,
      null,
      null,
      null,
    );
    const details = await legacy.getActivitiesDetails(2, saved.finishedId);
    expect(details).toMatchObject({
      source: 'garmin',
      garminActivityId: a.id,
      garminRecordedRpe: 6.5,
      rpe: 6.5,
      attribution: 'Garmin Synthetic watch',
      metrics: {
        distanceInKm: 10,
        cadenceInStepsPerMinute: 174,
        paceInSeconds: 300,
      },
    });
  });
  it('rolls migration down/up and refuses to silently round a fractional PSE', async () => {
    await db.query('INSERT INTO finished(rpe) VALUES(6.5)');
    const runner = db.createQueryRunner();
    await runner.connect();
    try {
      await expect(
        new CreateGarminActivities1797494400000().down(runner),
      ).rejects.toThrow('Fractional PSE');
      await db.query('UPDATE finished SET rpe=6');
      await new CreateGarminActivities1797494400000().down(runner);
      await new CreateGarminActivities1797494400000().up(runner);
      expect((await db.query('SELECT rpe FROM finished'))[0].rpe).toBe('6.0');
    } finally {
      await runner.release();
    }
  });
});
