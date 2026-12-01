import { z } from 'zod';
import { ALIAS_PATTERN } from './lib/codes.js';

const httpUrl = z
  .url({ protocol: /^https?$/, error: 'Must be an absolute http(s) URL' })
  .max(2048)
  .describe('Destination URL (http or https)');

const isoDateTime = z.iso.datetime({ offset: true });

export const codeParams = z.object({
  code: z.string().min(1).max(64).describe('Short code or custom alias'),
});

export const createLinkBody = z
  .object({
    url: httpUrl,
    alias: z
      .string()
      .regex(ALIAS_PATTERN, 'Alias must be 3-64 characters: letters, digits, "-" or "_"')
      .optional()
      .describe('Custom alias to use instead of a random code'),
    expiresAt: isoDateTime.optional().describe('Absolute expiry time (ISO 8601)'),
    expiresIn: z
      .number()
      .int()
      .positive()
      .max(60 * 60 * 24 * 365 * 10)
      .optional()
      .describe('Relative expiry in seconds (alternative to expiresAt)'),
  })
  .refine((body) => !(body.expiresAt && body.expiresIn), {
    message: 'Provide either expiresAt or expiresIn, not both',
    path: ['expiresIn'],
  });

export const BULK_LIMIT = 100;

export const bulkCreateBody = z.object({
  links: z.array(createLinkBody).min(1).max(BULK_LIMIT).describe(`1-${BULK_LIMIT} links to create`),
});

export const updateLinkBody = z
  .object({
    url: httpUrl.optional(),
    expiresAt: isoDateTime.nullable().optional().describe('New expiry, or null to never expire'),
  })
  .refine((body) => body.url !== undefined || body.expiresAt !== undefined, {
    message: 'Provide at least one of url or expiresAt',
  });

export const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const statsQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const qrQuery = z.object({
  format: z.enum(['svg', 'png']).default('svg'),
  size: z.coerce.number().int().min(64).max(2048).default(512).describe('Width in pixels (PNG only)'),
  margin: z.coerce.number().int().min(0).max(16).default(2).describe('Quiet zone in modules'),
});

export const linkResponse = z
  .object({
    code: z.string(),
    shortUrl: z.string(),
    targetUrl: z.string(),
    createdAt: z.string(),
    expiresAt: z.string().nullable(),
    clickCount: z.number().int(),
  })
  .meta({ id: 'Link' });

export const bulkCreateResponse = z.object({
  created: z.number().int(),
  failed: z.number().int(),
  results: z.array(
    z.object({
      index: z.number().int(),
      ok: z.boolean(),
      link: linkResponse.optional(),
      error: z.object({ statusCode: z.number().int(), message: z.string() }).optional(),
    }),
  ),
});

export const linkListResponse = z.object({
  items: z.array(linkResponse),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
});

export const statsResponse = z
  .object({
    code: z.string(),
    totalClicks: z.number().int(),
    uniqueVisitors: z.number().int().describe('Sum of daily unique visitors (anonymous, rotates daily)'),
    lastClickAt: z.string().nullable(),
    referrers: z.array(z.object({ referrer: z.string(), clicks: z.number().int() })),
    daily: z.array(z.object({ date: z.string(), clicks: z.number().int(), visitors: z.number().int() })),
  })
  .meta({ id: 'LinkStats' });

export const errorResponse = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  })
  .meta({ id: 'Error' });

export const healthResponse = z.object({
  status: z.literal('ok'),
  uptime: z.number(),
  database: z.literal('ok'),
  version: z.string(),
});
