import { GarminActivityConsent } from './activities/garmin-activity-consent';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { GarminClient, GarminRemoteError, GarminTokens } from './garmin.client';
import { GarminConfig } from './garmin.config';
import { createPkce, GarminCrypto, hashState } from './garmin.crypto';

type Connection = {
  customer_id: number;
  garmin_user_id: string;
  access_token_encrypted: string | null;
  refresh_token_encrypted: string | null;
  access_expires_at: Date;
  refresh_expires_at: Date;
  permissions: string[];
  status: 'connected' | 'reconnect_required';
  created_at: Date;
  updated_at: Date;
};
type Attempt = {
  customer_id: number;
  state_hash: string;
  verifier_encrypted: string;
  redirect_uri: string;
  return_uri: string | null;
};
export type CallbackResult = {
  connected: boolean;
  reason?: string;
  returnUri: string | null;
};

@Injectable()
export class GarminService {
  constructor(
    private readonly db: DataSource,
    private readonly config: GarminConfig,
    private readonly crypto: GarminCrypto,
    private readonly client: GarminClient,
    @Optional() private readonly activityConsent?: GarminActivityConsent,
  ) {}

  private async lockCustomer(manager: EntityManager, customerId: number) {
    if (!Number.isSafeInteger(customerId) || customerId <= 0)
      throw new UnauthorizedException();
    const [customer] = await manager.query(
      'SELECT id FROM customer WHERE id = $1 AND active = TRUE AND type_user = 1 FOR UPDATE',
      [customerId],
    );
    if (!customer) throw new NotFoundException('GARMIN_CUSTOMER_NOT_FOUND');
  }

  async connect(customerId: number) {
    const config = this.config.oauth();
    const { state, verifier, challenge } = createPkce();
    const stateHash = hashState(state);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await this.db.transaction(async (manager) => {
      await this.lockCustomer(manager, customerId);
      await manager.query(
        'DELETE FROM garmin_oauth_attempts WHERE customer_id = $1',
        [customerId],
      );
      await manager.query(
        `
        INSERT INTO garmin_oauth_attempts
          (state_hash, customer_id, verifier_encrypted, redirect_uri, return_uri, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          stateHash,
          customerId,
          this.crypto.encrypt(verifier, `oauth:${customerId}:${stateHash}`),
          config.redirectUri,
          config.returnUri,
          expiresAt,
        ],
      );
    });
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      redirect_uri: config.redirectUri,
      state,
    });
    return {
      url: `https://connect.garmin.com/oauth2Confirm?${params}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async callback(input: {
    state: string;
    code?: string;
    error?: string;
  }): Promise<CallbackResult> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(input.state ?? ''))
      throw new BadRequestException('GARMIN_INVALID_STATE');
    const stateHash = hashState(input.state);
    const [lookup] = await this.db.query(
      'SELECT customer_id FROM garmin_oauth_attempts WHERE state_hash = $1',
      [stateHash],
    );
    if (!lookup)
      throw new BadRequestException('GARMIN_INVALID_OR_EXPIRED_STATE');
    // Commit the single-use claim BEFORE contacting Garmin. Failed exchanges cannot be replayed.
    const attempt: Attempt = await this.db.transaction(async (manager) => {
      await this.lockCustomer(manager, lookup.customer_id);
      const [row] = await manager.query(
        `WITH claimed AS (UPDATE garmin_oauth_attempts SET consumed_at = now()
        WHERE state_hash = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING *)
        SELECT * FROM claimed`,
        [stateHash],
      );
      if (!row)
        throw new BadRequestException('GARMIN_INVALID_OR_EXPIRED_STATE');
      return row;
    });
    const failure = (reason: string): CallbackResult => ({
      connected: false,
      reason,
      returnUri: attempt.return_uri,
    });
    try {
      if (input.error) return failure('access_denied');
      if (!input.code) return failure('missing_code');
      const verifier = this.crypto.decrypt(
        attempt.verifier_encrypted,
        `oauth:${attempt.customer_id}:${stateHash}`,
      );
      const tokens = await this.client.exchange(
        input.code,
        verifier,
        attempt.redirect_uri,
      );
      const garminUserId = await this.client.userId(tokens.access_token);
      const permissions = await this.client.permissions(tokens.access_token);
      await this.db.transaction(async (manager) => {
        await this.lockCustomer(manager, attempt.customer_id);
        const [current] = await manager.query(
          `SELECT state_hash FROM garmin_oauth_attempts
          WHERE customer_id = $1 AND state_hash = $2 AND expires_at > now()`,
          [attempt.customer_id, stateHash],
        );
        // A later connect/disconnect invalidates this callback, including in-flight callbacks.
        if (!current)
          throw new ConflictException('GARMIN_AUTHORIZATION_SUPERSEDED');
        const [existing] = await manager.query(
          'SELECT customer_id, garmin_user_id FROM garmin_connections WHERE customer_id = $1 OR garmin_user_id = $2',
          [attempt.customer_id, garminUserId],
        );
        if (
          existing &&
          (existing.customer_id !== attempt.customer_id ||
            existing.garmin_user_id !== garminUserId)
        )
          throw new ConflictException('GARMIN_ACCOUNT_ALREADY_LINKED');
        const encrypted = this.encryptedTokens(attempt.customer_id, tokens);
        await manager.query(
          `INSERT INTO garmin_connections
          (customer_id, garmin_user_id, access_token_encrypted, refresh_token_encrypted,
           access_expires_at, refresh_expires_at, permissions)
          VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
          ON CONFLICT (customer_id) DO UPDATE SET
            garmin_user_id = EXCLUDED.garmin_user_id,
            access_token_encrypted = EXCLUDED.access_token_encrypted,
            refresh_token_encrypted = EXCLUDED.refresh_token_encrypted,
            access_expires_at = EXCLUDED.access_expires_at,
            refresh_expires_at = EXCLUDED.refresh_expires_at,
            permissions = EXCLUDED.permissions, permissions_changed_at = 0,
            status = 'connected', updated_at = now()`,
          [
            attempt.customer_id,
            garminUserId,
            ...encrypted,
            JSON.stringify(permissions),
          ],
        );
      });
      return { connected: true, returnUri: attempt.return_uri };
    } catch (error) {
      // No provider payload, credentials or database diagnostics in browser responses/logs.
      if (error instanceof ConflictException) return failure(error.message);
      if ((error as { code?: string })?.code === '23505')
        return failure('GARMIN_ACCOUNT_ALREADY_LINKED');
      return failure('authorization_failed');
    } finally {
      await this.db.query(
        'DELETE FROM garmin_oauth_attempts WHERE state_hash = $1',
        [stateHash],
      );
    }
  }

