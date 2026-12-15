import assert from "node:assert/strict";
import { ensureDatabase } from "../../db/bootstrap.ts";
import { getSqlite } from "../../db/index.ts";
import { findDuplicateQuestions } from "../../lib/question-dedup.ts";
import { resolveInitialEducationScope } from "../../lib/education-scope-server.ts";

await ensureDatabase();
const sqlite = getSqlite();
const now = new Date().toISOString();

sqlite.prepare(
  "INSERT INTO documents (id, owner_id, name, mime_type, status, page_count, subject, grade, source_role, created_at, updated_at) VALUES (?, 'teacher-a', ?, 'application/pdf', 'complete', 1, '数学', '高一', 'paper', ?, ?)",
).run("doc-paper", "高一测试卷.pdf", now, now);

sqlite.prepare(
  "INSERT INTO documents (id, owner_id, name, mime_type, status, page_count, subject, grade, source_role, created_at, updated_at) VALUES (?, 'teacher-a', ?, 'application/pdf', 'complete', 1, '数学', '高一', 'answer', ?, ?)",
).run("doc-answer", "高一解析.pdf", now, now);

// 无 cookie 时，初中为空应自动落到有数据的高中数学
assert.deepEqual(resolveInitialEducationScope("teacher-a", null), { subject: "数学", stage: "high" });
// 有明确 cookie 时，严格保留用户选择
assert.deepEqual(
  resolveInitialEducationScope("teacher-a", `teacher-db-scope=${encodeURIComponent(JSON.stringify({ subject: "数学", stage: "middle" }))}`),
  { subject: "数学", stage: "middle" },
);

const insert = sqlite.prepare(
  "INSERT INTO questions (id, document_id, number, type, stem, options_json, answer, analysis, page_number, bbox_json, status, needs_human_review, confidence, created_at, updated_at) VALUES (?, ?, ?, 'choice', ?, '[]', 'A', '', 1, '{}', 'approved', 0, 1, ?, ?)",
);
sqlite.transaction(() => {
  // 850 道已入库题（超过旧版 800 题上限）
  for (let i = 1; i <= 850; i += 1) {
    const stem = i === 850
      ? "已知函数 f(x) = x^2 + 99x + 1，求最小值。"
      : i === 1
        ? "已知函数 f(x) = x^2 + 12x + 1，求最小值。"
        : i === 2
          ? "精确重复测试题目：求椭圆 x^2/4 + y^2/3 = 1 的离心率。"
          : i === 3
            ? "精确重复测试题目：求椭圆 x^2/4 + y^2/3 = 1 的离心率。"
            : `第 ${i} 题独特的题干内容，参数取值为 ${i * 7 + 3}。`;
    insert.run(`q-${i}`, "doc-paper", String(i), stem, now, now);
  }
  // 解析文档里的残留题目不应进入查重统计
  insert.run("q-ans-1", "doc-answer", "1", "精确重复测试题目：求椭圆 x^2/4 + y^2/3 = 1 的离心率。", now, now);
})();

const scope = { subject: "数学", stage: "high" };
const exact = await findDuplicateQuestions("teacher-a", { scope, kind: "exact" });
assert.equal(exact.scanned, 850, "exact 模式应返回当前学段全部已入库原卷题数，而非候选重复行数");
assert.equal(exact.duplicateGroupCount, 1);
assert.equal(exact.duplicateQuestionCount, 2);

const near = await findDuplicateQuestions("teacher-a", { scope, kind: "near" });
assert.equal(near.scanned, 850, "near 模式应扫描全部 850 题，不应被 800 上限截断");
assert.ok(
  near.groups.some((group) => group.questions.some((q) => q.id === "q-1") && group.questions.some((q) => q.id === "q-850")),
  "第 1 题与第 850 题的近似重复应被检出",
);

console.log("dedup & scope assertions passed");
