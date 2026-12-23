import assert from "node:assert/strict";
import { runSandboxedPythonVerify } from "../../lib/python-math-verifier.ts";
import { getStudioContext, adoptStudioCandidates } from "../../lib/question-studio-workflow.ts";
import { getSqlite, resetSqliteConnection } from "../../db/index.ts";
import { resetDatabaseBootstrap } from "../../db/bootstrap.ts";

// 1. Python sandbox verifier tests
const passRes = await runSandboxedPythonVerify(
  "import math\nfrom fractions import Fraction\nassert Fraction(1, 2) + Fraction(1, 3) == Fraction(5, 6)\nassert abs(math.cos(0) - 1.0) < 1e-9\nprint('OK: 5/6')",
);
assert.equal(passRes.status, "passed", JSON.stringify(passRes));
assert.match(passRes.summary, /5\/6/);

const mismatchRes = await runSandboxedPythonVerify(
  "assert 2 + 2 == 5, '结果不等于 5'",
);
assert.equal(mismatchRes.status, "mismatch", JSON.stringify(mismatchRes));
assert.match(mismatchRes.summary, /结果不等于 5/);

const blockedRes = await runSandboxedPythonVerify("import sys\nprint(sys.version)");
assert.equal(blockedRes.status, "skipped", JSON.stringify(blockedRes));

const blockedAttr = await runSandboxedPythonVerify("x = ().__class__.__bases__\nprint(x)");
assert.equal(blockedAttr.status, "skipped", JSON.stringify(blockedAttr));

// 2. Context + Adopt + Vector figure asset persistence in isolated SQLite
const ctx = await getStudioContext("local-demo", { subject: "数学", stage: "high" });
assert.equal(ctx.subject, "数学");
assert.ok(Array.isArray(ctx.weakPoints));

const adoptedRes = await adoptStudioCandidates("local-demo", {
  subject: "数学",
  grade: "高三",
  candidates: [
    {
      id: "cand-1",
      stem: "已知三角形 $ABC$ 中 $a=3,b=4,c=5$，求面积。",
      type: "fill",
      options: [],
      answer: "6",
      analysis: "由勾股定理知 $\\angle C = 90^\\circ$，面积 $S=\\frac{1}{2}\\times 3\\times 4=6$。",
      difficulty: "基础",
      tags: ["三角形原创测试"],
      designNote: "测试入库与自动配图绑定",
      figureSpec: {
        template: "triangle",
        params: { a: 3, b: 4, c: 5 },
        labels: ["A", "B", "C"],
        caption: "直角三角形示意图",
      },
      figureCaption: "直角三角形示意图",
      modeLabel: "蓝图原创",
      score: 92,
      blindMatch: true,
      pythonStatus: "passed",
    },
  ],
});
assert.equal(adoptedRes.adopted.length, 1);
assert.equal(adoptedRes.adopted[0].hasFigure, true);

const qId = adoptedRes.adopted[0].questionId;
const assets = getSqlite().prepare("SELECT id, generated_kind AS kind FROM question_assets WHERE question_id = ?").all(qId);
assert.equal(assets.length, 1);
assert.equal(assets[0].kind, "vector");

const qRow = getSqlite().prepare("SELECT teacher_note AS note, status FROM questions WHERE id = ?").get(qId);
assert.equal(qRow.status, "approved");
assert.match(qRow.note, /评分 92/);
assert.match(qRow.note, /盲解一致/);
assert.match(qRow.note, /Python 验算通过/);

resetSqliteConnection();
resetDatabaseBootstrap();
console.log("question-studio fixture OK");
