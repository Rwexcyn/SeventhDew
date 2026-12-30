import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  classifyDocumentName,
  countSuspectedRoleMismatches,
  examPairScore,
  extractExamFacets,
  findBestPaperForAnswer,
  hasExamFacetConflict,
  hasPairedPurePaper,
  pairAnswersToPapers,
  paperTitleKey,
  roleFromName,
} from "../lib/paper-pairing.ts";
import { stripLeadingQuestionNumber } from "../lib/question-text.js";
import { isAnswerOnlyExtraction } from "../lib/extraction-completeness.ts";

test("文件名三分类：精准区分纯参考解答 / 合订版 / 纯原卷，不误伤解析几何、解答题和无答案卷", () => {
  // 纯参考解答 / 参考答案
  for (const name of [
    "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf",
    "2015年02-参考解答-第七届全国初赛-数学类试卷.pdf",
    "2016年03月-数学类三、四年级参考解答-第七届全国决赛试卷.pdf",
    "07-第七届全国初赛-非数学类试题参考解答.pdf",
    "14届初赛补赛2A试题参考答案.pdf",
    "12-初赛-2020年第十二届全国大学生数学竞赛初赛《数学类B卷》参考解答.pdf",
    "2026温州二模评分标准.pdf",
  ]) {
    assert.equal(classifyDocumentName(name), "pure_answer", name);
    assert.equal(roleFromName(name), "answer", name);
  }

  // 合订版（试题及参考解答 / 全解析 / 含解析 / 教师版）
  for (const name of [
    "2021年05月-非数学类-第十二届全国决赛试题及参考解答.pdf",
    "2021年05月-数学类低年级组-第十二届全国决赛试题及参考解答.pdf",
    "全解析.pdf",
    "2026年4月嘉兴二模数学（含解析）.docx",
    "2026年高三一模数学教师版.pdf",
  ]) {
    assert.equal(classifyDocumentName(name), "combined", name);
    assert.equal(roleFromName(name), "answer", name);
  }

  // 纯原卷 & 防误判边界（解析几何 / 解答题 / 无答案 / 学生版）
  for (const name of [
    "2016年03月-数学类一、二年级-第七届全国决赛试卷.pdf",
    "2016年03月-非数学类-第七届全国决赛试卷.pdf",
    "2015年01-试题-第七届全国初赛-数学类试卷.pdf",
    "2015年第七届全国初赛-非数学类试卷.pdf",
    "高二数学解析几何专项测试卷.pdf",
    "高考数学解答题压轴训练.pdf",
    "2026温州二模数学试卷（无答案）.pdf",
    "2026温州二模数学试卷（学生版）.pdf",
  ]) {
    assert.equal(classifyDocumentName(name), "paper", name);
    assert.equal(roleFromName(name), "paper", name);
  }
});

