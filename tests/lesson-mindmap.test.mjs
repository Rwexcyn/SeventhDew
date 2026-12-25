import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILTIN_LESSON_MINDMAPS,
  MIDDLE_BUILTIN_LESSONS,
  appendChildNode,
  collectAllNodes,
  collectLessonPresenterQuestions,
  computeRevealSequence,
  findNodeById,
  getBuiltinLessonsForStage,
  groupLessonsByBook,
  layoutMindmapTree,
  parseLessonMindmapJson,
  removeNodeFromTree,
  updateNodeInTree,
} from "../lib/lesson-mindmap.ts";

const VALID_MATH_LAB_MODULES = new Set([
  "function",
  "conic",
  "solid3d",
  "trig_vector",
  "hidden_circle",
  "prob_stats",
]);

const CONTROL_CHAR_RE = /[\x08\x0c\x0d\x09]/;

test("built-in lesson mindmaps have 22 complete lessons with unique IDs, valid modules, and clean LaTeX", () => {
  assert.equal(BUILTIN_LESSON_MINDMAPS.length, 22);
  const lessonIdSet = new Set(BUILTIN_LESSON_MINDMAPS.map((l) => l.id));
  assert.equal(lessonIdSet.size, 22, "Duplicate lesson IDs detected");

  for (const lesson of BUILTIN_LESSON_MINDMAPS) {
    assert.ok(lesson.id && lesson.title && lesson.chapter);
    if (lesson.mathLabModule) {
      assert.ok(
        VALID_MATH_LAB_MODULES.has(lesson.mathLabModule),
        `Invalid mathLabModule "${lesson.mathLabModule}" in ${lesson.id}`,
      );
    }
    const allNodes = collectAllNodes(lesson.root);
    const idSet = new Set(allNodes.map((n) => n.id));
    assert.equal(idSet.size, allNodes.length, `Duplicate node IDs in ${lesson.id}`);
    assert.ok(lesson.root.children && lesson.root.children.length >= 3, `Expected >= 3 sections in ${lesson.id}`);
    const presenterItems = collectLessonPresenterQuestions(lesson);
    assert.ok(presenterItems.length >= 2, `Expected at least 2 examples in ${lesson.id}`);
    for (const node of allNodes) {
      for (const field of [node.label, node.summary, node.formula, node.teachingCue]) {
        if (field) {
          assert.equal(
            CONTROL_CHAR_RE.test(field),
            false,
            `Accidental control char in ${lesson.id}/${node.id}: ${JSON.stringify(field)}`,
          );
        }
      }
      for (const ex of node.examples) {
        assert.ok(ex.stem.trim().length > 0);
        assert.ok(ex.answer.trim().length > 0);
        assert.ok(ex.usageTip.trim().length > 0);
        for (const field of [ex.title, ex.stem, ex.answer, ex.usageTip, ex.analysis]) {
          if (field) {
            assert.equal(
              CONTROL_CHAR_RE.test(field),
              false,
              `Accidental control char in ${lesson.id}/${ex.id}: ${JSON.stringify(field)}`,
            );
          }
        }
      }
    }
  }
});

test("layoutMindmapTree creates non-overlapping nodes and respects collapsed/revealed sets", () => {
  const lesson = BUILTIN_LESSON_MINDMAPS[0];
  const full = layoutMindmapTree(lesson.root);
  assert.ok(full.nodes.length >= 5);
  assert.equal(full.edges.length, full.nodes.length - 1);

  for (let i = 0; i < full.nodes.length; i++) {
    for (let j = i + 1; j < full.nodes.length; j++) {
      const a = full.nodes[i];
      const b = full.nodes[j];
      const overlaps = !(
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y
      );
      assert.equal(overlaps, false, `Nodes ${a.id} and ${b.id} overlap`);
    }
  }

  const firstChildId = lesson.root.children[0].id;
  const collapsed = layoutMindmapTree(lesson.root, { collapsedIds: new Set([firstChildId]) });
  assert.ok(collapsed.nodes.length < full.nodes.length);

  const revealed = layoutMindmapTree(lesson.root, { revealedIds: new Set([lesson.root.id, firstChildId]) });
  assert.equal(revealed.nodes.length, 2);
  assert.equal(revealed.edges.length, 1);
});

test("computeRevealSequence starts at root and covers every node once", () => {
  const lesson = BUILTIN_LESSON_MINDMAPS[0];
  const seq = computeRevealSequence(lesson.root);
  const all = collectAllNodes(lesson.root);
  assert.equal(seq[0], lesson.root.id);
  assert.equal(seq.length, all.length);
  assert.equal(new Set(seq).size, all.length);
});

