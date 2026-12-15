import { analyzeSet } from "../../../../../services/question-ai-analyze";
import { readJsonPayload } from "../../../../../../lib/request-payload";
import { requestOwner } from "../../../../../../lib/server";

export async function POST(request: Request, context: { params: Promise<{ setId: string }> }) {
  const { setId } = await context.params;
  const parsed = await readJsonPayload<{ profileId?: string; numbers?: string[] }>(request);
  if (!parsed.ok) return parsed.response;
  try {
    const result = await analyzeSet(requestOwner(request), setId, parsed.value.profileId, parsed.value.numbers);
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI 分析失败";
    return Response.json({ error: message }, { status: message === "试卷不存在" ? 404 : 502 });
  }
}
