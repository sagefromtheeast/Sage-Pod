import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Bump this when adding a migration below. `migrate()` walks from the
 * database's stored `user_version` up to this number, applying each step once.
 */
export const LATEST_SCHEMA_VERSION = 9;

const V1 = `
CREATE TABLE IF NOT EXISTS feeds (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_url          TEXT    NOT NULL UNIQUE,
  title             TEXT    NOT NULL,
  author            TEXT,
  description       TEXT,
  image_url         TEXT,
  link              TEXT,
  language          TEXT,
  explicit          INTEGER NOT NULL DEFAULT 0,
  etag              TEXT,
  last_modified     TEXT,
  last_refreshed_at INTEGER,
  auto_download     INTEGER NOT NULL DEFAULT 0,
  keep_updated      INTEGER NOT NULL DEFAULT 1,
  created_at        INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS episodes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id          INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  guid             TEXT    NOT NULL,
  title            TEXT    NOT NULL,
  description      TEXT,
  link             TEXT,
  published_at     INTEGER,
  duration         INTEGER,
  media_url        TEXT    NOT NULL,
  media_type       TEXT,
  media_size       INTEGER,
  image_url        TEXT,
  season           INTEGER,
  episode_number   INTEGER,
  position         INTEGER NOT NULL DEFAULT 0,
  is_played        INTEGER NOT NULL DEFAULT 0,
  is_favorite      INTEGER NOT NULL DEFAULT 0,
  is_new           INTEGER NOT NULL DEFAULT 1,
  played_at        INTEGER,
  local_path       TEXT,
  download_state   TEXT    NOT NULL DEFAULT 'none',
  downloaded_bytes INTEGER,
  created_at       INTEGER NOT NULL,
  UNIQUE (feed_id, guid)
);

CREATE INDEX IF NOT EXISTS idx_episodes_feed_published
  ON episodes (feed_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_episodes_published
  ON episodes (published_at DESC);
CREATE INDEX IF NOT EXISTS idx_episodes_played_at
  ON episodes (played_at DESC);
CREATE INDEX IF NOT EXISTS idx_episodes_downloads
  ON episodes (download_state);

-- The play queue. 'sort_order' is a float so an item can be dropped between two
-- neighbours by averaging their orders, without renumbering the whole table.
CREATE TABLE IF NOT EXISTS queue (
  episode_id INTEGER PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE,
  sort_order REAL    NOT NULL,
  added_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_queue_order ON queue (sort_order);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const V2 = `
ALTER TABLE feeds ADD COLUMN playback_speed REAL;
ALTER TABLE feeds ADD COLUMN skip_intro_seconds INTEGER;

ALTER TABLE episodes ADD COLUMN chapters_url TEXT;

CREATE TABLE IF NOT EXISTS playback_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  listened_seconds INTEGER NOT NULL,
  date TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_playback_history_date
  ON playback_history (date);
