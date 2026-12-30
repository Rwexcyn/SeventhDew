import type Database from "better-sqlite3";

const MAX_STATEMENT_CACHE = 256;
const statementCaches = new WeakMap<Database.Database, Map<string, Database.Statement>>();

/**
 * Per-connection LRU cache for compiled better-sqlite3 prepared statements.
 * Works safely with both the global SQLite connection and isolated test databases.
 */
export function prepareCached(sqlite: Database.Database, sql: string, raw = false): Database.Statement {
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
