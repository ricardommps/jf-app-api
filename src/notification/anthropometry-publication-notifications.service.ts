import { Inject, Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { NotificationEntity } from '../entities/notification.entity';
import { FirebaseService } from '../firebase/firebase.service';
import { pushNotificationsDisabled } from '../firebase/push-policy';
import { AnthropometricAssessmentVersionEntity } from '../anthropometry/entities/anthropometric-assessment-version.entity';

export const ANTHROPOMETRY_PUSH_TRANSPORT = Symbol(
  'ANTHROPOMETRY_PUSH_TRANSPORT',
);
export const ANTHROPOMETRY_PUSH_TIMEOUT_MS = Symbol(
  'ANTHROPOMETRY_PUSH_TIMEOUT_MS',
);
export type AssessmentPushMessage = {
  title: string;
  body: string;
  data: { params: string };
};
export interface AssessmentPushTransport {
  send(
    customerId: string,
    message: AssessmentPushMessage,
    beforeDispatch: () => Promise<void>,
  ): Promise<number | undefined>;
}
@Injectable()
export class ExistingFirebasePushTransport implements AssessmentPushTransport {
  constructor(private readonly modules: ModuleRef) {}
  send(
    id: string,
    message: AssessmentPushMessage,
    beforeDispatch: () => Promise<void>,
  ) {
    return this.modules
      .get(FirebaseService, { strict: false })
      .sendNotificationNew(id, message, beforeDispatch);
  }
}
export const assessmentPublicationPayload = (
  v: AnthropometricAssessmentVersionEntity,
  eventId: string,
) => ({
  recipientId: v.customerId,
  recipientUserId: null,
  type: 'anthropometric-assessment',
  title: 'Avaliação disponível',
  content: 'Sua avaliação antropométrica já está disponível.',
  link: null,
  readAt: null,
  metadata: {
    event: 'assessment-published',
    assessmentId: v.assessmentId,
    assessmentVersion: v.version,
    publicationEventId: eventId,
    referenceDate: v.assessmentDate,
    icon: 'notification',
    actionLabel: 'Marcar como lida',
    actionKind: 'mark-as-read',
    openingContract: {
      status: 'pending-app-support',
      resourcePath: `/api/v2/anthropometry/me/assessments/${v.assessmentId}`,
    },
  },
});

@Injectable()
export class AnthropometryPublicationNotifications {
  private readonly logger = new Logger(
    AnthropometryPublicationNotifications.name,
  );
  constructor(
    private readonly db: DataSource,
    @Inject(ANTHROPOMETRY_PUSH_TRANSPORT)
    private readonly push: AssessmentPushTransport,
    @Inject(ANTHROPOMETRY_PUSH_TIMEOUT_MS) private readonly timeoutMs: number,
  ) {}
  async enqueue(m: EntityManager, v: AnthropometricAssessmentVersionEntity) {
    const key = `anthropometry:${v.assessmentId}:v${v.version}:published`;
    await m.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      key,
    ]);
    if (
      (
        await m.query(
          'SELECT id FROM anthropometry_notification_outbox WHERE event_key=$1',
          [key],
        )
      ).length
    )
      return;
    const id = randomUUID();
    const notification = await m
      .getRepository(NotificationEntity)
      .save(assessmentPublicationPayload(v, id));
    await m.query(
      `INSERT INTO anthropometry_notification_outbox(id,assessment_version_id,customer_id,notification_id,event_key) VALUES($1,$2,$3,$4,$5)`,
      [id, v.id, v.customerId, notification.id, key],
    );
  }
  private async locked(m: EntityManager, id: number, version: number) {
    const [event] = await m.query(
      `SELECT e.* FROM anthropometry_notification_outbox e JOIN anthropometric_assessment_versions v ON v.id=e.assessment_version_id WHERE v.assessment_id=$1 AND v.version=$2`,
      [id, version],
    );
    if (!event) return null;
    await m.query('SELECT id FROM customer WHERE id=$1 FOR UPDATE', [
      event.customer_id,
    ]);
    const [v] = await m.query(
      'SELECT status,is_visible_to_student FROM anthropometric_assessment_versions WHERE id=$1 FOR UPDATE',
      [event.assessment_version_id],
    );
    const [current] = await m.query(
      'SELECT * FROM anthropometry_notification_outbox WHERE id=$1 FOR UPDATE',
      [event.id],
    );
    const [notification] = await m.query(
      'SELECT recipient_id,recipient_user_id,type,read_at FROM notifications WHERE id=$1',
      [current.notification_id],
    );
    return {
      event: current,
      visible: v?.status === 'published' && v?.is_visible_to_student,
      notification,
    };
  }
  private async complete(
    m: EntityManager,
    eventId: string,
    status: string,
    code: string | null,
  ) {
    await m.query(
      `UPDATE anthropometry_notification_outbox SET push_status=$2,error_code=$3,claim_token=NULL,claim_until=NULL,completed_at=CURRENT_TIMESTAMP WHERE id=$1`,
      [eventId, status, code],
    );
  }
  private skip(
    job: Awaited<ReturnType<AnthropometryPublicationNotifications['locked']>>,
  ) {
    if (!job.visible) return 'PUBLICATION_SUPERSEDED';
    if (
      !job.notification ||
      job.notification.recipient_id !== job.event.customer_id ||
      job.notification.recipient_user_id !== null ||
      job.notification.type !== 'anthropometric-assessment'
    )
      return 'NOTIFICATION_UNAVAILABLE';
    if (job.notification.read_at) return 'NOTIFICATION_ALREADY_READ';
    if (pushNotificationsDisabled(process.env)) return 'PUSH_DISABLED';
    return null;
  }
  async deliverAfterCommit(id: number, version: number): Promise<void> {
    // Publication is already committed: delivery/storage outages never change its HTTP success.
    try {
      await this.deliver(id, version);
    } catch {
      this.logger.warn(
        'Falha ao processar notificação de publicação; evento preservado para consulta/retentativa.',
      );
    }
  }
  private async deliver(id: number, version: number) {
    const token = randomUUID();
    const claimed = await this.db.transaction(async (m) => {
      const job = await this.locked(m, id, version);
      if (!job) return null;
      const e = job.event;
      if (['sent', 'suppressed', 'uncertain'].includes(e.push_status))
        return null;
      if (e.push_status === 'sending') {
        const [{ live }] = await m.query(
          'SELECT $1::timestamptz>CURRENT_TIMESTAMP AS live',
          [e.claim_until],
        );
        if (live) return null;
        if (e.dispatch_started_at) {
          await this.complete(m, e.id, 'uncertain', 'PUSH_OUTCOME_UNKNOWN');
          return null;
        }
      }
      const skip = this.skip(job);
      if (skip) {
        await this.complete(m, e.id, 'suppressed', skip);
        return null;
      }
      if (e.attempts >= 3) {
        if (e.push_status === 'sending')
          await this.complete(m, e.id, 'failed', 'PUSH_PREPARATION_FAILED');
        return null;
      }
      await m.query(
        `UPDATE anthropometry_notification_outbox SET push_status='sending',attempts=attempts+1,claim_token=$2,claim_until=CURRENT_TIMESTAMP+interval '20 seconds',error_code=NULL,completed_at=NULL WHERE id=$1`,
        [e.id, token],
      );
      return e;
    });
    if (!claimed) return;
    let timer: ReturnType<typeof setTimeout>;
    try {
      const beforeDispatch = async () => {
        await this.db.transaction(async (m) => {
          const job = await this.locked(m, id, version);
          if (
            job?.event.push_status !== 'sending' ||
            job.event.claim_token !== token ||
            job.event.dispatch_started_at
          )
            throw new Error('CLAIM_LOST');
          const [{ live }] = await m.query(
            'SELECT $1::timestamptz>CURRENT_TIMESTAMP AS live',
            [job.event.claim_until],
          );
          if (!live) throw new Error('CLAIM_LOST');
          const skip = this.skip(job);
          if (skip) {
            await this.complete(m, job.event.id, 'suppressed', skip);
            return;
          }
          await m.query(
            'UPDATE anthropometry_notification_outbox SET dispatch_started_at=CURRENT_TIMESTAMP WHERE id=$1',
            [job.event.id],
          );
        });
        // A skip commits, but must still prevent the external call.
        const [state] = await this.db.query(
          'SELECT push_status,claim_token,dispatch_started_at FROM anthropometry_notification_outbox WHERE id=$1',
          [claimed.id],
        );
        if (
          state?.push_status !== 'sending' ||
          state.claim_token !== token ||
          !state.dispatch_started_at
        )
          throw new Error('CLAIM_LOST');
      };
      const delivery = this.push.send(
        String(claimed.customer_id),
        {
          title: 'Avaliação disponível',
          body: 'Sua avaliação antropométrica já está disponível.',
          data: {
            params: JSON.stringify({
              type: 'anthropometric-assessment',
              event: 'assessment-published',
              assessmentId: id,
              assessmentVersion: version,
              publicationEventId: claimed.id,
              notificationId: claimed.notification_id,
            }),
          },
        },
        beforeDispatch,
      );
      const result = await Promise.race([
        delivery,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('PUSH_TIMEOUT')),
            this.timeoutMs,
          );
        }),
      ]);
      await this.finish(
        id,
        version,
        token,
        result === 200 ? 'sent' : 'suppressed',
        result === 200 ? null : 'NO_DEVICE_TOKENS',
      );
    } catch {
      await this.finish(
        id,
        version,
        token,
        'failed',
        'PUSH_PREPARATION_FAILED',
      );
    } finally {
      clearTimeout(timer);
    }
  }
  private async finish(
    id: number,
    version: number,
    token: string,
    status: string,
    code: string | null,
  ) {
    await this.db.transaction(async (m) => {
      const job = await this.locked(m, id, version);
      if (
        job?.event.push_status !== 'sending' ||
        job.event.claim_token !== token
      )
        return;
      // Once the transport boundary is crossed, an exception/timeout is ambiguous: never resend automatically.
      if (status === 'failed' && job.event.dispatch_started_at) {
        status = 'uncertain';
        code = 'PUSH_OUTCOME_UNKNOWN';
      }
      await this.complete(m, job.event.id, status, code);
    });
  }
}
