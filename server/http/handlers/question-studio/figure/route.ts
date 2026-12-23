import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import { normalizeQuestionType } from "../../../../../lib/question-studio";
import { generateFigureForDraft } from "../../../../../lib/question-studio-workflow";

export async function POST(request: Request) {
  const payload = await readJsonPayload<Record<string, unknown>>(request);
  if (!payload.ok) return payload.response;
  const body = payload.value;
  const stem = String(body.stem ?? "").trim();
  if (!stem) return Response.json({ error: "题干不能为空" }, { status: 400 });

  const options = Array.isArray(body.options)
    ? body.options
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === "object"))
        .map((o) => ({ key: String(o.key ?? ""), content: String(o.content ?? "") }))
    : [];

  try {
    const figure = await generateFigureForDraft(
      requestOwner(request),
      {
        stem,
        type: normalizeQuestionType(body.type, "single"),
        options,
        answer: String(body.answer ?? ""),
        analysis: String(body.analysis ?? ""),
        description: typeof body.description === "string" ? body.description.trim() : "",
      },
      typeof body.profileId === "string" && body.profileId.trim() ? body.profileId.trim() : undefined,
    );
    if (!figure) {
      return Response.json({ figure: null, message: "该题无需配图或暂无法可靠生成示意图" });
    }
    return Response.json({ figure });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "矢量配图生成失败" },
      { status: 500 },
    );
  }
}
