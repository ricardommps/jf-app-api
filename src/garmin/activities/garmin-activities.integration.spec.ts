import { GarminService } from '../garmin.service';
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
  const access = { getValidAccessToken: jest.fn() };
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
      access as unknown as GarminService,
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
    access.getValidAccessToken
      .mockReset()
      .mockResolvedValue('synthetic-garmin-token');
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
  it('keeps measurements absent and does not leak ownership', async () => {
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
  });
  const match = (id: string, extra: object = {}) =>
    service.match(2, {
      workoutId: id,
      workoutSource: 'workouts',
      outdoor: true,
      page: 1,
      pageSize: 30,
      ...extra,
    });
  it('prioritizes the principal date even when an alternative date is populated', async () => {
    await ingest();
    const id = await workout();
    await db.query('UPDATE workouts SET workout_date_other=$2 WHERE id=$1', [
      id,
      '2026-12-17',
    ]);
    await ingestion.ingest({
      activities: [
        {
          ...summary,
          activityId: '12345678902',
          startTimeInSeconds: start + 86400,
        },
      ],
    });
    const found = await match(id);
    expect(found.matchedDate).toBe(day);
    expect(found.total).toBe(1);
    expect(found.items[0].providerActivityId).toBe(summary.activityId);
  });
  it('falls back to the alternative date and finalizes on the primary date despite a later alternative', async () => {
    await ingest();
    const id = await workout('2026-12-15');
    await db.query('UPDATE workouts SET workout_date_other=$2 WHERE id=$1', [
      id,
      day,
    ]);
    expect((await match(id)).matchedDate).toBe(day);
    await db.query(
      'UPDATE workouts SET date_published=$2,workout_date_other=$3 WHERE id=$1',
      [id, day, '2026-12-18'],
    );
    const a = await activity();
    const saved = await service.finalize(2, a.id, {
      workoutId: id,
      workoutSource: 'workouts',
      executionDate: day,
    });
    expect(saved.finishedId).toBeTruthy();
  });
  it('matches a received outdoor summary on the selected day even while its FIT file is retrying', async () => {
    await ingestion.ingest({
      activities: [
        {
          ...summary,
          distanceInMeters: 6426.46,
          durationInSeconds: 2401,
          averagePaceInMinutesPerKilometer: 6.225875,
        },
      ],
    });
    await file();
    await db.query("UPDATE garmin_activity_file_jobs SET state='retry'");
    const id = await workout('2026-12-13');
    const found = await match(id, { executionDate: day });
    expect(found.total).toBe(1);
    expect(found.matchedDate).toBe(day);
    expect(found.items[0]).toMatchObject({
      ready: true,
      fileStatus: 'retry',
      date: day,
      recordedRpe: null,
      metrics: { distanceMeters: 6426.46, timerSeconds: 2401 },
      prefill: {
        distanceInMeters: 643,
        durationInSeconds: 2401,
        paceInSeconds: 614,
        link: `https://connect.garmin.com/modern/activity/${summary.activityId}`,
      },
    });
  });
  it('matches an explicitly selected day, includes multiple runs and paginates', async () => {
    await ingest();
    await ingestion.ingest({
      activities: [
        {
          ...summary,
          activityId: '12345678902',
          startTimeInSeconds: start + 3600,
        },
      ],
    });
    const id = await workout('2026-12-13');
    const found = await match(id, { executionDate: day, pageSize: 1 });
    expect(found.total).toBe(2);
    expect(found.items).toHaveLength(1);
    const next = await match(id, { executionDate: day, pageSize: 1, page: 2 });
    expect(next.items[0].id).not.toBe(found.items[0].id);
    expect((await match(id, { executionDate: '2026-12-10' })).items).toEqual(
      [],
    );
  });
  it('matches treadmill/indoor separately from outdoor and saves indoor fields', async () => {
    await ingest();
    await ingestion.ingest({
      activities: [
        {
          ...summary,
          activityId: '12345678902',
          activityType: 'TREADMILL_RUNNING',
          distanceInMeters: undefined,
          durationInSeconds: undefined,
        },
      ],
    });
    const id = await workout();
    const indoor = await match(id, { outdoor: false });
    expect(indoor.total).toBe(1);
    expect(indoor.items[0].type).toBe('TREADMILL_RUNNING');
    expect(indoor.items[0].metrics.distanceMeters).toBeNull();
    const saved = await service.finalize(2, indoor.items[0].id, {
      workoutId: id,
      workoutSource: 'workouts',
      executionDate: day,
      outdoor: false,
      intensities: [500, 510],
      unitMeasurement: 'pace',
      warmUpDuration: 300,
    });
    const [f] = await db.query('SELECT * FROM finished WHERE id=$1', [
      saved.finishedId,
    ]);
    expect(f.outdoor).toBe(false);
    expect(f.distance_in_meters).toBeNull();
    expect(f.intensities).toEqual(['500', '510']);
    expect((await match(await workout(), { outdoor: false })).items).toEqual(
      [],
    );
  });
  it('enforces ownership, permission and excludes non-running activities', async () => {
    await ingest();
    await ingestion.ingest({
      activities: [
        { ...summary, activityId: '12345678902', activityType: 'CYCLING' },
      ],
    });
    const id = await workout();
    expect((await match(id)).total).toBe(1);
    await expect(match(await workout(day, 2))).rejects.toThrow(
      'GARMIN_WORKOUT_NOT_FOUND',
    );
    await db.query("UPDATE garmin_connections SET permissions='[]'");
    expect((await match(id)).items).toEqual([]);
    const [a] = await db.query(
      'SELECT id FROM garmin_activities WHERE provider_activity_id=$1',
      [summary.activityId],
    );
    await expect(
      service.finalize(2, a.id, {
        workoutId: id,
        workoutSource: 'workouts',
        executionDate: day,
      }),
    ).rejects.toThrow('GARMIN_ACTIVITY_PERMISSION_REQUIRED');
  });
  it('leaves completed manual workouts available for manual entry rather than attaching Garmin', async () => {
    await ingest();
    const id = await workout();
    await db.query('UPDATE workouts SET finished=true WHERE id=$1', [id]);
    expect((await match(id)).items).toEqual([]);
  });
  it('uses the local day when an activity starts after UTC midnight', async () => {
    await ingestion.ingest({
      activities: [
        {
          ...summary,
          startTimeInSeconds: Date.parse('2026-12-17T01:00:00Z') / 1000,
          startTimeOffsetInSeconds: -10800,
        },
      ],
    });
    const id = await workout();
    const found = await match(id);
    expect(found.matchedDate).toBe(day);
    expect(found.total).toBe(1);
    const saved = await service.finalize(2, found.items[0].id, {
      workoutId: id,
      workoutSource: 'workouts',
      executionDate: day,
    });
    const [f] = await db.query(
      'SELECT execution_day FROM finished WHERE id=$1',
      [saved.finishedId],
    );
    expect(f.execution_day.slice(0, 10)).toBe(day);
  });
  it('rejects finalization if the selected date differs from the Garmin local day', async () => {
    await ingest();
    const a = await activity();
    const id = await workout();
    await expect(
      service.finalize(2, a.id, {
        workoutId: id,
        workoutSource: 'workouts',
        executionDate: '2026-12-15',
      }),
    ).rejects.toThrow('GARMIN_WORKOUT_NOT_ELIGIBLE');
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
      headers: { Authorization: 'Bearer synthetic-garmin-token' },
    });
    expect(access.getValidAccessToken).toHaveBeenCalledWith(2);
  });
  it('retains a safe HTTP error code for failed file authentication without logging response secrets', async () => {
    await file();
    const get = jest.spyOn(axios, 'get').mockRejectedValue({
      isAxiosError: true,
      response: { status: 401, data: { message: 'private-payload' } },
      config: { headers: { Authorization: 'secret' }, url: callback },
    });
    await files.process(1);
    const [job] = await db.query(
      'SELECT state,error_code,file_encrypted FROM garmin_activity_file_jobs',
    );
    expect(job).toEqual({
      state: 'retry',
      error_code: 'GARMIN_FILE_HTTP_401',
      file_encrypted: null,
    });
    expect(get).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(job)).not.toContain('secret');
    expect(JSON.stringify(job)).not.toContain('private-payload');
  });
  it('does not download if a valid OAuth token cannot be obtained', async () => {
    await file();
    access.getValidAccessToken.mockRejectedValue(
      new Error('sensitive-token-error'),
    );
    const get = jest.spyOn(axios, 'get');
    await files.process(1);
    expect(get).not.toHaveBeenCalled();
    const [job] = await db.query(
      'SELECT state,error_code FROM garmin_activity_file_jobs',
    );
    expect(job).toEqual({
      state: 'retry',
      error_code: 'GARMIN_FILE_TOKEN_FAILED',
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
    expect(access.getValidAccessToken).toHaveBeenCalledTimes(1);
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
