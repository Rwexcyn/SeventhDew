import { getSqlite } from "../../../../../../db";
import { ensureDatabase } from "../../../../../../db/bootstrap";
import { getFile } from "../../../../../../lib/file-storage";
import { requestOwner } from "../../../../../../lib/server";
import { callVisionModel } from "../../../../../../lib/vision-model";
import { figureTemplateCatalog, normalizeFigureSpec, renderFigureSvg } from "../../../../../../lib/figure-vector";

/**
 * POST   /api/questions/[questionId]/figure-vector
 *   { assetId }                → 让视觉模型把这张裁切图认成模板 + 参数
 *   { assetId, spec }          → 直接保存老师手动改好的参数
 *   { assetId, clear: true }   → 回到原图（清空重绘）
 */

const SYSTEM = [
  "你是数学试卷插图的矢量化助手。输入可能包含：题目的配图裁切、题干文字、答案解析。",
  "你的任务是判断图形能否归入下列固定模板之一，并给出参数，而不是描述图片。",
  "**判定顺序很重要：以题干和解析的文字条件为准，图片只作参照。**",
  "- 文字里写明的尺寸、位置、对称关系、连线关系优先，图片与文字冲突时按文字改。",
  "- 文字没写清时，先按图片估计；图片也看不清就按该类题型的标准示意给一组合理参数，并把 caption 写成『示意，请按题目核对』。",
  "",
  figureTemplateCatalog(),
  "",
  "规则：",
  "1. 只能输出 JSON，不要任何解释、不要 markdown 代码块。",
  "2. 能匹配模板时输出：{\"template\":\"...\",\"labels\":[...],\"params\":{...},\"showHidden\":true,\"caption\":\"...\"}",
  "3. 认不出、或图形与模板差异明显（含曲面、动点轨迹、复杂截面、多处阴影、函数曲线等）时，输出：{\"unsupported\":true,\"reason\":\"简短原因\"}",
  "4. 宁可判 unsupported，也不要勉强套模板——错图比没有重绘更糟。",
  "5. params 用图片里的真实含义（例如长方体填长宽高，三棱锥 sides=3），不要填像素值。",
  "6. labels 用图中的字母（含下标写成 A₁ 这种形式）；图中没有字母就留空数组。",
  "7. 题干里出现的所有点都要画出来，包括对称点、延长线上的点；这类点常写成 (P)、P′ 这种形式，按原样放进 points 的 id 和 label。",
  "8. segments 只画题目真正画出的辅助线（如 PF₁、PQ、P(P)），不要把任意两点都连上。",
  "9. 若题干信息不足以确定参数、你只是按题型给了示意，务必把 caption 写成『示意，请按题目核对』。",
].join("\n");

