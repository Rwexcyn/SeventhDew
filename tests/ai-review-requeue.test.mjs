// 定向单测：已入库题的 AI 重审 requeueApproved 流程。
// 只使用临时 JIANTI_DATA_DIR 和本地假模型，不启动 Next 服务、不消耗真实模型额度。
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { register } from "node:module";

const dataDir = mkdtempSync(path.join(tmpdir(), "jianti-ai-review-requeue-"));
process.env.JIANTI_DATA_DIR = dataDir;

// 路由会导入 server-only 模块和无扩展名 TypeScript；注册 tsx 与 server-only 加载器后，
// 本测试在 `node --experimental-strip-types --test tests/ai-review-requeue.test.mjs` 下可直接运行。
const tsx = await import("tsx/esm/api");
tsx.register();
register(new URL("../server/server-only-loader.mjs", import.meta.url).href);

const { ensureDatabase } = await import("../db/bootstrap.ts");
const { getSqlite } = await import("../db/index.ts");
const { putFile } = await import("../lib/file-storage.ts");
const { encryptSecret } = await import("../lib/secret-box.ts");
const { POST } = await import("../server/http/handlers/questions/[questionId]/ai-review/route.ts");
const { default: sharp } = await import("sharp");

const documentId = "requeue-doc";
let cropKey = "";
let verdict = "没问题";
let pauseReview = null;
let onReviewRequest = null;
const providerRequests = [];
const provider = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const payload = JSON.parse(raw);
  providerRequests.push(payload);
  onReviewRequest?.(payload);
  if (pauseReview) await pauseReview;
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ choices: [{ message: { content: verdict } }], usage: { prompt_tokens: 120, completion_tokens: 3 } }));
});

function oldReview(token) {
  const reviewedAt = new Date(Date.now() - 120_000).toISOString();
  return {
    mode: "saved_content_v1", categories: ["解析错误"], status: "issues", token,
    startedAt: reviewedAt, reviewedAt,
    profileId: "fixture", extractionProfileId: "fixture", extractionModel: "fixture-review-model",
    priorNeedsHumanReview: false, sourcePages: [1], answerPages: [],
  };
}

function insertQuestion({ id, number, status, needsHumanReview, aiReview, answer = "2", analysis = "由 1+1=2 得出。", stem = "计算 $1+1$" }) {
  const sqlite = getSqlite();
  const timestamp = new Date().toISOString();
  sqlite.prepare(`INSERT INTO questions (id,document_id,number,type,stem,options_json,answer,analysis,page_number,bbox_json,status,needs_human_review,confidence,ai_review_json,created_at,updated_at)
    VALUES (?,?,?,'fill',?,'[]',?,?,1,?,?,?,0,?,?,?)`)
    .run(id, documentId, number, stem, answer, analysis, JSON.stringify({ x: 0, y: 0, width: 100, height: 100 }), status, needsHumanReview,
      aiReview ? JSON.stringify(aiReview) : null, timestamp, timestamp);
  sqlite.prepare(`INSERT INTO question_assets (id,question_id,page_id,kind,role,label,source_key,crop_key,bbox_json,position,created_at)
    VALUES (?,?,NULL,'figure','question','题图',?,?,?,0,?)`)
    .run(crypto.randomUUID(), id, cropKey, cropKey, JSON.stringify({ x: 0, y: 0, width: 10, height: 10 }), timestamp);
}

function callReview(questionId, payload, headers = {}) {
  const requestHeaders = { ...headers };
  let body;
  if (payload !== undefined) {
    requestHeaders["content-type"] = "application/json";
    body = typeof payload === "string" ? payload : JSON.stringify(payload);
  }
  return POST(new Request(`http://local/api/questions/${questionId}/ai-review`, { method: "POST", headers: requestHeaders, body }), {
    params: Promise.resolve({ questionId }),
  });
}

