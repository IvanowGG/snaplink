import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

describe('rate limiting', () => {
  it('returns 429 after the configured number of requests but never limits /health', async () => {
    const { app } = await createTestApp({ RATE_LIMIT_MAX: '3' });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) {
        statuses.push((await app.inject('/unknown-code')).statusCode);
      }
      expect(statuses).toEqual([404, 404, 404, 429]);

      const limited = await app.inject('/unknown-code');
      expect(limited.json()).toMatchObject({ statusCode: 429, error: 'Too Many Requests' });
      expect(limited.headers['retry-after']).toBeDefined();

      const health = await app.inject('/health');
      expect(health.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