function parseJsonContent(content: string) {
  let clean = content.trim();
  if (clean.startsWith("```")) clean = clean.slice(clean.indexOf("\n") + 1);
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  try {
    return JSON.parse(clean) as Record<string, unknown>;
  } catch (error) {
    const repaired = clean.replace(/(?<!\\)\\(?!["\\])/g, "\\\\");
    if (repaired === clean) throw error;
    return JSON.parse(repaired) as Record<string, unknown>;
  }
}

async function loadQuestionText(ownerId: string, questionId: string) {
  return getSqlite().prepare(
    `SELECT q.stem AS stem, q.answer AS answer, q.analysis AS analysis, q.type AS type
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE q.id = ? AND d.owner_id = ? LIMIT 1`,
  ).get(questionId, ownerId) as { stem: string; answer: string | null; analysis: string | null; type: string } | undefined;
}

async function loadAsset(ownerId: string, questionId: string, assetId: string) {
  // 归属关系在 documents 上：questions 没有 owner_id 列
  return getSqlite().prepare(
    `SELECT a.id AS id, a.crop_key AS cropKey, a.label AS label, a.kind AS kind, a.vector_json AS vectorJson, a.vector_status AS vectorStatus
       FROM question_assets a
       JOIN questions q ON q.id = a.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE a.id = ? AND a.question_id = ? AND d.owner_id = ? LIMIT 1`,
  ).get(assetId, questionId, ownerId) as { id: string; cropKey: string | null; label: string; kind: string; vectorJson: string | null; vectorStatus?: string } | undefined;
}

export async function GET(request: Request, context: { params: Promise<{ questionId: string }> }) {
  await ensureDatabase();
  const ownerId = requestOwner(request);
  const { questionId } = await context.params;
  const assetId = new URL(request.url).searchParams.get("assetId") ?? "";
  if (!assetId) return Response.json({ error: "缺少图 id" }, { status: 400 });
  const asset = await loadAsset(ownerId, questionId, assetId);
  if (!asset) return Response.json({ error: "题目里没有这张图" }, { status: 404 });
  let spec = null;
  try { spec = asset.vectorJson ? normalizeFigureSpec(JSON.parse(asset.vectorJson)) : null; } catch { spec = null; }
  return Response.json({ spec, status: spec ? "ready" : (asset.vectorStatus ?? "none"), svg: spec ? renderFigureSvg(spec).svg : null });
}

export async function POST(request: Request, context: { params: Promise<{ questionId: string }> }) {
  await ensureDatabase();
  const ownerId = requestOwner(request);
  const { questionId } = await context.params;
  const payload = await request.json().catch(() => ({})) as { assetId?: string; spec?: unknown; clear?: boolean };
  const assetId = typeof payload.assetId === "string" ? payload.assetId : "";
  if (!assetId) return Response.json({ error: "缺少图 id" }, { status: 400 });

  const asset = await loadAsset(ownerId, questionId, assetId);
  if (!asset) return Response.json({ error: "题目里没有这张图" }, { status: 404 });

  const stamp = new Date().toISOString();

  // 1) 清空重绘，回到原图
  if (payload.clear) {
    getSqlite().prepare("UPDATE question_assets SET vector_json = NULL, vector_status = 'none', vector_updated_at = ? WHERE id = ?").run(stamp, assetId);
    return Response.json({ cleared: true });
  }

  // 2) 老师手动保存的参数：只做校验，不调用模型
  if (payload.spec !== undefined) {
    const spec = normalizeFigureSpec(payload.spec);
    if (!spec) return Response.json({ error: "图形参数无效" }, { status: 400 });
    getSqlite().prepare("UPDATE question_assets SET vector_json = ?, vector_status = 'ready', vector_updated_at = ? WHERE id = ?")
      .run(JSON.stringify(spec), stamp, assetId);
    return Response.json({ spec, svg: renderFigureSvg(spec).svg });
  }

  // 3) 让模型识别
  if (!asset.cropKey) return Response.json({ error: "这张图没有可用的裁切图片" }, { status: 400 });
  let bytes: Buffer;
  try {
    bytes = await getFile(asset.cropKey);
  } catch {
    return Response.json({ error: "裁切图片已丢失，请先把原卷重新入库" }, { status: 400 });
  }
  const dataUrl = `data:image/png;base64,${bytes.toString("base64")}`;
  const text = await loadQuestionText(ownerId, questionId);
  const prompt = [
    `这张图在题库里的标题是：「${asset.label}」。`,
    text?.stem ? `【题干】${text.stem.slice(0, 1200)}` : "",
    text?.analysis ? `【解析】${text.analysis.slice(0, 1200)}` : "",
    "",
    "请先读题干和解析，确定图形的参数与连线关系，再用图片核对你的判断（图片只用来补文字没写清的部分）。",
    "按规则输出 JSON。题干里出现的每个点都要出现在 points 里，包括 (P) 这类对称点。",
  ].filter(Boolean).join("\n");

  let content: string;
  try {
    const result = await callVisionModel({
      ownerId,
      system: SYSTEM,
      text: prompt,
      image: dataUrl,
      jsonMode: true,
      maxOutputTokens: 600,
      timeoutMs: 90_000,
      purpose: "question_review",
    });
    content = result.content;
  } catch (error) {
    const message = error instanceof Error ? error.message : "模型调用失败";
    getSqlite().prepare("UPDATE question_assets SET vector_status = 'failed', vector_updated_at = ? WHERE id = ?").run(stamp, assetId);
    return Response.json({ error: `识别失败：${message.slice(0, 160)}` }, { status: 502 });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = parseJsonContent(content);
  } catch {
    getSqlite().prepare("UPDATE question_assets SET vector_status = 'failed', vector_updated_at = ? WHERE id = ?").run(stamp, assetId);
    return Response.json({ error: "模型返回的不是合法 JSON，请重试" }, { status: 502 });
  }

  if (parsed.unsupported) {
    getSqlite().prepare("UPDATE question_assets SET vector_json = NULL, vector_status = 'failed', vector_updated_at = ? WHERE id = ?").run(stamp, assetId);
    return Response.json({ unsupported: true, reason: String(parsed.reason ?? "这张图不在可重绘的模板范围内").slice(0, 120) });
  }

  const spec = normalizeFigureSpec(parsed);
  if (!spec) {
    getSqlite().prepare("UPDATE question_assets SET vector_status = 'failed', vector_updated_at = ? WHERE id = ?").run(stamp, assetId);
    return Response.json({ unsupported: true, reason: "模型给的模板不在支持范围内" });
  }

  getSqlite().prepare("UPDATE question_assets SET vector_json = ?, vector_status = 'ready', vector_updated_at = ? WHERE id = ?")
    .run(JSON.stringify(spec), stamp, assetId);
  return Response.json({ spec, svg: renderFigureSvg(spec).svg });
}
