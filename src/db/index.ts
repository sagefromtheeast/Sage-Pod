import {
  addDatabaseChangeListener,
  openDatabaseSync,
  type SQLiteDatabase,
} from 'expo-sqlite';

import { QuietRows } from './quietWrites';
import { migrate } from './schema';

export const DATABASE_NAME = 'sagepod.db';

let database: SQLiteDatabase | null = null;
let initPromise: Promise<void> | null = null;

/**
 * The app's single database handle.
 *
 * Opened synchronously and shared by React screens and the (non-React) player
 * service alike, so both see the same connection and the same change events.
 */
export function getDb(): SQLiteDatabase {
  if (!database) {
    database = openDatabaseSync(DATABASE_NAME, { enableChangeListener: true });
  }
  return database;
}

/** Runs migrations exactly once, however many callers await it. */
export function initDb(): Promise<void> {
  initPromise ??= migrate(getDb()).catch((error: unknown) => {
    // Let a later call (the startup screen's "Try again") run it afresh.
    initPromise = null;
    throw error;
  });
  return initPromise;
}

type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();
let changeSubscription: { remove: () => void } | null = null;
/** Coalesces the burst of row events a single transaction produces. */
let flushHandle: ReturnType<typeof setTimeout> | null = null;
let pendingTables = new Set<string>();

/** Rows a quiet write is about to change; their events repaint nothing. */
export const quietRows = new QuietRows();

/** Normal coalescing window, and the longer one while a bulk job runs. */
const FLUSH_MS = 40;
const BULK_FLUSH_MS = 250;
let bulkJobs = 0;

function flush() {
  if (flushHandle) clearTimeout(flushHandle);
  flushHandle = null;
  const tables = pendingTables;
  pendingTables = new Set();
  const notified = new Set<Listener>();
  for (const table of tables) {
    for (const listener of listeners.get(table) ?? []) notified.add(listener);
  }
  for (const listener of notified) listener();
}

function ensureChangeSubscription() {
  if (changeSubscription) return;
  changeSubscription = addDatabaseChangeListener(({ tableName, rowId }) => {
    if (quietRows.claim(tableName, rowId, Date.now())) return;
    pendingTables.add(tableName);
    if (flushHandle) return;
    flushHandle = setTimeout(flush, bulkJobs > 0 ? BULK_FLUSH_MS : FLUSH_MS);
  });
}

/**
 * For a job that writes many times in a row (refreshing every podcast):
 * screens repaint at most four times a second until it ends, then once more at
 * once, instead of re-running their queries after every podcast's write.
 * Call the returned function when the job ends.
 */
export function batchChangeNotifications(): () => void {
  bulkJobs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    bulkJobs -= 1;
    if (bulkJobs === 0 && flushHandle) flush();
  };
}

/**
 * Subscribes to writes on the given tables.
 *
 * SQLite's own change notifications drive every list refresh in the app, which
 * means a write from anywhere — a background feed refresh, the player saving a
 * position, a download completing — repaints the relevant screens without any
 * explicit invalidation call at the write site.
 */
export function subscribeToTables(tables: readonly string[], listener: Listener): () => void {
  ensureChangeSubscription();
  for (const table of tables) {
    let set = listeners.get(table);
    if (!set) listeners.set(table, (set = new Set()));
    set.add(listener);
  }
  return () => {
    for (const table of tables) listeners.get(table)?.delete(listener);
  };
}
