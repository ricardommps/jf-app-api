import { Injectable } from '@nestjs/common';
import { waitUntil } from '@vercel/functions';
import axios from 'axios';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { GarminCrypto } from '../garmin.crypto';
import { GarminFitDecoder } from './garmin-fit.decoder';
import { validateFileCallback } from './garmin-ingestion.service';

@Injectable()
export class GarminActivityFiles {
  constructor(
    private readonly db: DataSource,
    private readonly crypto: GarminCrypto,
    private readonly decoder: GarminFitDecoder,
  ) {}

  schedule() {
    // The durable row survives cancelled/timed-out Vercel invocations.
    waitUntil(this.process(2).catch(() => undefined));
  }

  async process(limit = 2, customerId?: number, activityId?: string) {
    const deadline = Date.now() + 18000;
    let processed = 0;
    while (processed < limit && Date.now() < deadline - 7000) {
      const job = await this.claim(customerId, activityId);
      if (!job) break;
      await this.run(job);
      processed++;
    }
    return { processed };
  }

  private claim(customerId?: number, activityId?: string): Promise<any> {
    return this.db.transaction(async (m) => {
      await m.query(
        `UPDATE garmin_activity_file_jobs SET state='failed',callback_encrypted='',file_encrypted=NULL,lease_id=NULL,leased_until=NULL,error_code='GARMIN_RETRY_EXHAUSTED' WHERE state='processing' AND attempts>=5 AND leased_until<=now()`,
      );
      // Serialize only claims, across all serverless instances; cap below Starter's 50 downloads/min.
      await m.query(
        "SELECT pg_advisory_xact_lock(hashtext('foltz-garmin-file-rate'))",
      );
      const [rate] = await m.query(
        "SELECT count(*)::int AS n FROM garmin_activity_file_jobs WHERE last_attempt_at > now()-interval '1 minute'",
      );
      if (rate.n >= 45) return null;
      const [job] = await m.query(
        `SELECT j.*, a.customer_id,a.garmin_user_id,a.started_at FROM garmin_activity_file_jobs j
        JOIN garmin_activities a ON a.id=j.activity_id
        WHERE j.state IN ('pending','retry','processing') AND j.attempts < 5 AND j.retry_at <= now()
          AND (j.leased_until IS NULL OR j.leased_until <= now())
          AND ($1::int IS NULL OR a.customer_id=$1) AND ($2::uuid IS NULL OR a.id=$2)
        ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1`,
        [customerId ?? null, activityId ?? null],
      );
      if (!job) return null;
      const lease = randomUUID();
      await m.query(
        `UPDATE garmin_activity_file_jobs SET state='processing',lease_id=$2,
        leased_until=now()+interval '2 minutes', attempts=attempts+1,last_attempt_at=now(),updated_at=now() WHERE id=$1`,
        [job.id, lease],
      );
      return { ...job, lease_id: lease, attempts: job.attempts + 1 };
    });
  }

  private async authorized(
    job: any,
    executor: DataSource | EntityManager = this.db,
  ): Promise<boolean> {
    const [row] = await executor.query(
      `SELECT g.customer_id FROM garmin_connections g JOIN customer c ON c.id=g.customer_id
      WHERE g.customer_id=$1 AND g.garmin_user_id=$2 AND g.status='connected' AND g.permissions ? 'ACTIVITY_EXPORT'
      AND c.active=TRUE AND c.type_user=1`,
      [job.customer_id, job.garmin_user_id],
    );
    return !!row;
  }

  private async finish(
    job: any,
    state: string,
    error: string | null,
    executor: DataSource | EntityManager = this.db,
  ) {
    await executor.query(
      `UPDATE garmin_activity_file_jobs SET state=$3::varchar,error_code=$4,
      lease_id=NULL,leased_until=NULL, file_encrypted=CASE WHEN $3::varchar='retry' THEN file_encrypted ELSE NULL END,
      callback_encrypted=CASE WHEN $3::varchar IN ('ready','failed','unavailable') THEN '' ELSE callback_encrypted END,
      retry_at=now()+interval '1 minute',updated_at=now() WHERE id=$1 AND lease_id=$2`,
      [job.id, job.lease_id, state, error],
    );
  }

