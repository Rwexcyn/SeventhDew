import test from "node:test";
import assert from "node:assert/strict";
import { gradeMismatch, gradeSlotFromText } from "../lib/grade-from-filename.ts";

test("从文件名/年级字段解析学段年级", () => {
  assert.deepEqual(gradeSlotFromText("高一"), { stage: "high", index: 1 });
  assert.deepEqual(gradeSlotFromText("2026年6月丽水市高一期末试卷.docx"), { stage: "high", index: 1 });
  assert.deepEqual(gradeSlotFromText("高二学考模拟"), { stage: "high", index: 2 });
  assert.deepEqual(gradeSlotFromText("初三年级月考"), { stage: "middle", index: 3 });
  assert.deepEqual(gradeSlotFromText("七年级期末"), { stage: "middle", index: 1 });
  assert.deepEqual(gradeSlotFromText("小学三年级"), { stage: "primary", index: 3 });
  assert.deepEqual(gradeSlotFromText("大一数学"), { stage: "university", index: 1 });
  assert.equal(gradeSlotFromText("高中通用技术"), null);
  assert.equal(gradeSlotFromText(""), null);
});

test("文件名年级和已存年级不一致才提示", () => {
  assert.deepEqual(gradeMismatch("2026年6月丽水市高一期末试卷.docx", "高三"), { expected: "高一", actual: "高三" });
  assert.deepEqual(gradeMismatch("2025年11月北斗联盟期中联考高一数学全解析.docx", "高三"), { expected: "高一", actual: "高三" });
  assert.equal(gradeMismatch("2026年6月丽水市高一期末试卷.docx", "高一"), null);
  // 只到学段、没到年级的记录不算冲突，避免把「高中」误报成异常
  assert.equal(gradeMismatch("高一期末卷.docx", "高中"), null);
  assert.equal(gradeMismatch("高一期末卷.docx", "未设置年级"), null);
  assert.equal(gradeMismatch("培优卷.pdf", "高三"), null);
});

test("跨学段也算冲突，汇编卷之外的情况都能被抓到", () => {
  assert.deepEqual(gradeMismatch("高三二模.docx", "高二"), { expected: "高三", actual: "高二" });
  assert.deepEqual(gradeMismatch("初三模拟.docx", "高一"), { expected: "初三", actual: "高一" });
});
