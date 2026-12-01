import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auth, createTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
let app: FastifyInstance;

beforeEach(async () => {
  ctx = await createTestApp();
  app = ctx.app;
});

afterEach(async () => {
  await app.close();
});

const createLink = (payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/links', headers: auth, payload });

describe('GET /health', () => {
  it('reports ok without auth', async () => {
    const res = await app.inject('/health');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', database: 'ok', version: '1.2.0' });
  });
});

describe('authentication', () => {
  it('rejects requests without an API key', async () => {
    const res = await app.inject('/api/links');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'Unauthorized' });
  });

  it('rejects an invalid key', async () => {
    const res = await app.inject({ url: '/api/links', headers: { 'x-api-key': 'wrong' } });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe('Invalid API key.');
  });

  it('accepts any configured key via X-API-Key or Bearer token', async () => {
    const viaHeader = await app.inject({ url: '/api/links', headers: { 'x-api-key': 'second-key' } });
    const viaBearer = await app.inject({
      url: '/api/links',
      headers: { authorization: 'Bearer test-key-123' },
    });
    expect(viaHeader.statusCode).toBe(200);
    expect(viaBearer.statusCode).toBe(200);
  });
});

describe('POST /api/links', () => {
  it('creates a link with a random code', async () => {
    const res = await createLink({ url: 'https://example.com/some/long/path?x=1' });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.code).toMatch(/^[0-9A-Za-z]{7}$/);
    expect(body).toMatchObject({
      shortUrl: `https://snap.test/${body.code}`,
      targetUrl: 'https://example.com/some/long/path?x=1',
      createdAt: '2026-06-15T12:00:00.000Z',
      expiresAt: null,
      clickCount: 0,
    });
    expect(res.headers.location).toBe(`/api/links/${body.code}`);
  });

  it('honours a custom alias and rejects duplicates', async () => {
    const first = await createLink({ url: 'https://example.com', alias: 'my-alias' });
    expect(first.statusCode).toBe(201);
    expect(first.json().code).toBe('my-alias');

    const second = await createLink({ url: 'https://other.com', alias: 'my-alias' });
    expect(second.statusCode).toBe(409);
  });

  it('rejects reserved aliases', async () => {
    const res = await createLink({ url: 'https://example.com', alias: 'docs' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/reserved/);
  });

  it.each([
    [{ url: 'not a url' }, 'body.url'],
    [{ url: 'javascript:alert(1)' }, 'body.url'],
    [{ url: 'https://example.com', alias: 'a b' }, 'body.alias'],
    [{ url: 'https://example.com', expiresIn: -5 }, 'body.expiresIn'],
    [{ url: 'https://example.com', expiresAt: 'tomorrow' }, 'body.expiresAt'],
  ])('validates input %j', async (payload, path) => {
    const res = await createLink(payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().details.map((d: { path: string }) => d.path)).toContain(path);
  });

  it('rejects both expiresAt and expiresIn', async () => {
    const res = await createLink({
      url: 'https://example.com',
      expiresAt: '2030-01-01T00:00:00Z',
      expiresIn: 60,
    });
    expect(res.statusCode).toBe(400);
  });

  it('computes expiry from expiresIn and rejects past expiresAt', async () => {
    const relative = await createLink({ url: 'https://example.com', expiresIn: 3600 });
    expect(relative.json().expiresAt).toBe('2026-06-15T13:00:00.000Z');

    const past = await createLink({ url: 'https://example.com', expiresAt: '2020-01-01T00:00:00Z' });
    expect(past.statusCode).toBe(400);
  });

  it('refuses to shorten its own URLs', async () => {
    const res = await createLink({ url: 'https://snap.test/abc' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/links',
      headers: { ...auth, 'content-type': 'application/json' },
      payload: '{"url":',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ statusCode: 400 });
  });
});

