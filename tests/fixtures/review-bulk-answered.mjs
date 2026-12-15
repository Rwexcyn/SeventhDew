import assert from "node:assert/strict";
import { ensureDatabase } from "../../db/bootstrap.ts";
import { getSqlite } from "../../db/index.ts";
import { POST } from "../../server/http/handlers/documents/[documentId]/questions/bulk/route.ts";

await ensureDatabase();
const sqlite = getSqlite();
const now = new Date().toISOString();

sqlite.prepare(
  "INSERT INTO documents (id, owner_id, name, mime_type, status, page_count, subject, grade, source_role, created_at, updated_at) VALUES ('doc-1', 'teacher-a', '高一测试卷.pdf', 'application/pdf', 'reviewing', 1, '数学', '高一', 'paper', ?, ?)",
).run(now, now);
sqlite.prepare(
  "INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES ('p-1', 'doc-1', 1, 'k1', 1000, 1400, ?)",
).run(now);
sqlite.prepare(
  "INSERT INTO extraction_runs (id, document_id, page_number, provider, model, status, created_at) VALUES ('r-1', 'doc-1', 1, 'openai', 'test', 'complete', ?)",
).run(now);

const insertQ = sqlite.prepare(
  `INSERT INTO questions
    (id, document_id, number, type, stem, options_json, answer, analysis, page_number, bbox_json, status, needs_human_review, confidence, extraction_issues_json, missing_images_json, created_at, updated_at)
   VALUES (?, 'doc-1', ?, 'single', ?, '[]', ?, '', 1, '{}', 'needs_attention', 1, 0.9, ?, ?, ?, ?)`,
);
// q1: 有答案且无异常 → 应一键入库
insertQ.run("q-1", "1", "题干1", "A", "[]", "[]", now, now);
// q2: 缺答案 → 保持待核查
insertQ.run("q-2", "2", "题干2", "", "[]", "[]", now, now);
// q3: 有答案但有识别异常 → 保持待核查
insertQ.run("q-3", "3", "题干3", "B", JSON.stringify([{ code: "warn", message: "需核对" }]), "[]", now, now);
// q4: 有答案但缺图 → 保持待核查
insertQ.run("q-4", "4", "题干4", "C", "[]", JSON.stringify([{ role: "question", description: "缺图", reason: "漏框" }]), now, now);

const req = new Request("http://localhost/api/documents/doc-1/questions/bulk", {
  method: "POST",
  headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher-a" },
  body: JSON.stringify({ action: "approve_with_answers" }),
});
const res = await POST(req, { params: Promise.resolve({ documentId: "doc-1" }) });
assert.equal(res.status, 200);
const body = await res.json();
assert.equal(body.changed, 1);
assert.deepEqual(body.approvedIds, ["q-1"]);

const statuses = Object.fromEntries(
  sqlite.prepare("SELECT id, status FROM questions WHERE document_id = 'doc-1'").all().map((r) => [r.id, r.status]),
);
assert.deepEqual(statuses, {
  "q-1": "approved",
  "q-2": "needs_attention",
  "q-3": "needs_attention",
  "q-4": "needs_attention",
});
console.log("approve_with_answers verified");