before(async () => {
  await new Promise((resolve, reject) => {
    provider.once("error", reject);
    provider.listen(0, "127.0.0.1", resolve);
  });
  await ensureDatabase();
  const sqlite = getSqlite();
  const timestamp = new Date().toISOString();
  const secret = await encryptSecret("fixture");
  sqlite.prepare(`INSERT INTO model_profiles (id,owner_id,display_name,provider,base_url,model,api_key_ciphertext,api_key_iv,created_at,updated_at)
    VALUES ('fixture','local-demo','fixture','openai-chat-completions',?,'fixture-review-model',?,?,?,?)`)
    .run(`http://127.0.0.1:${provider.address().port}/v1`, secret.ciphertext, secret.iv, timestamp, timestamp);
  sqlite.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,page_count,created_at,updated_at) VALUES (?,'local-demo','重审测试卷','application/pdf','complete',1,?,?)")
    .run(documentId, timestamp, timestamp);
  cropKey = `documents/${documentId}/crops/requeue.png`;
  await putFile(cropKey, await sharp({ create: { width: 80, height: 60, channels: 3, background: "white" } }).png().toBuffer());
});

after(async () => {
  await new Promise(resolve => provider.close(resolve));
  try { getSqlite().close(); } catch { /* already closed */ }
  rmSync(dataDir, { recursive: true, force: true });
});

test("已入库题不传 requeueApproved、传 false 或非 true 时保持 409 且不改数据", async () => {
  const id = "approved-reject";
  insertQuestion({ id, number: "2", status: "approved", needsHumanReview: 0, aiReview: oldReview("reject-token") });
  const before = getSqlite().prepare(`SELECT status, needs_human_review AS needsHumanReview, ai_review_json AS aiReviewJson, stem, answer, analysis FROM questions WHERE id=?`).get(id);
  const beforeRequests = providerRequests.length;

  for (const payload of [undefined, {}, { requeueApproved: false }, { requeueApproved: "true" }, { requeueApproved: 1 }]) {
    const response = await callReview(id, payload);
    assert.equal(response.status, 409, JSON.stringify(payload));
    assert.equal((await response.json()).error, "请先移出题库再重新审核");
  }
  const invalid = await callReview(id, "{invalid json");
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /JSON/);

  const afterRow = getSqlite().prepare(`SELECT status, needs_human_review AS needsHumanReview, ai_review_json AS aiReviewJson, stem, answer, analysis FROM questions WHERE id=?`).get(id);
  assert.deepEqual(afterRow, before, "拒绝重审不得改动题目");
  assert.equal(providerRequests.length, beforeRequests, "拒绝重审不得调用模型");
  assert.equal((await callReview("missing-question", { requeueApproved: true })).status, 404);
});

test("已入库题传 requeueApproved:true 先移出并重审，内容保留且不会自动重新入库", async () => {
  const id = "requeue-approved-pass";
  insertQuestion({ id, number: "1", status: "approved", needsHumanReview: 0, aiReview: oldReview("pass-token") });
  verdict = "没问题";
  const beforeRequests = providerRequests.length;

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  pauseReview = gate;
  onReviewRequest = () => markStarted();
  let pending;
  try {
    pending = callReview(id, { requeueApproved: true });
    await Promise.race([started, new Promise((_, reject) => setTimeout(() => reject(new Error("审核请求未发起")), 5000))]);

    // 模型返回前：题目已移出题库、标记需人工核查、AI 审核为 pending，且内容与配图保留。
    const inFlight = getSqlite().prepare(`SELECT status, needs_human_review AS needsHumanReview, ai_review_json AS aiReviewJson, stem, answer, analysis FROM questions WHERE id=?`).get(id);
    assert.equal(inFlight.status, "needs_attention");
    assert.equal(inFlight.needsHumanReview, 1);
    const pendingReview = JSON.parse(inFlight.aiReviewJson);
    assert.equal(pendingReview.status, "pending");
    assert.deepEqual(pendingReview.categories, []);
    assert.equal(inFlight.stem, "计算 $1+1$");
    assert.equal(inFlight.answer, "2");
    assert.equal(inFlight.analysis, "由 1+1=2 得出。");
    const assetsInFlight = getSqlite().prepare("SELECT crop_key AS cropKey, role, label FROM question_assets WHERE question_id=?").all(id);
    assert.equal(assetsInFlight.length, 1);
    assert.equal(assetsInFlight[0].cropKey, cropKey);

    // 审核请求确实带上保存的答案、解析和配图。
    assert.equal(providerRequests.length, beforeRequests + 1);
    const userContent = providerRequests.at(-1).messages.at(-1).content;
    const sent = JSON.parse(userContent.find(part => part.type === "text").text);
    assert.equal(sent.answer, "2");
    assert.equal(sent.analysis, "由 1+1=2 得出。");
    assert.equal(sent.assets.length, 1);
    assert.ok(userContent.some(part => part.type === "image_url"));
  } finally {
    pauseReview = null;
    onReviewRequest = null;
    release();
  }

  const response = await pending;
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.aiReview.status, "passed");
  assert.notEqual(body.status, "approved", "重新审核后不得自动重新入库");
  assert.equal(body.status, "pending");
  assert.equal(body.needsHumanReview, false);

  const finalRow = getSqlite().prepare(`SELECT status, needs_human_review AS needsHumanReview, ai_review_json AS aiReviewJson, stem, answer, analysis FROM questions WHERE id=?`).get(id);
  assert.equal(finalRow.status, "pending");
  assert.equal(finalRow.needsHumanReview, 0);
  assert.equal(JSON.parse(finalRow.aiReviewJson).status, "passed");
  assert.equal(finalRow.stem, "计算 $1+1$");
  assert.equal(finalRow.answer, "2");
  assert.equal(finalRow.analysis, "由 1+1=2 得出。");
  const assetsAfter = getSqlite().prepare("SELECT crop_key AS cropKey FROM question_assets WHERE question_id=?").all(id);
  assert.equal(assetsAfter.length, 1);
  assert.equal(assetsAfter[0].cropKey, cropKey);
});

