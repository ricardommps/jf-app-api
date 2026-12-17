import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { GarminCrypto } from '../garmin.crypto';
import {
  activityId,
  fromSummary,
  localActivityDate,
  numberOrNull,
  text,
} from './garmin-activity.model';

const kinds = [
  'activities',
  'activityDetails',
  'manuallyUpdatedActivities',
  'activityFiles',
] as const;
type Event = { kind: (typeof kinds)[number]; value: Record<string, unknown> };
export function validateFileCallback(value: unknown): string {
  try {
    const url = new URL(String(value));
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'apis.garmin.com' ||
      url.port ||
      url.username ||
      url.password ||
      url.pathname !== '/wellness-api/rest/activityFile' ||
      !url.searchParams.get('id') ||
      !url.searchParams.get('token') ||
      url.hash
    )
      throw new Error();
    return url.toString();
  } catch {
    throw new BadRequestException('GARMIN_INVALID_FILE_CALLBACK');
  }
}

@Injectable()
export class GarminActivityIngestion {
  constructor(
    private readonly db: DataSource,
    private readonly crypto: GarminCrypto,
  ) {}

  private events(body: unknown): Event[] {
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new BadRequestException('GARMIN_INVALID_NOTIFICATION');
    const result: Event[] = [];
    for (const [kind, list] of Object.entries(body)) {
      if (
        !(kinds as readonly string[]).includes(kind) ||
        !Array.isArray(list) ||
        list.length > 200
      )
        throw new BadRequestException('GARMIN_INVALID_NOTIFICATION');
      for (const raw of list) {
        const item =
          kind === 'activityDetails' &&
          raw?.summary &&
          typeof raw.summary === 'object'
            ? { ...raw, ...raw.summary, userId: raw.userId }
            : raw;
        if (
          !item ||
          typeof item !== 'object' ||
          Array.isArray(item) ||
          typeof item.userId !== 'string' ||
          !/^[A-Za-z0-9_-]{1,128}$/.test(item.userId)
        )
          throw new BadRequestException('GARMIN_INVALID_NOTIFICATION');
        if (kind !== 'manuallyUpdatedActivities' || item.activityId != null)
          activityId(item.activityId);
        else if (!text(item.summaryId, 256))
          throw new BadRequestException('GARMIN_INVALID_ACTIVITY_ID');
        if (
          kind === 'activityFiles' &&
          String(item.fileType).toUpperCase() === 'FIT'
        )
          validateFileCallback(item.callbackURL);
        result.push({ kind: kind as Event['kind'], value: item });
      }
    }
    if (!result.length || result.length > 200)
      throw new BadRequestException('GARMIN_EMPTY_OR_OVERSIZED_NOTIFICATION');
    return result;
  }

  async ingest(body: unknown) {
    const events = this.events(body);
    let accepted = 0,
      ignored = 0;
    await this.db.transaction(async (manager) => {
      // Same customer lock order as OAuth, revocation and finalization.
      const users = [...new Set(events.map((e) => e.value.userId as string))];
      const connections = await manager.query(
        `SELECT g.customer_id, g.garmin_user_id FROM garmin_connections g
        JOIN customer c ON c.id=g.customer_id
        WHERE g.garmin_user_id=ANY($1::varchar[]) AND c.active=TRUE AND c.type_user=1
        ORDER BY g.customer_id`,
        [users],
      );
      for (const c of connections) {
        await manager.query('SELECT id FROM customer WHERE id=$1 FOR UPDATE', [
          c.customer_id,
        ]);
        const [current] = await manager.query(
          `SELECT * FROM garmin_connections WHERE customer_id=$1
          AND garmin_user_id=$2 AND status='connected' AND permissions ? 'ACTIVITY_EXPORT'`,
          [c.customer_id, c.garmin_user_id],
        );
        if (!current) {
          ignored += events.filter(
            (e) => e.value.userId === c.garmin_user_id,
          ).length;
          continue;
        }
        for (const event of events.filter(
          (e) => e.value.userId === c.garmin_user_id,
        )) {
          const done = await this.apply(
            manager,
            c.customer_id,
            c.garmin_user_id,
            event,
          );
          if (done) accepted++;
          else ignored++;
        }
      }
      ignored += events.filter(
        (e) => !connections.some((c) => c.garmin_user_id === e.value.userId),
      ).length;
    });
    return { received: true, accepted, ignored };
  }

