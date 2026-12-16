import { getSqlite, sqliteTransaction } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { callTextModel } from "./text-model";
import { now } from "./server";
import { staleAiReviewSql } from "./question-ai-review";

/**
 * 按题型规整答案 + 判定能否自动入库。
 *
 * 背景：解析文档里既有答案也有过程。选择题/填空题老师只关心最终结果，
 * 解答题的“答案”本身就是完整过程。所以不能把整段解析塞进 answer 字段。
 *
 * 做法：把「题目 + 已有解析原文」交给模型，要求它只输出该类题真正需要的答案，
 * 同时给出是否够确定（可直接入库）的判断。
 */

export type NormalizeOutcome = {
  questionId: string;
  number: string;
  type: string;
  answer: string;
  confident: boolean;
  reason: string;
};

const NORMALIZE_SYSTEM = [
  "你是资深数学教研员，负责把解析整理成标准答案。只依据给定的解析原文，不得自行编造或另解。",
  "按题型产出 answer：",
  "· 单选题：**必须只输出一个选项字母**（如 C）。即使解析里没有明写“选C”，只要你从解析的结论能唯一确定某个选项，就输出那个字母。若解析结论与任何选项都对不上，或无法唯一确定，则 answer 留空并 confident=false。",
  "· 多选题：**必须只输出选项字母**（多个按字母序连写，如 ABD）。规则同上：必须能唯一确定才输出，否则留空。",
  "· 填空题：只输出最终结果；多个空用中文分号「；」分隔；结果用 $...$ 包裹的 LaTeX",
  "· 解答题：输出完整的解题过程——必须逐个保留所有小问的推演步骤与最终结论，长度应与原解析相当，不得压缩成一两句话的结论摘要。公式用 $...$ 包裹。",
  "严禁把解析过程、公式、推导写进选择题/多选题的 answer——那一栏只能是字母。",
  "confident 表示「这份解析足够清楚、答案可以直接入库，不需要人工再核对」。",
  "以下情况必须 confident=false：解析里找不到明确结论、多小问结果缺失、解析与原题明显对不上、公式残缺看不清、存在多种歧义、选择题无法映射到唯一选项。",
  "只返回严格 JSON：{\"answer\":\"\",\"confident\":true,\"reason\":\"\"}，reason 只在 confident=false 时用一句话说明原因。",
].join("\n");

function parseNormalize(content: string): { answer: string; confident: boolean; reason: string } {
  let clean = content.trim();
  if (clean.startsWith("```")) clean = clean.slice(clean.indexOf("\n") + 1);
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  try {
    const parsed = JSON.parse(clean) as { answer?: unknown; confident?: unknown; reason?: unknown };
    return {
      answer: String(parsed.answer ?? "").trim(),
      confident: parsed.confident === true,
      reason: String(parsed.reason ?? "").trim(),
    };
  } catch {
    // 长答案（解答题）里常有未转义的换行/引号，导致整体 JSON 解析失败。
    // 这里退一步按字段抽取值，避免白白丢掉一份完整解析。
    const answerMatch = clean.match(/"answer"\s*:\s*"([\s\S]*?)"\s*,\s*"confident"/);
    const confidentMatch = clean.match(/"confident"\s*:\s*(true|false)/);
    const reasonMatch = clean.match(/"reason"\s*:\s*"([\s\S]*?)"\s*\}/);
    if (answerMatch) {
      return {
        answer: answerMatch[1].replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\").trim(),
        confident: confidentMatch?.[1] === "true",
        reason: reasonMatch ? reasonMatch[1].replace(/\\n/g, "\n").trim() : "",
      };
    }
    // 解析失败按“不确定”处理，宁可多审一遍也不放过错的
    return { answer: "", confident: false, reason: "答案整理结果无法解析" };
  }
}

/**
 * 选择题的答案必须是一串选项字母。模型偶尔会把推导/公式写进答案栏，
 * 那种情况一律判为「需人工」，并保留原文让老师在审核页看清。
 */
function enforceChoiceAnswer(outcome: { answer: string; confident: boolean; reason: string }, type: string) {
  if (type !== "single" && type !== "multiple") return outcome;
  const compact = outcome.answer.replace(/[\s,，、]/g, "").toUpperCase();
  if (/^[A-H]{1,8}$/.test(compact)) {
    if (type === "single" && compact.length !== 1) {
      return { answer: compact, confident: false, reason: "单选题给出了多个选项，需人工确认" };
    }
    return { ...outcome, answer: compact };
  }
  if (!outcome.answer) return outcome;
  return { ...outcome, confident: false, reason: "答案不是选项字母，需人工确认" };
}

