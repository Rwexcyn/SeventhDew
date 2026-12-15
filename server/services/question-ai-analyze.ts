import { getSqlite } from "../../db";
import { ensureDatabase } from "../../db/bootstrap";
import { callTextModel } from "../../lib/text-model";
import { AI_ANALYZE_PROMPT, buildAnalyzeText, parseAiAnalyze, type AiAnalyzeResult } from "../../lib/question-ai-analyze";
import { snapshotTeachingSkill } from "../../lib/teaching-skills";

type QuestionRow = {
  id: string; number: string; type: string; stem: string; optionsJson: string | null;
  answer: string; analysis: string; referenceAnswer: string; referenceAnalysis: string;
  documentId: string; subject: string | null; grade: string | null;
};

export type AiAnalyzeOutcome = AiAnalyzeResult & { questionId: string; number: string };

function loadQuestion(ownerId: string, questionId: string): QuestionRow | undefined {
  return getSqlite().prepare(
    `SELECT q.id, q.number, q.type, q.stem, q.options_json AS optionsJson,
            q.answer, q.analysis,
            COALESCE(q.reference_answer,'') AS referenceAnswer, COALESCE(q.reference_analysis,'') AS referenceAnalysis,
            q.document_id AS documentId, d.subject, d.grade
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE q.id = ? AND d.owner_id = ?`,
  ).get(questionId, ownerId) as QuestionRow | undefined;
}

function optionsOf(json: string | null): Array<{ key: string; content: string }> {
  try {
    const arr = JSON.parse(json ?? "[]") as Array<{ key?: unknown; content?: unknown }>;
    return Array.isArray(arr) ? arr.map((o) => ({ key: String(o.key ?? ""), content: String(o.content ?? "") })) : [];
  } catch { return []; }
}

async function analyzeOne(ownerId: string, profileId: string | undefined, question: QuestionRow): Promise<AiAnalyzeOutcome> {
  const teachingSkill = await snapshotTeachingSkill(ownerId, question.subject || "数学", question.grade || "", question.documentId, `ai-analyze:${question.id}:${crypto.randomUUID()}`);
  const text = buildAnalyzeText({
    number: question.number, type: question.type, stem: question.stem,
    options: optionsOf(question.optionsJson), answer: question.answer, analysis: question.analysis,
    referenceAnswer: question.referenceAnswer, referenceAnalysis: question.referenceAnalysis,
  });
  const response = await callTextModel({
    ownerId,
    profileId,
    purpose: "other",
    jsonMode: true,
    // 数学解析的 LaTeX 很吃 token，4000 常把解答题的推导尾部截掉
    maxOutputTokens: 8000,
    temperature: 0.2,
    system: `${teachingSkill.content}\n${AI_ANALYZE_PROMPT}`,
    text,
  });
  const parsed = parseAiAnalyze(response.content);
  return { ...parsed, questionId: question.id, number: question.number };
}

export type AiAnalyzeDraft = {
  type?: string;
  stem?: string;
  options?: Array<{ key: string; content: string }>;
  answer?: string;
  analysis?: string;
};

export async function analyzeQuestion(ownerId: string, questionId: string, profileId?: string, draft?: AiAnalyzeDraft): Promise<AiAnalyzeOutcome> {
  await ensureDatabase();
  const question = loadQuestion(ownerId, questionId);
  if (!question) throw new Error("题目不存在");
  const merged: QuestionRow = draft ? {
    ...question,
    type: typeof draft.type === "string" && ["single", "multiple", "fill", "answer"].includes(draft.type) ? draft.type : question.type,
    stem: typeof draft.stem === "string" && draft.stem.trim() ? draft.stem : question.stem,
    optionsJson: Array.isArray(draft.options) ? JSON.stringify(draft.options) : question.optionsJson,
    answer: typeof draft.answer === "string" ? draft.answer : question.answer,
    analysis: typeof draft.analysis === "string" ? draft.analysis : question.analysis,
  } : question;
  return analyzeOne(ownerId, profileId, merged);
}

/** 对整套的题目逐题做 AI 分析（可限制只分析指定题号）。 */
export async function analyzeSet(ownerId: string, setId: string, profileId?: string, numbers?: string[]): Promise<{ results: AiAnalyzeOutcome[]; failed: Array<{ questionId: string; number: string; error: string }> }> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const set = sqlite.prepare("SELECT id FROM paper_sets WHERE id = ? AND owner_id = ?").get(setId, ownerId);
  if (!set) throw new Error("试卷不存在");
  const rows = sqlite.prepare(
    `SELECT q.id FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.paper_set_id = ? AND d.owner_id = ? AND d.source_removed_at IS NULL
        AND COALESCE(d.source_role,'paper') = 'paper'`,
  ).all(setId, ownerId) as Array<{ id: string }>;
  const wanted = new Set((numbers ?? []).map(String));
  const results: AiAnalyzeOutcome[] = [];
  const failed: Array<{ questionId: string; number: string; error: string }> = [];
  for (const { id } of rows) {
    const question = loadQuestion(ownerId, id);
    if (!question) continue;
    if (wanted.size && !wanted.has(question.number)) continue;
    try {
      results.push(await analyzeOne(ownerId, profileId, question));
    } catch (error) {
      failed.push({ questionId: id, number: question.number, error: error instanceof Error ? error.message : "分析失败" });
    }
  }
  return { results, failed };
}
