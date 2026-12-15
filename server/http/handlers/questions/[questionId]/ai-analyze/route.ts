import { analyzeQuestion, type AiAnalyzeDraft } from "../../../../../services/question-ai-analyze";
import { readJsonPayload } from "../../../../../../lib/request-payload";
import { requestOwner } from "../../../../../../lib/server";

export async function POST(request: Request, context: { params: Promise<{ questionId: string }> }) {
  const { questionId } = await context.params;
  const parsed = await readJsonPayload<{ profileId?: string; draft?: AiAnalyzeDraft }>(request);
  if (!parsed.ok) return parsed.response;
  try {
    const result = await analyzeQuestion(requestOwner(request), questionId, parsed.value.profileId, parsed.value.draft);
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI 分析失败";
    return Response.json({ error: message }, { status: message === "题目不存在" ? 404 : 502 });
  }
}
