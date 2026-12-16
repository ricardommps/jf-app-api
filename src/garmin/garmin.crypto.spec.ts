import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { GarminConfig } from './garmin.config';
import { createPkce, GarminCrypto, hashState } from './garmin.crypto';

const values = {
  GARMIN_CLIENT_ID: 'test-client',
  GARMIN_CLIENT_SECRET: 'test-secret',
  GARMIN_REDIRECT_URI: 'https://jf-app-api.vercel.app/api/v2/garmin/callback',
  GARMIN_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString('base64'),
};

describe('Garmin PKCE, configuration and encryption', () => {
  const config = new GarminConfig(new ConfigService(values));
  const crypto = new GarminCrypto(config);

  it('uses a random state and a valid S256 PKCE challenge', () => {
    const first = createPkce();
    const second = createPkce();
    expect(first.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.state).not.toBe(second.state);
    expect(first.verifier).not.toBe(second.verifier);
    expect(first.challenge).toBe(
      createHash('sha256').update(first.verifier).digest('base64url'),
    );
    expect(hashState(first.state)).toHaveLength(64);
  });

  it('encrypts using distinct IVs and authenticates customer and token purpose', () => {
    const one = crypto.encrypt('secret-token', 'access:2');
    expect(one).not.toContain('secret-token');
    expect(one).not.toBe(crypto.encrypt('secret-token', 'access:2'));
    expect(crypto.decrypt(one, 'access:2')).toBe('secret-token');
    expect(() => crypto.decrypt(one, 'access:3')).toThrow();
    expect(() => crypto.decrypt(one, 'refresh:2')).toThrow();
    const parts = one.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => crypto.decrypt(parts.join('.'), 'access:2')).toThrow();
  });

  it.each(['', 'weak-key', Buffer.alloc(16).toString('base64')])(
    'fails closed for invalid key %s',
    (key) => {
      expect(() =>
        new GarminConfig(
          new ConfigService({ ...values, GARMIN_TOKEN_ENCRYPTION_KEY: key }),
        ).oauth(),
      ).toThrow();
    },
  );

  it.each([
    'javascript:alert(1)',
    'http://external.test/callback',
    'https://user:password@external.test/callback',
  ])('rejects unsafe callback %s', (uri) => {
    expect(() =>
      new GarminConfig(
        new ConfigService({ ...values, GARMIN_REDIRECT_URI: uri }),
      ).oauth(),
    ).toThrow();
  });

  it('is optional when environment variables are not configured', () => {
    const missing = new GarminConfig(
      new ConfigService({ GARMIN_CLIENT_ID: '' }),
    );
    expect(missing.configured()).toBe(false);
    expect(() => missing.oauth()).toThrow('GARMIN_NOT_CONFIGURED');
  });
});
