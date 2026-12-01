import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { unauthorized } from '../lib/errors.js';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Extracts an API key from `X-API-Key` or `Authorization: Bearer <key>`. */
export function extractApiKey(request: FastifyRequest): string | undefined {
  const header = request.headers['x-api-key'];
  if (typeof header === 'string' && header.length > 0) return header;

  const authorization = request.headers.authorization;
  if (authorization?.startsWith('Bearer ')) {
    const token = authorization.slice('Bearer '.length).trim();
    return token.length > 0 ? token : undefined;
  }
  return undefined;
}

/**
 * Builds a preHandler hook that rejects requests without a valid API key.
 * Keys are compared via SHA-256 digests with timingSafeEqual to avoid timing leaks.
 */
export function createApiKeyGuard(keys: readonly string[]) {
  const digests = keys.map(digest);

  return async function requireApiKey(request: FastifyRequest): Promise<void> {
    const provided = extractApiKey(request);
    if (!provided) {
      throw unauthorized('Missing API key. Send it in the X-API-Key header.');
    }
    const candidate = digest(provided);
    // Compare against every key so the duration does not reveal which one matched.
    let valid = false;
    for (const known of digests) {
      if (timingSafeEqual(candidate, known)) valid = true;
    }
    if (!valid) {
      throw unauthorized('Invalid API key.');
    }
  };
}