test("tree mutation helpers update, append, and remove immutably", () => {
  const root = BUILTIN_LESSON_MINDMAPS[1].root;
  const targetId = root.children[0].id;

  const updated = updateNodeInTree(root, targetId, (node) => ({ ...node, label: "已更新标题" }));
  assert.equal(findNodeById(updated, targetId)?.label, "已更新标题");
  assert.notEqual(findNodeById(root, targetId)?.label, "已更新标题");

  const appended = appendChildNode(updated, targetId, {
    id: "custom-child-1",
    label: "新增子节点",
    kind: "method",
    summary: "测试",
    examples: [],
  });
  assert.ok(findNodeById(appended, "custom-child-1"));

  const removed = removeNodeFromTree(appended, "custom-child-1");
  assert.equal(findNodeById(removed, "custom-child-1"), null);
});

test("parseLessonMindmapJson parses fenced JSON safely and rejects malformed input", () => {
  const raw = [
    "```json",
    JSON.stringify({
      title: "双曲线及其标准方程",
      chapter: "选择性必修一 · 第 3 章",
      grade: "高二",
      root: {
        label: "双曲线及其标准方程",
        summary: "到两定点距离之差的绝对值为常数",
        children: [
          {
            kind: "concept",
            label: "第一定义",
            summary: "$||PF_1|-|PF_2||=2a$",
            formula: "$\\frac{x^2}{a^2}-\\frac{y^2}{b^2}=1$",
            examples: [
              {
                title: "求焦点距离",
                stem: "已知一点到左焦点距离为 8，求到右焦点距离。",
                answer: "14",
                usageTip: "回归第一定义并注意两支范围。",
              },
            ],
          },
          {
            kind: "pitfall",
            label: "易错点",
            summary: "注意 $c$ 是最大量",
          },
        ],
      },
    }),
    "```",
  ].join("\n");

  const parsed = parseLessonMindmapJson(raw, "双曲线", "高二");
  assert.equal(parsed.title, "双曲线及其标准方程");
  assert.equal(parsed.source, "ai");
  assert.equal(parsed.root.children?.length, 2);
  assert.equal(parsed.root.children?.[0].examples.length, 1);

  assert.throws(() => parseLessonMindmapJson("not json at all", "测试", "高一"));
  assert.throws(() => parseLessonMindmapJson("{\"title\":\"empty\"}", "测试", "高一"));
});

test("groupLessonsByBook groups all 5 volumes covering 18 chapters and puts AI lessons first", () => {
  const aiLesson = {
    ...BUILTIN_LESSON_MINDMAPS[0],
    id: "ai-sample-1",
    title: "AI 定制函数",
    chapter: "新课定制",
    source: "ai",
  };
  const groups = groupLessonsByBook([...BUILTIN_LESSON_MINDMAPS, aiLesson]);
  assert.equal(groups[0].book, "AI 定制新课");
  assert.equal(groups[0].lessons.length, 1);

  const counts = new Map(groups.map((g) => [g.book, g.lessons.length]));
  assert.equal(counts.get("必修第一册"), 6);
  assert.equal(counts.get("必修第二册"), 6);
  assert.equal(counts.get("选择性必修一"), 4);
  assert.equal(counts.get("选择性必修二"), 2);
  assert.equal(counts.get("选择性必修三"), 4);

  const expectedChapters = [
    "必修第一册 · 第 1 章",
    "必修第一册 · 第 2 章",
    "必修第一册 · 第 3 章",
    "必修第一册 · 第 4 章",
    "必修第一册 · 第 5 章",
    "必修第二册 · 第 6 章",
    "必修第二册 · 第 7 章",
    "必修第二册 · 第 8 章",
    "必修第二册 · 第 9 章",
    "必修第二册 · 第 10 章",
    "选择性必修一 · 第 1 章",
    "选择性必修一 · 第 2 章",
    "选择性必修一 · 第 3 章",
    "选择性必修二 · 第 4 章",
    "选择性必修二 · 第 5 章",
    "选择性必修三 · 第 6 章",
    "选择性必修三 · 第 7 章",
    "选择性必修三 · 第 8 章",
  ];
  const actualChapters = new Set(BUILTIN_LESSON_MINDMAPS.map((l) => l.chapter));
  for (const ch of expectedChapters) {
    assert.ok(actualChapters.has(ch), `Missing chapter: ${ch}`);
  }

  const totalCount = groups.reduce((sum, g) => sum + g.lessons.length, 0);
  assert.equal(totalCount, BUILTIN_LESSON_MINDMAPS.length + 1);
});

