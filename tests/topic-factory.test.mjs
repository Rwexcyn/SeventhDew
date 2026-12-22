import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import {
  autoGroupMothersAndVariations,
  buildTopicExportBundleInput,
  findMicroTopicBlueprint,
  GAOKAO_MICRO_TOPICS,
  matchQuestionsForTopic,
} from "../lib/topic-factory.ts";
import { buildPaperDocx } from "../lib/word-export.ts";
import { buildPaperPptx } from "../lib/pptx-export.ts";

function makeQuestion(id, overrides = {}) {
  return {
    id,
    documentId: "doc-1",
    number: overrides.number ?? "1",
    type: overrides.type ?? "answer",
    stem: overrides.stem ?? "已知函数 $f(x) = e^x - ax - 1$，讨论 $f(x)$ 的单调性并证明 $e^x \\ge x + 1$。",
    options: overrides.options ?? [],
    answer: overrides.answer ?? "当 $a \\le 0$ 时递增；当 $a > 0$ 时先减后增。",
    analysis: overrides.analysis ?? "第一步求导得 $f'(x) = e^x - a$。第二步分类讨论 $a \\le 0$ 与 $a > 0$。第三步取 $a=1$ 即得切线放缩。",
    page: 1,
    bbox: { x: 0, y: 0, width: 100, height: 100 },
    regions: [],
    status: "approved",
    needsHumanReview: false,
    extractionIssues: [],
    aiReview: null,
    missingImages: [],
    confidence: 0.98,
    score: 12,
    difficulty: overrides.difficulty ?? "hard",
    folderId: null,
    folderName: null,
    parentQuestionId: overrides.parentQuestionId ?? null,
    variationKind: overrides.variationKind ?? null,
    variationReview: null,
    teacherNote: overrides.teacherNote ?? "易漏讨论 a=0",
    tags: overrides.tags ?? ["导数", "指数对数"],
    assets: [],
    source: {
      documentId: "doc-1",
      documentName: "2026高三一模数学",
      subject: "数学",
      grade: "高三",
      year: 2026,
      examType: "一模",
      region: "全国",
      textbook: "人教A版",
      school: "示范中学",
      origin: "uploaded",
    },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

test("GAOKAO_MICRO_TOPICS catalog and blueprint lookup work by id and tag", () => {
  assert.ok(GAOKAO_MICRO_TOPICS.length >= 10);
  const byId = findMicroTopicBlueprint("deriv-bound-iso");
  assert.ok(byId && byId.title.includes("切线放缩"));
  const byTag = findMicroTopicBlueprint("椭圆");
  assert.ok(byTag && byTag.category === "解析几何");
  assert.equal(findMicroTopicBlueprint(""), null);
});

test("matchQuestionsForTopic and autoGroupMothersAndVariations prioritize real AI variations", () => {
  const m1 = makeQuestion("m1", { number: "19", tags: ["导数", "指数对数"] });
  const v1 = makeQuestion("v1", { number: "19-1", parentQuestionId: "m1", tags: ["导数"], stem: "变式：证明 $\\ln x \\le x - 1$" });
  const m2 = makeQuestion("m2", { number: "20", tags: ["导数"], stem: "已知 $xe^x - a = 0$ 有两个零点" });
  const unrelated = makeQuestion("u1", {
    number: "5",
    tags: ["立体几何"],
    stem: "求正方体的表面积",
    analysis: "正方体有六个正方形面，表面积为 6a^2。",
  });

  const bp = findMicroTopicBlueprint("deriv-bound-iso");
  const matched = matchQuestionsForTopic([unrelated, m2, v1, m1], { blueprint: bp });
  assert.equal(matched.some((q) => q.id === "u1"), false);
  assert.equal(matched.length, 3);

  const groups = autoGroupMothersAndVariations(matched, { maxMothers: 4, autoPairSimilar: false });
  assert.equal(groups.length, 2);
  assert.equal(groups[0].motherId, "m1");
  assert.deepEqual(groups[0].variationIds, ["v1"]);
  assert.equal(groups[1].motherId, "m2");
  assert.deepEqual(groups[1].variationIds, []);
});

test("buildTopicExportBundleInput produces valid student DOCX, teacher DOCX, and classroom PPTX", async () => {
  const m1 = makeQuestion("m1", { number: "21" });
  const v1 = makeQuestion("v1", { number: "21-变式", stem: "已知 $f(x) = \\ln x - ax + 1$，证明 $f(x) \\le 0$。" });
  const map = new Map([["m1", m1], ["v1", v1]]);

  const common = {
    title: "导数压轴：切线放缩与指对同构",
    subtitle: "高三二轮微专题",
    knowledgeSummary: ["1. e^x ≥ x + 1", "2. ln x ≤ x - 1"],
    thinkingSteps: ["第一步：观察指对结构", "第二步：切线放缩降维"],
    pitfalls: ["易错1：忘记检验取等条件"],
    motherGroups: [{ motherId: "m1", variationIds: ["v1"], tip: "提醒学生画图验证 x=0 取等" }],
    questionsById: map,
  };

  const studentPlan = buildTopicExportBundleInput({ ...common, includeAnswers: false });
  const teacherPlan = buildTopicExportBundleInput({ ...common, includeAnswers: true });

  assert.equal(studentPlan.stats.motherCount, 1);
  assert.equal(studentPlan.stats.variationCount, 1);
  assert.equal(studentPlan.orderedQuestions.length, 2);
  assert.equal(studentPlan.orderedQuestions[1].parentQuestionId, "m1");
  assert.ok(studentPlan.knowledgeSummaryText.includes("核心知识与二级结论"));
  assert.ok(studentPlan.knowledgeSummaryText.includes("解题思路拆解"));
  assert.ok(studentPlan.knowledgeSummaryText.includes("高频易错提醒"));

  const studentDocx = await buildPaperDocx({
    title: `${studentPlan.title}（学生学案）`,
    subtitle: studentPlan.subtitle,
    questions: studentPlan.orderedQuestions,
    settings: studentPlan.settings,
    includeAnswers: false,
    images: new Map(),
  });
  const teacherDocx = await buildPaperDocx({
    title: `${teacherPlan.title}（教师讲义）`,
    subtitle: teacherPlan.subtitle,
    questions: teacherPlan.orderedQuestions,
    settings: teacherPlan.settings,
    includeAnswers: true,
    images: new Map(),
  });
  const pptx = buildPaperPptx({
    title: teacherPlan.title,
    subtitle: teacherPlan.subtitle,
    theme: "chalkboard",
    includeAnalysisSlides: true,
    questions: teacherPlan.orderedQuestions,
    images: new Map(),
    guideSections: [
      { title: "核心知识与二级结论", items: common.knowledgeSummary },
      { title: "解题思路拆解", items: common.thinkingSteps },
      { title: "高频易错提醒", items: common.pitfalls },
    ],
    questionLabels: new Map([["m1", "例 1"], ["v1", "变式 1-1"]]),
  });

  // Verify all 3 outputs are valid OOXML ZIP archives with expected content
  const studentXml = new TextDecoder().decode(unzipSync(studentDocx.bytes)["word/document.xml"]);
  const teacherXml = new TextDecoder().decode(unzipSync(teacherDocx.bytes)["word/document.xml"]);
  const pptxZip = unzipSync(pptx.bytes);
  const guideSlideXml = new TextDecoder().decode(pptxZip["ppt/slides/slide2.xml"]);
  const varSlideXml = new TextDecoder().decode(pptxZip["ppt/slides/slide5.xml"]);
  assert.ok(studentXml.includes("例 1"));
  assert.ok(studentXml.includes("变式 1-1"));
  assert.ok(teacherXml.includes("教学批注"));
  assert.ok(teacherXml.includes("双向细目表"));
  assert.equal(pptx.slideCount, 6); // 1 cover + 1 guide + 2*(question + analysis)
  assert.ok(guideSlideXml.includes("专题导学框架"));
  assert.ok(guideSlideXml.includes("高频易错提醒"));
  assert.ok(varSlideXml.includes("变式 1-1"));
  assert.ok(pptxZip["ppt/slides/slide1.xml"]);
});