describe('GET /:code', () => {
  it('redirects and records the click with its referrer', async () => {
    await createLink({ url: 'https://example.com/target', alias: 'go-now' });

    const res = await app.inject({
      url: '/go-now',
      headers: { referer: 'https://news.ycombinator.com/item?id=1' },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('https://example.com/target');
    expect(res.headers['cache-control']).toContain('no-store');

    const link = await app.inject({ url: '/api/links/go-now', headers: auth });
    expect(link.json().clickCount).toBe(1);
  });

  it('does not count HEAD requests as clicks', async () => {
    await createLink({ url: 'https://example.com', alias: 'peek' });
    const res = await app.inject({ method: 'HEAD', url: '/peek' });
    expect(res.statusCode).toBe(302);
    const link = await app.inject({ url: '/api/links/peek', headers: auth });
    expect(link.json().clickCount).toBe(0);
  });

  it('returns 404 for unknown codes', async () => {
    const res = await app.inject('/missing');
    expect(res.statusCode).toBe(404);
  });

  it('returns 410 once a link has expired and does not count the click', async () => {
    await createLink({ url: 'https://example.com', alias: 'soon', expiresIn: 60 });
    ctx.clock.now = new Date('2026-06-15T12:01:00.000Z');

    const res = await app.inject('/soon');
    expect(res.statusCode).toBe(410);
    const link = await app.inject({ url: '/api/links/soon', headers: auth });
    expect(link.json().clickCount).toBe(0);
  });
});

describe('managing links', () => {
  it('lists links with pagination', async () => {
    for (const alias of ['aaa', 'bbb', 'ccc']) {
      await createLink({ url: 'https://example.com', alias });
    }
    const res = await app.inject({ url: '/api/links?limit=2&offset=1', headers: auth });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ total: 3, limit: 2, offset: 1 });
    expect(body.items.map((l: { code: string }) => l.code)).toEqual(['bbb', 'aaa']);
  });

  it('validates pagination parameters', async () => {
    const res = await app.inject({ url: '/api/links?limit=500', headers: auth });
    expect(res.statusCode).toBe(400);
  });

  it('gets, updates and deletes a link', async () => {
    await createLink({ url: 'https://example.com', alias: 'edit-me', expiresIn: 60 });

    const patched = await app.inject({
      method: 'PATCH',
      url: '/api/links/edit-me',
      headers: auth,
      payload: { url: 'https://example.org/new', expiresAt: null },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ targetUrl: 'https://example.org/new', expiresAt: null });

    const removed = await app.inject({ method: 'DELETE', url: '/api/links/edit-me', headers: auth });
    expect(removed.statusCode).toBe(204);
    expect(removed.body).toBe('');

    const gone = await app.inject({ url: '/api/links/edit-me', headers: auth });
    expect(gone.statusCode).toBe(404);
  });

  it('rejects empty updates and unknown codes', async () => {
    await createLink({ url: 'https://example.com', alias: 'keep' });
    const empty = await app.inject({
      method: 'PATCH',
      url: '/api/links/keep',
      headers: auth,
      payload: {},
    });
    expect(empty.statusCode).toBe(400);

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/links/none',
      headers: auth,
      payload: { url: 'https://example.com' },
    });
    expect(missing.statusCode).toBe(404);

    const deleteMissing = await app.inject({
      method: 'DELETE',
      url: '/api/links/none',
      headers: auth,
    });
    expect(deleteMissing.statusCode).toBe(404);
  });
});

describe('GET /api/links/:code/stats', () => {
  it('aggregates clicks per referrer and per day', async () => {
    await createLink({ url: 'https://example.com', alias: 'stats' });
    await app.inject({ url: '/stats', headers: { referer: 'https://twitter.com/x' } });
    await app.inject({ url: '/stats', headers: { referer: 'https://twitter.com/y' } });
    ctx.clock.now = new Date('2026-06-16T09:00:00.000Z');
    await app.inject({ url: '/stats' });

    const res = await app.inject({ url: '/api/links/stats/stats?days=3', headers: auth });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      code: 'stats',
      totalClicks: 3,
      uniqueVisitors: 2,
      lastClickAt: '2026-06-16T09:00:00.000Z',
      referrers: [
        { referrer: 'twitter.com', clicks: 2 },
        { referrer: 'direct', clicks: 1 },
      ],
      daily: [
        { date: '2026-06-14', clicks: 0, visitors: 0 },
        { date: '2026-06-15', clicks: 2, visitors: 1 },
        { date: '2026-06-16', clicks: 1, visitors: 1 },
      ],
    });
  });

  it('counts different IPs and user agents as different visitors', async () => {
    await createLink({ url: 'https://example.com', alias: 'uniq' });
    await app.inject({ url: '/uniq', remoteAddress: '10.0.0.1', headers: { 'user-agent': 'A' } });
    await app.inject({ url: '/uniq', remoteAddress: '10.0.0.1', headers: { 'user-agent': 'A' } });
    await app.inject({ url: '/uniq', remoteAddress: '10.0.0.1', headers: { 'user-agent': 'B' } });
    await app.inject({ url: '/uniq', remoteAddress: '10.0.0.2', headers: { 'user-agent': 'A' } });

    const res = await app.inject({ url: '/api/links/uniq/stats?days=1', headers: auth });
    expect(res.json()).toMatchObject({ totalClicks: 4, uniqueVisitors: 3 });
  });

  it('returns 404 for unknown links', async () => {
    const res = await app.inject({ url: '/api/links/nope/stats', headers: auth });
    expect(res.statusCode).toBe(404);
  });
});

