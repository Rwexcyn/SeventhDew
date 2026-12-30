import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { prepareCached } from "../lib/sqlite-cache.ts";
import { calculateModelUsageCost, repriceModelUsageHistory } from "../lib/model-usage.ts";
import {
  findMathFormatProblems,
  normalizeMathText,
  repairDisplayText,
  splitMathBlanks,
  splitOutsideBlanks,
  unescapeTextLiterals,
  wrapBareLatex,
} from "../lib/math-format.ts";
import { selectDocumentWindow } from "../lib/document-list.ts";

test("prepareCached：按连接复用语句、区分 raw/object 模式且支持 LRU 淘汰", () => {
  const db1 = new Database(":memory:");
  const db2 = new Database(":memory:");
  db1.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, val TEXT)");
  db2.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, val TEXT)");
  db1.prepare("INSERT INTO items VALUES (1, 'a')").run();
  db2.prepare("INSERT INTO items VALUES (1, 'b')").run();

  const s1a = prepareCached(db1, "SELECT val FROM items WHERE id = ?");
  const s1b = prepareCached(db1, "SELECT val FROM items WHERE id = ?");
  const s1raw = prepareCached(db1, "SELECT val FROM items WHERE id = ?", true);
  const s2 = prepareCached(db2, "SELECT val FROM items WHERE id = ?");

  assert.equal(s1a, s1b);
  assert.notEqual(s1a, s1raw);
  assert.notEqual(s1a, s2);
  assert.deepEqual(s1a.get(1), { val: "a" });
  assert.deepEqual(s1raw.get(1), ["a"]);
  assert.deepEqual(s2.get(1), { val: "b" });

  // Eviction stability beyond MAX_STATEMENT_CACHE (256)
  for (let i = 0; i < 300; i++) {
    const stmt = prepareCached(db1, `SELECT ${i} AS n`);
    assert.equal(stmt.get().n, i);
  }
  db1.close();
  db2.close();
});

test("repriceModelUsageHistory：单条 SQL 批量重算费用与 calculateModelUsageCost 完全一致", () => {
  const db = new Database(":memory:");
  db.exec(`CREATE TABLE model_usage_events (
    id TEXT PRIMARY KEY, owner_id TEXT, model_profile_id TEXT,
    input_tokens INTEGER, output_tokens INTEGER,
    cached_input_tokens INTEGER, cached_output_tokens INTEGER,
    input_price_per_million REAL, output_price_per_million REAL,
    cache_price_per_million REAL, cached_output_price_per_million REAL,
    cost_cny REAL
  )`);
  const insert = db.prepare(
    "INSERT INTO model_usage_events VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL)",
  );
  const rows = [
    { id: "e1", owner: "u1", profile: "p1", inputTokens: 12000, outputTokens: 3400, cachedInputTokens: 5000, cachedOutputTokens: 200 },
    { id: "e2", owner: "u1", profile: "p1", inputTokens: 0, outputTokens: 1000, cachedInputTokens: 0, cachedOutputTokens: 0 },
    { id: "e-null", owner: "u1", profile: "p1", inputTokens: 10000, outputTokens: 2000, cachedInputTokens: null, cachedOutputTokens: null },
    { id: "e3", owner: "u1", profile: "p2", inputTokens: 9999, outputTokens: 9999, cachedInputTokens: 0, cachedOutputTokens: 0 },
    { id: "e4", owner: "u2", profile: "p1", inputTokens: 9999, outputTokens: 9999, cachedInputTokens: 0, cachedOutputTokens: 0 },
  ];
  for (const r of rows) insert.run(r.id, r.owner, r.profile, r.inputTokens, r.outputTokens, r.cachedInputTokens, r.cachedOutputTokens);

  // Full pricing with cached fallback to base input/output price (including NULL token columns)
  const pricingA = { id: "p1", ownerId: "u1", inputPricePerMillion: 2.5, outputPricePerMillion: 10, cachedInputPricePerMillion: null, cachedOutputPricePerMillion: 1.2 };
  assert.equal(repriceModelUsageHistory(db, pricingA), 3);
  for (const r of rows.slice(0, 3)) {
    const saved = db.prepare("SELECT cost_cny AS cost FROM model_usage_events WHERE id = ?").get(r.id);
    const expected = calculateModelUsageCost(
      {
        inputTokens: r.inputTokens ?? 0,
        outputTokens: r.outputTokens ?? 0,
        cachedInputTokens: r.cachedInputTokens ?? 0,
        cachedOutputTokens: r.cachedOutputTokens ?? 0,
      },
      pricingA,
    );
    assert.ok(saved.cost !== null && Math.abs(saved.cost - expected) < 1e-12, `mismatch for ${r.id}: ${saved.cost} vs ${expected}`);
  }
  assert.equal(db.prepare("SELECT cost_cny AS cost FROM model_usage_events WHERE id = 'e3'").get().cost, null);
  assert.equal(db.prepare("SELECT cost_cny AS cost FROM model_usage_events WHERE id = 'e4'").get().cost, null);

  // Clearing all prices resets cost_cny to NULL
  assert.equal(repriceModelUsageHistory(db, { id: "p1", ownerId: "u1", inputPricePerMillion: null, outputPricePerMillion: null, cachedInputPricePerMillion: null, cachedOutputPricePerMillion: null }), 3);
  assert.equal(db.prepare("SELECT cost_cny AS cost FROM model_usage_events WHERE id = 'e1'").get().cost, null);
  db.close();
});

