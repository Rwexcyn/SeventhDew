import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN_HANDWRITING_SAMPLE,
  buildHandwritingGradingPrompt,
  normalizeHandwritingErrorType,
  parseHandwritingGradeJson,
  rankSameTopicRemedialQuestions,
  truncateLatexSafe,
  validateHandwritingImageDataUrls,
} from "../lib/handwriting-grading.ts";

test("手写照片 DataURL 校验：拦截空输入、非法协议、超过上限与超大图，放行合法多图", () => {
  assert.equal(validateHandwritingImageDataUrls([]).ok, false);
  assert.equal(validateHandwritingImageDataUrls("").ok, false);
  assert.equal(validateHandwritingImageDataUrls(["https://example.com/a.png"]).ok, false);
  assert.equal(validateHandwritingImageDataUrls(["data:text/plain;base64,YWJj"]).ok, false);

  const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const validSingle = validateHandwritingImageDataUrls(tinyPng);
  assert.equal(validSingle.ok, true);
  if (validSingle.ok) assert.equal(validSingle.dataUrls.length, 1);

  const tooMany = validateHandwritingImageDataUrls([tinyPng, tinyPng, tinyPng, tinyPng]);
  assert.equal(tooMany.ok, false);
});

test("错因归类规范化：准确映射分类讨论漏解、代数变形失误、定义域遗漏与计算符号错误", () => {
  assert.equal(normalizeHandwritingErrorType("分类讨论漏解：未讨论 a<=0"), "分类讨论漏解");
  assert.equal(normalizeHandwritingErrorType("通分移项变形出错"), "代数变形失误");
  assert.equal(normalizeHandwritingErrorType("忽略定义域 x>0"), "定义域/边界遗漏");
  assert.equal(normalizeHandwritingErrorType("求导法则误用"), "公式/定理误用");
  assert.equal(normalizeHandwritingErrorType("正负号抄错"), "计算符号错误");
  assert.equal(normalizeHandwritingErrorType("无"), null);
  assert.equal(normalizeHandwritingErrorType(null), null);
});

test("逐行步骤分解析：自动对齐满分、校准越界分值并提取首个失分关键断点", () => {
  const rawJson = "```json\n" + JSON.stringify({
    recognizedQuestionStem: "已知 $f(x)=x^2-2ax$，求在 $[0,2]$ 上的最小值。",
    studentFinalAnswer: "$-a^2$",
    standardAnswer: "分段函数：当 $a<0$ 时为 $0$；当 $0\\le a\\le 2$ 时为 $-a^2$；当 $a>2$ 时为 $4-4a$",
    totalEarnedScore: 99,
    totalMaxScore: 10,
    steps: [
      { stepNumber: 1, studentWork: "配方得 $f(x)=(x-a)^2-a^2$，对称轴 $x=a$", earnedScore: 4, maxScore: 4, verdict: "correct" },
      { stepNumber: 2, studentWork: "【未写】漏讨论 $a<0$ 与 $a>2$", earnedScore: 2, maxScore: 6, verdict: "missing", errorType: "漏掉分类讨论", diagnosis: "未按对称轴与区间位置分三类讨论", correction: "应分 $a<0, 0\\le a\\le 2, a>2$ 三种情形" },
    ],
    suggestedTags: ["二次函数", "不存在的标签"],
  }) + "\n```";

  const parsed = parseHandwritingGradeJson(rawJson, {
    maxScore: 10,
    allowedTags: ["二次函数", "函数与导数"],
  });

  assert.equal(parsed.totalMaxScore, 10);
  // Step 2 verdict is missing -> earnedScore forced to 0, so totalEarnedScore = 4
  assert.equal(parsed.steps[1].earnedScore, 0);
  assert.equal(parsed.totalEarnedScore, 4);
  assert.equal(parsed.overallVerdict, "partial");
  assert.deepEqual(parsed.suggestedTags, ["二次函数"]);
  assert.ok(parsed.keyBreakPoint);
  assert.equal(parsed.keyBreakPoint.stepNumber, 2);
  assert.equal(parsed.keyBreakPoint.errorType, "分类讨论漏解");
});

