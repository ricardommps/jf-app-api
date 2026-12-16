import { Injectable } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto';
import { GarminConfig } from './garmin.config';

export const hashState = (state: string) =>
  createHash('sha256').update(state).digest('hex');

export function createPkce() {
  const verifier = randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    state: randomBytes(32).toString('base64url'),
  };
}

@Injectable()
export class GarminCrypto {
  constructor(private readonly config: GarminConfig) {}

  encrypt(value: string, context: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv(
      'aes-256-gcm',
      this.config.encryptionKey(),
      iv,
    );
    cipher.setAAD(Buffer.from(context));
    const encrypted = Buffer.concat([
      cipher.update(value, 'utf8'),
      cipher.final(),
    ]);
    return ['v1', iv, cipher.getAuthTag(), encrypted]
      .map((v) => (typeof v === 'string' ? v : v.toString('base64url')))
      .join('.');
  }

  decrypt(value: string, context: string): string {
    const [version, iv, tag, data, extra] = value.split('.');
    if (version !== 'v1' || !iv || !tag || !data || extra)
      throw new Error('GARMIN_INVALID_ENCRYPTED_VALUE');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.config.encryptionKey(),
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}
