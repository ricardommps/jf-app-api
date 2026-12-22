import { FinishedService } from '../../finished/finished.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { GarminActivityFiles } from './garmin-files.service';
import {
  GarminActivityListDto,
  GarminFinalizeDto,
  GarminMatchDto,
} from './garmin-activity.dto';
import {
  formValues,
  isRunning,
  mergeMetrics,
  Metrics,
} from './garmin-activity.model';

@Injectable()
export class GarminActivitiesService {
  constructor(
    private readonly db: DataSource,
    private readonly files: GarminActivityFiles,
    @Optional() private readonly finished?: FinishedService,
  ) {}

  private async customer(
    id: number,
    m: DataSource | EntityManager = this.db,
    lock = false,
  ) {
    const [c] = await m.query(
      `SELECT id,user_id,name FROM customer WHERE id=$1 AND active AND type_user=1 ${lock ? 'FOR UPDATE' : ''}`,
      [id],
    );
    if (!c) throw new ForbiddenException('GARMIN_STUDENT_UNAVAILABLE');
    return c;
  }
  private async row(
    customerId: number,
    id: string,
    m: DataSource | EntityManager = this.db,
    lock = false,
  ) {
    const [a] = await m.query(
      `SELECT a.*, a.activity_date::text AS activity_date, j.state AS file_state FROM garmin_activities a
      LEFT JOIN garmin_activity_file_jobs j ON j.activity_id=a.id WHERE a.id=$1 AND a.customer_id=$2 ${lock ? 'FOR UPDATE OF a' : ''}`,
      [id, customerId],
    );
    if (!a) throw new NotFoundException('GARMIN_ACTIVITY_NOT_FOUND');
    return a;
  }
  private view(a: any) {
    const metrics = mergeMetrics(a.summary_metrics, a.fit_metrics);
    const rpe = a.recorded_rpe == null ? null : Number(a.recorded_rpe);
    return {
      id: a.id,
      providerActivityId: a.provider_activity_id,
      name: a.activity_name,
      type: a.activity_type,
      startedAt: a.started_at,
      date: a.activity_date,
      deviceName: a.device_name,
      attribution: a.device_name ? `Garmin ${a.device_name}` : 'Garmin',
      metrics,
      recordedRpe: rpe,
      workoutFeel: a.workout_feel == null ? null : Number(a.workout_feel),
      fileStatus: a.file_state ?? 'not_received',
      ready: !!a.started_at && isRunning(a.activity_type),
      prefill: {
        ...formValues(metrics, rpe),
        executionDay: a.started_at,
        link: `https://connect.garmin.com/modern/activity/${a.provider_activity_id}`,
        comments: null,
      },
    };
  }
  async list(customerId: number, q: GarminActivityListDto) {
    await this.customer(customerId);
    const [count] = await this.db.query(
      'SELECT count(*)::int AS total FROM garmin_activities WHERE customer_id=$1',
      [customerId],
    );
    const rows = await this.db.query(
      `SELECT a.*,a.activity_date::text AS activity_date,j.state AS file_state FROM garmin_activities a LEFT JOIN garmin_activity_file_jobs j ON j.activity_id=a.id
      WHERE a.customer_id=$1 ORDER BY a.started_at DESC NULLS LAST,a.id LIMIT $2 OFFSET $3`,
      [customerId, q.pageSize, (q.page - 1) * q.pageSize],
    );
    return {
      items: rows.map((a) => this.view(a)),
      total: count.total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }
  async get(customerId: number, id: string) {
    await this.customer(customerId);
    return this.view(await this.row(customerId, id));
  }
  async match(customerId: number, dto: GarminMatchDto) {
    await this.customer(customerId);
    this.validateWorkoutId(dto.workoutId, dto.workoutSource);
    const table = dto.workoutSource;
    const [w] = await this.db.query(
      `SELECT w.finished, EXISTS(SELECT 1 FROM finished f WHERE ${table === 'workouts' ? 'f.workouts_id' : 'f.workout_id'}=w.id) AS has_execution,
       w.date_published::date::text AS primary_date,
       w.workout_date_other::date::text AS alternative_date
       FROM ${table} w JOIN program p ON p.id=w.program_id
       WHERE w.id=$1 AND p.customer_id=$2 AND p.hide IS NOT TRUE
       AND w.running AND w.published AND w.hide IS NOT TRUE`,
      [dto.workoutId, customerId],
    );
    if (!w) throw new NotFoundException('GARMIN_WORKOUT_NOT_FOUND');
    const [connection] = await this.db.query(
      `SELECT customer_id FROM garmin_connections WHERE customer_id=$1
       AND status='connected' AND permissions ? 'ACTIVITY_EXPORT'`,
      [customerId],
    );
    const dates = [
      ...new Set(
        (dto.executionDate
          ? [dto.executionDate]
          : [w.primary_date, w.alternative_date]
        ).filter(Boolean),
      ),
    ];
    const empty = {
      items: [],
      total: 0,
      page: dto.page,
      pageSize: dto.pageSize,
      matchedDate: null,
      primaryDate: w.primary_date,
      alternativeDate: w.alternative_date,
      workoutSource: dto.workoutSource,
      connected: !!connection,
    };
    if (!connection || !dates.length || w.finished || w.has_execution)
      return empty;
    // activity_date is the Garmin local calendar day, never the server UTC day.
    // Exclude already linked activities and other sports before choosing the day.
    const filter = `a.customer_id=$1 AND a.activity_date=ANY($2::date[])
      AND a.started_at IS NOT NULL AND a.activity_type=ANY($3::text[])
      AND NOT EXISTS(SELECT 1 FROM finished f WHERE f.garmin_activity_id=a.id)`;
    const types = dto.outdoor
      ? ['RUNNING', 'TRAIL_RUNNING', 'TRACK_RUNNING', 'ULTRA_RUN']
      : ['TREADMILL_RUNNING', 'INDOOR_RUNNING', 'VIRTUAL_RUN'];
    const counts = await this.db.query(
      `SELECT a.activity_date::text AS date,count(*)::int AS total
       FROM garmin_activities a WHERE ${filter} GROUP BY a.activity_date`,
      [customerId, dates, types],
    );
    const matchedDate = dates.find((date) =>
      counts.some((c) => c.date === date),
    );
    if (!matchedDate) return empty;
    const rows = await this.db.query(
      `SELECT a.*,a.activity_date::text AS activity_date,j.state AS file_state
       FROM garmin_activities a LEFT JOIN garmin_activity_file_jobs j ON j.activity_id=a.id
       WHERE ${filter} ORDER BY a.started_at DESC,a.id LIMIT $4 OFFSET $5`,
      [
        customerId,
        [matchedDate],
        types,
        dto.pageSize,
        (dto.page - 1) * dto.pageSize,
      ],
    );
    return {
      ...empty,
      matchedDate,
      total: counts.find((c) => c.date === matchedDate).total,
      items: rows.map((a) => this.view(a)),
    };
  }
  private validateWorkoutId(id: string, source: 'workouts' | 'workout') {
    if (!['workouts', 'workout'].includes(source))
      throw new BadRequestException('GARMIN_INVALID_WORKOUT_ID');
    if (
      source === 'workouts'
        ? !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            id,
          )
        : !/^[1-9][0-9]{0,8}$/.test(id)
    )
      throw new BadRequestException('GARMIN_INVALID_WORKOUT_ID');
  }
  async finalize(customerId: number, id: string, dto: GarminFinalizeDto) {
    this.validateWorkoutId(dto.workoutId, dto.workoutSource);
    const result = await this.db.transaction(async (m) => {
      await this.customer(customerId, m, true);
      const a = await this.row(customerId, id, m, true);
      const [existing] = await m.query(
        'SELECT id,workouts_id,workout_id FROM finished WHERE garmin_activity_id=$1',
        [id],
      );
      if (existing) {
        if (
          String(
            dto.workoutSource === 'workouts'
              ? existing.workouts_id
              : existing.workout_id,
          ) !== dto.workoutId
        )
          throw new ConflictException('GARMIN_ACTIVITY_ALREADY_LINKED');
        return { finishedId: existing.id, alreadyFinalized: true };
      }
      if (!a.started_at || !a.activity_date || !isRunning(a.activity_type))
        throw new ConflictException('GARMIN_ACTIVITY_NOT_READY');
      // Table choice is a closed enum, never interpolate arbitrary input.
      const table = dto.workoutSource === 'workout' ? 'workout' : 'workouts';
      const [w] = await m.query(
        `SELECT w.*,COALESCE(w.workout_date_other,w.date_published)::date::text AS scheduled_date
        FROM ${table} w JOIN program p ON p.id=w.program_id WHERE w.id=$1 AND p.customer_id=$2 AND p.hide IS NOT TRUE FOR UPDATE OF w`,
        [dto.workoutId, customerId],
      );
      if (!w) throw new NotFoundException('GARMIN_WORKOUT_NOT_FOUND');
      if (
        !w.published ||
        w.hide ||
        !w.running ||
        w.finished ||
        !w.scheduled_date ||
        (dto.executionDate
          ? dto.executionDate !== a.activity_date
          : w.scheduled_date > a.activity_date)
      )
        throw new ConflictException('GARMIN_WORKOUT_NOT_ELIGIBLE');
      const [prior] = await m.query(
        `SELECT id FROM finished WHERE ${table === 'workouts' ? 'workouts_id' : 'workout_id'}=$1 LIMIT 1`,
        [dto.workoutId],
      );
      if (prior)
        throw new ConflictException('GARMIN_WORKOUT_ALREADY_FINALIZED');
      const [consent] = await m.query(
        `SELECT customer_id FROM garmin_connections WHERE customer_id=$1 AND status='connected' AND permissions ? 'ACTIVITY_EXPORT'`,
        [customerId],
      );
      if (!consent)
        throw new ForbiddenException('GARMIN_ACTIVITY_PERMISSION_REQUIRED');
      const metrics: Metrics = mergeMetrics(a.summary_metrics, a.fit_metrics);
      for (const key of [
        'distanceMeters',
        'timerSeconds',
        'paceSecondsPerKm',
      ] as const)
        if (Object.prototype.hasOwnProperty.call(dto, key))
          metrics[key] = dto[key];
      const recorded = a.recorded_rpe == null ? null : Number(a.recorded_rpe);
      const rpe = Object.prototype.hasOwnProperty.call(dto, 'rpe')
        ? dto.rpe
        : recorded;
      const form = formValues(metrics, rpe ?? null);
      const fields = {
        workouts_id: table === 'workouts' ? dto.workoutId : null,
        workout_id: table === 'workout' ? dto.workoutId : null,
        // execution_day is the calendar date selected in the form, as in
        // manual completion. The precise start instant remains on the activity.
        execution_day: dto.executionDate
          ? `${dto.executionDate} 12:00:00.00`
          : new Date(a.started_at).toISOString(),
        source: 'garmin',
        external_id: null,
        garmin_activity_id: id,
        garmin_device_name: a.device_name,
        garmin_recorded_rpe: recorded,
        garmin_workout_feel: a.workout_feel,
        link: `https://connect.garmin.com/modern/activity/${a.provider_activity_id}`,
        distance_in_meters: form.distanceInMeters,
        duration_in_seconds: form.durationInSeconds,
        pace_in_seconds: form.paceInSeconds,
        rpe: rpe ?? null,
        trimp:
          form.durationInSeconds == null || rpe == null
            ? null
            : Number(((form.durationInSeconds / 60) * rpe).toFixed(2)),
        average_heartrate: metrics.averageHeartRate ?? null,
        max_heartrate: metrics.maxHeartRate ?? null,
        average_cadence: metrics.averageCadence ?? null,
        elapsed_time_in_seconds: metrics.elapsedSeconds ?? null,
        total_elevation_gain: metrics.ascentMeters ?? null,
        calories: metrics.calories ?? null,
        start_latitude: metrics.startLatitude ?? null,
        start_longitude: metrics.startLongitude ?? null,
        outdoor: dto.outdoor ?? a.activity_type !== 'TREADMILL_RUNNING',
        unrealized: false,
        check_list: '[]',
        ...(dto.intensities
          ? {
              intensities: dto.intensities.map(String),
              unitmeasurement: dto.unitMeasurement ?? 'pace',
              warm_up_duration: dto.warmUpDuration ?? null,
              warm_up_intensities: dto.warmUpIntensities ?? null,
              cool_down_duration: dto.coolDownDuration ?? null,
              cool_down_intensities: dto.coolDownIntensities ?? null,
            }
          : {}),
      };
      const keys = Object.keys(fields);
      const [saved] = await m.query(
        `INSERT INTO finished (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`,
        Object.values(fields),
      );
      await m.query(
        `UPDATE ${table} SET finished=TRUE,unrealized=FALSE,updated_at=now() WHERE id=$1`,
        [dto.workoutId],
      );
      if (dto.comments?.trim())
        await m.query(
          `INSERT INTO comments(finished_id,author_id,content,is_admin,read) VALUES($1,$2,$3,FALSE,FALSE)`,
          [saved.id, customerId, dto.comments.trim()],
        );
      return { finishedId: saved.id, alreadyFinalized: false };
    });
    if (!result.alreadyFinalized)
      await this.finished?.notifyTeacherWhenStudentCompletesRunningWorkouts(
        customerId,
        result.finishedId,
        { running: true },
      );
    return result;
  }
}