  private encryptedTokens(customerId: number, tokens: GarminTokens) {
    const now = Date.now();
    return [
      this.crypto.encrypt(tokens.access_token, `access:${customerId}`),
      this.crypto.encrypt(tokens.refresh_token, `refresh:${customerId}`),
      new Date(now + (tokens.expires_in - 600) * 1000),
      new Date(now + (tokens.refresh_token_expires_in - 600) * 1000),
    ];
  }

  private async connection(
    manager: EntityManager,
    customerId: number,
  ): Promise<Connection | undefined> {
    return (
      await manager.query(
        'SELECT * FROM garmin_connections WHERE customer_id = $1',
        [customerId],
      )
    )[0];
  }

  private statusOf(row?: Connection) {
    const connected =
      !!row &&
      row.status === 'connected' &&
      new Date(row.refresh_expires_at).getTime() > Date.now();
    return {
      configured: this.config.configured(),
      connected,
      status: row
        ? connected
          ? 'connected'
          : 'reconnect_required'
        : 'disconnected',
      permissions: row?.permissions ?? [],
      canImportActivities:
        connected && row.permissions.includes('ACTIVITY_EXPORT'),
      canExportWorkouts:
        connected && row.permissions.includes('WORKOUT_IMPORT'),
      connectedAt: row?.created_at
        ? new Date(row.created_at).toISOString()
        : null,
      updatedAt: row?.updated_at
        ? new Date(row.updated_at).toISOString()
        : null,
    };
  }

  async status(customerId: number) {
    return this.db.transaction(async (manager) => {
      await this.lockCustomer(manager, customerId);
      return this.statusOf(await this.connection(manager, customerId));
    });
  }

  private async markReconnect(manager: EntityManager, customerId: number) {
    await this.activityConsent?.revoke(manager, customerId);
    await manager.query(
      `UPDATE garmin_connections SET status = 'reconnect_required',
      access_token_encrypted = NULL, refresh_token_encrypted = NULL,
      permissions = '[]'::jsonb, updated_at = now() WHERE customer_id = $1`,
      [customerId],
    );
  }

  private async tokenUnderLock(
    manager: EntityManager,
    row: Connection,
  ): Promise<string | null> {
    if (row.status !== 'connected') return null;
    if (
      row.access_token_encrypted &&
      new Date(row.access_expires_at).getTime() > Date.now()
    )
      return this.crypto.decrypt(
        row.access_token_encrypted,
        `access:${row.customer_id}`,
      );
    if (
      !row.refresh_token_encrypted ||
      new Date(row.refresh_expires_at).getTime() <= Date.now()
    ) {
      await this.markReconnect(manager, row.customer_id);
      return null;
    }
    try {
      const tokens = await this.client.refresh(
        this.crypto.decrypt(
          row.refresh_token_encrypted,
          `refresh:${row.customer_id}`,
        ),
      );
      await manager.query(
        `UPDATE garmin_connections SET access_token_encrypted = $2,
        refresh_token_encrypted = $3, access_expires_at = $4, refresh_expires_at = $5,
        updated_at = now() WHERE customer_id = $1`,
        [row.customer_id, ...this.encryptedTokens(row.customer_id, tokens)],
      );
      return tokens.access_token;
    } catch (error) {
      if (error instanceof GarminRemoteError && error.invalidGrant) {
        await this.markReconnect(manager, row.customer_id);
        return null;
      }
      throw error;
    }
  }

