import "server-only";
import { getSqlite } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { callTextModel } from "./text-model";
import { now } from "./server";
import { staleAiReviewSql } from "./question-ai-review";


// 从模型返回的 JSON 里解析 {answer, analysis}。
// 优先完整 JSON 解析；若因输出被截断（解答题解析长）导致 JSON 不完整，
// 用正则兜底提取 answer / analysis 两个字段，尽量保住已生成的内容。
function parseGeneratedAnalysis(content: string): { answer: string; analysis: string } {
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let answer = "";
  let analysis = "";
  try {
    const value = JSON.parse(cleaned) as Record<string, unknown>;
    answer = typeof value.answer === "string" ? value.answer.trim() : "";
    analysis = typeof value.analysis === "string" ? value.analysis.trim() : "";
  } catch {
    // JSON 截断：用正则尽量提取字段内容（到字段结尾或字符串终止处）
    const pick = (key: string) => {
      const match = cleaned.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"?`));
      return match ? match[1].replace(/\\"/g, '"').replace(/\\n/g, "\n").replace(/\\\\/g, "\\").trim() : "";
    };
    answer = pick("answer");
    analysis = pick("analysis");
  }
  if (!answer && !analysis) throw new Error("模型未返回答案或解析");
  return { answer, analysis };
}

type MissingQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  optionsJson: string;
};

export type GenerateAnalysisResult = {
  setId: string;
  setName: string;
  total: number;
  generated: number;
  skipped: number;
  failed: number;
  errors: Array<{ number: string; message: string }>;
};

const ANALYSIS_SYSTEM = `你是高中数学教师，为题目编写标准答案与解析。数学公式使用 LaTeX，行内用 $...$、独立公式用 $$...$$。要求：
1. answer 只写最终答案：选择题写选项字母（如 A）；填空题写结果；解答题写关键结论（分小问标注 (1)(2)…）。
2. analysis 写完整规范的解题过程，步骤清晰、推导完整、结论与 answer 一致。
3. 只返回 JSON 对象 {"answer":"...","analysis":"..."}，不要输出任何其他文字或 Markdown 代码块。
4. 严格以题干为准，不臆造条件；若题目信息不足无法确定唯一答案，analysis 中说明歧义并给出最合理结果。`;

export async function generateMissingAnalysis(ownerId: string, setId: string, profileId?: string): Promise<GenerateAnalysisResult> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const set = sqlite.prepare(
    "SELECT id, name FROM paper_sets WHERE id = ? AND owner_id = ?",
  ).get(setId, ownerId) as { id: string; name: string } | undefined;
  if (!set) throw new Error("试卷不存在");

  // 只取该套下、answer 或 analysis 为空、且原卷未删除的题目
  const questions = sqlite.prepare(
    `SELECT q.id, q.number, q.type, q.stem, q.options_json AS optionsJson
       FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE d.paper_set_id = ? AND d.owner_id = ? AND d.source_removed_at IS NULL
        AND (q.answer = '' OR q.answer IS NULL OR q.analysis = '' OR q.analysis IS NULL)
      ORDER BY CAST(q.number AS INTEGER), q.number`,
  ).all(setId, ownerId) as MissingQuestion[];

  const result: GenerateAnalysisResult = {
    setId: set.id,
    setName: set.name,
    total: questions.length,
    generated: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  for (const question of questions) {
    let optionsText = "";
    if (question.optionsJson) {
      try {
        const options = JSON.parse(question.optionsJson) as Array<{ key?: string; content?: string }>;
        optionsText = options.map((option) => `${option.key ?? ""}. ${option.content ?? ""}`).join("\n");
      } catch { /* 选项损坏则忽略，仍可依据题干生成 */ }
    }
    const typeLabel = { single: "单选题", multiple: "多选题", fill: "填空题", answer: "解答题" }[question.type] ?? question.type;
    const text = `题型：${typeLabel}\n题号：${question.number}\n题干：${question.stem}${optionsText ? `\n选项：\n${optionsText}` : ""}\n\n请给出答案和完整解析。`;
    try {
      const extraction = await callTextModel({
        ownerId,
        profileId,
        purpose: "generate_analysis",
        jsonMode: true,
        maxOutputTokens: 4000,
        temperature: 0.2,
        system: ANALYSIS_SYSTEM,
        text,
      });
      const { answer, analysis } = parseGeneratedAnalysis(extraction.content);
      // 只补空：原 answer/analysis 已有的保留，不覆盖（避免 AI 重写与标准答案冲突）
      const existing = sqlite.prepare("SELECT answer, analysis FROM questions WHERE id = ?").get(question.id) as { answer: string; analysis: string } | undefined;
      const nextAnswer = (existing?.answer ?? "").trim() ? existing!.answer : answer;
      const nextAnalysis = (existing?.analysis ?? "").trim() ? existing!.analysis : analysis;
      // AI 生成的内容标记为待审核（needs_attention），不自动入库
      sqlite.prepare(
        `UPDATE questions SET answer = ?, analysis = ?, ${staleAiReviewSql()}, status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'needs_attention' END,
           needs_human_review = 1, updated_at = ? WHERE id = ?`,
      ).run(nextAnswer, nextAnalysis, now(), question.id);
      result.generated += 1;
    } catch (error) {
      result.failed += 1;
      result.errors.push({ number: question.number, message: error instanceof Error ? error.message : "生成失败" });
    }
  }

  return result;
}