test("middle-school built-in lessons have 18 progressive lessons across 6 modules with clean LaTeX", () => {
  const middle = getBuiltinLessonsForStage("middle");
  assert.equal(middle.length, 18);
  assert.equal(middle, MIDDLE_BUILTIN_LESSONS);

  const highIds = new Set(getBuiltinLessonsForStage("high").map((l) => l.id));
  const midIds = new Set(middle.map((l) => l.id));
  assert.equal(highIds.size, 22);
  assert.equal(midIds.size, 18);
  for (const id of midIds) {
    assert.equal(highIds.has(id), false, `Middle lesson ID collides with high school: ${id}`);
  }

  for (const lesson of middle) {
    assert.equal(lesson.stage, "middle", `Expected stage=middle on ${lesson.id}`);
    assert.ok(lesson.id && lesson.title && lesson.chapter);
    if (lesson.mathLabModule) {
      assert.ok(
        VALID_MATH_LAB_MODULES.has(lesson.mathLabModule),
        `Invalid mathLabModule "${lesson.mathLabModule}" in ${lesson.id}`,
      );
    }
    const allNodes = collectAllNodes(lesson.root);
    const idSet = new Set(allNodes.map((n) => n.id));
    assert.equal(idSet.size, allNodes.length, `Duplicate node IDs in ${lesson.id}`);
    assert.ok(lesson.root.children && lesson.root.children.length >= 3, `Expected >= 3 sections in ${lesson.id}`);
    const presenterItems = collectLessonPresenterQuestions(lesson);
    assert.ok(presenterItems.length >= 2, `Expected at least 2 examples in ${lesson.id}`);
    for (const node of allNodes) {
      for (const field of [node.label, node.summary, node.formula, node.teachingCue]) {
        if (field) {
          assert.equal(
            CONTROL_CHAR_RE.test(field),
            false,
            `Accidental control char in ${lesson.id}/${node.id}: ${JSON.stringify(field)}`,
          );
        }
      }
      for (const ex of node.examples) {
        assert.ok(ex.stem.trim().length > 0);
        assert.ok(ex.answer.trim().length > 0);
        assert.ok(ex.usageTip.trim().length > 0);
        for (const field of [ex.title, ex.stem, ex.answer, ex.usageTip, ex.analysis]) {
          if (field) {
            assert.equal(
              CONTROL_CHAR_RE.test(field),
              false,
              `Accidental control char in ${lesson.id}/${ex.id}: ${JSON.stringify(field)}`,
            );
          }
        }
      }
    }
  }

  const first = middle[0];
  const full = layoutMindmapTree(first.root);
  for (let i = 0; i < full.nodes.length; i++) {
    for (let j = i + 1; j < full.nodes.length; j++) {
      const a = full.nodes[i];
      const b = full.nodes[j];
      const overlaps = !(
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y
      );
      assert.equal(overlaps, false, `Middle nodes ${a.id} and ${b.id} overlap`);
    }
  }
  const collapsed = layoutMindmapTree(first.root, { collapsedIds: new Set([first.root.children[0].id]) });
  assert.ok(collapsed.nodes.length < full.nodes.length);

  const groups = groupLessonsByBook(middle);
  assert.deepEqual(
    groups.map((g) => [g.book, g.lessons.length]),
    [
      ["第一篇 数与代数", 3],
      ["第二篇 方程与不等式", 3],
      ["第三篇 函数家族", 3],
      ["第四篇 直线形几何", 3],
      ["第五篇 变换与相似", 3],
      ["第六篇 圆与概率统计", 3],
    ],
  );
});

test("stage routing returns empty array for primary/university and parseLessonMindmapJson infers stage", () => {
  assert.deepEqual(getBuiltinLessonsForStage("primary"), []);
  assert.deepEqual(getBuiltinLessonsForStage("university"), []);

  const raw = JSON.stringify({
    title: "垂径定理",
    chapter: "第六篇 圆与概率统计",
    grade: "九年级",
    root: {
      label: "垂径定理",
      summary: "垂直于弦的直径平分弦与弧",
      children: [
        { kind: "concept", label: "核心定理", summary: "知二推三" },
        { kind: "pitfall", label: "易错点", summary: "弦不能是直径" },
      ],
    },
  });
  const inferred = parseLessonMindmapJson(raw, "垂径定理", "九年级");
  assert.equal(inferred.stage, "middle");

  const explicit = parseLessonMindmapJson(raw, "垂径定理", "九年级", "middle");
  assert.equal(explicit.stage, "middle");
});
