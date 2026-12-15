import { generateMissingAnalysis } from "../../../../../../lib/answer-generation";
import { readJsonPayload } from "../../../../../../lib/request-payload";
import { requestOwner } from "../../../../../../lib/server";


export async function POST(request: Request, context: { params: Promise<{ setId: string }> }) {
  const { setId } = await context.params;
  const payload = await readJsonPayload<{ profileId?: string }>(request);
  if (!payload.ok) return payload.response;
  const ownerId = requestOwner(request);
  try {
    const result = await generateMissingAnalysis(ownerId, setId, payload.value.profileId);
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "生成解析失败";
    const status = /不存在|模型/.test(message) ? 404 : 500;
    return Response.json({ error: message }, { status });
  }
}
