import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';
import { EntityManager } from 'typeorm';
import { AnthropometryRequestEntity } from '../entities/anthropometry-request.entity';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .filter((k) => value[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(value[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
export function idempotencyHash(payload: unknown): string {
  return createHash('sha256').update(canonical(payload)).digest('hex');
}
export function validateIdempotencyKey(key: string) {
  if (typeof key !== 'string' || !key.trim() || key.length > 128)
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Confira os campos informados.',
      errors: [
        {
          field: 'Idempotency-Key',
          code: 'INVALID_VALUE',
          message: 'Informe uma chave de idempotência de 1 a 128 caracteres.',
        },
      ],
    });
}
// Caller must authorize the current customer binding before entering this helper.
export async function withAssessmentIdempotency<T>(
  manager: EntityManager,
  actorId: number,
  scope: string,
  key: string,
  hash: string,
  operation: () => Promise<T>,
): Promise<T> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    JSON.stringify([actorId, scope, key]),
  ]);
  const requests = manager.getRepository(AnthropometryRequestEntity);
  await requests
    .createQueryBuilder()
    .delete()
    .where(
      'actor_id = :actorId AND scope = :scope AND key = :key AND expires_at <= CURRENT_TIMESTAMP',
      { actorId, scope, key },
    )
    .execute();
  const previous = await requests
    .createQueryBuilder('request')
    .addSelect(['request.payloadHash', 'request.response'])
    .where(
      'request.actorId = :actorId AND request.scope = :scope AND request.key = :key',
      { actorId, scope, key },
    )
    .getOne();
  if (previous) {
    if (previous.payloadHash !== hash)
      throw new ConflictException({
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'A solicitação já foi usada com outros dados.',
      });
    return previous.response as unknown as T;
  }
  const response = await operation();
  await requests.insert({
    actorId,
    scope,
    key,
    payloadHash: hash,
    response: response as unknown as Record<string, unknown>,
  });
  return response;
}
