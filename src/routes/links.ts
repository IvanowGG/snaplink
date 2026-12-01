import type { preHandlerAsyncHookHandler } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { Link } from '../repositories/links.js';
import { HttpError } from '../lib/errors.js';
import type { LinkService } from '../services/link-service.js';
import {
  bulkCreateBody,
  bulkCreateResponse,
  codeParams,
  createLinkBody,
  errorResponse,
  linkListResponse,
  linkResponse,
  listQuery,
  qrQuery,
  statsQuery,
  statsResponse,
  updateLinkBody,
} from '../schemas.js';

export interface LinkRoutesOptions {
  service: LinkService;
  requireApiKey: preHandlerAsyncHookHandler;
}

const security = [{ apiKey: [] }];

/** Management API for short links. Mounted under /api and protected by API key. */
export const linkRoutes: FastifyPluginAsyncZod<LinkRoutesOptions> = async (app, { service, requireApiKey }) => {
  app.addHook('preHandler', requireApiKey);

  const view = (link: Link) => ({
    code: link.code,
    shortUrl: service.shortUrl(link.code),
    targetUrl: link.targetUrl,
    createdAt: link.createdAt,
    expiresAt: link.expiresAt,
    clickCount: link.clickCount,
  });

  app.post(
    '/links',
    {
      schema: {
        tags: ['links'],
        summary: 'Create a short link',
        security,
        body: createLinkBody,
        response: { 201: linkResponse, 400: errorResponse, 401: errorResponse, 409: errorResponse },
      },
    },
    async (request, reply) => {
      const link = service.create(request.body);
      return reply.code(201).header('location', `/api/links/${encodeURIComponent(link.code)}`).send(view(link));
    },
  );

  app.post(
    '/links/bulk',
    {
      schema: {
        tags: ['links'],
        summary: 'Create up to 100 links in one request',
        description:
          'Each item is processed independently (not atomic). The response lists a result per input index.',
        security,
        body: bulkCreateBody,
        response: { 200: bulkCreateResponse, 400: errorResponse, 401: errorResponse },
      },
    },
    async (request) => {
      const results = request.body.links.map((input, index) => {
        try {
          return { index, ok: true, link: view(service.create(input)) };
        } catch (error) {
          if (error instanceof HttpError) {
            return { index, ok: false, error: { statusCode: error.statusCode, message: error.message } };
          }
          throw error;
        }
      });
      const created = results.filter((r) => r.ok).length;
      return { created, failed: results.length - created, results };
    },
  );

  app.get(
    '/links',
    {
      schema: {
        tags: ['links'],
        summary: 'List short links (newest first)',
        security,
        querystring: listQuery,
        response: { 200: linkListResponse, 401: errorResponse },
      },
    },
    async (request) => {
      const { limit, offset } = request.query;
      const page = service.list(limit, offset);
      return { items: page.items.map(view), total: page.total, limit, offset };
    },
  );

  app.get(
    '/links/:code',
    {
      schema: {
        tags: ['links'],
        summary: 'Get a short link',
        security,
        params: codeParams,
        response: { 200: linkResponse, 401: errorResponse, 404: errorResponse },
      },
    },
    async (request) => view(service.get(request.params.code)),
  );

  app.patch(
    '/links/:code',
    {
      schema: {
        tags: ['links'],
        summary: 'Update the destination or expiry of a link',
        security,
        params: codeParams,
        body: updateLinkBody,
        response: { 200: linkResponse, 400: errorResponse, 401: errorResponse, 404: errorResponse },
      },
    },
    async (request) => view(service.update(request.params.code, request.body)),
  );

  app.delete(
    '/links/:code',
    {
      schema: {
        tags: ['links'],
        summary: 'Delete a link and its click history',
        security,
        params: codeParams,
        response: { 204: z.null().describe('Deleted'), 401: errorResponse, 404: errorResponse },
      },
    },
    async (request, reply) => {
      service.delete(request.params.code);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/links/:code/qr',
    {
      schema: {
        tags: ['links'],
        summary: 'QR code for the short URL (SVG or PNG)',
        security,
        params: codeParams,
        querystring: qrQuery,
        response: {
          200: z.any().describe('image/svg+xml or image/png'),
          401: errorResponse,
          404: errorResponse,
        },
      },
    },
    async (request, reply) => {
      const link = service.get(request.params.code);
      const url = service.shortUrl(link.code);
      const { format, size, margin } = request.query;
      void reply.header('cache-control', 'public, max-age=86400');
      if (format === 'png') {
        const png = await QRCode.toBuffer(url, { type: 'png', width: size, margin, errorCorrectionLevel: 'M' });
        return reply.type('image/png').send(png);
      }
      const svg = await QRCode.toString(url, { type: 'svg', margin, errorCorrectionLevel: 'M' });
      return reply.type('image/svg+xml; charset=utf-8').send(svg);
    },
  );

  app.get(
    '/links/:code/stats',
    {
      schema: {
        tags: ['analytics'],
        summary: 'Click analytics: totals, top referrers and daily buckets',
        security,
        params: codeParams,
        querystring: statsQuery,
        response: { 200: statsResponse, 401: errorResponse, 404: errorResponse },
      },
    },
    async (request) => service.stats(request.params.code, request.query.days),
  );
};
