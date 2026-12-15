/**
 * 从试卷文件名里读年级，用来校验「识别结果标的年级」和「老师自己起的文件名」是否打架。
 *
 * 只做提示，不自动改写：汇编卷（如「高三考试大题汇总」里混着高一题）文件名和真实学段
 * 本来就可能不一致，最终由老师在试卷库里一键确认。
 */

export type GradeSlot = { stage: "primary" | "middle" | "high" | "university"; index: number };

const digits: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9,
};

const labels: Record<GradeSlot["stage"], string> = { primary: "小学", middle: "初", high: "高", university: "大" };
const indexNames = ["", "一", "二", "三", "四", "五", "六"];

/** 「高一」「初三年级」「七年级」「小学三年级」「大二」→ 结构化年级；认不出返回 null。 */
export function gradeSlotFromText(value: string | null | undefined): GradeSlot | null {
  if (!value) return null;
  const text = value.replace(/\s+/g, "");
  const high = text.match(/(?:高|高中)([一二三123])/);
  if (high) return { stage: "high", index: digits[high[1]] };
  const middle = text.match(/(?:初|初中)([一二三123])/);
  if (middle) return { stage: "middle", index: digits[middle[1]] };
  const university = text.match(/(?:大|大学)([一二三四1234])/);
  if (university) return { stage: "university", index: digits[university[1]] };
  const sevenNine = text.match(/([七八九])(?:年级|年)/);
  if (sevenNine) return { stage: "middle", index: digits[sevenNine[1]] - 6 };
  const primary = text.match(/(?:小学)?([一二三四五六])(?:年级)/);
  if (primary) return { stage: "primary", index: digits[primary[1]] };
  return null;
}

export function gradeLabel(slot: GradeSlot) {
  if (slot.stage === "university") return `大${indexNames[slot.index] ?? slot.index}`;
  return `${labels[slot.stage]}${indexNames[slot.index] ?? slot.index}`;
}

/**
 * 文件名里的年级和已存年级是否矛盾。
 * 只在两边都能解析出具体年级时才判断，避免把「高中」「未设置」误报成异常。
 */
export function gradeMismatch(name: string | null | undefined, grade: string | null | undefined): { expected: string; actual: string } | null {
  const fromName = gradeSlotFromText(name);
  const stored = gradeSlotFromText(grade);
  if (!fromName || !stored) return null;
  if (fromName.stage === stored.stage && fromName.index === stored.index) return null;
  return { expected: gradeLabel(fromName), actual: gradeLabel(stored) };
}
