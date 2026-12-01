import { readFileSync } from 'node:fs';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Config } from './config.js';
import { openDatabase, type Database } from './db/database.js';
import { HttpError } from './lib/errors.js';
import { createApiKeyGuard } from './plugins/auth.js';
import { LinkRepository } from './repositories/links.js';
import { linkRoutes } from './routes/links.js';
import { publicRoutes } from './routes/public.js';
import { LinkService } from './services/link-service.js';

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

export interface BuildAppOptions {
  config: Config;
  /** Inject an existing database (tests); otherwise DATABASE_PATH is opened. */
  db?: Database;
  /** Override the clock (tests). */
  now?: () => Date;
}

export async function buildApp({ config, db, now }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.LOG_LEVEL === 'silent' ? false : { level: config.LOG_LEVEL },
    trustProxy: config.TRUST_PROXY,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const database = db ?? openDatabase(config.DATABASE_PATH);
  const service = new LinkService(new LinkRepository(database), {
    baseUrl: config.BASE_URL,
    codeLength: config.CODE_LENGTH,
    ...(now && { now }),
  });

  app.addHook('onClose', () => {
    if (!db) database.close();
  });

  app.setErrorHandler((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Request validation failed',
        details: error.validation.map((issue) => ({
          path: [error.validationContext, issue.instancePath.replace(/^\//, '').replaceAll('/', '.')]
            .filter(Boolean)
            .join('.'),
          message: issue.message ?? 'Invalid value',
        })),
      });
    }
    if (error instanceof HttpError) {
      return reply
        .code(error.statusCode)
        .send({ statusCode: error.statusCode, error: error.error, message: error.message });
    }
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    if (statusCode >= 500) {
      request.log.error(error);
      return reply
        .code(500)
        .send({ statusCode: 500, error: 'Internal Server Error', message: 'Something went wrong' });
    }
    // Errors raised by Fastify/plugins themselves (rate limit, bad JSON, payload too large...)
    const message = error instanceof Error ? error.message : 'Request failed';
    return reply.code(statusCode).send({
      statusCode,
      error: statusCode === 429 ? 'Too Many Requests' : 'Bad Request',
      message,
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      statusCode: 404,
      error: 'Not Found',
      message: `Route ${request.method} ${request.url} not found`,
    }),
  );

  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW,
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'snaplink',
        description: 'URL shortener API with click analytics.',
        version,
        license: { name: 'MIT' },
      },
      servers: [{ url: config.BASE_URL }],
      tags: [
        { name: 'links', description: 'Manage short links' },
        { name: 'analytics', description: 'Click statistics' },
        { name: 'redirect', description: 'Public redirect endpoint' },
        { name: 'system', description: 'Operational endpoints' },
      ],
      components: {
        securitySchemes: {
          apiKey: { type: 'apiKey', name: 'X-API-Key', in: 'header' },
        },
      },
    },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  await app.register(publicRoutes, { service, db: database, version });
  await app.register(linkRoutes, {
    prefix: '/api',
    service,
    requireApiKey: createApiKeyGuard(config.API_KEYS),
  });

  return app;
}
