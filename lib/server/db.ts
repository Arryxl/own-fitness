import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// The app's own database: one SQLite file in DATA_DIR (a Docker volume on the
// VPS). A single app process uses it, so there is no database server or port.
export const dataDir = () => process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), ".data");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_sign_in_at INTEGER NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  auth_time INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_uid ON sessions(uid);
CREATE TABLE IF NOT EXISTS docs (
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  col TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT, -- JSON; NULL = deleted (kept so other devices learn about it)
  rev INTEGER NOT NULL,
  PRIMARY KEY (uid, col, id)
) STRICT;
CREATE INDEX IF NOT EXISTS docs_rev ON docs(uid, rev);
CREATE TABLE IF NOT EXISTS memory_vectors (
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  id TEXT NOT NULL,
  vector BLOB NOT NULL,
  PRIMARY KEY (uid, id)
) STRICT;
CREATE TABLE IF NOT EXISTS applied_ops (
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (uid, op_id)
) STRICT;
CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT NOT NULL,
  uid TEXT NOT NULL, -- '*' = everybody
  count INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, uid)
) STRICT;
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  at INTEGER NOT NULL,
  actor TEXT
) STRICT;
`;

export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
  db.exec(SCHEMA);
  return db;
}

// On globalThis so dev reloads and separate route bundles share one connection.
const holder = globalThis as unknown as { __ironlogDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (!holder.__ironlogDb) {
    const dir = dataDir();
    mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true });
    holder.__ironlogDb = openDatabase(path.join(/* turbopackIgnore: true */ dir, "ironlog.db"));
  }
  return holder.__ironlogDb;
}

/** Tests only. */
export function useDatabase(database: DatabaseSync | undefined): void {
  holder.__ironlogDb = database;
}

/** Runs fn atomically. fn must be synchronous: nothing else can run in between. */
export function transaction<T>(fn: () => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    d.exec("COMMIT");
    return out;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}
