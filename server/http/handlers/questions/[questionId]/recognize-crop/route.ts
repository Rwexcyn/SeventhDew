import { ensureDatabase } from "../../../../../../db/bootstrap";
import { getSqlite } from "../../../../../../db";
import { requestOwner } from "../../../../../../lib/server";
import { readJsonPayload } from "../../../../../../lib/request-payload";
import { callVisionModel } from "../../../../../../lib/vision-model";
import { snapshotTeachingSkill } from "../../../../../../lib/teaching-skills";

/**
 * 裁剪区域重新识别。
 *
 * 用途：AI 整体识别难免有错、也有跨页的题。老师在审核页框选一块或几块区域，
 * 这里把它们（作为一个整体）交给模型重新识别，返回结构化结果。
 *
 * 只识别，不写库：结果先返给前端预览，老师点「采用」后才由正常保存流程写入。
 * 这样误识别不会污染数据。
 */

const SYSTEM = [
  "你在识别一块试卷/解析的截图。截图可能是拼起来的（跨页的同一道题的上半段和下半段），",
  "也可能是只有答案的那一半。请把它当作**完整的一道题**来处理，不要因为它分成几块就拆开。",
  "",
  "输出要求：",
  "- stem：题干原文（不含题号、不含选项）。如果截图里只有解析没有题干，留空字符串。",
  "- options：如果是选择题，把各选项按 A、B、C、D 列出；不是选择题就给空数组。",
  "- answer：答案。选择题填选项字母；填空题填最终结果；解答题留空。截图里没印答案也留空。",
  "- analysis：解析过程。逐字转录，保留每个小问、步骤、结论。截图里没有解析就留空。",
  "- type：题型，从 single(单选) / multiple(多选) / fill(填空) / answer(解答) 中选一个。",
  "- number：如果截图里能看到题号就填，看不到留空。",
  "",
  "数学公式用单个 $ 包裹的 LaTeX，例如 $\\frac{1}{2}$、$\\sqrt{3}$。",
  "看不清的字用 □ 代替，不要猜测。不要输出截图以外的内容。",
  "只返回严格 JSON：{\"number\":\"\",\"type\":\"answer\",\"stem\":\"\",\"options\":[],\"answer\":\"\",\"analysis\":\"\"}",
].join("\n");

function parseJson(content: string) {
  let clean = content.trim();
  if (clean.startsWith("```")) clean = clean.slice(clean.indexOf("\n") + 1);
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  try { return JSON.parse(clean) as Record<string, unknown>; }
  catch { return JSON.parse(clean.replace(/(?<!\\)\\(?!["\\])/g, "\\\\")) as Record<string, unknown>; }
}

export async function POST(request: Request, context: { params: Promise<{ questionId: string }> }) {
  await ensureDatabase();
  const { questionId } = await context.params;
  const ownerId = requestOwner(request);
  const parsed = await readJsonPayload<{
    images?: Array<{ dataUrl: string; label?: string }>;
    mode?: "question" | "analysis";
    profileId?: string;
  }>(request);
  if (!parsed.ok) return parsed.response;
  const payload = parsed.value;
  if (!Array.isArray(payload.images) || !payload.images.length) {
    return Response.json({ error: "请先在页面上框选至少一块区域" }, { status: 400 });
  }
  const images = payload.images
    .filter((image) => typeof image.dataUrl === "string" && image.dataUrl.startsWith("data:image/"))
    .map((image, index) => ({ page: index + 1, dataUrl: image.dataUrl }));
  if (!images.length) return Response.json({ error: "框选的内容不是有效图片" }, { status: 400 });

  const sqlite = getSqlite();
  const question = sqlite.prepare(
    `SELECT q.id, q.number, q.stem, q.type, d.subject, d.grade, d.id AS documentId
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE q.id = ? AND d.owner_id = ?`,
  ).get(questionId, ownerId) as {
    id: string; number: string; stem: string; type: string;
    subject: string | null; grade: string | null; documentId: string;
  } | undefined;
  if (!question) return Response.json({ error: "题目不存在" }, { status: 404 });

  const mode = payload.mode === "analysis" ? "analysis" : "question";
  const skill = await snapshotTeachingSkill(
    ownerId, question.subject || "数学", question.grade || "", question.documentId,
    `crop:${questionId}:${Date.now()}`,
  );

  try {
    const call = await callVisionModel({
      ownerId,
      profileId: payload.profileId,
      purpose: "answer_import",
      documentId: question.documentId,
      system: `${skill.content}\n${SYSTEM}`,
      text: mode === "analysis"
        ? `这是第 ${question.number} 题的解析截图（可能拼了多块/跨页）。请识别答案与解析。`
        : `这是第 ${question.number} 题的截图（可能拼了多块/跨页）。请识别题干、选项、答案与解析。`,
      images,
      jsonMode: true,
      maxOutputTokens: 8000,
    });
    const data = parseJson(call.content);
    const asText = (value: unknown) => typeof value === "string" ? value.trim() : "";
    const type = ["single", "multiple", "fill", "answer"].includes(String(data.type)) ? String(data.type) : question.type;
    return Response.json({
      number: asText(data.number),
      type,
      stem: asText(data.stem),
      options: Array.isArray(data.options) ? data.options.map(String) : [],
      answer: asText(data.answer),
      analysis: asText(data.analysis),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "识别失败";
    return Response.json({ error: message }, { status: 502 });
  }
}
