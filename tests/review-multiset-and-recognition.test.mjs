import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  pairAnswersToPapers,
  summarizeSiblingPaperNames,
} from "../lib/paper-pairing.ts";
import { pruneResolvedExtractionIssues } from "../lib/question-extraction.ts";

test("summarizeSiblingPaperNames：多卷套自动提炼差异短标签并对同名重复文件消歧", () => {
  // 13-第十三届：同为初赛的 3 份卷 → 去掉共享的「初赛」，直接展示「数学类A卷 / 数学类B卷 / 非数学类」
  const labels13 = summarizeSiblingPaperNames([
    { id: "a", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷（2021年）  .pdf", questionCount: 6, status: "reviewing" },
    { id: "b", name: "第13届全国大学生数学竞赛数学类B卷初赛试卷（2021年）  .pdf", questionCount: 6, status: "reviewing" },
    { id: "n", name: "第13届全国大学生数学竞赛非数学类初赛试卷（2021年）.pdf", questionCount: 10, status: "reviewing" },
  ]);
  assert.equal(labels13.get("a"), "数学类A卷");
  assert.equal(labels13.get("b"), "数学类B卷");
  assert.equal(labels13.get("n"), "非数学类");

  // 12-第十二届：同时含初赛与决赛 6 份卷 → 保留「初赛 / 决赛」区分
  const labels12 = summarizeSiblingPaperNames([
    { id: "pa", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《数学类A卷》试题.pdf" },
    { id: "pb", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《数学类B卷》试题.pdf" },
    { id: "pn", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《非数学类》试题.pdf" },
    { id: "fl", name: "2021年05月-数学类低年级组-第十二届全国决赛试卷.pdf" },
    { id: "fh", name: "2021年05月-数学类高年级组-第十二届全国决赛试卷.pdf" },
    { id: "fn", name: "2021年05月-非数学类-第十二届全国决赛试卷.pdf" },
  ]);
  assert.equal(labels12.get("pa"), "初赛 · 数学类A卷");
  assert.equal(labels12.get("pb"), "初赛 · 数学类B卷");
  assert.equal(labels12.get("pn"), "初赛 · 非数学类");
  assert.equal(labels12.get("fl"), "决赛 · 数学类低年级");
  assert.equal(labels12.get("fh"), "决赛 · 数学类高年级");
  assert.equal(labels12.get("fn"), "决赛 · 非数学类");

  // 重复导入同名文件消歧
  const dupLabels = summarizeSiblingPaperNames([
    { id: "a1", name: "第13届数学类A卷初赛试卷.pdf", questionCount: 6, status: "reviewing" },
    { id: "a2", name: "第13届数学类A卷初赛试卷.pdf", questionCount: 0, status: "extracting" },
    { id: "b1", name: "第13届数学类B卷初赛试卷.pdf", questionCount: 6, status: "reviewing" },
  ]);
  assert.equal(dupLabels.get("a1"), "数学类A卷 (6题)");
  assert.equal(dupLabels.get("a2"), "数学类A卷 (待识别)");
  assert.equal(dupLabels.get("b1"), "数学类B卷");

  // 多年份同类卷合集：仅当不带年份产生碰撞时才自动补年份区分
  const multiYearLabels = summarizeSiblingPaperNames([
    { id: "y20", name: "2020年全国大学生数学竞赛初赛数学类A卷.pdf" },
    { id: "y21", name: "2021年全国大学生数学竞赛初赛数学类A卷.pdf" },
  ]);
  assert.equal(multiYearLabels.get("y20"), "2020年 · 数学类A卷");
  assert.equal(multiYearLabels.get("y21"), "2021年 · 数学类A卷");

  // 常规高中/期中期末卷（无竞赛维度）：剥离公共前后缀
  const schoolLabels = summarizeSiblingPaperNames([
    { id: "s1", name: "2026年温州高一数学上学期期中试卷.pdf" },
    { id: "s2", name: "2026年温州高一数学下学期期末试卷.pdf" },
  ]);
  assert.equal(schoolLabels.get("s1"), "上学期期中");
  assert.equal(schoolLabels.get("s2"), "下学期期末");
});

test("pruneResolvedExtractionIssues 与 pairAnswersToPapers 同名题数优先", () => {
  const issues = [
    { code: "transcription_absent", field: "answer", page: 1, kind: "absent", message: "原卷无答案" },
    { code: "transcription_absent", field: "analysis", page: 1, kind: "absent", message: "原卷无解析" },
    { code: "transcription_uncertain", field: "stem", page: 1, kind: "uncertain", message: "题干疑缺字" },
    { code: "unbalanced_formula", field: "stem", page: 1, message: "花括号不成对" },
  ];
  const afterBoth = pruneResolvedExtractionIssues(issues, { answer: "A", analysis: "详细解析" });
  assert.deepEqual(afterBoth.map((i) => i.code), ["transcription_uncertain", "unbalanced_formula"]);

  const afterOnlyAnswer = pruneResolvedExtractionIssues(issues, { answer: "A", analysis: "" });
  assert.deepEqual(afterOnlyAnswer.map((i) => `${i.code}:${i.field}`), [
    "transcription_absent:analysis",
    "transcription_uncertain:stem",
    "unbalanced_formula:stem",
  ]);

  // 同名重复原卷：解析优先配给已有题目的那份
  const paired = pairAnswersToPapers(
    [
      { id: "old-empty", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷（2021年）.pdf", questionCount: 0 },
      { id: "new-ready", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷（2021年）.pdf", questionCount: 6 },
    ],
    [{ id: "ans-a", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷参考答案（2021年）.pdf" }],
  );
  assert.deepEqual(paired.pairs.get("new-ready")?.map((d) => d.id), ["ans-a"]);
  assert.deepEqual(paired.pairs.get("old-empty"), []);
});

test("隔离数据库集成测试：审核页多卷 setContext、陈旧缺答案警告清除与有答案题一键入库", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "jianti-multiset-test-"));
  try {
    const result = spawnSync(
      process.execPath,
      ["--import", "./server/register.mjs", "--import", "tsx", "tests/fixtures/review-multiset.mjs"],
      { env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: "utf8", timeout: 30000 },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