test("已入库题重审仍有问题时保持待核查，未入库题的重新检查保持不变", async () => {
  // 已入库 + 重审仍报解析错误：移出题库后保持 needs_attention，答案/解析/配图保留。
  const approvedId = "requeue-approved-issues";
  insertQuestion({ id: approvedId, number: "3", status: "approved", needsHumanReview: 0, aiReview: oldReview("issues-token"), stem: "计算 $1+2$", answer: "3", analysis: "原解析" });
  verdict = "解析错误";
  const response = await callReview(approvedId, { requeueApproved: true });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.aiReview.status, "issues");
  assert.deepEqual(body.aiReview.categories, ["解析错误"]);
  assert.equal(body.status, "needs_attention");
  assert.equal(body.needsHumanReview, true);
  const row = getSqlite().prepare(`SELECT status, needs_human_review AS needsHumanReview, ai_review_json AS aiReviewJson, stem, answer, analysis FROM questions WHERE id=?`).get(approvedId);
  assert.equal(row.status, "needs_attention");
  assert.equal(row.needsHumanReview, 1);
  assert.equal(JSON.parse(row.aiReviewJson).status, "issues");
  assert.equal(row.stem, "计算 $1+2$");
  assert.equal(row.answer, "3");
  assert.equal(row.analysis, "原解析");
  assert.equal(getSqlite().prepare("SELECT COUNT(*) AS n FROM question_assets WHERE question_id=?").get(approvedId).n, 1);

  // 未入库题沿用现有「重新检查」：不带 body 仍可重审。
  const pendingId = "pending-retry";
  insertQuestion({
    id: pendingId, number: "4", status: "needs_attention", needsHumanReview: 1,
    aiReview: { ...oldReview("pending-token"), status: "failed", categories: [], error: "上次失败" },
  });
  verdict = "没问题";
  const retried = await callReview(pendingId);
  assert.equal(retried.status, 200);
  const retriedBody = await retried.json();
  assert.equal(retriedBody.aiReview.status, "passed");
  assert.equal(retriedBody.status, "pending");
  assert.equal(retriedBody.needsHumanReview, false);
  const pendingRow = getSqlite().prepare(`SELECT status, needs_human_review AS needsHumanReview, stem, answer, analysis FROM questions WHERE id=?`).get(pendingId);
  assert.equal(pendingRow.status, "pending");
  assert.equal(pendingRow.needsHumanReview, 0);
  assert.equal(pendingRow.answer, "2");
  assert.equal(pendingRow.analysis, "由 1+1=2 得出。");
});