describe('OpenAPI', () => {
  it('serves the generated document and Swagger UI', async () => {
    const spec = await app.inject('/docs/json');
    expect(spec.statusCode).toBe(200);
    const doc = spec.json();
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/api/links',
        '/api/links/{code}',
        '/api/links/{code}/stats',
        '/{code}',
        '/health',
      ]),
    );
    expect(doc.components.securitySchemes.apiKey).toMatchObject({ in: 'header', name: 'X-API-Key' });

    const ui = await app.inject('/docs/');
    expect(ui.statusCode).toBe(200);
    expect(ui.headers['content-type']).toContain('text/html');
  });
});

describe('GET /api/links/:code/qr', () => {
  it('returns an SVG QR code by default', async () => {
    await createLink({ url: 'https://example.com', alias: 'qr-me' });
    const res = await app.inject({ url: '/api/links/qr-me/qr', headers: auth });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    expect(res.body).toMatch(/^<svg[^>]*xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  });

  it('returns a PNG of the requested size', async () => {
    await createLink({ url: 'https://example.com', alias: 'qr-png' });
    const res = await app.inject({ url: '/api/links/qr-png/qr?format=png&size=256', headers: auth });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    const png = res.rawPayload;
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(256); // IHDR width
  });

  it('validates parameters, requires auth and 404s for unknown links', async () => {
    await createLink({ url: 'https://example.com', alias: 'qr-x' });
    expect((await app.inject({ url: '/api/links/qr-x/qr?format=gif', headers: auth })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/links/qr-x/qr?size=10', headers: auth })).statusCode).toBe(400);
    expect((await app.inject('/api/links/qr-x/qr')).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/links/nope/qr', headers: auth })).statusCode).toBe(404);
  });
});

describe('POST /api/links/bulk', () => {
  it('creates links independently and reports per-item results', async () => {
    await createLink({ url: 'https://example.com', alias: 'taken' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/links/bulk',
      headers: auth,
      payload: {
        links: [
          { url: 'https://one.example.com', alias: 'one' },
          { url: 'https://two.example.com', alias: 'taken' },
          { url: 'https://three.example.com', expiresIn: 60 },
          { url: 'https://snap.test/self' },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ created: 2, failed: 2 });
    expect(body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, false, true, false]);
    expect(body.results[0].link).toMatchObject({ code: 'one', shortUrl: 'https://snap.test/one' });
    expect(body.results[1].error).toEqual({ statusCode: 409, message: 'Alias "taken" is already taken' });
    expect(body.results[3].error.statusCode).toBe(400);

    const list = await app.inject({ url: '/api/links', headers: auth });
    expect(list.json().total).toBe(3);
  });

  it('validates the batch as a whole', async () => {
    const empty = await app.inject({ method: 'POST', url: '/api/links/bulk', headers: auth, payload: { links: [] } });
    expect(empty.statusCode).toBe(400);

    const tooMany = await app.inject({
      method: 'POST',
      url: '/api/links/bulk',
      headers: auth,
      payload: { links: Array.from({ length: 101 }, (_, i) => ({ url: `https://e.com/${i}` })) },
    });
    expect(tooMany.statusCode).toBe(400);

    const badItem = await app.inject({
      method: 'POST',
      url: '/api/links/bulk',
      headers: auth,
      payload: { links: [{ url: 'https://ok.com' }, { url: 'nope' }] },
    });
    expect(badItem.statusCode).toBe(400);
    expect(badItem.json().details[0].path).toBe('body.links.1.url');
  });
});