test("多场次套卷 1 对 1 精准配对：第七届 5 场 + 第十二届 6 场零错配", () => {
  const papers7 = [
    { id: "p-12", name: "2016年03月-数学类一、二年级-第七届全国决赛试卷.pdf" },
    { id: "p-34", name: "2016年03月-数学类三、四年级-第七届全国决赛试卷.pdf" },
    { id: "p-nf", name: "2016年03月-非数学类-第七届全国决赛试卷.pdf" },
    { id: "p-mp", name: "2015年01-试题-第七届全国初赛-数学类试卷.pdf" },
    { id: "p-np", name: "2015年第七届全国初赛-非数学类试卷.pdf" },
  ];
  const answers7 = [
    { id: "a-nf", name: "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf" },
    { id: "a-mp", name: "2015年02-参考解答-第七届全国初赛-数学类试卷.pdf" },
    { id: "a-34", name: "2016年03月-数学类三、四年级参考解答-第七届全国决赛试卷.pdf" },
    { id: "a-np", name: "07-第七届全国初赛-非数学类试题参考解答.pdf" },
    { id: "a-12", name: "2016年03月-数学类一、二年级参考解答-第七届全国决赛试卷.pdf" },
  ];
  const paired7 = pairAnswersToPapers(papers7, answers7);
  assert.equal(paired7.unpaired.length, 0);
  assert.deepEqual(paired7.pairs.get("p-12")?.map((d) => d.id), ["a-12"]);
  assert.deepEqual(paired7.pairs.get("p-34")?.map((d) => d.id), ["a-34"]);
  assert.deepEqual(paired7.pairs.get("p-nf")?.map((d) => d.id), ["a-nf"]);
  assert.deepEqual(paired7.pairs.get("p-mp")?.map((d) => d.id), ["a-mp"]);
  assert.deepEqual(paired7.pairs.get("p-np")?.map((d) => d.id), ["a-np"]);

  const papers12 = [
    { id: "p-a", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《数学类A卷》试题.pdf" },
    { id: "p-b", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《数学类B卷》试题.pdf" },
    { id: "p-non", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《非数学类》试题.pdf" },
    { id: "p-low", name: "2021年05月-数学类低年级组-第十二届全国决赛试卷.pdf" },
    { id: "p-high", name: "2021年05月-数学类高年级组-第十二届全国决赛试卷.pdf" },
    { id: "p-fnon", name: "2021年05月-非数学类-第十二届全国决赛试卷.pdf" },
  ];
  const answers12 = [
    { id: "a-b", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《数学类B卷》参考解答.pdf" },
    { id: "a-low", name: "2021年05月-数学类低年级组-第十二届全国决赛试题及参考解答.pdf" },
    { id: "a-high", name: "2021年05月-数学类高年级组-第十二届全国决赛试题及参考解答.pdf" },
    { id: "a-fnon", name: "2021年05月-非数学类-第十二届全国决赛试题及参考解答.pdf" },
    { id: "a-non", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《非数学类》试题 参考解答.pdf" },
    { id: "a-a", name: "12-初赛-2020年第十二届全国大学生数学竞赛初赛《数学类A卷》参考解答.pdf" },
  ];
  const paired12 = pairAnswersToPapers(papers12, answers12);
  assert.equal(paired12.unpaired.length, 0);
  assert.deepEqual(paired12.pairs.get("p-a")?.map((d) => d.id), ["a-a"]);
  assert.deepEqual(paired12.pairs.get("p-b")?.map((d) => d.id), ["a-b"]);
  assert.deepEqual(paired12.pairs.get("p-non")?.map((d) => d.id), ["a-non"]);
  assert.deepEqual(paired12.pairs.get("p-low")?.map((d) => d.id), ["a-low"]);
  assert.deepEqual(paired12.pairs.get("p-high")?.map((d) => d.id), ["a-high"]);
  assert.deepEqual(paired12.pairs.get("p-fnon")?.map((d) => d.id), ["a-fnon"]);

  // 维度冲突得分必须极低
  assert.ok(examPairScore("2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf", "2016年03月-数学类一、二年级-第七届全国决赛试卷.pdf") < 0.3);
  assert.ok(paperTitleKey("2015年01-试题-第七届全国初赛-数学类试卷.pdf") === paperTitleKey("2015年02-参考解答-第七届全国初赛-数学类试卷.pdf"));

  // 普通英文词或纸张尺寸（by / A4 / CMO / Bilibili / CSDN）不得误判为 A/B/C 卷别冲突
  assert.equal(extractExamFacets("2025年高三数学-by张老师-参考答案.pdf").volume, null);
  assert.equal(extractExamFacets("2025年高三数学-A4打印版-试卷.pdf").volume, null);
  assert.equal(extractExamFacets("2025年CMO数学竞赛参考解答.pdf").volume, null);
  assert.equal(extractExamFacets("11A-2019年第十一届全国大学生数学竞赛初赛数学专业(A类)试题.pdf").volume, "A");
  assert.equal(extractExamFacets("14届初赛补赛2B试题参考答案.pdf").volume, "2B");
  assert.ok(
    examPairScore("2025年高三数学-by张老师-参考答案.pdf", "2025年高三数学-A4打印版-试卷.pdf") >= 0.45,
    "by张老师与A4打印版不得被误判为B卷与A卷冲突",
  );
});

test("题干清洗与纯参考解答兜底识别", () => {
  assert.equal(
    stripLeadingQuestionNumber("一、填空题（共5小题，每小题6分，共30分）\n1. 极限值是多少", "1"),
    "极限值是多少",
  );
  assert.equal(stripLeadingQuestionNumber("二、设 $M$ 是半圆锥面", "2"), "设 $M$ 是半圆锥面");
  assert.equal(stripLeadingQuestionNumber("（1）求函数的值", "1"), "（1）求函数的值");
  assert.equal(stripLeadingQuestionNumber("1.5 千克物体", "1"), "1.5 千克物体");

  assert.equal(
    isAnswerOnlyExtraction([
      { stem: "【参考证明】过直线作平面", answer: "", analysis: "证明过程" },
      { stem: "【参考解答】由矩阵迹关系", answer: "", analysis: "解答过程" },
      { stem: "证明：设特征值为偶数", answer: "", analysis: "过程" },
    ]),
    true,
  );
});

test("countSuspectedRoleMismatches：精准识别套内疑似误标文件且无误报", () => {
  // 单文件套永不误报
  assert.equal(countSuspectedRoleMismatches([
    { id: "a", name: "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf", role: "paper" },
  ]), 0);

  // 已正确标注的套返回 0
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2016年03月-非数学类-第七届全国决赛试卷.pdf", role: "paper" },
    { id: "a1", name: "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf", role: "answer" },
  ]), 0);

  // 多场次竞赛套中 3 份参考解答被误标成原卷 → 返回 3
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2016年03月-数学类一、二年级-第七届全国决赛试卷.pdf", role: "paper" },
    { id: "p2", name: "2016年03月-非数学类-第七届全国决赛试卷.pdf", role: "paper" },
    { id: "a1", name: "2016年03月-数学类一、二年级参考解答-第七届全国决赛试卷.pdf", role: "paper" },
    { id: "a2", name: "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf", role: "paper" },
    { id: "a3", name: "07-第七届全国初赛-非数学类试题参考解答.pdf", role: "paper" },
  ]), 3);

  // 合订版有配套纯原卷时应标为解析（含纯后缀名「全解析.pdf」、简写名「2026年温州二模全解析.docx」「高一期末全解析.pdf」），
  // 无配套纯原卷或存在考试维度/年份冲突时保持原卷不误报
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2021年05月-非数学类-第十二届全国决赛试卷.pdf", role: "paper" },
    { id: "c1", name: "2021年05月-非数学类-第十二届全国决赛试题及参考解答.pdf", role: "paper" },
  ]), 1);
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2026年4月温州二模数学试卷.pdf", role: "paper" },
    { id: "c1", name: "全解析.pdf", role: "paper" },
  ]), 1);
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2026年4月温州二模数学试卷.pdf", role: "paper" },
    { id: "c1", name: "2026年温州二模全解析.docx", role: "paper" },
  ]), 1);
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2026年6月丽水市高一期末数学试卷.pdf", role: "paper" },
    { id: "c1", name: "高一期末全解析.pdf", role: "paper" },
  ]), 1);
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2026年温州二模试卷.pdf", role: "paper" },
    { id: "c1", name: "2026年嘉兴二模全解析.pdf", role: "paper" },
  ]), 0);
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "2021年初赛试卷.pdf", role: "paper" },
    { id: "c1", name: "2021年决赛试题及参考解答.pdf", role: "paper" },
  ]), 0);
  assert.equal(countSuspectedRoleMismatches([
    { id: "c1", name: "2021年05月-非数学类-第十二届全国决赛试题及参考解答.pdf", role: "paper" },
    { id: "c2", name: "2021年05月-数学类低年级组-第十二届全国决赛试题及参考解答.pdf", role: "paper" },
  ]), 0);

  // hasExamFacetConflict / hasPairedPurePaper / findBestPaperForAnswer 边界验证
  assert.equal(hasExamFacetConflict("2021年决赛试题及参考解答.pdf", "2021年初赛试卷.pdf"), true);
  assert.equal(hasExamFacetConflict("2025年温州二模全解析.pdf", "2026年温州二模试卷.pdf"), true);
  assert.equal(hasExamFacetConflict("14届初赛补赛2A试题参考答案.pdf", "第14届全国初赛第二次补赛竞赛题.pdf"), false);
  assert.equal(hasPairedPurePaper("教师版.pdf", [{ id: "p1", name: "2026年4月温州二模数学试卷.pdf" }]), true);
  assert.equal(hasPairedPurePaper("2025年温州二模全解析.pdf", [{ id: "p1", name: "2026年温州二模试卷.pdf" }]), false);
  assert.equal(
    findBestPaperForAnswer("14届初赛补赛2A试题参考答案.pdf", [{ id: "p14", name: "第14届全国初赛第二次补赛竞赛题.pdf" }])?.id,
    "p14",
  );
  assert.equal(
    findBestPaperForAnswer("参考解答.pdf", [{ id: "pw", name: "2026年4月温州二模数学试卷.pdf" }])?.id,
    "pw",
  );
  assert.equal(
    findBestPaperForAnswer("2021年决赛参考解答.pdf", [{ id: "p21", name: "2021年初赛试卷.pdf" }]),
    null,
  );

  // 解析几何 / 无答案 专题卷被误标成 answer 时也能检出
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "高二数学解析几何专项测试卷.pdf", role: "answer" },
    { id: "a1", name: "高二数学解析几何专项测试卷参考答案.pdf", role: "answer" },
  ]), 1);

  // 已由人工或内容兜底标记为 answer 的 0 题中性文档不误报，但已出题的中性文档误标为 answer 会检出
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "竞赛测试原卷.pdf", role: "paper", questionCount: 6 },
    { id: "a1", name: "竞赛测试文档02.pdf", role: "answer", questionCount: 0 },
  ]), 0);
  assert.equal(countSuspectedRoleMismatches([
    { id: "p1", name: "竞赛测试原卷.pdf", role: "paper", questionCount: 6 },
    { id: "p2", name: "竞赛测试文档02.pdf", role: "answer", questionCount: 6 },
  ]), 1);
});

test("隔离数据库集成测试：上传自动标纯参考解答 + 无损角色纠偏与多场次配对 + 中文竞赛卷解析切分", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "jianti-reconcile-test-"));
  try {
    const result = spawnSync(
      process.execPath,
      ["--import", "./server/register.mjs", "--import", "tsx", "tests/fixtures/reconcile-set-roles.mjs"],
      { env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: "utf8", timeout: 30000 },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
