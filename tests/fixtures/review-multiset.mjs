import assert from "node:assert/strict";
import { getSqlite } from "../../db/index.ts";
import { ensureDatabase } from "../../db/bootstrap.ts";
import { getReviewData } from "../../lib/question-repository.ts";
import { getWorkbenchSets } from "../../lib/workbench-sets.ts";
import {
  extractAnswerBody,
  scoreAnswerDocAgainstPaper,
  selectCompatibleAnswerGroups,
} from "../../lib/set-recognition.ts";
import { POST as bulkQuestionsRoute } from "../../server/http/handlers/documents/[documentId]/questions/bulk/route.ts";

await ensureDatabase();
const db = getSqlite();
const ownerId = "multiset-fixture-owner";
const stamp = new Date().toISOString();

db.prepare(
  "INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES ('set-13', ?, '13-第十三届', '数学', '大一', 'folder', ?, ?)",
).run(ownerId, stamp, stamp);

// 4 paper docs: 1 old stuck duplicate (0 qs), 1 fully approved (A卷), 1 pending review (B卷), 1 pending review (非数学类)
// + 3 paired answer docs
const docs = [
  { id: "p-a-old", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷（2021年）.pdf", role: "paper", status: "extracting", paired: null },
  { id: "p-a", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷（2021年）.pdf", role: "paper", status: "complete", paired: null },
  { id: "p-b", name: "第13届全国大学生数学竞赛数学类B卷初赛试卷（2021年）.pdf", role: "paper", status: "reviewing", paired: null },
  { id: "p-non", name: "第13届全国大学生数学竞赛非数学类初赛试卷（2021年）.pdf", role: "paper", status: "reviewing", paired: null },
  { id: "a-a", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷参考答案（2021年）.pdf", role: "answer", status: "complete", paired: "p-a" },
  { id: "a-b", name: "第13届全国大学生数学竞赛数学类B卷初赛试卷参考答案（2021年）.pdf", role: "answer", status: "complete", paired: "p-b" },
  { id: "a-non", name: "第13届全国大学生数学竞赛非数学类初赛试卷参考答案（2021年）.pdf", role: "answer", status: "complete", paired: "p-non" },
];

for (const d of docs) {
  db.prepare(
    `INSERT INTO documents (id, owner_id, name, mime_type, status, subject, grade, source_role, paired_document_id, paper_set_id, page_count, created_at, updated_at)
     VALUES (?, ?, ?, 'application/pdf', ?, '数学', '大一', ?, ?, 'set-13', 1, ?, ?)`,
  ).run(d.id, ownerId, d.name, d.status, d.role, d.paired, stamp, stamp);
  db.prepare(
    "INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES (?, ?, 1, ?, 800, 1100, ?)",
  ).run(`pg-${d.id}`, d.id, `documents/${d.id}/pages/1.jpg`, stamp);
  if (d.status !== "extracting") {
    db.prepare(
      "INSERT INTO extraction_runs (id, document_id, page_id, page_number, provider, model, status, idempotency_key, created_at, finished_at) VALUES (?, ?, ?, 1, 'test', 'test', 'complete', ?, ?, ?)",
    ).run(`run-${d.id}`, d.id, `pg-${d.id}`, `${d.id}:1`, stamp, stamp);
  }
}

const staleAbsentIssues = JSON.stringify([
  { code: "transcription_absent", field: "answer", page: 1, kind: "absent", message: "原卷未提供答案" },
  { code: "transcription_absent", field: "analysis", page: 1, kind: "absent", message: "原卷未提供解析" },
]);
const mixedIssues = JSON.stringify([
  { code: "transcription_uncertain", field: "stem", page: 1, kind: "uncertain", message: "题干表述疑缺字" },
  { code: "transcription_absent", field: "answer", page: 1, kind: "absent", message: "原卷未提供答案" },
]);

// A卷: 1题已全部审核入库
db.prepare(
  "INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, extraction_issues_json, page_number, bbox_json, created_at, updated_at) VALUES ('qa-1', 'p-a', '1', 'answer', 'A卷第1题', '完整解答', '完整解答', 'approved', 0, '[]', 1, '{}', ?, ?)",
).run(stamp, stamp);

// B卷: 2题待审，Q1只有陈旧absent警告（已有答案与解析），Q2还有真实的stem uncertain警告
db.prepare(
  "INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, extraction_issues_json, page_number, bbox_json, created_at, updated_at) VALUES ('qb-1', 'p-b', '1', 'answer', 'B卷第1题', '完整证明1', '完整证明1', 'needs_attention', 1, ?, 1, '{}', ?, ?)",
).run(staleAbsentIssues, stamp, stamp);
db.prepare(
  "INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, extraction_issues_json, page_number, bbox_json, created_at, updated_at) VALUES ('qb-2', 'p-b', '2', 'answer', 'B卷第2题', '完整证明2', '完整证明2', 'needs_attention', 1, ?, 1, '{}', ?, ?)",
).run(mixedIssues, stamp, stamp);

// 非数学类: 1题待审
db.prepare(
  "INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, extraction_issues_json, page_number, bbox_json, created_at, updated_at) VALUES ('qn-1', 'p-non', '1', 'fill', '非数第1题', '$\\frac{1}{2}$', '计算可得', 'pending', 0, ?, 1, '{}', ?, ?)",
).run(staleAbsentIssues, stamp, stamp);

// 1. getWorkbenchSets 优先挑有待审题的活跃原卷作为 primaryDocumentId（绝不选 0 题空任务或已全部审完的 A卷）
const sets = await getWorkbenchSets(ownerId);
assert.equal(sets.length, 1);
assert.equal(sets[0].primaryDocumentId, "p-b", "应优先进入待审原卷 p-b，而非 0 题重复任务或已审完的 p-a");

// 2. getReviewData 返回完整 setContext（4 份原卷按活跃优先排列 + 清晰短名 + 配对解析数）
//    且 hydrateQuestions 自动清理已补齐答案/解析的陈旧 transcription_absent，但保留真实 stem uncertain
const reviewB = await getReviewData("p-b", ownerId);
assert.ok(reviewB, "getReviewData should return data");
assert.ok(reviewB.setContext, "setContext should be present for multi-paper set");
assert.equal(reviewB.setContext.setName, "13-第十三届");
assert.equal(reviewB.setContext.papers.length, 4);
assert.deepEqual(
  reviewB.setContext.papers.map((p) => p.id),
  ["p-non", "p-a", "p-b", "p-a-old"],
  "有题的活跃原卷应排在 0 题旧任务前面，并按中文自然顺序排列",
);
const shortById = new Map(reviewB.setContext.papers.map((p) => [p.id, p.shortName]));
assert.match(shortById.get("p-a") ?? "", /数学类A卷/);
assert.equal(shortById.get("p-b"), "数学类B卷");
assert.equal(shortById.get("p-non"), "非数学类");
assert.match(shortById.get("p-a-old") ?? "", /待识别/);
assert.equal(reviewB.setContext.papers.find((p) => p.id === "p-b")?.pairedAnswerCount, 1);

const q1 = reviewB.questions.find((q) => q.id === "qb-1");
const q2 = reviewB.questions.find((q) => q.id === "qb-2");
assert.deepEqual(q1?.extractionIssues, [], "已有答案与解析后，陈旧 transcription_absent 必须自动清除");
assert.equal(q2?.extractionIssues?.length, 1, "真实 stem uncertain 异常必须完整保留");
assert.equal(q2?.extractionIssues?.[0].code, "transcription_uncertain");

// 3. 批量「有答案题入库」：qb-1 仅剩陈旧 absent，允许一键入库；qb-2 仍有 stem uncertain，必须拦截保留待审
const bulkReq = new Request("http://127.0.0.1/api/documents/p-b/questions/bulk", {
  method: "POST",
  headers: { "content-type": "application/json", "oai-authenticated-user-id": ownerId },
  body: JSON.stringify({ action: "approve_with_answers" }),
});
const bulkRes = await bulkQuestionsRoute(bulkReq, { params: Promise.resolve({ documentId: "p-b" }) });
assert.equal(bulkRes.status, 200);
const bulkBody = await bulkRes.json();
assert.equal(bulkBody.changed, 1);
assert.deepEqual(bulkBody.approvedIds, ["qb-1"]);

// 4. extractAnswerBody：不把题干句中的「证明：结论」误切进解析开头，同时保留多解法标记
{
  const q4Raw = [
    "4. 设 $R=\\{0,1,-1\\}$，$\\Gamma$ 为 $R$ 上的 3 阶行列式全体。证明：$\\Gamma=\\{-4,-3,-2,-1,0,1,2,3,4\\}$.",
    "【参考证明】：首先，通过直接检验可知行列式取值为 0, 1, 2, 3, 4。",
  ].join("\n");
  const q4 = extractAnswerBody(q4Raw);
  assert.ok(!q4.body.includes("Gamma"), "不得把题干里的结论残片漏进解析开头");
  assert.ok(q4.body.startsWith("首先，通过直接检验可知"), q4.body);

  const q2Raw = [
    "2. 设 $B\\subset R^n$ 是单位开球。证明：",
    "$$u^2(x) + v^2(x) \\le 1 (\\forall x \\in \\bar{B}).$$",
    "【参考证明】：记 $w = w(x) = u^2(x) + v^2(x)$，则 $w$ 满足方程。",
  ].join("\n");
  const q2 = extractAnswerBody(q2Raw);
  assert.ok(!q2.body.includes("\\forall x"), "带括号【参考证明】优先于前面题干中的裸「证明：」");
  assert.ok(q2.body.startsWith("记 $w = w(x)"), q2.body);

  const multiMethod = [
    "1. 求与球面相切的锥面方程。",
    "【解法一】设 $L$ 为过顶点的母线。",
    "【解法二】利用对称性直接代入。",
  ].join("\n");
  const q1 = extractAnswerBody(multiMethod);
  assert.ok(q1.body.startsWith("【解法一】设 $L$"), q1.body);
  assert.ok(q1.body.includes("【解法二】"));

  const bareLineStart = [
    "5. 设函数 $f(x)$ 在 $[0,1]$ 上连续。",
    "证明：由拉格朗日中值定理可知存在 $\\xi$。",
  ].join("\n");
  const q5 = extractAnswerBody(bareLineStart);
  assert.equal(q5.body, "由拉格朗日中值定理可知存在 $\\xi$。");
}

// 5. selectCompatibleAnswerGroups：14届补赛 2A/2B 互斥解析精准择优不串卷；互补小题+大题解析照常合并
{
  const paperQuestions = [
    { number: "1", type: "fill", stem: "极限 $\\lim_{n\\to\\infty}\\frac{1}{n^3}[1^2+3^2+\\cdots+(2n-1)^2]=$ ______ ." },
    { number: "2", type: "fill", stem: "设函数 $f(x)$ 在 $x=1$ 处可微，满足 $f(1+x)-3f(1-x)=4+2x+o(x)$，求切线方程。" },
    { number: "3", type: "fill", stem: "初值问题 $y''-2y'-3y=1, y(0)=0, y'(0)=1$ 的解 $y(x)=$ ______ ." },
    { number: "4", type: "fill", stem: "求均匀曲面 $x^2+y^2+z^2=a^2$ 的重心坐标。" },
  ];
  const group2A = {
    docId: "ans-2a",
    docName: "14届初赛补赛2A试题参考答案.pdf",
    items: [
      { printedNumber: "1", answerHint: "", analysis: "我们来证明对任何正的既约分数 $\\frac{p}{q}$ 成立 $|\\sqrt{\\frac{m}{n}}-\\frac{p}{q}|\\ge \\frac{1}{3q^2\\sqrt{mn}}$。" },
      { printedNumber: "2", answerHint: "", analysis: "充分性。由第 1 小题的结果，存在常数 $M_x>0$ 使得既约分数满足不等式。" },
      { printedNumber: "3", answerHint: "", analysis: "易见 $x_0$ 为无理数，令 $p_n/q_n$ 为既约分数。" },
      { printedNumber: "4", answerHint: "", analysis: "证明级数在 $A$ 上一致收敛。" },
    ],
  };
  const group2B = {
    docId: "ans-2b",
    docName: "14届初赛补赛2B试题参考答案.pdf",
    items: [
      { printedNumber: "1", answerHint: "$\\frac{4}{3}$", analysis: "计算极限 $\\lim_{n\\to\\infty}\\frac{1}{n^3}\\sum (2k-1)^2 = \\frac{4}{3}$。" },
      { printedNumber: "2", answerHint: "$x-2y-5=0$", analysis: "由 $f(1+x)-3f(1-x)=4+2x+o(x)$ 求导得切线方程 $x-2y-5=0$。" },
      { printedNumber: "3", answerHint: "$y(x)=\\frac{1}{3}(e^{3x}-1)$", analysis: "特征方程求解初值问题 $y''-2y'-3y=1$，代入 $y(0)=0, y'(0)=1$ 得解。" },
      { printedNumber: "4", answerHint: "$(\\frac{a}{2},\\frac{a}{2},\\frac{a}{2})$", analysis: "由对称性计算均匀曲面的重心坐标。" },
    ],
  };

  assert.ok(
    scoreAnswerDocAgainstPaper(paperQuestions, group2B.items) > scoreAnswerDocAgainstPaper(paperQuestions, group2A.items),
    "2B 解析的内容契合度应远高于 2A 解析",
  );
  const picked = selectCompatibleAnswerGroups(paperQuestions, [group2A, group2B]);
  assert.deepEqual(picked.selected.map((g) => g.docId), ["ans-2b"]);
  assert.deepEqual(picked.skipped.map((g) => g.docId), ["ans-2a"]);

  const splitSmall = { docId: "ans-small", docName: "2026年温州二模小题解析.pdf", items: group2B.items.slice(0, 2) };
  const splitBig = { docId: "ans-big", docName: "2026年温州二模大题解析.pdf", items: group2B.items.slice(2, 4) };
  const merged = selectCompatibleAnswerGroups(paperQuestions, [splitSmall, splitBig]);
  assert.deepEqual(merged.selected.map((g) => g.docId), ["ans-small", "ans-big"]);
  assert.equal(merged.skipped.length, 0);
}

console.log("review-multiset fixture passed");
