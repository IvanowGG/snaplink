import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Database } from '../db/database.js';
import { referrerHost, type LinkService } from '../services/link-service.js';
import { codeParams, errorResponse, healthResponse } from '../schemas.js';

export interface PublicRoutesOptions {
  service: LinkService;
  db: Database;
  version: string;
}

/** Unauthenticated routes: health check and the redirect itself. */
export const publicRoutes: FastifyPluginAsyncZod<PublicRoutesOptions> = async (app, { service, db, version }) => {
  app.get(
    '/health',
    {
      config: { rateLimit: false },
      schema: {
        tags: ['system'],
        summary: 'Liveness and database health',
        response: { 200: healthResponse },
      },
    },
    async () => {
      db.prepare('SELECT 1').get();
      return { status: 'ok' as const, uptime: process.uptime(), database: 'ok' as const, version };
    },
  );

  app.get(
    '/:code',
    {
      schema: {
        tags: ['redirect'],
        summary: 'Redirect to the destination URL and record a click',
        params: codeParams,
        response: { 404: errorResponse, 410: errorResponse },
      },
    },
    async (request, reply) => {
      // Fastify serves HEAD through this handler too; only real GETs count as clicks.
      const click =
        request.method === 'GET'
          ? {
              referrer: referrerHost(request.headers.referer),
              userAgent: request.headers['user-agent']?.slice(0, 512) ?? null,
              ip: request.ip,
            }
          : null;
      const link = service.resolve(request.params.code, click);
      return reply.header('cache-control', 'private, max-age=0, no-store').redirect(link.targetUrl, 302);
    },
  );
};
