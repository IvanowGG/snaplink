import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';

export const API_KEY = 'test-key-123';

export interface TestContext {
  app: FastifyInstance;
  clock: { now: Date };
}

export async function createTestApp(
  overrides: Partial<Record<keyof Config, string>> = {},
): Promise<TestContext> {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    API_KEYS: `${API_KEY},second-key`,
    BASE_URL: 'https://snap.test',
    RATE_LIMIT_MAX: '1000',
    ...overrides,
  });
  const clock = { now: new Date('2026-06-15T12:00:00.000Z') };
  const app = await buildApp({ config, db: openDatabase(':memory:'), now: () => clock.now });
  await app.ready();
  return { app, clock };
}

export const auth = { 'x-api-key': API_KEY };
