import assert from "node:assert/strict";
import { ensureDatabase } from "../../db/bootstrap.ts";
import { getSqlite } from "../../db/index.ts";
import { PATCH, PUT } from "../../server/http/handlers/questions/[questionId]/route.ts";

await ensureDatabase();
const sqlite = getSqlite();
const now = new Date().toISOString();

sqlite.prepare(
  "INSERT INTO app_settings (owner_id, automatic_ai_review_enabled, updated_at) VALUES ('teacher-a', 1, ?) ON CONFLICT(owner_id) DO UPDATE SET automatic_ai_review_enabled = 1",
).run(now);

// 1. 原卷已删除文档 + 保留题目 + 已有题图 + 旧自定义标签
sqlite.prepare(
  `INSERT INTO documents
     (id, owner_id, name, source_kind, mime_type, status, page_count, subject, grade, source_role, source_removed_at, created_at, updated_at)
   VALUES ('doc-removed', 'teacher-a', '已删原卷.pdf', 'uploaded', 'application/pdf', 'complete', 1, '数学', '高一', 'paper', ?, ?, ?)`,
).run(now, now, now);

sqlite.prepare(
  `INSERT INTO questions
     (id, document_id, number, type, stem, options_json, answer, analysis, page_number, bbox_json, status, needs_human_review, confidence, content_hash, created_at, updated_at)
   VALUES ('q-removed', 'doc-removed', '1', 'single', '旧题干 $x+1$', '[{"key":"A","content":"1"},{"key":"B","content":"2"}]', 'A', '旧解析', 1, '{}', 'approved', 0, 0.95, 'old-hash', ?, ?)`,
).run(now, now);

sqlite.prepare(
  `INSERT INTO question_assets
     (id, question_id, kind, role, label, source_key, crop_key, bbox_json, position, created_at)
   VALUES ('asset-1', 'q-removed', 'figure', 'question', '原题图', 'src/k', 'crops/k.jpg', '{}', 0, ?)`,
).run(now);

sqlite.prepare("INSERT INTO tags (id, name, created_at) VALUES ('t-legacy', '历史旧标签', ?)").run(now);
sqlite.prepare("INSERT INTO question_tags (question_id, tag_id) VALUES ('q-removed', 't-legacy')").run();

// PATCH 应允许修改原卷已删除的题目，保留历史旧标签与题图，并清空 content_hash
const patchRes = await PATCH(
  new Request("http://localhost/api/questions/q-removed", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher-a" },
    body: JSON.stringify({
      type: "multiple",
      stem: "修正后题干 $x^2+1$",
      options: [{ key: "A", content: "1" }, { key: "B", content: "2" }, { key: "C", content: "3" }],
      answer: "AC",
      analysis: "修正后解析",
      tags: ["历史旧标签", "函数"],
    }),
  }),
  { params: Promise.resolve({ questionId: "q-removed" }) },
);
assert.equal(patchRes.status, 200, await patchRes.clone().text());
const patchBody = await patchRes.json();
assert.equal(patchBody.saved, true);
assert.equal(patchBody.question.type, "multiple");
assert.equal(patchBody.question.stem, "修正后题干 $x^2+1$");
assert.equal(patchBody.question.options.length, 3);
assert.deepEqual(patchBody.question.tags.sort(), ["函数", "历史旧标签"].sort());

const savedRow = sqlite.prepare("SELECT type, stem, answer, analysis, content_hash AS contentHash FROM questions WHERE id = 'q-removed'").get();
assert.equal(savedRow.type, "multiple");
assert.equal(savedRow.stem, "修正后题干 $x^2+1$");
assert.equal(savedRow.answer, "AC");
assert.equal(savedRow.analysis, "修正后解析");
assert.equal(savedRow.contentHash, null);
// 原有题图必须完整保留
const assetCount = sqlite.prepare("SELECT COUNT(*) AS cnt FROM question_assets WHERE question_id = 'q-removed'").get().cnt;
assert.equal(assetCount, 1);

// 2. AI 变式题（generated）也应可通过 PATCH 修改
sqlite.prepare(
  `INSERT INTO documents
     (id, owner_id, name, source_kind, mime_type, status, page_count, subject, grade, source_role, created_at, updated_at)
   VALUES ('doc-var', 'teacher-a', 'AI变式题', 'generated', 'application/json', 'complete', 0, '数学', '高二', 'paper', ?, ?)`,
).run(now, now);
sqlite.prepare(
  `INSERT INTO questions
     (id, document_id, number, type, stem, options_json, answer, analysis, page_number, bbox_json, status, needs_human_review, confidence, created_at, updated_at)
   VALUES ('q-var', 'doc-var', '1', 'answer', '变式原题干', '[]', '旧答案', '旧解析', 1, '{}', 'approved', 0, 0.9, ?, ?)`,
).run(now, now);

