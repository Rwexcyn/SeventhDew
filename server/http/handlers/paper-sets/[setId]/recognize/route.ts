import { recognizeSet } from "../../../../../../lib/set-recognition";
import { readJsonPayload } from "../../../../../../lib/request-payload";
import { requestOwner } from "../../../../../../lib/server";


export async function POST(request: Request, context: { params: Promise<{ setId: string }> }) {
  const { setId } = await context.params;
  const payload = await readJsonPayload<{ profileId?: string }>(request);
  if (!payload.ok) return payload.response;
  const ownerId = requestOwner(request);
  try {
    const result = await recognizeSet(ownerId, setId, payload.value.profileId);
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "按套识别失败";
    // 这些都是「条件不满足」，不是服务端故障，用 400 让前端能直接展示原因
    const status = /不存在|缺少原卷|还没有识别出|还没有解析文档/.test(message) ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
}
