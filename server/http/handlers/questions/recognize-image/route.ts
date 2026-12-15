import { ensureDatabase } from "../../../../../db/bootstrap";
import { requestOwner } from "../../../../../lib/server";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { callVisionModel } from "../../../../../lib/vision-model";
import { getTagCatalog } from "../../../../../lib/tag-catalog";
import { stageFromGrade } from "../../../../../lib/education-taxonomy";

const SYSTEM = [
  "你是一名严谨的中学数学录题助手。请识别截图中的单道题目，提取出结构化内容。",
  "输出要求：",
  "- type：从 single(单选) / multiple(多选) / fill(填空) / answer(解答) 中选一个。",
  "- stem：题干原文（不含顶层题号、不含选项）。数学公式用单个 $ 包裹的 LaTeX，如 $\\frac{1}{2}$、$x^2$。",
  "- options：选择题按 [{\"key\":\"A\",\"content\":\"...\"}, ...] 列出；非选择题给 []。",
  "- answer：如果截图里有答案就提取，没有则结合题目给出准确简明答案（不确定时留空）。",
  "- analysis：如果截图里有解析就逐字转录；没有可留空或简写核心思路。",
  "- difficulty：评估难度，从 easy(基础) / medium(中档) / hard(拔高) / challenge(压轴) 中选一个。",
  "- tags：从给出的学科知识点清单里挑选 1~3 个最匹配的知识点名称（没有合适的给 []）。",
  "只返回严格 JSON：{\"type\":\"single\",\"stem\":\"\",\"options\":[],\"answer\":\"\",\"analysis\":\"\",\"difficulty\":\"medium\",\"tags\":[]}",
].join("\n");

function parseJson(content: string) {
  let clean = content.trim();
  if (clean.startsWith("```")) clean = clean.slice(clean.indexOf("\n") + 1);
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  try {
    return JSON.parse(clean) as Record<string, unknown>;
  } catch {
    return JSON.parse(clean.replace(/(?<!\\)\\(?!["\\])/g, "\\\\")) as Record<string, unknown>;
  }
}

export async function POST(request: Request) {
  await ensureDatabase();
  const ownerId = requestOwner(request);
  const parsed = await readJsonPayload<{
    dataUrl?: string;
    subject?: string;
    grade?: string;
    profileId?: string;
  }>(request);
  if (!parsed.ok) return parsed.response;
  const { dataUrl, subject = "数学", grade = "高一", profileId } = parsed.value;
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
    return Response.json({ error: "请先粘贴或选择一张题目截图" }, { status: 400 });
  }
  if (dataUrl.length > 16_000_000) {
    return Response.json({ error: "截图过大（请控制在 12MB 以内）" }, { status: 400 });
  }

  const stage = stageFromGrade(grade);
  const catalog = (await getTagCatalog(ownerId, subject, stage)).map((item) => item.name);

  try {
    const call = await callVisionModel({
      ownerId,
      profileId,
      purpose: "answer_import",
      system: SYSTEM,
      text: `学科：${subject}；年级：${grade}。可选知识点清单：${catalog.join("、")}。请识别这张单题截图。`,
      images: [{ page: 1, dataUrl }],
      jsonMode: true,
      maxOutputTokens: 6000,
    });
    const data = parseJson(call.content);
    const asText = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const type = ["single", "multiple", "fill", "answer"].includes(String(data.type)) ? String(data.type) : "single";
    const difficulty = ["easy", "medium", "hard", "challenge"].includes(String(data.difficulty)) ? String(data.difficulty) : "medium";
    const rawOptions = Array.isArray(data.options) ? data.options : [];
    const options = rawOptions
      .map((item, idx) => {
        if (typeof item === "string") {
          const m = /^\s*([A-Z])[.、．\s]+([\s\S]*)$/.exec(item);
          return m ? { key: m[1], content: m[2].trim() } : { key: String.fromCharCode(65 + idx), content: item.trim() };
        }
        if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          return { key: asText(obj.key) || String.fromCharCode(65 + idx), content: asText(obj.content) };
        }
        return null;
      })
      .filter((item): item is { key: string; content: string } => Boolean(item && item.key));
    const allowedSet = new Set(catalog);
    const tags = Array.isArray(data.tags)
      ? Array.from(new Set(data.tags.map((item) => asText(item)).filter((tag) => allowedSet.has(tag)))).slice(0, 4)
      : [];

    return Response.json({
      type,
      stem: asText(data.stem),
      options,
      answer: asText(data.answer),
      analysis: asText(data.analysis),
      difficulty,
      tags,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "截图识别失败";
    return Response.json({ error: message }, { status: 502 });
  }
}
