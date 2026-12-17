import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

@Injectable()
export class GarminActivityConsent {
  async revoke(manager: EntityManager, customerId: number) {
    await manager.query(
      `UPDATE garmin_activity_file_jobs j SET state='unavailable',callback_encrypted='',file_encrypted=NULL,
     lease_id=NULL,leased_until=NULL,error_code='GARMIN_CONSENT_REVOKED',updated_at=now()
     FROM garmin_activities a WHERE a.id=j.activity_id AND a.customer_id=$1 AND j.state IN ('pending','retry','processing')`,
      [customerId],
    );
  }
  async reconcile(manager: EntityManager, customerId: number) {
    const [row] = await manager.query(
      `SELECT customer_id FROM garmin_connections WHERE customer_id=$1 AND status='connected' AND permissions ? 'ACTIVITY_EXPORT'`,
      [customerId],
    );
    if (!row) await this.revoke(manager, customerId);
  }
}