  /** Server-only API for future workout export/activity processing. Never expose this return value. */
  async getValidAccessToken(customerId: number): Promise<string> {
    const token = await this.db.transaction(async (manager) => {
      await this.lockCustomer(manager, customerId);
      const row = await this.connection(manager, customerId);
      return row ? this.tokenUnderLock(manager, row) : null;
    });
    if (!token) throw new UnauthorizedException('GARMIN_RECONNECT_REQUIRED');
    return token;
  }

  async refreshStatus(customerId: number) {
    const failure = await this.db.transaction(async (manager) => {
      await this.lockCustomer(manager, customerId);
      const row = await this.connection(manager, customerId);
      if (!row) return;
      const token = await this.tokenUnderLock(manager, row);
      if (!token) return;
      try {
        const permissions = await this.client.permissions(token);
        if (!permissions.includes('ACTIVITY_EXPORT'))
          await this.activityConsent?.revoke(manager, customerId);
        await manager.query(
          `UPDATE garmin_connections SET permissions = $2::jsonb,
          permissions_changed_at = $3, updated_at = now() WHERE customer_id = $1`,
          [
            customerId,
            JSON.stringify(permissions),
            Math.floor(Date.now() / 1000),
          ],
        );
      } catch (error) {
        if (error instanceof GarminRemoteError && error.remoteStatus === 401) {
          await this.markReconnect(manager, customerId);
          return;
        }
        // Commit a rotated refresh token even if the subsequent permission request fails.
        return error;
      }
    });
    if (failure) throw failure;
    return this.status(customerId);
  }

  async disconnect(customerId: number) {
    const result = await this.db.transaction(async (manager) => {
      await this.lockCustomer(manager, customerId);
      const row = await this.connection(manager, customerId);
      let remoteRevoked = !row;
      if (row) {
        const token = await this.tokenUnderLock(manager, row);
        if (token) {
          try {
            remoteRevoked = await this.client.deregister(token);
          } catch (error) {
            // Retain the connection and COMMIT any token rotation for a later retry.
            return { failure: error };
          }
        }
      }
      await manager.query(
        'DELETE FROM garmin_oauth_attempts WHERE customer_id = $1',
        [customerId],
      );
      await manager.query(
        'DELETE FROM garmin_connections WHERE customer_id = $1',
        [customerId],
      );
      await this.activityConsent?.revoke(manager, customerId);
      return { connected: false, remoteRevoked };
    });
    if ('failure' in result) throw result.failure;
    return result;
  }

  async notification(body: {
    deregistrations?: { userId: string }[];
    userPermissionsChange?: {
      userId: string;
      permissions: string[];
      changeTimeInSeconds: number;
    }[];
  }) {
    if (!body.deregistrations?.length && !body.userPermissionsChange?.length)
      throw new BadRequestException('GARMIN_EMPTY_NOTIFICATION');
    await this.db.transaction(async (manager) => {
      // Deterministic lock order avoids deadlocks for multi-user notifications.
      const ids = [
        ...new Set([
          ...(body.deregistrations ?? []).map((v) => v.userId),
          ...(body.userPermissionsChange ?? []).map((v) => v.userId),
        ]),
      ];
      const rows: Connection[] = await manager.query(
        'SELECT * FROM garmin_connections WHERE garmin_user_id = ANY($1::varchar[]) ORDER BY customer_id',
        [ids],
      );
      for (const row of rows) {
        // Missing/deleted/inactive customers must not prevent revocation processing.
        await manager.query(
          'SELECT id FROM customer WHERE id = $1 FOR UPDATE',
          [row.customer_id],
        );
        if (
          (body.deregistrations ?? []).some(
            (v) => v.userId === row.garmin_user_id,
          )
        ) {
          await manager.query(
            'DELETE FROM garmin_oauth_attempts WHERE customer_id = $1',
            [row.customer_id],
          );
          await manager.query(
            'DELETE FROM garmin_connections WHERE customer_id = $1 AND garmin_user_id = $2',
            [row.customer_id, row.garmin_user_id],
          );
        } else {
          const changes = (body.userPermissionsChange ?? [])
            .filter((v) => v.userId === row.garmin_user_id)
            .sort((a, b) => a.changeTimeInSeconds - b.changeTimeInSeconds);
          for (const change of changes) {
            await manager.query(
              `UPDATE garmin_connections SET permissions = $2::jsonb,
              permissions_changed_at = $3, updated_at = now()
              WHERE customer_id = $1 AND garmin_user_id = $4 AND permissions_changed_at <= $3`,
              [
                row.customer_id,
                JSON.stringify([...new Set(change.permissions)]),
                change.changeTimeInSeconds,
                row.garmin_user_id,
              ],
            );
          }
        }
        await this.activityConsent?.reconcile(manager, row.customer_id);
      }
    });
    return { received: true };
  }
}
