import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrate, openDatabase, type Database } from '../src/db/database.js';
import { migrations } from '../src/db/migrations.js';
import { LinkRepository } from '../src/repositories/links.js';

describe('migrations', () => {
  it('applies all migrations once and is idempotent', () => {
    const db = openDatabase(':memory:');
    expect(migrate(db, migrations)).toBe(0);
    const versions = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
    expect(versions.map((v) => v.version)).toEqual(migrations.map((m) => m.version));
  });

  it('upgrades a v1.0.0 database (schema 2) without losing clicks', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db, migrations.slice(0, 2));
    db.exec("INSERT INTO links (code, target_url, created_at) VALUES ('old', 'https://a.com', 'x')");
    db.exec("INSERT INTO clicks (link_id, clicked_at) VALUES (1, '2026-01-01T00:00:00.000Z')");

    expect(migrate(db, migrations)).toBe(migrations.length - 2);
    const row = db.prepare('SELECT visitor_hash FROM clicks').get();
    expect(row).toEqual({ visitor_hash: null });
  });

  it('rolls back a failing migration', () => {
    const db = openDatabase(':memory:');
    const broken = [...migrations, { version: 99, name: 'broken', sql: 'CREATE TABLE oops (' }];
    expect(() => migrate(db, broken)).toThrow(/Migration 99/);
    const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get();
    expect(row?.v).toBe(migrations.length);
  });
});

describe('LinkRepository', () => {
  let db: Database;
  let repo: LinkRepository;

  beforeEach(() => {
    db = openDatabase(':memory:');
    repo = new LinkRepository(db);
  });

  it('creates and finds a link', () => {
    const created = repo.create({ code: 'abc', targetUrl: 'https://example.com', expiresAt: null });
    expect(created).toMatchObject({ code: 'abc', targetUrl: 'https://example.com', clickCount: 0 });
    expect(repo.findByCode('abc')).toEqual(created);
    expect(repo.findByCode('nope')).toBeUndefined();
    expect(repo.exists('abc')).toBe(true);
  });

  it('enforces unique codes', () => {
    repo.create({ code: 'dup', targetUrl: 'https://a.com', expiresAt: null });
    expect(() => repo.create({ code: 'dup', targetUrl: 'https://b.com', expiresAt: null })).toThrow();
  });

  it('lists newest first with a total', () => {
    for (const code of ['one', 'two', 'three']) {
      repo.create({ code, targetUrl: `https://${code}.com`, expiresAt: null });
    }
    const page = repo.list({ limit: 2, offset: 0 });
    expect(page.total).toBe(3);
    expect(page.items.map((l) => l.code)).toEqual(['three', 'two']);
  });

  it('updates only the provided fields', () => {
    repo.create({ code: 'upd', targetUrl: 'https://old.com', expiresAt: '2030-01-01T00:00:00.000Z' });
    const updated = repo.update('upd', { targetUrl: 'https://new.com' });
    expect(updated).toMatchObject({ targetUrl: 'https://new.com', expiresAt: '2030-01-01T00:00:00.000Z' });
    expect(repo.update('upd', { expiresAt: null })?.expiresAt).toBeNull();
    expect(repo.update('missing', { targetUrl: 'https://x.com' })).toBeUndefined();
  });

  it('deletes links and cascades clicks', () => {
    const link = repo.create({ code: 'del', targetUrl: 'https://a.com', expiresAt: null });
    repo.recordClick(link.id, { referrer: null, userAgent: null, clickedAt: new Date().toISOString() });
    expect(repo.delete('del')).toBe(true);
    expect(repo.delete('del')).toBe(false);
    const row = db.prepare('SELECT COUNT(*) AS n FROM clicks').get();
    expect(row?.n).toBe(0);
  });

  it('counts distinct visitor hashes per day', () => {
    const link = repo.create({ code: 'uniq', targetUrl: 'https://a.com', expiresAt: null });
    const clicks: [string, string][] = [
      ['2026-03-10T08:00:00.000Z', 'aaa'],
      ['2026-03-10T09:00:00.000Z', 'aaa'],
      ['2026-03-10T10:00:00.000Z', 'bbb'],
      ['2026-03-11T08:00:00.000Z', 'ccc'],
    ];
    for (const [clickedAt, visitorHash] of clicks) {
      repo.recordClick(link.id, { clickedAt, referrer: null, userAgent: null, visitorHash });
    }
    const stats = repo.stats(link.id, 2, new Date('2026-03-11T12:00:00.000Z'));
    expect(stats.uniqueVisitors).toBe(3);
    expect(stats.daily).toEqual([
      { date: '2026-03-10', clicks: 3, visitors: 2 },
      { date: '2026-03-11', clicks: 1, visitors: 1 },
    ]);
  });

  it('aggregates click statistics into referrers and day buckets', () => {
    const link = repo.create({ code: 'stat', targetUrl: 'https://a.com', expiresAt: null });
    const now = new Date('2026-03-10T12:00:00.000Z');
    const clicks: [string, string | null][] = [
      ['2026-03-10T08:00:00.000Z', 'news.ycombinator.com'],
      ['2026-03-10T09:00:00.000Z', 'news.ycombinator.com'],
      ['2026-03-09T09:00:00.000Z', null],
      ['2026-03-01T09:00:00.000Z', 'twitter.com'],
    ];
    for (const [clickedAt, referrer] of clicks) {
      repo.recordClick(link.id, { clickedAt, referrer, userAgent: 'vitest' });
    }

    const stats = repo.stats(link.id, 3, now);
    expect(stats.totalClicks).toBe(4);
    expect(stats.lastClickAt).toBe('2026-03-10T09:00:00.000Z');
    expect(stats.referrers[0]).toEqual({ referrer: 'news.ycombinator.com', clicks: 2 });
    expect(stats.referrers).toContainEqual({ referrer: 'direct', clicks: 1 });
    expect(stats.daily).toEqual([
      { date: '2026-03-08', clicks: 0, visitors: 0 },
      { date: '2026-03-09', clicks: 1, visitors: 0 },
      { date: '2026-03-10', clicks: 2, visitors: 0 },
    ]);
    expect(stats.uniqueVisitors).toBe(0);
    expect(repo.findByCode('stat')?.clickCount).toBe(4);
  });
});
