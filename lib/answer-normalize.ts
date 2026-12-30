import { getSqlite, sqliteTransaction } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { callTextModel } from "./text-model";
import { now } from "./server";
import { staleAiReviewSql } from "./question-ai-review";
import { pruneResolvedExtractionIssues } from "./question-extraction";
import type { ExtractionIssue } from "./types";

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

function formatOptionsForPrompt(optionsJson: string | null | undefined): string {
  if (!optionsJson) return "";
  try {
    const parsed = JSON.parse(optionsJson) as Array<{ key?: string; content?: string }>;
    if (!Array.isArray(parsed) || !parsed.length) return "";
    return parsed
      .filter((item): item is { key: string; content: string } => Boolean(item) && typeof item.key === "string" && typeof item.content === "string")
      .map(item => `${item.key}. ${item.content.trim()}`)
      .join("\n");
  } catch {
    return "";
  }
}

function compactHead(text: string): string {
  return text.replace(/[\s，。！？；：、,.!?;:（）()【】\[\]$\d]+/g, "").slice(0, 18);
}

/**
 * Determine if an aligned solution text for an essay/proof question is already a clean,
 * complete worked solution (not accidentally a copied stem fragment). Preserving it directly
 * avoids LLM truncation/compression of long multi-part proofs.
 */
function isCleanWorkedSolution(stem: string, source: string): boolean {
  const clean = source.replace(/\[\[image:\d+\]\]/g, "").trim();
  if (clean.length < 40) return false;
  const stemHead = compactHead(stem);
  const srcHead = compactHead(clean);
  if (stemHead.length >= 10 && srcHead.startsWith(stemHead)) return false;
  return /(?:证明|解|由|因为|所以|设|故|得|综上|（1）|\(1\)|=)/.test(clean);
}

async function runWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

