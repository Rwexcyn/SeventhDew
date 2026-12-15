#!/usr/bin/env node
/**
 * 批量给题图跑参数化重绘（导入完成后自动执行）。
 *
 * 用法：
 *   node scripts/backfill-figures.mjs            # 立即跑一遍所有未重绘的题图
 *   node scripts/backfill-figures.mjs --limit 5  # 只跑 5 张，先看效果
 *   node scripts/backfill-figures.mjs --watch    # 等导入队列空了再自动跑
 *
 * 失败的图不会重试（vector_status=failed），在审核页会显示「识别失败 · 暂用原图」。
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");

const args = process.argv.slice(2);
const limitArgument = args.indexOf("--limit");
const limit = limitArgument >= 0 ? Number(args[limitArgument + 1]) || 0 : 0;
const watch = args.includes("--watch");
const base = process.env.JIANTI_BASE_URL ?? "http://127.0.0.1:3050";
const dbPath = process.env.JIANTI_DB ?? "data/teacher-question-bank.sqlite3";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function queueIdle(db) {
  const row = db.prepare("SELECT COUNT(*) AS pending FROM document_jobs WHERE status IN ('queued','processing','retry_wait')").get();
  return (row?.pending ?? 0) === 0;
}

async function pendingFigures(db, take) {
  const rows = db.prepare(
    `SELECT a.id AS assetId, a.question_id AS questionId, a.label AS label
       FROM question_assets a
       JOIN questions q ON q.id = a.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE a.kind = 'figure' AND d.owner_id = 'local-demo'
        AND (a.vector_status IS NULL OR a.vector_status = 'none')
        AND a.crop_key IS NOT NULL
      ORDER BY d.created_at DESC, a.position
      ${take > 0 ? `LIMIT ${take}` : ""}`,
  ).all();
  return rows;
}

async function runOne(row) {
  const response = await fetch(`${base}/api/questions/${row.questionId}/figure-vector`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ assetId: row.assetId }),
    signal: AbortSignal.timeout(180_000),
  });
  const data = await response.json().catch(() => ({}));
  if (data.spec) return { ok: true, detail: `${data.spec.template}${data.spec.variant ? "/" + data.spec.variant : ""}` };
  return { ok: false, detail: data.reason ?? data.error ?? `HTTP ${response.status}` };
}

async function pass() {
  const db = new Database(dbPath, { readonly: true });
  try {
    const rows = await pendingFigures(db, limit);
    if (!rows.length) {
      console.log("[figures] 没有待重绘的题图");
      return;
    }
    console.log(`[figures] 本轮 ${rows.length} 张`);
    let ok = 0;
    let failed = 0;
    for (const [index, row] of rows.entries()) {
      const result = await runOne(row);
      if (result.ok) ok += 1; else failed += 1;
      console.log(`[figures] ${index + 1}/${rows.length} ${result.ok ? "✓" : "✗"} ${row.label} — ${result.detail.slice(0, 60)}`);
      await wait(400);
    }
    console.log(`[figures] 完成：成功 ${ok}，失败 ${failed}（失败的会在审核页标出）`);
  } finally {
    db.close();
  }
}

async function main() {
  if (!watch) {
    await pass();
    return;
  }
  console.log("[figures] 监听模式：导入队列清空后自动重绘");
  let idleRounds = 0;
  for (;;) {
    const db = new Database(dbPath, { readonly: true });
    const idle = await queueIdle(db);
    const rows = idle ? await pendingFigures(db, 0) : [];
    db.close();
    if (idle && rows.length) {
      await pass();
      idleRounds += 1;
      if (idleRounds > 0) continue;
    }
    await wait(30_000);
  }
}

main().catch((error) => {
  console.error("[figures] 出错：", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
