import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMasterBlueprintSlots,
  computePaperDifficultyCurve,
  normalizeDifficultyRatio,
  planMasterPaperFromBank,
} from "../lib/paper-master.ts";
import { presetPaperTemplates } from "../lib/paper-templates.ts";

const source = { documentId: "doc-1", documentName: "测试题库", subject: "数学", grade: "高三" };
function makeQ(id, type, difficulty, tags, usedDaysAgo = null) {
  return {
    id,
    number: id,
    type,
    difficulty,
    stem: `题干 ${id}`,
    options: type === "single" || type === "multiple" ? [{ key: "A", content: "1" }, { key: "B", content: "2" }] : [],
    answer: "A",
    analysis: "详解步骤",
    page: 1,
    bbox: { x: 0, y: 0, width: 1, height: 1 },
    regions: [],
    assets: [],
    tags,
    confidence: 1,
    status: "approved",
    source,
    lastUsed: usedDaysAgo !== null
      ? { paperId: "old-p", paperTitle: "旧卷", usedAt: new Date(Date.now() - usedDaysAgo * 86_400_000).toISOString(), kind: "paper" }
      : null,
  };
}

test("8+3+3+5 新高考标准卷结构严格等于 19 题、150 分（40+18+15+77），且已注册为预制模板", () => {
  const slots = buildMasterBlueprintSlots({
    structureId: "gaokao_8335",
    difficultyRatio: { basic: 30, middle: 50, advanced: 20 },
  });
  assert.equal(slots.length, 19);
  assert.equal(slots.filter((s) => s.type === "single").length, 8);
  assert.equal(slots.filter((s) => s.type === "multiple").length, 3);
  assert.equal(slots.filter((s) => s.type === "fill").length, 3);
  assert.equal(slots.filter((s) => s.type === "answer").length, 5);
  assert.equal(slots.reduce((sum, s) => sum + s.score, 0), 150);

  // Each section ramps difficulty upward: Q1 easy, Q8 >= medium/hard, Q19 challenge
  assert.equal(slots[0].targetDifficulty, "easy");
  assert.equal(slots[18].targetDifficulty, "challenge");

  const tpl = presetPaperTemplates.find((t) => t.id === "preset-gaokao-8335");
  assert.ok(tpl);
  assert.equal(tpl.config.sections.length, 4);
});

test("难度比例归一化：非法输入、零和与非整百比例均收敛至 100%", () => {
  assert.deepEqual(normalizeDifficultyRatio({ basic: 0, middle: 0, advanced: 0 }), { basic: 30, middle: 50, advanced: 20 });
  const r = normalizeDifficultyRatio({ basic: 3, middle: 5, advanced: 2 });
  assert.equal(r.basic + r.middle + r.advanced, 100);
  assert.equal(r.basic, 30);
  assert.equal(r.middle, 50);
  assert.equal(r.advanced, 20);
});

test("题库优选与缺口识别：自动优选匹配考点好题，题库缺失的考点精准标记为 AI 补题缺口", () => {
  const pool = [
    ...Array.from({ length: 10 }, (_, i) => makeQ(`s-${i}`, "single", i < 4 ? "easy" : "medium", ["函数与导数"])),
    ...Array.from({ length: 4 }, (_, i) => makeQ(`m-${i}`, "multiple", "medium", ["函数与导数"])),
    // Purposely omit any "圆锥曲线" questions and omit "fill" questions!
    ...Array.from({ length: 5 }, (_, i) => makeQ(`a-${i}`, "answer", i === 4 ? "challenge" : "hard", ["函数与导数"])),
  ];

  const plan = planMasterPaperFromBank(pool, {
    structureId: "gaokao_8335",
    targetTags: ["函数与导数", "圆锥曲线"],
    difficultyRatio: { basic: 30, middle: 50, advanced: 20 },
  });

  // 3 fill slots are missing + at least 1 reserved slot for uncovered explicit tag "圆锥曲线"
  assert.ok(plan.gapCount >= 4);
  assert.ok(plan.gaps.some((g) => g.type === "fill"));
  assert.ok(plan.gaps.some((g) => g.targetTag === "圆锥曲线"));
  assert.ok(plan.uncoveredTargetTags.includes("圆锥曲线"));

  // Curve computation works across all 19 slots
  const curve = computePaperDifficultyCurve({ slots: plan.slots });
  assert.equal(curve.points.length, 19);
  assert.equal(curve.sectionBoundaries.length, 3);
  assert.ok(curve.averageDifficulty >= 1 && curve.averageDifficulty <= 4);
  assert.ok(curve.peakNumbers.includes(19));
});