`;

const V3 = `
ALTER TABLE feeds ADD COLUMN next_page_url TEXT;
`;

/** Ordered migrations. Index 0 migrates version 0 -> 1, and so on. */
// Phase 9: previews before subscribing, saved per-podcast filter and sort,
// the last refresh error (for the banner) and Podcasting 2.0 funding links.
const V4 = `
ALTER TABLE feeds ADD COLUMN state TEXT NOT NULL DEFAULT 'subscribed';
ALTER TABLE feeds ADD COLUMN last_refresh_error TEXT;
ALTER TABLE feeds ADD COLUMN episode_filter TEXT;
ALTER TABLE feeds ADD COLUMN episode_sort TEXT;
ALTER TABLE feeds ADD COLUMN funding TEXT;
CREATE INDEX IF NOT EXISTS idx_feeds_state ON feeds (state);
`;

// Phase 10: per-podcast settings. NULL in an override column means "use the
// global setting". auto_download stays for old builds; the override replaces it.
const V5 = `
ALTER TABLE feeds ADD COLUMN custom_title TEXT;
ALTER TABLE feeds ADD COLUMN tags TEXT;
ALTER TABLE feeds ADD COLUMN skip_ending_seconds INTEGER;
ALTER TABLE feeds ADD COLUMN volume_reduction REAL;
ALTER TABLE feeds ADD COLUMN auto_delete INTEGER;
ALTER TABLE feeds ADD COLUMN new_episodes_action TEXT;
ALTER TABLE feeds ADD COLUMN auto_download_override INTEGER;
ALTER TABLE feeds ADD COLUMN download_include TEXT;
ALTER TABLE feeds ADD COLUMN download_exclude TEXT;
ALTER TABLE feeds ADD COLUMN download_min_minutes INTEGER;
UPDATE feeds SET auto_download_override = 1 WHERE auto_download = 1;
`;

// Phase 13: the download log (AntennaPod's), kept across restarts. No foreign
// key: an entry outlives the episode or podcast it is about.
const V6 = `
CREATE TABLE IF NOT EXISTS download_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id    INTEGER NOT NULL,
  episode_title TEXT    NOT NULL,
  feed_title    TEXT,
  url           TEXT    NOT NULL,
  status        TEXT    NOT NULL,
  error_code    TEXT,
  error_message TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_download_log_created ON download_log (created_at);
`;

// Phase 17: AntennaPod's per-podcast "Episode notifications", off by default.
const V7 = `
ALTER TABLE feeds ADD COLUMN notify INTEGER NOT NULL DEFAULT 0;
`;

// Podlove Simple Chapters from the feed, as a JSON array of chapters.
const V8 = `
ALTER TABLE episodes ADD COLUMN chapters_json TEXT;
`;

// Indexes for the queries every write re-runs (inbox counts, the Library's
// per-podcast counts) and for the cascade when a podcast is deleted. Measured on
// 100k episodes: one write's re-run queries go from ~690 ms to ~65 ms, and
// deleting a podcast stops scanning the whole listening history per episode.
const V9 = `
CREATE INDEX IF NOT EXISTS idx_episodes_feed_state
  ON episodes (feed_id, is_played, is_new, download_state, published_at);
CREATE INDEX IF NOT EXISTS idx_playback_history_episode
  ON playback_history (episode_id);
CREATE INDEX IF NOT EXISTS idx_playback_history_feed
  ON playback_history (feed_id);
`;

/** Exported for the upgrade-path tests only. */
export const MIGRATIONS: readonly string[] = [V1, V2, V3, V4, V5, V6, V7, V8, V9];

/** The two calls `migrate` needs, so tests can run it on `node:sqlite`. */
type MigrationDb = Pick<SQLiteDatabase, 'execAsync' | 'getFirstAsync'>;

/**
 * Applies any pending migrations.
 *
 * Called once at startup (`initDb`), and on a staged backup before a restore.
 * Each step and its `user_version` bump commit together, so a process killed
 * mid-step leaves the database exactly at the previous version and the next
 * launch simply runs the step again. The version is read inside the write
 * transaction, so two callers on separate connections (the app and a headless
 * background task) can't both apply the same step.
 */
export async function migrate(db: MigrationDb): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  for (;;) {
    await db.execAsync('BEGIN IMMEDIATE;');
    try {
      const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      const version = row?.user_version ?? 0;
      const step = version < LATEST_SCHEMA_VERSION ? MIGRATIONS[version] : undefined;
      if (step === undefined) {
        await db.execAsync('COMMIT;');
        return;
      }
      await db.execAsync(step);
      // PRAGMA statements can't be parameterised, and `version` is an integer
      // read from SQLite itself, so interpolation here is safe.
      await db.execAsync(`PRAGMA user_version = ${version + 1};`);
      await db.execAsync('COMMIT;');
    } catch (error) {
      await db.execAsync('ROLLBACK;').catch(() => {
        // Already rolled back by SQLite; the original error is what matters.
      });
      throw error;
    }
  }
}
