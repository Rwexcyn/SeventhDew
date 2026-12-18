import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { unzipSync, strFromU8 } from "fflate";
import { analyzePaperBlueprint } from "../lib/paper-blueprint.ts";
import { splitAnalysisSteps } from "../lib/presenter-steps.ts";
import { buildPaperPptx, readableMathFallback } from "../lib/pptx-export.ts";
import { buildPaperDocx } from "../lib/word-export.ts";
import { defaultHandoutConfig, defaultPaperStyle } from "../lib/paper-templates.ts";
import { questionUsageDetails, recentUseClause, recordQuestionPresentations } from "../lib/question-usage.ts";

function makeQuestion(overrides = {}) {
  return {
    id: "q-1",
    number: "1",
    type: "single",
    stem: "已知集合 $A = \\{1, 2\\}$，求 $A$ 的子集个数。",
    options: [
      { key: "A", content: "$2$" },
      { key: "B", content: "$4$" },
    ],
    answer: "B",
    analysis: "（1）集合含 2 个元素。\n（2）由公式 $2^n$ 得 $2^2=4$，故选 B。",
    teacherNote: "提醒学生别忘空集！",
    page: 1,
    bbox: { x: 0, y: 0, width: 10, height: 10 },
    regions: [],
    assets: [],
    tags: ["集合"],
    difficulty: "easy",
    confidence: 1,
    needsHumanReview: false,
    status: "approved",
    source: { documentId: "doc-1", documentName: "周测一", subject: "数学", grade: "高三" },
    ...overrides,
  };
}

test("analyzePaperBlueprint computes total score, time, 3:5:2 ratio, and collision alert", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const q1 = makeQuestion({ id: "q1", type: "single", difficulty: "easy", tags: ["集合"] });
  const q2 = makeQuestion({
    id: "q2",
    type: "answer",
    difficulty: "challenge",
    tags: ["导数", "函数"],
    lastUsed: { paperId: "other-paper", paperTitle: "12月月考", usedAt: "2026-12-10T08:00:00Z", className: null, kind: "paper" },
  });
  const q3 = makeQuestion({
    id: "q3",
    type: "answer",
    difficulty: "hard",
    tags: ["解析几何"],
    lastUsed: { paperId: "current-paper", paperTitle: "本卷", usedAt: "2026-12-18T08:00:00Z", className: null, kind: "paper" },
  });
  const sections = [
    { id: "s1", title: "一、单选", scoreDetail: "", acceptedTypes: ["single"], defaultScore: 5, questionIds: ["q1"] },
    { id: "s2", title: "二、解答", scoreDetail: "", acceptedTypes: ["answer"], defaultScore: 15, questionIds: ["q2", "q3"] },
  ];
  const bp = analyzePaperBlueprint([q1, q2, q3], sections, { currentPaperId: "current-paper", now });
  assert.equal(bp.questionCount, 3);
  assert.equal(bp.totalScore, 35);
  assert.ok(bp.estimatedMinutes > 20);
  // 仅 q2 算近期撞题，q3 是当前卷自身不应报警
  assert.equal(bp.recentUsedCount, 1);
  assert.ok(bp.alerts.some((a) => a.text.includes("防撞题提醒")));
  assert.equal(bp.rows[1].recentlyUsedLabel?.includes("12月月考"), true);
  assert.equal(bp.rows[2].recentlyUsedLabel, null);
});