/** 把一套里的指定题目按题型规整答案。返回每题结果。 */
export async function normalizeSetAnswers(ownerId: string, setId: string, profileId?: string): Promise<NormalizeOutcome[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const rows = sqlite.prepare(
    `SELECT q.id, q.number, q.type, q.stem, COALESCE(q.analysis,'') AS analysis,
            COALESCE(q.reference_analysis,'') AS referenceAnalysis,
            COALESCE(q.reference_answer,'') AS referenceAnswer,
            COALESCE(q.answer,'') AS answer
       FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE d.paper_set_id = ? AND d.owner_id = ? AND d.source_removed_at IS NULL
        AND COALESCE(d.source_role,'paper') = 'paper'
      ORDER BY CAST(q.number AS INTEGER)`,
  ).all(setId, ownerId) as Array<{
    id: string; number: string; type: string; stem: string;
    analysis: string; referenceAnalysis: string; referenceAnswer: string; answer: string;
  }>;

  const outcomes: NormalizeOutcome[] = [];
  for (const row of rows) {
    // 优先用解析原文；没有就用当前 analysis
    const source = (row.referenceAnalysis || row.analysis || "").trim();
    const directAnswer = (row.referenceAnswer || row.answer || "").trim();
    if (!source) {
      // 纯参考答案文档（如「1．A」「9．ABD」「12．$-\frac{3}{5}$」）没有过程解析，但已有明确参考答案
      if (directAnswer) {
        if (row.type === "single" || row.type === "multiple") {
          const compact = Array.from(new Set(directAnswer.replace(/[\s,，、]/g, "").toUpperCase().split(""))).sort().join("");
          const valid = /^[A-H]{1,8}$/.test(compact) && (row.type === "single" ? compact.length === 1 : compact.length >= 2);
          outcomes.push({
            questionId: row.id,
            number: row.number,
            type: row.type,
            answer: valid ? compact : directAnswer,
            confident: valid,
            reason: valid ? "" : "纯答案格式需人工确认",
          });
          continue;
        }
        if (row.type === "fill") {
          outcomes.push({ questionId: row.id, number: row.number, type: row.type, answer: directAnswer, confident: true, reason: "" });
          continue;
        }
      }
      // 没有解析可依，保留原答案但标为需人工
      outcomes.push({ questionId: row.id, number: row.number, type: row.type, answer: row.answer, confident: false, reason: "缺少解析，无法确认答案" });
      continue;
    }
    try {
      const response = await callTextModel({
        ownerId,
        profileId,
        purpose: "answer_import",
        jsonMode: true,
        // 解答题的答案就是完整过程，输出量大得多；给足额度避免 JSON 被截断。
        maxOutputTokens: row.type === "answer" ? 6000 : 1200,
        temperature: 0.1,
        system: NORMALIZE_SYSTEM,
        text: `题型：${row.type}\n题号：${row.number}\n题干：${row.stem.slice(0, 400)}\n解析原文：${source.slice(0, 6000)}`,
      });
      const parsed = enforceChoiceAnswer(parseNormalize(response.content), row.type);
      if (!parsed.answer) {
        outcomes.push({ questionId: row.id, number: row.number, type: row.type, answer: row.answer, confident: false, reason: parsed.reason || "未能从解析中确定答案" });
        continue;
      }
      outcomes.push({ questionId: row.id, number: row.number, type: row.type, answer: parsed.answer, confident: parsed.confident, reason: parsed.reason });
    } catch (error) {
      outcomes.push({ questionId: row.id, number: row.number, type: row.type, answer: row.answer, confident: false, reason: error instanceof Error ? error.message : "答案整理失败" });
    }
  }

  // 写回：答案统一替换；高把握的一步到位直接入库，其余留给人工
  const timestamp = now();
  sqliteTransaction((transaction) => {
    for (const outcome of outcomes) {
      if (!outcome.answer) continue;
      transaction.prepare(
        // 规整结果说了算：高把握直接入库，没把握就退回待审——
        // 不能因为题目之前恰好是 approved 就跳过（那会把 AI 发现的疑点掩盖掉）。
        `UPDATE questions SET answer = ?, ${staleAiReviewSql()},
           needs_human_review = ?,
           status = CASE WHEN ? = 1 THEN 'approved' ELSE 'needs_attention' END,
           updated_at = ?
         WHERE id = ?`,
      ).run(outcome.answer, outcome.confident ? 0 : 1, outcome.confident ? 1 : 0, timestamp, outcome.questionId);
    }
  });
  return outcomes;
}

/** 对当前用户全部套执行答案规整（用于重跑存量数据）。 */
export async function normalizeAllSets(ownerId: string, profileId?: string) {
  await ensureDatabase();
  const sets = getSqlite().prepare(
    `SELECT DISTINCT ps.id, ps.name FROM paper_sets ps
       JOIN documents d ON d.paper_set_id = ps.id
      WHERE ps.owner_id = ? AND d.source_removed_at IS NULL
        AND COALESCE(d.source_role,'paper') = 'paper'
      ORDER BY ps.created_at`,
  ).all(ownerId) as Array<{ id: string; name: string }>;
  const results: Array<{ setId: string; setName: string; total: number; autoApproved: number; needsReview: number }> = [];
  for (const set of sets) {
    try {
      const outcomes = await normalizeSetAnswers(ownerId, set.id, profileId);
      results.push({
        setId: set.id,
        setName: set.name,
        total: outcomes.length,
        autoApproved: outcomes.filter((item) => item.confident).length,
        needsReview: outcomes.filter((item) => !item.confident).length,
      });
    } catch (error) {
      results.push({ setId: set.id, setName: set.name, total: 0, autoApproved: 0, needsReview: -1 });
      if (error instanceof Error) continue;
    }
  }
  return results;
}
