import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILTIN_LESSON_MINDMAPS,
  appendChildNode,
  collectAllNodes,
  collectLessonPresenterQuestions,
  computeRevealSequence,
  findNodeById,
  groupLessonsByBook,
  layoutMindmapTree,
  parseLessonMindmapJson,
  removeNodeFromTree,
  updateNodeInTree,
} from "../lib/lesson-mindmap.ts";

test("built-in lesson mindmaps have 10 complete lessons with unique IDs and usage examples", () => {
  assert.equal(BUILTIN_LESSON_MINDMAPS.length, 10);
  for (const lesson of BUILTIN_LESSON_MINDMAPS) {
    assert.ok(lesson.id && lesson.title && lesson.chapter);
    const allNodes = collectAllNodes(lesson.root);
    const idSet = new Set(allNodes.map((n) => n.id));
    assert.equal(idSet.size, allNodes.length, `Duplicate node IDs in ${lesson.id}`);
    assert.ok(lesson.root.children && lesson.root.children.length >= 2);
    const presenterItems = collectLessonPresenterQuestions(lesson);
    assert.ok(presenterItems.length >= 2, `Expected at least 2 examples in ${lesson.id}`);
    for (const node of allNodes) {
      for (const ex of node.examples) {
        assert.ok(ex.stem.trim().length > 0);
        assert.ok(ex.usageTip.trim().length > 0);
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

test("groupLessonsByBook groups built-ins by textbook volume and puts AI lessons first", () => {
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
  assert.ok(groups.some((g) => g.book === "必修第一册" && g.lessons.length === 4));
  const totalCount = groups.reduce((sum, g) => sum + g.lessons.length, 0);
  assert.equal(totalCount, BUILTIN_LESSON_MINDMAPS.length + 1);
});
