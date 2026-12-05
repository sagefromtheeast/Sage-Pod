import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';

import { LATEST_SCHEMA_VERSION, MIGRATIONS, migrate } from '../schema';

type Adapter = Parameters<typeof migrate>[0];

function adapterFor(sqlite: DatabaseSync, beforeExec?: (sql: string) => void): Adapter {
  return {
    execAsync: async (sql: string) => {
      beforeExec?.(sql);
      sqlite.exec(sql);
    },
    getFirstAsync: async (sql: string) => sqlite.prepare(sql).get(),
  } as unknown as Adapter;
}

const version = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

/** Every table's columns and every index, the shape a migration must reach. */
function shape(db: DatabaseSync): string[] {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  const columns = tables.flatMap(({ name }) =>
    (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => `${name}.${c.name}`).sort()
  );
  const indexes = (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {
      name: string;
    }[]
  ).map((i) => `index ${i.name}`);
  return [...columns, ...indexes];
}

/** A database left by an older build: the first `at` steps, with a podcast and an episode. */
function databaseAt(at: number): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  for (const step of MIGRATIONS.slice(0, at)) db.exec(step);
  db.exec(`PRAGMA user_version = ${at}`);
  if (at >= 1) {
    db.exec(`INSERT INTO feeds (id, feed_url, title, created_at) VALUES (1, 'https://example.com/feed', 'Feed', 0)`);
    db.exec(`INSERT INTO episodes (id, feed_id, guid, title, media_url, position, created_at)
             VALUES (1, 1, 'g', 'Episode', 'https://example.com/1.mp3', 42, 0)`);
  }
  return db;
}

async function freshShape(): Promise<string[]> {
  const db = new DatabaseSync(':memory:');
  await migrate(adapterFor(db));
  return shape(db);
}

describe('migrate', () => {
  it('has one step per version', () => {
    assert.equal(MIGRATIONS.length, LATEST_SCHEMA_VERSION);
  });

  it('brings every earlier version up to the latest, keeping its rows', async () => {
    const expected = await freshShape();
    for (let at = 0; at < LATEST_SCHEMA_VERSION; at++) {
      const db = databaseAt(at);
      await migrate(adapterFor(db));
      assert.equal(version(db), LATEST_SCHEMA_VERSION, `from version ${at}`);
      assert.deepEqual(shape(db), expected, `from version ${at}`);
      if (at >= 1) {
        const episode = db.prepare('SELECT title, position FROM episodes WHERE id = 1').get() as { title: string; position: number };
        assert.deepEqual({ ...episode }, { title: 'Episode', position: 42 }, `from version ${at}`);
      }
    }
  });

  it('does nothing on a database that is already current', async () => {
    const db = new DatabaseSync(':memory:');
    await migrate(adapterFor(db));
    await migrate(adapterFor(db));
    assert.equal(version(db), LATEST_SCHEMA_VERSION);
  });

  it('rolls a step back whole when it stops partway, so the next launch can finish it', async () => {
    // Version 4 -> 5 is ten ALTERs. Apply the first, then fail, as if the
    // process were killed in the middle of the step.
    const db = databaseAt(4);
    const step5 = MIGRATIONS[4];
    const firstStatement = step5.trim().split(';')[0] + ';';
    const killed = adapterFor(db, (sql) => {
      if (sql === step5) {
        db.exec(firstStatement);
        throw new Error('killed');
      }
    });
    await assert.rejects(migrate(killed), /killed/);
    assert.equal(version(db), 4);
    const feedColumns = (db.prepare('PRAGMA table_info(feeds)').all() as { name: string }[]).map((c) => c.name);
    assert.ok(!feedColumns.includes('custom_title'), 'the half-applied step was rolled back');

    await migrate(adapterFor(db));
    assert.equal(version(db), LATEST_SCHEMA_VERSION);
    assert.deepEqual(shape(db), await freshShape());
  });

  it('keeps a step and its version bump together', async () => {
    // Killed after the step ran but before the version was written: the old
    // runner then failed every launch with "duplicate column".
    const db = databaseAt(7);
    const killed = adapterFor(db, (sql) => {
      if (sql.startsWith('PRAGMA user_version = 8')) throw new Error('killed');
    });
    await assert.rejects(migrate(killed), /killed/);
    assert.equal(version(db), 7);
    await migrate(adapterFor(db));
    assert.equal(version(db), LATEST_SCHEMA_VERSION);
  });

  it('uses the new indexes for the inbox count and when deleting a podcast', async () => {
    const db = new DatabaseSync(':memory:');
    await migrate(adapterFor(db));
    const plan = (sql: string) =>
      (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((p) => p.detail).join(' | ');
    assert.match(
      plan("SELECT COUNT(*) FROM episodes WHERE is_new = 1 AND is_played = 0 AND feed_id IN (SELECT id FROM feeds WHERE state = 'subscribed')"),
      /COVERING INDEX idx_episodes_feed_state/
    );
    assert.match(plan('SELECT id FROM playback_history WHERE episode_id = 1'), /idx_playback_history_episode/);
  });
});