  private async run(job: any) {
    try {
      if (!(await this.authorized(job))) {
        await this.finish(job, 'unavailable', 'GARMIN_CONSENT_REVOKED');
        return;
      }
      let bytes: Buffer;
      if (job.file_encrypted) {
        bytes = Buffer.from(
          this.crypto.decrypt(
            job.file_encrypted,
            `fit:${job.customer_id}:${job.activity_id}`,
          ),
          'base64',
        );
      } else {
        if (new Date(job.expires_at).getTime() <= Date.now()) {
          await this.finish(job, 'unavailable', 'GARMIN_FILE_EXPIRED');
          return;
        }
        const url = validateFileCallback(
          this.crypto.decrypt(
            job.callback_encrypted,
            `activity-file:${job.customer_id}:${job.activity_id}`,
          ),
        );
        const response = await axios.get<ArrayBuffer>(url, {
          responseType: 'arraybuffer',
          timeout: 6000,
          maxRedirects: 0,
          maxContentLength: 4 * 1024 * 1024,
          maxBodyLength: 4 * 1024 * 1024,
          // No Foltz/Garmin bearer header, cookies, proxy or user-controlled destination.
          proxy: false,
        });
        bytes = Buffer.from(response.data);
        if (bytes.length > 4 * 1024 * 1024)
          throw new Error('GARMIN_FIT_TOO_LARGE');
        // Persist before parsing: callback URLs support a single download.
        await this.db.query(
          `UPDATE garmin_activity_file_jobs SET file_encrypted=$3,updated_at=now()
          WHERE id=$1 AND lease_id=$2`,
          [
            job.id,
            job.lease_id,
            this.crypto.encrypt(
              bytes.toString('base64'),
              `fit:${job.customer_id}:${job.activity_id}`,
            ),
          ],
        );
      }
      const result = await this.decoder.decode(bytes, job.started_at);
      await this.db.transaction(async (m) => {
        await m.query('SELECT id FROM customer WHERE id=$1 FOR UPDATE', [
          job.customer_id,
        ]);
        if (!(await this.authorized(job, m))) {
          await this.finish(job, 'unavailable', 'GARMIN_CONSENT_REVOKED', m);
          return;
        }
        const [current] = await m.query(
          'SELECT id FROM garmin_activity_file_jobs WHERE id=$1 AND lease_id=$2 FOR UPDATE',
          [job.id, job.lease_id],
        );
        if (!current) return;
        await m.query(
          `UPDATE garmin_activities SET fit_metrics=$2::jsonb,recorded_rpe=$3,workout_feel=$4,updated_at=now() WHERE id=$1`,
          [
            job.activity_id,
            JSON.stringify(result.metrics),
            result.rpe,
            result.feel,
          ],
        );
        await m.query(
          `UPDATE garmin_activity_file_jobs SET state='ready',file_encrypted=NULL,callback_encrypted='',
          lease_id=NULL,leased_until=NULL,error_code=NULL,updated_at=now() WHERE id=$1 AND lease_id=$2`,
          [job.id, job.lease_id],
        );
      });
    } catch (error) {
      // Never log Axios errors: the callback URL contains a one-use Garmin credential.
      const remote = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      const expired = remote === 404 || remote === 410;
      const invalid =
        error instanceof Error &&
        /^GARMIN_(INVALID_FIT|FIT_)/.test(error.message);
      await this.finish(
        job,
        expired
          ? 'unavailable'
          : invalid || job.attempts >= 5
            ? 'failed'
            : 'retry',
        expired
          ? 'GARMIN_FILE_UNAVAILABLE'
          : invalid
            ? (error as Error).message
            : 'GARMIN_FILE_PROCESSING_FAILED',
      );
    }
  }
}