test("splitAnalysisSteps splits multi-step analysis without breaking inline math", () => {
  const steps = splitAnalysisSteps("第一步：设 $f(x)=x^2-2x$，求导得 $f'(x)=2x-2$。\n第二步：令 $f'(x)=0$，解得 $x=1$。\n综上，最小值为 $-1$。");
  assert.equal(steps.length, 3);
  assert.match(steps[0], /f'\(x\)=2x-2/);
  assert.match(steps[2], /综上/);
});

test("buildPaperPptx produces a valid OOXML pptx with speaker notes and both themes", () => {
  const q = makeQuestion({ teacherNote: "第(2)问先画草图再列方程" });
  const result = buildPaperPptx({
    title: "高三圆锥曲线专题讲评",
    subtitle: "高三(2)班",
    theme: "chalkboard",
    includeAnalysisSlides: true,
    questions: [q],
    images: new Map(),
  });
  assert.equal(result.slideCount, 3); // 封面 + 题面 + 解析
  const entries = unzipSync(result.bytes);
  assert.ok(entries["ppt/presentation.xml"]);
  assert.ok(entries["ppt/slides/slide1.xml"]);
  assert.ok(entries["ppt/slides/slide2.xml"]);
  assert.ok(entries["ppt/slides/slide3.xml"]);
  assert.ok(entries["ppt/notesSlides/notesSlide2.xml"]);
  const notesXml = strFromU8(entries["ppt/notesSlides/notesSlide2.xml"]);
  assert.match(notesXml, /第\(2\)问先画草图再列方程/);
  assert.equal(readableMathFallback("$\\frac{1}{2} + \\sqrt{3} \\le \\pi$"), "(1)/(2) + √(3) ≤ π");
});

test("buildPaperDocx handout mode pairs variations, renders knowledge box, teacher notes, and blueprint", async () => {
  const mother = makeQuestion({ id: "m1", number: "1", stem: "母题：求函数 $f(x)=x^2$ 的最小值。", teacherNote: "强调配方法" });
  const child = makeQuestion({ id: "v1", number: "2", parentQuestionId: "m1", stem: "变式：求函数 $g(x)=x^2+2x$ 的最小值。" });
  const settings = {
    templateId: "preset-handout",
    subject: "数学",
    stage: "high",
    showAnswers: true,
    layoutMode: "handout",
    handout: {
      ...defaultHandoutConfig,
      knowledgeSummary: "核心结论：二次函数配方求最值",
      groupVariations: true,
      includeTeacherNotes: true,
      includeBlueprint: true,
    },
    answerSpaces: {},
    assetLayouts: {},
    sections: [{ id: "s1", title: "一、典例精讲", scoreDetail: "", acceptedTypes: ["single"], defaultScore: 5, questionIds: ["m1", "v1"] }],
    notice: "",
    infoFields: ["姓名"],
    compact: false,
    style: defaultPaperStyle,
  };
  const result = await buildPaperDocx({
    title: "二次函数专题学案",
    subtitle: "高三一轮",
    questions: [mother, child],
    settings,
    includeAnswers: true,
    images: new Map(),
  });
  const docXml = strFromU8(unzipSync(result.bytes)["word/document.xml"]);
  assert.match(docXml, /核心知识与方法提炼/);
  assert.match(docXml, /【例 1】/);
  assert.match(docXml, /【变式 1-1】/);
  assert.match(docXml, /教学批注 \/ 易错点/);
  assert.match(docXml, /强调配方法/);
  assert.match(docXml, /试卷双向细目表/);
});

test("recordQuestionPresentations integrates with questionUsageDetails and recentUseClause", () => {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE documents (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL);
    CREATE TABLE questions (id TEXT PRIMARY KEY, document_id TEXT NOT NULL);
    CREATE TABLE papers (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE paper_items (paper_id TEXT NOT NULL, question_id TEXT NOT NULL);
    CREATE TABLE assignments (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, paper_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE assignment_items (assignment_id TEXT NOT NULL, question_id TEXT NOT NULL);
    CREATE TABLE assignment_classes (assignment_id TEXT NOT NULL, class_id TEXT NOT NULL);
    CREATE TABLE teaching_classes (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL);
    CREATE TABLE question_presentations (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, question_id TEXT NOT NULL,
      title TEXT NOT NULL, class_name TEXT, presented_at TEXT NOT NULL
    );
    INSERT INTO documents VALUES ('d1', 'u1');
    INSERT INTO questions VALUES ('q1', 'd1'), ('q2', 'd1');
  `);
  const inserted = recordQuestionPresentations(db, "u1", ["q1"], { title: "高三(2)班讲评", presentedAt: "2026-12-18T10:00:00.000Z" });
  assert.equal(inserted, 1);
  // 20 分钟内重复投屏自动去重
  const dedup = recordQuestionPresentations(db, "u1", ["q1"], { title: "高三(2)班讲评", presentedAt: "2026-12-18T10:05:00.000Z" });
  assert.equal(dedup, 0);

  const details = questionUsageDetails(db, "u1", ["q1", "q2"]);
  assert.equal(details.get("q1")?.count, 1);
  assert.equal(details.get("q1")?.lastUsed?.kind, "presentation");
  assert.equal(details.get("q2"), undefined);

  const clause = recentUseClause(30, "u1", Date.parse("2026-12-18T12:00:00.000Z"), db);
  const fresh = db.prepare(`SELECT q.id FROM questions q WHERE ${clause.sql}`).all(...clause.params);
  assert.deepEqual(fresh.map((r) => r.id), ["q2"]);
  db.close();
});
