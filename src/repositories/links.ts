import type { Database } from '../db/database.js';

export interface Link {
  id: number;
  code: string;
  targetUrl: string;
  createdAt: string;
  expiresAt: string | null;
  clickCount: number;
}

interface LinkRow {
  id: number;
  code: string;
  target_url: string;
  created_at: string;
  expires_at: string | null;
  click_count: number;
}

export interface NewLink {
  code: string;
  targetUrl: string;
  expiresAt: string | null;
}

export interface LinkPatch {
  targetUrl?: string;
  expiresAt?: string | null;
}

export interface ClickInput {
  referrer: string | null;
  userAgent: string | null;
  clickedAt: string;
  /** Anonymous per-day visitor fingerprint (see LinkService), or null. */
  visitorHash?: string | null;
}

export interface LinkStats {
  totalClicks: number;
  /** Sum of daily unique visitors (visitor ids rotate every UTC day). */
  uniqueVisitors: number;
  lastClickAt: string | null;
  referrers: { referrer: string; clicks: number }[];
  daily: { date: string; clicks: number; visitors: number }[];
}

const toLink = (row: LinkRow): Link => ({
  id: row.id,
  code: row.code,
  targetUrl: row.target_url,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  clickCount: row.click_count,
});

/** Data access for links and their click events. All SQL lives here. */
export class LinkRepository {
  constructor(private readonly db: Database) {}

  create(input: NewLink, now = new Date()): Link {
    const row = this.db
      .prepare(
        `INSERT INTO links (code, target_url, created_at, expires_at)
         VALUES (?, ?, ?, ?)
         RETURNING *`,
      )
      .get(input.code, input.targetUrl, now.toISOString(), input.expiresAt) as unknown as LinkRow;
    return toLink(row);
  }

  findByCode(code: string): Link | undefined {
    const row = this.db.prepare('SELECT * FROM links WHERE code = ?').get(code) as
      | LinkRow
      | undefined;
    return row ? toLink(row) : undefined;
  }

  exists(code: string): boolean {
    return this.db.prepare('SELECT 1 FROM links WHERE code = ?').get(code) !== undefined;
  }

  list(options: { limit: number; offset: number }): { items: Link[]; total: number } {
    const rows = this.db
      .prepare('SELECT * FROM links ORDER BY id DESC LIMIT ? OFFSET ?')
      .all(options.limit, options.offset) as unknown as LinkRow[];
    const { total } = this.db.prepare('SELECT COUNT(*) AS total FROM links').get() as {
      total: number;
    };
    return { items: rows.map(toLink), total };
  }

  update(code: string, patch: LinkPatch): Link | undefined {
    const sets: string[] = [];
    const values: (string | null)[] = [];
    if (patch.targetUrl !== undefined) {
      sets.push('target_url = ?');
      values.push(patch.targetUrl);
    }
    if (patch.expiresAt !== undefined) {
      sets.push('expires_at = ?');
      values.push(patch.expiresAt);
    }
    if (sets.length === 0) return this.findByCode(code);

    const row = this.db
      .prepare(`UPDATE links SET ${sets.join(', ')} WHERE code = ? RETURNING *`)
      .get(...values, code) as LinkRow | undefined;
    return row ? toLink(row) : undefined;
  }

  delete(code: string): boolean {
    const result = this.db.prepare('DELETE FROM links WHERE code = ?').run(code);
    return Number(result.changes) > 0;
  }

  /** Stores a click event and bumps the denormalised counter atomically. */
  recordClick(linkId: number, click: ClickInput): void {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO clicks (link_id, clicked_at, referrer, user_agent, visitor_hash)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(linkId, click.clickedAt, click.referrer, click.userAgent, click.visitorHash ?? null);
      this.db.prepare('UPDATE links SET click_count = click_count + 1 WHERE id = ?').run(linkId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /**
   * Aggregated analytics for one link: total clicks, top referrers and
   * per-day buckets (UTC) for the last `days` days, including days with zero clicks.
   */
  stats(linkId: number, days: number, now = new Date()): LinkStats {
    const totals = this.db
      .prepare(
        `SELECT COUNT(*) AS total, MAX(clicked_at) AS last,
                COUNT(DISTINCT visitor_hash) AS visitors
         FROM clicks WHERE link_id = ?`,
      )
      .get(linkId) as { total: number; last: string | null; visitors: number };

    const referrers = this.db
      .prepare(
        `SELECT COALESCE(referrer, 'direct') AS referrer, COUNT(*) AS clicks
         FROM clicks WHERE link_id = ?
         GROUP BY COALESCE(referrer, 'direct')
         ORDER BY clicks DESC, referrer ASC
         LIMIT 10`,
      )
      .all(linkId) as unknown as { referrer: string; clicks: number }[];

    const start = new Date(now);
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - (days - 1));

    const buckets = this.db
      .prepare(
        `SELECT substr(clicked_at, 1, 10) AS date, COUNT(*) AS clicks,
                COUNT(DISTINCT visitor_hash) AS visitors
         FROM clicks WHERE link_id = ? AND clicked_at >= ?
         GROUP BY date`,
      )
      .all(linkId, start.toISOString()) as unknown as { date: string; clicks: number; visitors: number }[];
    const byDate = new Map(buckets.map((b) => [b.date, b]));

    const daily: LinkStats['daily'] = [];
    for (let i = 0; i < days; i++) {
      const day = new Date(start);
      day.setUTCDate(start.getUTCDate() + i);
      const date = day.toISOString().slice(0, 10);
      const bucket = byDate.get(date);
      daily.push({ date, clicks: bucket?.clicks ?? 0, visitors: bucket?.visitors ?? 0 });
    }

    return {
      totalClicks: totals.total,
      uniqueVisitors: totals.visitors,
      lastClickAt: totals.last,
      referrers: referrers.map((r) => ({ referrer: r.referrer, clicks: r.clicks })),
      daily,
    };
  }
}
