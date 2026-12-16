import { ConfigService } from '@nestjs/config';
import { parse } from 'dotenv';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { CreateGarminConnections1797408000000 } from '../migration/1797408000000-CreateGarminConnections';
import { GarminConfig } from './garmin.config';
import { GarminCrypto, hashState } from './garmin.crypto';
import { GarminClient, GarminRemoteError } from './garmin.client';
import { GarminService } from './garmin.service';

// Opt-in: temporary isolated schema in LOCAL PostgreSQL only. No Garmin network requests.
const suite = process.env.GARMIN_DB_TEST === '1' ? describe : describe.skip;
suite('Garmin real PostgreSQL lifecycle and concurrency', () => {
  let db: DataSource;
  let admin: DataSource;
  let service: GarminService;
  let crypto: GarminCrypto;
  const schema = `garmin_test_${randomBytes(6).toString('hex')}`;
  const client = {
    exchange: jest.fn(),
    userId: jest.fn(),
    permissions: jest.fn(),
    refresh: jest.fn(),
    deregister: jest.fn(),
  };
  const token = {
    access_token: 'garmin-access-initial',
    refresh_token: 'garmin-refresh-initial',
    expires_in: 86400,
    refresh_token_expires_in: 7776000,
  };
  const rotated = {
    ...token,
    access_token: 'garmin-access-rotated',
    refresh_token: 'garmin-refresh-rotated',
  };
  const permissions = ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'];

  beforeAll(async () => {
    const env = parse(
      readFileSync(resolve(__dirname, '../../.env.development.local')),
    );
    if (!['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST))
      throw new Error('Garmin integration tests require LOCAL PostgreSQL');
    const options = {
      type: 'postgres' as const,
      host: env.DB_HOST,
      port: Number(env.DB_PORT),
      username: env.DB_USERNAME,
      password: env.DB_PASSWORD,
      database: env.DB_DATABASE,
      ssl: false,
    };
    admin = await new DataSource(options).initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = await new DataSource({
      ...options,
      extra: { options: `-c search_path=${schema}`, max: 6 },
    }).initialize();
    await db.query(
      'CREATE TABLE customer (id integer PRIMARY KEY, active boolean NOT NULL, type_user integer NOT NULL)',
    );
    const runner = db.createQueryRunner();
    await runner.connect();
    await new CreateGarminConnections1797408000000().up(runner);
    await runner.release();
    const config = new GarminConfig(
      new ConfigService({
        GARMIN_CLIENT_ID: 'test-client',
        GARMIN_CLIENT_SECRET: 'test-secret',
        GARMIN_REDIRECT_URI:
          'https://jf-app-api.vercel.app/api/v2/garmin/callback',
        GARMIN_APP_RETURN_URI: 'jfapp:///garmin',
        GARMIN_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString('base64'),
      }),
    );
    crypto = new GarminCrypto(config);
    service = new GarminService(
      db,
      config,
      crypto,
      client as unknown as GarminClient,
    );
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    await db.query(
      'TRUNCATE garmin_oauth_attempts, garmin_connections, customer CASCADE',
    );
    await db.query(
      'INSERT INTO customer VALUES (2, TRUE, 1), (3, TRUE, 1), (4, FALSE, 1), (5, TRUE, 3)',
    );
    client.exchange.mockResolvedValue(token);
    client.userId.mockResolvedValue('garmin-user-1');
    client.permissions.mockResolvedValue(permissions);
    client.refresh.mockResolvedValue(rotated);
    client.deregister.mockResolvedValue(true);
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.destroy();
    }
  });

  async function authorize(customerId = 2) {
    const { url } = await service.connect(customerId);
    const state = new URL(url).searchParams.get('state');
    return {
      state,
      result: await service.callback({ state, code: 'authorization-code' }),
    };
  }
  const connection = async (id = 2) =>
    (
      await db.query('SELECT * FROM garmin_connections WHERE customer_id=$1', [
        id,
      ])
    )[0];
  const expire = () =>
    db.query(
      "UPDATE garmin_connections SET access_expires_at=now()-interval '1 minute'",
    );

  it('stores a hashed state and encrypted verifier matching the S256 challenge', async () => {
    const { url } = await service.connect(2);
    const parsed = new URL(url);
    const state = parsed.searchParams.get('state');
    const [attempt] = await db.query('SELECT * FROM garmin_oauth_attempts');
    expect(attempt.state_hash).toBe(hashState(state));
    const verifier = crypto.decrypt(
      attempt.verifier_encrypted,
      `oauth:2:${hashState(state)}`,
    );
    expect(verifier).toHaveLength(43);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(JSON.stringify(attempt)).not.toContain(verifier);
    expect(parsed.searchParams.has('client_secret')).toBe(false);
  });

  it('links the authenticated customer, encrypts both tokens and returns no credentials', async () => {
    const { result } = await authorize();
    expect(result.connected).toBe(true);
    const row = await connection();
    expect(crypto.decrypt(row.access_token_encrypted, 'access:2')).toBe(
      token.access_token,
    );
    expect(crypto.decrypt(row.refresh_token_encrypted, 'refresh:2')).toBe(
      token.refresh_token,
    );
    expect(JSON.stringify(row)).not.toContain(token.access_token);
    expect(await service.status(2)).toMatchObject({
      connected: true,
      canImportActivities: true,
      canExportWorkouts: true,
    });
    expect(JSON.stringify(await service.status(2))).not.toContain('token');
    expect(await db.query('SELECT * FROM garmin_oauth_attempts')).toEqual([]);
  });

  it('consumes a callback once, including concurrent requests', async () => {
    const { url } = await service.connect(2);
    const state = new URL(url).searchParams.get('state');
    const results = await Promise.allSettled([
      service.callback({ state, code: 'code' }),
      service.callback({ state, code: 'code' }),
    ]);
    expect(results.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
    expect(client.exchange).toHaveBeenCalledTimes(1);
    await expect(service.callback({ state, code: 'code' })).rejects.toThrow();
  });

  it('does not exchange expired or superseded authorization states', async () => {
    const first = new URL((await service.connect(2)).url).searchParams.get(
      'state',
    );
    const second = new URL((await service.connect(2)).url).searchParams.get(
      'state',
    );
    await expect(
      service.callback({ state: first, code: 'code' }),
    ).rejects.toThrow();
    await db.query(
      "UPDATE garmin_oauth_attempts SET expires_at=now()-interval '1 minute'",
    );
    await expect(
      service.callback({ state: second, code: 'code' }),
    ).rejects.toThrow();
    expect(client.exchange).not.toHaveBeenCalled();
  });

  it('consumes denied/failed authorizations without linking or permitting retries', async () => {
    let state = new URL((await service.connect(2)).url).searchParams.get(
      'state',
    );
    expect(
      await service.callback({ state, error: 'access_denied' }),
    ).toMatchObject({ connected: false, reason: 'access_denied' });
    expect(client.exchange).not.toHaveBeenCalled();
    state = new URL((await service.connect(2)).url).searchParams.get('state');
    client.exchange.mockRejectedValue(new Error('PRIVATE_PROVIDER_PAYLOAD'));
    const result = await service.callback({ state, code: 'code' });
    expect(result.reason).toBe('authorization_failed');
    expect(JSON.stringify(result)).not.toContain('PRIVATE_PROVIDER_PAYLOAD');
    await expect(service.callback({ state, code: 'code' })).rejects.toThrow();
    expect(await connection()).toBeUndefined();
  });

  it('does not attach the same Garmin identity to a different student', async () => {
    await authorize(2);
    expect((await authorize(3)).result).toMatchObject({
      connected: false,
      reason: 'GARMIN_ACCOUNT_ALREADY_LINKED',
    });
    expect(await connection(3)).toBeUndefined();
    expect((await connection(2)).garmin_user_id).toBe('garmin-user-1');
  });

  it('does not allow an in-flight callback to reconnect after disconnect', async () => {
    const state = new URL((await service.connect(2)).url).searchParams.get(
      'state',
    );
    let release: (value: typeof token) => void;
    let entered: () => void;
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    client.exchange.mockImplementation(() => {
      entered();
      return new Promise((resolve) => {
        release = resolve;
      });
    });
    const result = service.callback({ state, code: 'code' });
    await waiting;
    await service.disconnect(2);
    release(token);
    expect(await result).toMatchObject({
      connected: false,
      reason: 'GARMIN_AUTHORIZATION_SUPERSEDED',
    });
    expect(await connection()).toBeUndefined();
  });

  it('refreshes a token only once under concurrent server requests', async () => {
    await authorize();
    await expire();
    expect(
      await Promise.all([
        service.getValidAccessToken(2),
        service.getValidAccessToken(2),
      ]),
    ).toEqual([rotated.access_token, rotated.access_token]);
    expect(client.refresh).toHaveBeenCalledTimes(1);
    expect(
      crypto.decrypt((await connection()).refresh_token_encrypted, 'refresh:2'),
    ).toBe(rotated.refresh_token);
  });

  it('commits invalid_grant as reconnect_required and removes unusable credentials', async () => {
    await authorize();
    await expire();
    client.refresh.mockRejectedValue(new GarminRemoteError(true, 400));
    await expect(service.getValidAccessToken(2)).rejects.toThrow(
      'GARMIN_RECONNECT_REQUIRED',
    );
    expect(await connection()).toMatchObject({
      status: 'reconnect_required',
      access_token_encrypted: null,
      refresh_token_encrypted: null,
    });
  });

  it('preserves rotated credentials when the later permission lookup fails', async () => {
    await authorize();
    await expire();
    client.permissions.mockRejectedValue(new GarminRemoteError(false, 503));
    await expect(service.refreshStatus(2)).rejects.toThrow(
      'GARMIN_REQUEST_FAILED',
    );
    expect(
      crypto.decrypt((await connection()).refresh_token_encrypted, 'refresh:2'),
    ).toBe(rotated.refresh_token);
  });

  it('preserves rotated credentials and the link when remote disconnection fails', async () => {
    await authorize();
    await expire();
    client.deregister.mockRejectedValue(new GarminRemoteError(false, 503));
    await expect(service.disconnect(2)).rejects.toThrow(
      'GARMIN_REQUEST_FAILED',
    );
    expect(
      crypto.decrypt((await connection()).refresh_token_encrypted, 'refresh:2'),
    ).toBe(rotated.refresh_token);
    expect(await service.status(2)).toMatchObject({ connected: true });
  });

  it('revokes remotely, cancels pending authorizations and disconnects idempotently', async () => {
    await authorize();
    await service.connect(2);
    expect(await service.disconnect(2)).toEqual({
      connected: false,
      remoteRevoked: true,
    });
    expect(client.deregister).toHaveBeenCalledWith(token.access_token);
    expect(await connection()).toBeUndefined();
    expect(await db.query('SELECT * FROM garmin_oauth_attempts')).toEqual([]);
    expect(await service.disconnect(2)).toEqual({
      connected: false,
      remoteRevoked: true,
    });
  });

  it('reports when expired credentials prevent remote revocation', async () => {
    await authorize();
    await db.query(
      "UPDATE garmin_connections SET access_expires_at=now()-interval '1 minute', refresh_expires_at=now()-interval '1 minute'",
    );
    expect(await service.disconnect(2)).toEqual({
      connected: false,
      remoteRevoked: false,
    });
    expect(client.deregister).not.toHaveBeenCalled();
  });

  it('applies permission changes, ignores older deliveries and handles empty permissions', async () => {
    await authorize();
    await service.notification({
      userPermissionsChange: [
        { userId: 'garmin-user-1', permissions: [], changeTimeInSeconds: 200 },
      ],
    });
    await service.notification({
      userPermissionsChange: [
        { userId: 'garmin-user-1', permissions, changeTimeInSeconds: 100 },
      ],
    });
    expect(await service.status(2)).toMatchObject({
      connected: true,
      canImportActivities: false,
      canExportWorkouts: false,
      permissions: [],
    });
  });

  it('handles repeated deregistrations without affecting another student', async () => {
    await authorize(2);
    client.userId.mockResolvedValue('garmin-user-2');
    await authorize(3);
    const body = { deregistrations: [{ userId: 'garmin-user-1' }] };
    await service.notification(body);
    await service.notification(body);
    expect((await service.status(2)).connected).toBe(false);
    expect((await service.status(3)).connected).toBe(true);
  });

  it.each([4, 5, 999])(
    'rejects inactive, non-student or missing customer %s',
    async (id) => {
      await expect(service.connect(id)).rejects.toThrow(
        'GARMIN_CUSTOMER_NOT_FOUND',
      );
    },
  );

  it('migration down/up succeeds in the isolated schema', async () => {
    const runner = db.createQueryRunner();
    await runner.connect();
    const migration = new CreateGarminConnections1797408000000();
    await migration.down(runner);
    await migration.up(runner);
    await runner.release();
    expect(await db.query('SELECT * FROM garmin_connections')).toEqual([]);
  });
});