test("math-format 快路径边界用例保持 100% 语义一致", () => {
  assert.equal(repairDisplayText("普通中文题干，无反斜杠"), "普通中文题干，无反斜杠");
  assert.equal(repairDisplayText("第一行\\n第二行\\t缩进"), "第一行\n第二行\t缩进");
  assert.equal(repairDisplayText("$\\triangle ABC$ 且 $a \\neq b$"), "$\\triangle ABC$ 且 $a \\neq b$");
  assert.equal(repairDisplayText("步骤 [[image:1]] 结论"), "步骤结论");
  assert.equal(repairDisplayText("\\underline{答案为 $(1,1)$}"), "答案为 $(1,1)$");
  assert.equal(unescapeTextLiterals("100\\% 和 \\_"), "100% 和 _");
  assert.equal(unescapeTextLiterals("plain text"), "plain text");
  assert.deepEqual(splitOutsideBlanks("没有空格"), [{ type: "text", value: "没有空格" }]);
  assert.deepEqual(splitOutsideBlanks("填 ___ 吧"), [
    { type: "text", value: "填 " },
    { type: "blank" },
    { type: "text", value: " 吧" },
  ]);
  assert.deepEqual(splitMathBlanks("x^2+1"), [{ type: "text", value: "x^2+1" }]);
  assert.equal(wrapBareLatex("结果是 \\dfrac{2}{7} 单位"), "结果是 $\\dfrac{2}{7}$ 单位");
  assert.equal(wrapBareLatex("纯中文没有公式"), "纯中文没有公式");
  assert.equal(normalizeMathText("已知 $x \\neq 0$，填空 ___"), "已知 $x \\neq 0$，填空 $\\underline{\\hspace{2em}}$");

  // findMathFormatProblems: valid formulas hit cache without hiding invalid errors
  assert.deepEqual(findMathFormatProblems("$x^2 + 1$"), []);
  assert.deepEqual(findMathFormatProblems("$x^2 + 1$"), []);
  const bad = findMathFormatProblems("$\\frac{1$");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].kind, "katex_error");
});

test("selectDocumentWindow：EXISTS/NOT EXISTS 短路正确处理 NULL 状态、零题文档与部分审核文档", () => {
  const db = new Database(":memory:");
  db.exec(`CREATE TABLE documents(id TEXT PRIMARY KEY,owner_id TEXT,name TEXT,status TEXT,page_count INTEGER,source_removed_at TEXT,created_at TEXT,source_role TEXT DEFAULT 'paper');
    CREATE TABLE extraction_runs(document_id TEXT,page_number INTEGER,status TEXT);
    CREATE TABLE document_jobs(document_id TEXT PRIMARY KEY,status TEXT);
    CREATE TABLE questions(document_id TEXT,status TEXT);`);
  db.prepare("INSERT INTO documents VALUES ('d-all','u','全审完','reviewing',1,NULL,'2026-01-01','paper')").run();
  db.prepare("INSERT INTO extraction_runs VALUES ('d-all',1,'complete')").run();
  db.prepare("INSERT INTO questions VALUES ('d-all','approved'),('d-all','approved')").run();

  db.prepare("INSERT INTO documents VALUES ('d-null','u','含空状态','reviewing',1,NULL,'2026-01-02','paper')").run();
  db.prepare("INSERT INTO extraction_runs VALUES ('d-null',1,'complete')").run();
  db.prepare("INSERT INTO questions VALUES ('d-null','approved'),('d-null',NULL)").run();

  db.prepare("INSERT INTO documents VALUES ('d-zero','u','零题待审','reviewing',1,NULL,'2026-01-03','paper')").run();
  db.prepare("INSERT INTO extraction_runs VALUES ('d-zero',1,'complete')").run();

  const res = selectDocumentWindow(db, "u");
  assert.equal(res.counts.reviewed, 1);
  assert.equal(res.counts.pending_review, 2);
  assert.deepEqual(selectDocumentWindow(db, "u", { group: "reviewed" }).ids, ["d-all"]);
  assert.deepEqual(selectDocumentWindow(db, "u", { group: "pending_review" }).ids.sort(), ["d-null", "d-zero"]);
  db.close();
});

test("隔离数据库集成测试：题库聚合查询、文档 CTE、审核套卷合并查询、窗口查重与编译路由器", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "jianti-perf-opt-"));
  try {
    const result = spawnSync(
      process.execPath,
      ["--import", "./server/register.mjs", "--import", "tsx", "tests/fixtures/performance-optimizations.mjs"],
      { env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: "utf8", timeout: 30000 },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
