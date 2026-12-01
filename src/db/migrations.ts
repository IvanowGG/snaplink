export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * Ordered, append-only list of schema migrations.
 * Never edit a migration that has shipped; add a new one instead.
 */
export const migrations: readonly Migration[] = [
  {
    version: 1,
    name: 'create_links',
    sql: `
      CREATE TABLE links (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        code        TEXT    NOT NULL UNIQUE,
        target_url  TEXT    NOT NULL,
        created_at  TEXT    NOT NULL,
        expires_at  TEXT,
        click_count INTEGER NOT NULL DEFAULT 0
      );
    `,
  },
  {
    version: 2,
    name: 'create_clicks',
    sql: `
      CREATE TABLE clicks (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        link_id    INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
        clicked_at TEXT    NOT NULL,
        referrer   TEXT,
        user_agent TEXT
      );
      CREATE INDEX idx_clicks_link_time ON clicks(link_id, clicked_at);
    `,
  },
  {
    version: 3,
    name: 'add_click_visitor_hash',
    sql: `
      ALTER TABLE clicks ADD COLUMN visitor_hash TEXT;
    `,
  },
];
