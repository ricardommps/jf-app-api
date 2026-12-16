import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { GarminClient, GarminRemoteError } from './garmin.client';
import { GarminConfig } from './garmin.config';

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    create: jest.fn(),
    isAxiosError: (error: any) => error?.isAxiosError === true,
  },
}));

describe('Garmin remote protocol and redaction', () => {
  const http = { post: jest.fn(), request: jest.fn() };
  const config = new GarminConfig(
    new ConfigService({
      GARMIN_CLIENT_ID: 'our-client',
      GARMIN_CLIENT_SECRET: 'PRIVATE_CLIENT_SECRET',
      GARMIN_REDIRECT_URI:
        'https://jf-app-api.vercel.app/api/v2/garmin/callback',
      GARMIN_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    }),
  );
  let client: GarminClient;
  const tokens = {
    access_token: 'PRIVATE_ACCESS',
    refresh_token: 'PRIVATE_REFRESH',
    expires_in: 86400,
    refresh_token_expires_in: 7776000,
  };
  const remoteError = (status: number, error = 'provider_error') => ({
    isAxiosError: true,
    message: 'PRIVATE_ERROR',
    config: { headers: { Authorization: 'PRIVATE_AUTH' } },
    response: { status, data: { error, access_token: 'PRIVATE_ACCESS' } },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    (axios.create as jest.Mock).mockReturnValue(http);
    client = new GarminClient(config);
  });

  it('exchanges a code using URL-encoded PKCE parameters only on the backend', async () => {
    http.post.mockResolvedValue({ data: tokens });
    expect(
      await client.exchange('code', 'verifier', config.oauth().redirectUri),
    ).toEqual(tokens);
    const [url, params, options] = http.post.mock.calls[0];
    expect(url).toBe('https://diauth.garmin.com/di-oauth2-service/oauth/token');
    expect(Object.fromEntries(params)).toEqual({
      grant_type: 'authorization_code',
      code: 'code',
      code_verifier: 'verifier',
      redirect_uri: config.oauth().redirectUri,
      client_id: 'our-client',
      client_secret: 'PRIVATE_CLIENT_SECRET',
    });
    expect(options.headers['Content-Type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(axios.create).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 8000, maxRedirects: 0 }),
    );
  });

  it('refreshes using the latest refresh token and validates rotated token response', async () => {
    http.post.mockResolvedValue({ data: tokens });
    await client.refresh('last-token');
    expect(http.post.mock.calls[0][1].get('refresh_token')).toBe('last-token');
    expect(http.post.mock.calls[0][1].get('grant_type')).toBe('refresh_token');
    http.post.mockResolvedValue({
      data: { ...tokens, refresh_token: undefined },
    });
    await expect(client.refresh('last-token')).rejects.toThrow(
      'GARMIN_INVALID_TOKEN_RESPONSE',
    );
  });

  it('sanitizes remote errors while retaining invalid_grant for server-side handling', async () => {
    http.post.mockRejectedValue(remoteError(400, 'invalid_grant'));
    try {
      await client.refresh('PRIVATE_REFRESH');
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(GarminRemoteError);
      expect(error.invalidGrant).toBe(true);
      expect(JSON.stringify(error)).not.toContain('PRIVATE');
      expect(JSON.stringify(error.getResponse())).not.toContain(
        'invalid_grant',
      );
    }
  });

  it('uses a bearer header for identity and never places tokens in query parameters', async () => {
    http.request.mockResolvedValue({ data: { userId: 'garmin-user-id' } });
    expect(await client.userId('PRIVATE_ACCESS')).toBe('garmin-user-id');
    expect(http.request).toHaveBeenCalledWith({
      method: 'GET',
      url: 'https://apis.garmin.com/partner-gateway/rest/user/id',
      headers: { Authorization: 'Bearer PRIVATE_ACCESS' },
    });
  });

  it('validates and deduplicates permissions while supporting an empty grant', async () => {
    http.request.mockResolvedValue({
      data: { permissions: ['ACTIVITY_EXPORT', 'ACTIVITY_EXPORT'] },
    });
    expect(await client.permissions('token')).toEqual(['ACTIVITY_EXPORT']);
    http.request.mockResolvedValue({ data: { permissions: [] } });
    expect(await client.permissions('token')).toEqual([]);
    http.request.mockResolvedValue({ data: { permissions: [3] } });
    await expect(client.permissions('token')).rejects.toThrow(
      'GARMIN_INVALID_PERMISSIONS_RESPONSE',
    );
  });

  it.each([404, 410])(
    'treats already absent registrations (%s) as revoked',
    async (status) => {
      http.request.mockRejectedValue(remoteError(status));
      expect(await client.deregister('token')).toBe(true);
    },
  );

  it('does not claim successful remote revocation when authorization is rejected', async () => {
    http.request.mockRejectedValue(remoteError(401));
    expect(await client.deregister('token')).toBe(false);
    http.request.mockRejectedValue(remoteError(503));
    await expect(client.deregister('token')).rejects.toThrow(
      'GARMIN_REQUEST_FAILED',
    );
  });
});
