import "server-only";

import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import * as schema from "./schema";
import { assertSqliteProvider } from "./provider";

type AppDatabase = ReturnType<typeof createDrizzle>;

declare global {
  var __JIANTI_SQLITE__: Database.Database | undefined;
  var __JIANTI_DRIZZLE__: AppDatabase | undefined;
}

export function dataDirectory() {
  const configured = process.env.JIANTI_DATA_DIR;
  if (configured) return path.normalize(configured);
  return path.join(/* turbopackIgnore: true */ process.cwd(), "data");
}

export function getSqlite() {
  assertSqliteProvider();
  if (!globalThis.__JIANTI_SQLITE__) {
    const directory = dataDirectory();
    mkdirSync(directory, { recursive: true });
    const databasePath = path.join(directory, "teacher-question-bank.sqlite3");
    const sqlite = new Database(databasePath, { timeout: 5000 });
    sqlite.exec("PRAGMA journal_mode = WAL");
    sqlite.exec("PRAGMA foreign_keys = ON");
    sqlite.exec("PRAGMA busy_timeout = 5000");
    sqlite.exec("PRAGMA synchronous = NORMAL");
    sqlite.exec("PRAGMA cache_size = -64000");
    sqlite.exec("PRAGMA temp_store = MEMORY");
    sqlite.exec("PRAGMA mmap_size = 268435456");
    sqlite.exec("PRAGMA journal_size_limit = 67108864");
    globalThis.__JIANTI_SQLITE__ = sqlite;
  }
  return globalThis.__JIANTI_SQLITE__;
}

const MAX_STATEMENT_CACHE = 256;
const statementCaches = new WeakMap<Database.Database, Map<string, Database.Statement>>();

function getCachedStatement(sqlite: Database.Database, sql: string, raw: boolean) {
  let cache = statementCaches.get(sqlite);
  if (!cache) {
    cache = new Map();
    statementCaches.set(sqlite, cache);
  }
  const key = `${raw ? "Q" : "R"}:${sql}`;
  let statement = cache.get(key);
  if (statement) {
    // LRU touch
    cache.delete(key);
    cache.set(key, statement);
    return statement;
  }
  statement = sqlite.prepare(sql);
  if (raw) statement.raw(true);
  if (cache.size >= MAX_STATEMENT_CACHE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, statement);
  return statement;
}

function query(sql: string, params: unknown[], method: "run" | "all" | "values" | "get") {
  const statement = getCachedStatement(getSqlite(), sql, method !== "run");
  if (method === "run") {
    const result = statement.run(...params);
    return Promise.resolve({ rows: [], changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid });
  }
  if (method === "get") return Promise.resolve({ rows: statement.get(...params) as unknown as never[] });
  return Promise.resolve({ rows: statement.all(...params) as unknown[][] });
}

function batchQuery(batch: Array<{ sql: string; params: unknown[]; method: "run" | "all" | "values" | "get" }>) {
  const sqlite = getSqlite();
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    const results = batch.map(({ sql, params, method }) => {
      const statement = getCachedStatement(sqlite, sql, method !== "run");
      if (method === "run") {
        const result = statement.run(...params);
        return { rows: [], changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
      }
      if (method === "get") return { rows: statement.get(...params) as unknown as never[] };
      return { rows: statement.all(...params) as unknown[][] };
    });
    sqlite.exec("COMMIT");
    return Promise.resolve(results);
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}

function createDrizzle() {
  return drizzle(query, batchQuery, { schema });
}

export function getDb() {
  globalThis.__JIANTI_DRIZZLE__ ??= createDrizzle();
  return globalThis.__JIANTI_DRIZZLE__;
}

export function sqliteTransaction<T>(action: (sqlite: Database.Database) => T) {
  const sqlite = getSqlite();
  return sqlite.transaction(() => action(sqlite)).immediate();
}
