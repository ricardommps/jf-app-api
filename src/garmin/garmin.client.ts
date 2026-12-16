import { BadGatewayException, Injectable } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { GarminConfig } from './garmin.config';

export type GarminTokens = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_token_expires_in: number;
};

export class GarminRemoteError extends BadGatewayException {
  constructor(
    readonly invalidGrant: boolean,
    readonly remoteStatus?: number,
  ) {
    super('GARMIN_REQUEST_FAILED');
  }
}

@Injectable()
export class GarminClient {
  private readonly http: AxiosInstance = axios.create({
    timeout: 8000,
    maxRedirects: 0,
    maxContentLength: 1024 * 1024,
    maxBodyLength: 1024 * 1024,
  });

  constructor(private readonly config: GarminConfig) {}

  private async token(
    parameters: Record<string, string>,
  ): Promise<GarminTokens> {
    const { clientId, clientSecret } = this.config.oauth();
    try {
      const { data } = await this.http.post(
        'https://diauth.garmin.com/di-oauth2-service/oauth/token',
        new URLSearchParams({
          ...parameters,
          client_id: clientId,
          client_secret: clientSecret,
        }),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      if (
        typeof data?.access_token !== 'string' ||
        !data.access_token ||
        typeof data?.refresh_token !== 'string' ||
        !data.refresh_token ||
        !Number.isFinite(data.expires_in) ||
        data.expires_in <= 600 ||
        !Number.isFinite(data.refresh_token_expires_in) ||
        data.refresh_token_expires_in <= 600
      )
        throw new BadGatewayException('GARMIN_INVALID_TOKEN_RESPONSE');
      return data;
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      // Never forward/log Axios errors: they contain credentials, tokens and request bodies.
      throw new GarminRemoteError(
        axios.isAxiosError(error) &&
          error.response?.data?.error === 'invalid_grant',
        axios.isAxiosError(error) ? error.response?.status : undefined,
      );
    }
  }

  exchange(code: string, verifier: string, redirectUri: string) {
    return this.token({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });
  }

  refresh(refreshToken: string) {
    return this.token({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
  }

  private async request(method: 'GET' | 'DELETE', path: string, token: string) {
    try {
      return (
        await this.http.request({
          method,
          url: `https://apis.garmin.com/partner-gateway/rest/user/${path}`,
          headers: { Authorization: `Bearer ${token}` },
        })
      ).data;
    } catch (error) {
      throw new GarminRemoteError(
        false,
        axios.isAxiosError(error) ? error.response?.status : undefined,
      );
    }
  }

  async userId(token: string): Promise<string> {
    const data = await this.request('GET', 'id', token);
    if (
      typeof data?.userId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(data.userId)
    )
      throw new BadGatewayException('GARMIN_INVALID_USER_RESPONSE');
    return data.userId;
  }

  async permissions(token: string): Promise<string[]> {
    const data = await this.request('GET', 'permissions', token);
    if (
      !Array.isArray(data?.permissions) ||
      data.permissions.length > 100 ||
      data.permissions.some(
        (p: unknown) => typeof p !== 'string' || p.length > 128,
      )
    )
      throw new BadGatewayException('GARMIN_INVALID_PERMISSIONS_RESPONSE');
    return [...new Set<string>(data.permissions)];
  }

  async deregister(token: string): Promise<boolean> {
    try {
      await this.request('DELETE', 'registration', token);
      return true;
    } catch (error) {
      if (
        error instanceof GarminRemoteError &&
        [401, 404, 410].includes(error.remoteStatus)
      )
        return error.remoteStatus !== 401;
      throw error;
    }
  }
}