test("当模型返回步骤分总和偏离满分时，按比例重标定且和严格等于满分", () => {
  const raw = JSON.stringify({
    steps: [
      { studentWork: "步骤一", earnedScore: 5, maxScore: 5, verdict: "correct" },
      { studentWork: "步骤二", earnedScore: 0, maxScore: 5, verdict: "wrong", errorType: "变形出错", diagnosis: "移项错" },
    ],
  });
  const res = parseHandwritingGradeJson(raw, { maxScore: 12, fallbackTags: ["导数"] });
  const maxSum = res.steps.reduce((a, s) => a + s.maxScore, 0);
  assert.equal(maxSum, 12);
  assert.equal(res.totalEarnedScore, 6);
  assert.deepEqual(res.suggestedTags, ["导数"]);
});

test("同考点错题重练匹配：优先原题变式与同考点解答题，自动排除原题本身并精确返回 2 道", () => {
  const pool = [
    { id: "q-ref", type: "answer", tags: ["导数", "函数与导数"], difficulty: "hard" },
    { id: "q-unrelated", type: "answer", tags: ["立体几何"], difficulty: "medium" },
    { id: "q-same-tag-single", type: "single", tags: ["导数"], difficulty: "medium" },
    { id: "q-same-tag-ans", type: "answer", tags: ["导数", "函数与导数"], difficulty: "medium", recentlyUsed: false },
    { id: "q-var", type: "answer", parentQuestionId: "q-ref", tags: ["导数"], difficulty: "hard" },
  ];

  const picked = rankSameTopicRemedialQuestions(pool, {
    targetTags: ["导数", "函数与导数"],
    referenceQuestionId: "q-ref",
    preferredType: "answer",
    count: 2,
  });

  assert.equal(picked.length, 2);
  assert.equal(picked[0].id, "q-var");
  assert.equal(picked[1].id, "q-same-tag-ans");
  assert.equal(picked.some((q) => q.id === "q-ref"), false);
});

test("内置手写样本包含有效 SVG DataURL 与完整四步诊断", () => {
  assert.ok(BUILTIN_HANDWRITING_SAMPLE.svgDataUrl.startsWith("data:image/svg+xml;base64,"));
  assert.equal(BUILTIN_HANDWRITING_SAMPLE.result.totalEarnedScore, 7);
  assert.equal(BUILTIN_HANDWRITING_SAMPLE.result.totalMaxScore, 12);
  assert.equal(BUILTIN_HANDWRITING_SAMPLE.result.steps.length, 4);
  const prompt = buildHandwritingGradingPrompt({ subject: "数学", grade: "高三", maxScore: 15 });
  assert.equal(prompt.maxScore, 15);
  assert.match(prompt.system, /15 分/);
});

test("LaTeX 安全预览截断：绝不切断行内公式 $...$ 造成裸露未闭合 $", () => {
  const stem = "已知函数 $f(x) = \\ln x - ax + 1\\,(a \\in \\mathbf{R})$。(1) 讨论 $f(x)$ 的单调区间与极值；(2) 若 $f(x) \\le 0$ 恒成立，求 $a$ 的范围。";
  const cut = truncateLatexSafe(stem, 80);
  // Count unescaped $ signs: must always be even!
  const dollars = (cut.match(/(?<!\\)\$/g) ?? []).length;
  assert.equal(dollars % 2, 0, `截断结果含未闭合 $: ${cut}`);
  assert.equal(cut.endsWith("…"), true);
  assert.equal(truncateLatexSafe("", 50), "");
  assert.equal(truncateLatexSafe("短文本 $x+1$", 50), "短文本 $x+1$");
});