  private async apply(
    m: EntityManager,
    customerId: number,
    userId: string,
    event: Event,
  ) {
    const s =
      event.kind === 'activityDetails' &&
      event.value.summary &&
      typeof event.value.summary === 'object'
        ? ({ ...event.value, ...(event.value.summary as object) } as Record<
            string,
            unknown
          >)
        : event.value;
    let id: string;
    if (s.activityId == null) {
      const [known] = await m.query(
        'SELECT provider_activity_id FROM garmin_activities WHERE customer_id=$1 AND summary_id=$2',
        [customerId, s.summaryId],
      );
      // Never associate a changed summary by approximate date/distance.
      if (!known) return false;
      id = known.provider_activity_id;
    } else id = activityId(s.activityId);
    if (
      event.kind === 'activityFiles' &&
      String(s.fileType).toUpperCase() !== 'FIT'
    )
      return false;
    const started = numberOrNull(s.startTimeInSeconds, 4102444800);
    const validStart =
      started !== null && started >= 946684800 ? started : null;
    const offset =
      typeof s.startTimeOffsetInSeconds === 'number' &&
      Number.isInteger(s.startTimeOffsetInSeconds) &&
      Math.abs(s.startTimeOffsetInSeconds) <= 86400
        ? s.startTimeOffsetInSeconds
        : null;
    const created = randomUUID();
    await m.query(
      `INSERT INTO garmin_activities
      (id,customer_id,garmin_user_id,provider_activity_id,activity_type,activity_name,device_name,started_at,activity_date,utc_offset_seconds)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT(customer_id,provider_activity_id) DO NOTHING`,
      [
        created,
        customerId,
        userId,
        id,
        text(s.activityType, 128),
        text(s.activityName, 512),
        text(s.deviceName, 256),
        validStart === null ? null : new Date(validStart * 1000),
        validStart === null ? null : localActivityDate(validStart, offset),
        offset,
      ],
    );
    const [activity] = await m.query(
      'SELECT id FROM garmin_activities WHERE customer_id=$1 AND provider_activity_id=$2 FOR UPDATE',
      [customerId, id],
    );
    if (event.kind === 'activityFiles') {
      const jobId = randomUUID();
      await m.query(
        `INSERT INTO garmin_activity_file_jobs(id,activity_id,callback_encrypted,expires_at)
        VALUES($1,$2,$3,now()+interval '23 hours') ON CONFLICT(activity_id) DO NOTHING`,
        [
          jobId,
          activity.id,
          this.crypto.encrypt(
            validateFileCallback(s.callbackURL),
            `activity-file:${customerId}:${activity.id}`,
          ),
        ],
      );
      return true;
    }
    const metrics = fromSummary(s);
    // Missing values do not erase a previously supplied metric on partial deliveries.
    const present = Object.fromEntries(
      Object.entries(metrics).filter(([, v]) => v !== null),
    );
    const revision = numberOrNull(s.uploadTimeInSeconds, 4102444800);
    await m.query(
      `UPDATE garmin_activities SET
      summary_id=COALESCE($2,summary_id), activity_type=COALESCE($3,activity_type),
      activity_name=COALESCE($4,activity_name), device_name=COALESCE($5,device_name),
      started_at=COALESCE($6,started_at), activity_date=COALESCE($7,activity_date),
      utc_offset_seconds=COALESCE($8,utc_offset_seconds), summary_metrics=summary_metrics || $9::jsonb,
      summary_received_at=now(), summary_revision_at=COALESCE($10,summary_revision_at), updated_at=now()
      WHERE id=$1 AND ($10::timestamptz IS NULL OR summary_revision_at IS NULL OR summary_revision_at <= $10)`,
      [
        activity.id,
        text(s.summaryId, 256),
        text(s.activityType, 128),
        text(s.activityName, 512),
        text(s.deviceName, 256),
        validStart === null ? null : new Date(validStart * 1000),
        validStart === null ? null : localActivityDate(validStart, offset),
        offset,
        JSON.stringify(present),
        revision === null ? null : new Date(revision * 1000),
      ],
    );
    return true;
  }
}
