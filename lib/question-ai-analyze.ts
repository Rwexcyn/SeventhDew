import { z } from "zod";
import type { Question } from "./types";

// AI 深度分析：把题目的当前答案/解析，跟解析文档留下的原文（reference）做对比，
// 给出「更完善的答案与解析」建议，以及「发现的问题」。用于加速人工审核。

export const AI_ANALYZE_PROMPT = [
  "你是资深的高中数学教研员，任务是帮助老师审核题库中的题目。",
  "你会收到：题目题干、选项、当前已填的答案与解析，以及一份「参考解析」（来自原解析文档，可能有错或不完整）。",
  "请完成三件事：",
  "1. 独立解题，得出你认为正确的答案。",
  "2. 把当前答案与参考解析、你的答案做对比，指出差异或错误（例如答案不一致、解析漏了情况、步骤有误、公式有误）。",
  "3. 给出一份更完善、可直接入库的答案和解析：答案要明确（选择题给选项字母，填空给结果，解答题给完整过程结论）；解析要步骤完整、逻辑清晰、公式用 $...$ 包裹的 LaTeX。",
  "禁止臆造题干没有的条件。若参考解析与你的结论冲突且你无法确定，在 issues 里说明「存在分歧，需人工判断」。",
  "公式书写硬规则（务必遵守，否则老师看不懂）：",
  "  · 所有公式只用单个 $ 包裹的行内写法，例如 $\\frac{1}{m}+\\frac{1}{n}\\ge 2$；",
  "  · 严禁使用 $$...$$ 双美元符号，也不要跨行拆开一个公式；",
  "  · 一个 $ 必须和下一个 $ 成对出现在同一行内，不要出现落单的 $；",
  "  · 解析按「一行一步」写，行与行之间用 \\n 分隔，不要在一行里塞很长的推导；",
  "  · 中文与公式之间留一个空格，例如「所以 $a=1$，故选 C」。",
  "只返回严格 JSON，格式：",
  "{\"suggestedAnswer\":\"\",\"suggestedAnalysis\":\"\",\"issues\":[\"\"],\"confidence\":0.9}",
  "issues 是字符串数组，没有问题时为空数组。confidence 是 0-1 的数字，表示你对自己结论的把握。",
].join("\n");

export const aiAnalyzeSchema = z.object({
  suggestedAnswer: z.string(),
  suggestedAnalysis: z.string(),
  issues: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1).default(0),
});

export type AiAnalyzeResult = z.infer<typeof aiAnalyzeSchema>;

/** 组装喂给模型的题目文本（含参考解析）。 */
export function buildAnalyzeText(question: {
  number: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer: string;
  analysis: string;
  referenceAnswer?: string;
  referenceAnalysis?: string;
}): string {
  const parts = [
    `题号：${question.number}　题型：${question.type}`,
    `题干：${question.stem}`,
  ];
  if (question.options?.length) {
    parts.push("选项：" + question.options.map((option) => `${option.key}. ${option.content}`).join("｜"));
  }
  parts.push(`当前答案：${question.answer.trim() || "（空）"}`);
  parts.push(`当前解析：${question.analysis.trim() || "（空）"}`);
  const refA = question.referenceAnswer?.trim();
  const refAn = question.referenceAnalysis?.trim();
  if (refA || refAn) {
    parts.push(`参考解析（来自原解析文档，可能有错）：${refA ? "答案：" + refA + "。" : ""}${refAn ? "解析：" + refAn : ""}`);
  } else {
    parts.push("参考解析：（无）");
  }
  return parts.join("\n");
}

/** 容错解析模型返回的 JSON（支持代码围栏、转义修复、截断兜底）。 */
export function parseAiAnalyze(content: string): AiAnalyzeResult {
  let clean = content.trim();
  if (clean.startsWith("```")) clean = clean.slice(clean.indexOf("\n") + 1);
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  try {
    return aiAnalyzeSchema.parse(JSON.parse(clean));
  } catch { /* 继续尝试修复 */ }
  try {
    return aiAnalyzeSchema.parse(JSON.parse(clean.replace(/(?<!\\)\\(?!["\\])/g, "\\\\")));
  } catch { /* 截断兜底 */ }
  const pick = (key: string) => {
    const m = clean.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"?`));
    return m ? m[1].replace(/\\"/g, '"').replace(/\\n/g, "\n").replace(/\\\\/g, "\\").trim() : "";
  };
  return {
    suggestedAnswer: pick("suggestedAnswer"),
    suggestedAnalysis: pick("suggestedAnalysis"),
    issues: [],
    confidence: 0,
  };
}