const varRes = await PATCH(
  new Request("http://localhost/api/questions/q-var", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher-a" },
    body: JSON.stringify({
      type: "answer",
      stem: "变式新题干",
      options: [],
      answer: "新答案",
      analysis: "新解析",
    }),
  }),
  { params: Promise.resolve({ questionId: "q-var" }) },
);
assert.equal(varRes.status, 200);
assert.equal(sqlite.prepare("SELECT stem FROM questions WHERE id = 'q-var'").get().stem, "变式新题干");

// 3. 已入库题目残留 extraction_issues_json 时，PUT 再次保存为 approved 不应被 409 拦截
sqlite.prepare(
  `INSERT INTO documents
     (id, owner_id, name, source_kind, mime_type, status, page_count, subject, grade, source_role, created_at, updated_at)
   VALUES ('doc-live', 'teacher-a', '原卷还在.pdf', 'uploaded', 'application/pdf', 'complete', 1, '数学', '高三', 'paper', ?, ?)`,
).run(now, now);
sqlite.prepare(
  "INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES ('p-live-1', 'doc-live', 1, 'k-live', 1000, 1400, ?)",
).run(now);
sqlite.prepare(
  "INSERT INTO extraction_runs (id, document_id, page_number, provider, model, status, created_at) VALUES ('r-live-1', 'doc-live', 1, 'openai', 'test', 'complete', ?)",
).run(now);
sqlite.prepare(
  `INSERT INTO questions
     (id, document_id, number, type, stem, options_json, answer, analysis, page_number, bbox_json, status, needs_human_review, confidence, extraction_issues_json, missing_images_json, created_at, updated_at)
   VALUES ('q-approved-legacy', 'doc-live', '1', 'answer', '已入库旧题干', '[]', '1', '', 1, '{"x":0,"y":0,"width":10,"height":10}', 'approved', 0, 0.9, '[{"code":"transcription_uncertain","message":"原卷疑错"}]', '[]', ?, ?)`,
).run(now, now);
sqlite.prepare(
  `INSERT INTO questions
     (id, document_id, number, type, stem, options_json, answer, analysis, page_number, bbox_json, status, needs_human_review, confidence, extraction_issues_json, missing_images_json, created_at, updated_at)
   VALUES ('q-unapproved-issue', 'doc-live', '2', 'answer', '待审旧题干', '[]', '2', '', 1, '{"x":0,"y":0,"width":10,"height":10}', 'needs_attention', 1, 0.7, '[{"code":"transcription_uncertain","message":"原卷疑错"}]', '[]', ?, ?)`,
).run(now, now);

const putApprovedRes = await PUT(
  new Request("http://localhost/api/questions/q-approved-legacy", {
    method: "PUT",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher-a" },
    body: JSON.stringify({
      number: "1",
      type: "answer",
      stem: "已入库修改后的题干",
      options: [],
      answer: "1",
      analysis: "补充解析",
      page: 1,
      bbox: { x: 0, y: 0, width: 10, height: 10 },
      status: "approved",
      confidence: 0.9,
      needsHumanReview: false,
      tags: [],
      assets: [],
    }),
  }),
  { params: Promise.resolve({ questionId: "q-approved-legacy" }) },
);
assert.equal(putApprovedRes.status, 200, await putApprovedRes.clone().text());
assert.equal(sqlite.prepare("SELECT stem FROM questions WHERE id = 'q-approved-legacy'").get().stem, "已入库修改后的题干");

// 未入库题目仍有识别异常时，未经标记已核对仍应被 409 拦截
const putUnapprovedRes = await PUT(
  new Request("http://localhost/api/questions/q-unapproved-issue", {
    method: "PUT",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher-a" },
    body: JSON.stringify({
      number: "2",
      type: "answer",
      stem: "待审修改后的题干",
      options: [],
      answer: "2",
      analysis: "",
      page: 1,
      bbox: { x: 0, y: 0, width: 10, height: 10 },
      status: "approved",
      confidence: 0.9,
      needsHumanReview: false,
      tags: [],
      assets: [],
    }),
  }),
  { params: Promise.resolve({ questionId: "q-unapproved-issue" }) },
);
assert.equal(putUnapprovedRes.status, 409);

console.log("question-patch verified");
