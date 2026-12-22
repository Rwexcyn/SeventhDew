import test from "node:test";
import assert from "node:assert/strict";
import { buildKnowledgeStarMap, computeStarBrightness } from "../lib/knowledge-map.ts";

test("computeStarBrightness increases monotonically with question count and assigns tiers", () => {
  const unlit = computeStarBrightness(0, 20);
  const low = computeStarBrightness(1, 20);
  const mid = computeStarBrightness(6, 20);
  const top = computeStarBrightness(20, 20);

  assert.equal(unlit.tier, "unlit");
  assert.ok(unlit.brightness < low.brightness);
  assert.ok(low.brightness < mid.brightness);
  assert.ok(mid.brightness < top.brightness);
  assert.ok(low.radius < top.radius);
  assert.equal(top.tier, "supernova");
});

test("buildKnowledgeStarMap maps high school math constellations, custom tags, and co-occurrences", () => {
  const map = buildKnowledgeStarMap({
    subject: "数学",
    stage: "high",
    tags: [
      { name: "导数", totalCount: 25, wrongCount: 6, variationCount: 4, hardCount: 12, recentCount: 5, sampleQuestions: [] },
      { name: "椭圆", totalCount: 10, wrongCount: 2, variationCount: 1, hardCount: 4, recentCount: 2, sampleQuestions: [] },
      { name: "阿氏圆专项", totalCount: 4, wrongCount: 1, variationCount: 0, hardCount: 3, recentCount: 4, sampleQuestions: [] },
      { name: "校本压轴选填", totalCount: 3, wrongCount: 0, variationCount: 0, hardCount: 2, recentCount: 1, sampleQuestions: [] },
      // Meta curriculum tags should be skipped cleanly
      { name: "课程标准·高中", totalCount: 50, wrongCount: 0, variationCount: 0, hardCount: 0, recentCount: 0, sampleQuestions: [] },
      { name: "地区·全国", totalCount: 50, wrongCount: 0, variationCount: 0, hardCount: 0, recentCount: 0, sampleQuestions: [] },
    ],
    coOccurrences: [
      { a: "导数", b: "椭圆", count: 3 },
      { a: "导数", b: "导数", count: 9 }, // self-loop must be ignored
    ],
  });

  assert.equal(map.summary.brightestStar, "导数");
  assert.equal(map.summary.mostWrongStar, "导数");
  assert.equal(map.summary.litStars, 4);
  assert.equal(map.summary.totalTaggedQuestions, 42);
  assert.equal(map.summary.totalWrongTagged, 9);

  // Meta tags must not appear as stars
  assert.equal(map.stars.some((s) => s.name === "课程标准·高中"), false);
  assert.equal(map.stars.some((s) => s.name === "地区·全国"), false);

  // Custom tag with 阿氏圆 keyword clusters into trig_vector constellation
  const apolStar = map.stars.find((s) => s.name === "阿氏圆专项");
  assert.ok(apolStar);
  assert.equal(apolStar.constellationId, "trig_vector");

  // Unknown custom tag lands in custom constellation
  const customStar = map.stars.find((s) => s.name === "校本压轴选填");
  assert.ok(customStar);
  assert.equal(customStar.constellationId, "custom");

  // Co-occurrence edge added, self-loop ignored
  assert.ok(map.edges.some((e) => e.kind === "cooccurrence" && ((e.from === "导数" && e.to === "椭圆") || (e.from === "椭圆" && e.to === "导数"))));
  assert.equal(map.edges.some((e) => e.from === e.to), false);
});

test("buildKnowledgeStarMap handles empty bank and non-high-school scopes gracefully", () => {
  const emptyHigh = buildKnowledgeStarMap({ subject: "数学", stage: "high", tags: [], coOccurrences: [] });
  assert.ok(emptyHigh.stars.length >= 20);
  assert.equal(emptyHigh.summary.litStars, 0);
  assert.equal(emptyHigh.summary.brightestStar, null);

  const middle = buildKnowledgeStarMap({
    subject: "数学",
    stage: "middle",
    tags: [
      { name: "二次函数", totalCount: 8, wrongCount: 1, variationCount: 0, hardCount: 2, recentCount: 1, sampleQuestions: [] },
      { name: "圆", totalCount: 5, wrongCount: 0, variationCount: 0, hardCount: 1, recentCount: 0, sampleQuestions: [] },
    ],
    coOccurrences: [{ a: "二次函数", b: "圆", count: 2 }],
  });
  assert.equal(middle.stars.length, 2);
  assert.equal(middle.summary.brightestStar, "二次函数");
  assert.equal(middle.edges.length, 1);
});
