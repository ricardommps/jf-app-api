import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class GarminConfig {
  constructor(private readonly env: ConfigService) {}

  required(name: string): string {
    const value = this.env.get<string>(name)?.trim();
    if (!value) throw new ServiceUnavailableException('GARMIN_NOT_CONFIGURED');
    return value;
  }

  encryptionKey(): Buffer {
    const value = this.required('GARMIN_TOKEN_ENCRYPTION_KEY');
    if (!/^[A-Za-z0-9+/]{43}=$/.test(value))
      throw new ServiceUnavailableException('GARMIN_INVALID_ENCRYPTION_KEY');
    const key = Buffer.from(value, 'base64');
    if (key.length !== 32 || key.toString('base64') !== value)
      throw new ServiceUnavailableException('GARMIN_INVALID_ENCRYPTION_KEY');
    return key;
  }

  oauth() {
    const clientId = this.required('GARMIN_CLIENT_ID');
    const clientSecret = this.required('GARMIN_CLIENT_SECRET');
    const redirectUri = this.required('GARMIN_REDIRECT_URI');
    const returnUri =
      this.env.get<string>('GARMIN_APP_RETURN_URI')?.trim() || null;
    this.validateUrl(redirectUri, false);
    if (returnUri) this.validateUrl(returnUri, true);
    this.encryptionKey();
    return { clientId, clientSecret, redirectUri, returnUri };
  }

  private validateUrl(value: string, allowApp: boolean) {
    try {
      const url = new URL(value);
      if (
        !['https:', ...(allowApp ? ['jfapp:'] : [])].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash ||
        url.search
      )
        throw new Error();
    } catch {
      throw new ServiceUnavailableException('GARMIN_INVALID_REDIRECT_URI');
    }
  }

  webhookSecret(): string {
    const secret = this.required('GARMIN_WEBHOOK_SECRET');
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(secret))
      throw new ServiceUnavailableException('GARMIN_INVALID_WEBHOOK_SECRET');
    return secret;
  }

  configured(): boolean {
    try {
      this.oauth();
      return true;
    } catch {
      return false;
    }
  }
}