/** 把一套里的指定题目按题型规整答案。返回每题结果。 */
export async function normalizeSetAnswers(ownerId: string, setId: string, profileId?: string): Promise<NormalizeOutcome[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const rows = sqlite.prepare(
    `SELECT q.id, q.number, q.type, q.stem, q.options_json AS optionsJson,
            COALESCE(q.analysis,'') AS analysis,
            COALESCE(q.reference_analysis,'') AS referenceAnalysis,
            COALESCE(q.reference_answer,'') AS referenceAnswer,
            COALESCE(q.answer,'') AS answer,
            q.extraction_issues_json AS extractionIssuesJson
       FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE d.paper_set_id = ? AND d.owner_id = ? AND d.source_removed_at IS NULL
        AND COALESCE(d.source_role,'paper') = 'paper'
      ORDER BY CAST(q.number AS INTEGER)`,
  ).all(setId, ownerId) as Array<{
    id: string; number: string; type: string; stem: string; optionsJson: string | null;
    analysis: string; referenceAnalysis: string; referenceAnswer: string; answer: string;
    extractionIssuesJson: string | null;
  }>;
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const outcomes = await runWithConcurrency(rows, 4, async (row): Promise<NormalizeOutcome> => {
    // 优先用解析原文；没有就用当前 analysis
    const source = (row.referenceAnalysis || row.analysis || "").trim();
    const directAnswer = (row.referenceAnswer || row.answer || "").trim();

    // 规则快速通道 1：单选/多选已有干净选项字母时，0 LLM 直接精准采用
    if ((row.type === "single" || row.type === "multiple") && directAnswer) {
      const compact = Array.from(new Set(directAnswer.replace(/[\s,，、]/g, "").toUpperCase().split(""))).sort().join("");
      const valid = /^[A-H]{1,8}$/.test(compact) && (row.type === "single" ? compact.length === 1 : compact.length >= 2);
      if (valid) {
        return { questionId: row.id, number: row.number, type: row.type, answer: compact, confident: true, reason: "" };
      }
    }

    // 规则快速通道 2：填空题已有简洁明确的参考答案（非长篇推导）时，直接采用
    if (row.type === "fill" && directAnswer && directAnswer.length <= 160 && !directAnswer.includes("\n") && !/(?:因为|所以|解[:：]|证明)/.test(directAnswer)) {
      return { questionId: row.id, number: row.number, type: row.type, answer: directAnswer, confident: true, reason: "" };
    }

    // 规则快速通道 3：解答题已有干净完整的解答过程时，100% 保真保留原文，避免模型重写压缩/截断
    if (row.type === "answer" && source && isCleanWorkedSolution(row.stem, source)) {
      const preserved = source.replace(/\[\[image:\d+\]\]/g, "").replace(/\n{3,}/g, "\n\n").trim();
      return { questionId: row.id, number: row.number, type: row.type, answer: preserved, confident: true, reason: "" };
    }

    if (!source) {
      return { questionId: row.id, number: row.number, type: row.type, answer: directAnswer, confident: false, reason: "缺少解析，无法确认答案" };
    }

    const optionsText = formatOptionsForPrompt(row.optionsJson);
    const promptText = [
      `题型：${row.type}`,
      `题号：${row.number}`,
      `题干：${row.stem.slice(0, 600)}`,
      optionsText ? `选项：\n${optionsText}` : "",
      `解析原文：${source.slice(0, 6000)}`,
    ].filter(Boolean).join("\n");

    const callOnce = () => callTextModel({
      ownerId,
      profileId,
      purpose: "answer_import",
      jsonMode: true,
      // 解答题的答案就是完整过程，输出量大得多；给足额度避免 JSON 被截断。
      maxOutputTokens: row.type === "answer" ? 6000 : 1200,
      temperature: 0.1,
      system: NORMALIZE_SYSTEM,
      text: promptText,
    });

    try {
      let response;
      try {
        response = await callOnce();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : "";
        if (/HTTP (?:429|500|502|503|504)|network_error|timeout/i.test(msg)) {
          await new Promise(resolve => setTimeout(resolve, 1500));
          response = await callOnce();
        } else {
          throw firstErr;
        }
      }
      const parsed = enforceChoiceAnswer(parseNormalize(response.content), row.type);
      if (!parsed.answer) {
        return { questionId: row.id, number: row.number, type: row.type, answer: row.answer, confident: false, reason: parsed.reason || "未能从解析中确定答案" };
      }
      return { questionId: row.id, number: row.number, type: row.type, answer: parsed.answer, confident: parsed.confident, reason: parsed.reason };
    } catch (error) {
      return { questionId: row.id, number: row.number, type: row.type, answer: row.answer, confident: false, reason: error instanceof Error ? error.message : "答案整理失败" };
    }
  });

  // 写回：答案统一替换并清除已解决的「原卷无答案/解析」陈旧警告；高把握的一步到位直接入库，其余留给人工
  const timestamp = now();
  sqliteTransaction((transaction) => {
    for (const outcome of outcomes) {
      if (!outcome.answer) continue;
      const row = rowById.get(outcome.questionId);
      let existingIssues: ExtractionIssue[] = [];
      try { existingIssues = JSON.parse(row?.extractionIssuesJson || "[]") as ExtractionIssue[]; } catch { existingIssues = []; }
      const nextIssues = pruneResolvedExtractionIssues(existingIssues, {
        answer: outcome.answer,
        analysis: row?.analysis || row?.referenceAnalysis || "",
      });
      const canAutoApprove = outcome.confident && nextIssues.length === 0;
      transaction.prepare(
        // 高把握且无实质异常直接入库；原本已是 approved 的题目更新更完整答案/配图后保留 approved，避免重跑对齐把已审题目降级。
        `UPDATE questions SET answer = ?, extraction_issues_json = ?, ${staleAiReviewSql()},
           needs_human_review = CASE WHEN status = 'approved' THEN 0 ELSE ? END,
           status = CASE WHEN status = 'approved' OR ? = 1 THEN 'approved' ELSE 'needs_attention' END,
           updated_at = ?
         WHERE id = ?`,
      ).run(outcome.answer, JSON.stringify(nextIssues), canAutoApprove ? 0 : 1, canAutoApprove ? 1 : 0, timestamp, outcome.questionId);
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
