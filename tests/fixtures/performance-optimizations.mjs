import assert from "node:assert/strict";
import { ensureDatabase } from "../../db/bootstrap.ts";
import { getSqlite } from "../../db/index.ts";
import { getBankData, getDocuments, getReviewData } from "../../lib/question-repository.ts";
import { findDuplicateQuestions } from "../../lib/question-dedup.ts";
import { dispatchRequest, matchCompiledRoute, matchPath } from "../../server/http/router.ts";
import { routes } from "../../server/http/routes.ts";

await ensureDatabase();
const sqlite = getSqlite();
const owner = "perf-opt-owner";
const t0 = "2026-10-01T10:00:00.000Z";
const t1 = "2026-10-02T10:00:00.000Z";
const t2 = "2026-10-03T10:00:00.000Z";

// 1. Seed documents, tags, pages, extraction_runs, paper_sets, questions (with exact duplicates & facets)
sqlite.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
  .run("set-1", owner, "高一期中联考套卷", "数学", "高一", t0, t2);

sqlite.prepare(
  `INSERT INTO documents (id, owner_id, paper_set_id, name, mime_type, source_kind, source_role, status, page_count, subject, grade, source_year, source_region, source_textbook, source_school, created_at, updated_at)
   VALUES (?, ?, ?, ?, 'application/pdf', 'uploaded', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
).run("doc-1", owner, "set-1", "2026高一数学A卷.pdf", "paper", "reviewing", 2, "数学", "高一", 2026, "浙江", "人教A版", "杭州一中", t0, t0);

sqlite.prepare(
  `INSERT INTO documents (id, owner_id, paper_set_id, name, mime_type, source_kind, source_role, status, page_count, subject, grade, source_year, source_region, source_textbook, source_school, created_at, updated_at)
   VALUES (?, ?, ?, ?, 'application/pdf', 'uploaded', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
).run("doc-2", owner, "set-1", "2026高一数学B卷.pdf", "paper", "complete", 1, "数学", "高二", 2026, "", "", "杭州二中", t1, t1);

sqlite.prepare(
  `INSERT INTO documents (id, owner_id, paper_set_id, name, mime_type, source_kind, source_role, paired_document_id, status, page_count, subject, grade, created_at, updated_at)
   VALUES (?, ?, ?, ?, 'application/pdf', 'uploaded', 'answer', ?, 'complete', 1, '数学', '高一', ?, ?)`,
).run("doc-ans", owner, "set-1", "2026高一数学A卷参考答案.pdf", "doc-1", t2, t2);

sqlite.prepare("INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES (?, ?, ?, ?, 1000, 1400, ?)")
  .run("p-1", "doc-1", 1, "documents/doc-1/pages/p1.png", t0);
sqlite.prepare("INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES (?, ?, ?, ?, 1000, 1400, ?)")
  .run("p-2", "doc-1", 2, "documents/doc-1/pages/p2.png", t0);
sqlite.prepare("INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES (?, ?, ?, ?, 1000, 1400, ?)")
  .run("p-ans-1", "doc-ans", 1, "documents/doc-ans/pages/p1.png", t2);

sqlite.prepare(
  `INSERT INTO extraction_runs (id, document_id, page_id, page_number, provider, model, status, attempt, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
).run("run-1", "doc-1", "p-1", 1, "openai", "gpt-old", "complete", t0);
sqlite.prepare(
  `INSERT INTO extraction_runs (id, document_id, page_id, page_number, provider, model, status, attempt, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
).run("run-2", "doc-1", "p-2", 2, "anthropic", "claude-latest", "failed", t1);

sqlite.prepare("INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)").run("tag-fn", "函数", t0);
sqlite.prepare("INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)").run("tag-seq", "数列", t0);

const insertQ = sqlite.prepare(
  `INSERT INTO questions (id, document_id, number, type, stem, options_json, answer, analysis, page_number, bbox_json, status, needs_human_review, ai_review_json, created_at, updated_at)
   VALUES (?, ?, ?, 'single', ?, '[{"key":"A","content":"1"},{"key":"B","content":"2"}]', ?, ?, 1, '{"x":0,"y":0,"width":50,"height":20}', ?, 0, ?, ?, ?)`,
);
insertQ.run("q-1", "doc-1", "1", "已知 $f(x)=x^2+1$，求最小值", "A", "解析1", "approved", JSON.stringify({ status: "passed" }), t0, t0);
insertQ.run("q-2", "doc-1", "2", "求等差数列前 $n$ 项和", "B", "解析2", "approved", JSON.stringify({ status: "failed" }), t0, t0);
insertQ.run("q-3", "doc-2", "1", "已知 $f(x) = x^2 + 1$，求最小值", "A", "重复题解析", "approved", null, t1, t1);
insertQ.run("q-4", "doc-2", "2", "唯一不重复的新题目内容说明", "B", "解析4", "approved", null, t1, t1);

sqlite.prepare("INSERT INTO question_tags (question_id, tag_id) VALUES (?, ?)").run("q-1", "tag-fn");
sqlite.prepare("INSERT INTO question_tags (question_id, tag_id) VALUES (?, ?)").run("q-2", "tag-seq");
sqlite.prepare("INSERT INTO question_tags (question_id, tag_id) VALUES (?, ?)").run("q-3", "tag-fn");

// 2. Verify getBankData consolidated facets, sources, and initialFilters
const bankAll = await getBankData(owner, { subject: "数学", stage: "high" }, { pageSize: 50 });
assert.equal(bankAll.questions.length, 4);
assert.equal(bankAll.pagination.pageSize, 50);
assert.equal(bankAll.sources.length, 2);
assert.equal(bankAll.sources[0].id, "doc-2"); // newest created_at DESC
assert.equal(bankAll.sources[1].id, "doc-1");
assert.deepEqual(bankAll.facets.grades, [
  { value: "高一", count: 2 },
  { value: "高二", count: 2 },
]);
assert.deepEqual(bankAll.facets.regions, [
  { value: "未设置地区", count: 2 },
  { value: "浙江", count: 2 },
]);
assert.deepEqual(bankAll.facets.textbooks, [
  { value: "人教A版", count: 2 },
  { value: "未设置教材", count: 2 },
]);

const bankByTag = await getBankData(owner, { subject: "数学", stage: "high" }, { pageSize: 50, tag: "函数" });
assert.equal(bankByTag.questions.length, 2);
assert.equal(bankByTag.stats.approved, 4);

const bankByDoc = await getBankData(owner, { subject: "数学", stage: "high" }, { pageSize: 50, documentId: "doc-1" });
assert.equal(bankByDoc.questions.length, 2);
assert.ok(bankByDoc.questions.every((q) => q.source.documentId === "doc-1"));

// 3. Verify getDocuments CTE returns exact run stats, latest model, and AI review counts
const docs = await getDocuments(owner, ["doc-1", "doc-2"]);
assert.equal(docs.length, 2);
assert.equal(docs[0].id, "doc-1");
assert.equal(docs[0].completedPageCount, 1);
assert.equal(docs[0].failedPageCount, 1);
assert.equal(docs[0].retryWaitPageCount, 0);
assert.equal(docs[0].modelName, "claude-latest");
assert.equal(docs[0].modelProvider, "anthropic");
assert.equal(docs[0].aiReviewedQuestionCount, 1);
assert.equal(docs[0].aiReviewFailedQuestionCount, 1);

// 4. Verify getReviewData unified setContext + answerPages
const review = await getReviewData("doc-1", owner);
assert.ok(review);
assert.equal(review.document.modelName, "claude-latest");
assert.equal(review.document.modelProvider, "anthropic");
assert.equal(review.answerPages.length, 1);
assert.equal(review.answerPages[0].documentId, "doc-ans");
assert.equal(review.answerPages[0].pages.length, 1);
assert.ok(review.setContext);
assert.equal(review.setContext.papers.length, 2);
assert.equal(review.setContext.answers.length, 1);

// 5. Verify window-function exact duplicate detection
const exactReport = await findDuplicateQuestions(owner, { scope: { subject: "数学", stage: "high" }, kind: "exact" });
assert.equal(exactReport.scanned, 4);
assert.equal(exactReport.duplicateGroupCount, 1);
assert.equal(exactReport.duplicateQuestionCount, 2);
assert.deepEqual(exactReport.groups[0].questions.map((q) => q.id), ["q-3", "q-1"]); // doc-2 created_at DESC first

// 6. Verify compiled router matches 100% identically to legacy matchPath across static, param, catch-all, and encoded paths
const samplePaths = [
  "/api/questions",
  "/api/questions/",
  "/api/extraction-queue",
  "/api/documents/doc-1/progress",
  "/api/questions/q%201/ai-review",
  "/api/files/documents/doc-1/pages/page%201.png",
  "/api/nonexistent/path",
];
for (const pathname of samplePaths) {
  let legacyPath = null;
  let legacyParams = null;
  const sorted = [...routes].sort((a, b) => {
    const dyn = (p) => (p.match(/\[/g) ?? []).length;
    return dyn(a.path) - dyn(b.path) || b.path.length - a.path.length;
  });
  for (const r of sorted) {
    const m = matchPath(r.path, pathname);
    if (m) { legacyPath = r.path; legacyParams = m; break; }
  }
  const compiled = matchCompiledRoute(pathname);
  assert.equal(compiled?.compiled.route.path ?? null, legacyPath, `mismatch for ${pathname}`);
  assert.deepEqual(compiled?.params ?? null, legacyParams, `params mismatch for ${pathname}`);
}

// 7. Verify single-pass JSON validation in dispatchRequest rejects invalid/non-object JSON and serves valid JSON to handlers
const badArrayRes = await dispatchRequest(new Request("http://127.0.0.1/api/view", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "[1,2,3]",
}));
assert.equal(badArrayRes.status, 400);

const badJsonRes = await dispatchRequest(new Request("http://127.0.0.1/api/view", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{broken",
}));
assert.equal(badJsonRes.status, 400);

const validViewRes = await dispatchRequest(new Request("http://127.0.0.1/api/view", {
  method: "POST",
  headers: { "content-type": "application/json", "oai-authenticated-user-id": owner },
  body: JSON.stringify({ resource: "bank", pageSize: 50, tag: "函数", subject: "数学", stage: "high" }),
}));
assert.equal(validViewRes.status, 200);
const viewBody = await validViewRes.json();
assert.equal(viewBody.data.questions.length, 2);

// 8. Verify long tag / documentId query params do not cause /api/view 400 -> /bank 500
const longTagRes = await dispatchRequest(new Request("http://127.0.0.1/api/view", {
  method: "POST",
  headers: { "content-type": "application/json", "oai-authenticated-user-id": owner },
  body: JSON.stringify({ resource: "bank", pageSize: 50, tag: "长".repeat(200), documentId: "d".repeat(150), subject: "数学", stage: "high" }),
}));
assert.equal(longTagRes.status, 200);
const longTagBody = await longTagRes.json();
assert.equal(longTagBody.data.questions.length, 0);

// 9. Verify CROSS JOIN query plans on json_each queries avoid full table scans on documents/runs/assets/usage
const getDocsPlan = sqlite.prepare(`EXPLAIN QUERY PLAN
  WITH target_ids AS MATERIALIZED (SELECT DISTINCT value AS id FROM json_each(?))
  SELECT d.id FROM target_ids ti CROSS JOIN documents d ON d.id = ti.id WHERE d.owner_id = ?`).all(JSON.stringify(["doc-1"]), owner);
assert.ok(getDocsPlan.some((r) => String(r.detail).includes("SEARCH d USING")), `Expected index seek on documents: ${JSON.stringify(getDocsPlan)}`);
assert.ok(!getDocsPlan.some((r) => /^SCAN d\b/.test(String(r.detail))), `Unexpected full table scan on documents: ${JSON.stringify(getDocsPlan)}`);

const assetsPlan = sqlite.prepare(`EXPLAIN QUERY PLAN
  SELECT a.id FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
  CROSS JOIN question_assets a ON a.question_id = ti.id`).all(JSON.stringify(["q-1"]));
assert.ok(assetsPlan.some((r) => String(r.detail).includes("assets_question_idx")), `Expected assets_question_idx seek: ${JSON.stringify(assetsPlan)}`);

const regionsPlan = sqlite.prepare(`EXPLAIN QUERY PLAN
  SELECT qr.question_id FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
  CROSS JOIN question_regions qr ON qr.question_id = ti.id`).all(JSON.stringify(["q-1"]));
assert.ok(regionsPlan.some((r) => String(r.detail).includes("question_regions_question_page_idx")), `Expected question_regions_question_page_idx seek: ${JSON.stringify(regionsPlan)}`);

const usagePlan = sqlite.prepare(`EXPLAIN QUERY PLAN
  WITH target_ids AS MATERIALIZED (SELECT DISTINCT value AS id FROM json_each(?))
  SELECT pi.question_id FROM target_ids ti
  CROSS JOIN paper_items pi ON pi.question_id = ti.id
  CROSS JOIN papers p ON p.id = pi.paper_id WHERE p.owner_id = ?`).all(JSON.stringify(["q-1"]), owner);
assert.ok(usagePlan.some((r) => String(r.detail).includes("paper_items_question_idx")), `Expected paper_items_question_idx seek: ${JSON.stringify(usagePlan)}`);

console.log("performance-optimizations fixture verified");
