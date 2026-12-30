import { enqueueDocumentExtraction, kickExtractionQueue, setExtractionQueuePaused } from "../../../../../../lib/extraction-queue";
import { requestOwner } from "../../../../../../lib/server";


export async function POST(request: Request, context: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await context.params;
  const payload = await request.json().catch(() => ({})) as { profileId?: string; retry?: boolean };
  const ownerId = requestOwner(request);
  try {
    // 用户在页面手动点击「重新识别整卷」时，明确意图立即开始处理，自动解除之前的全局暂停熔断。
    await setExtractionQueuePaused(ownerId, false);
    const job = await enqueueDocumentExtraction({
      ownerId,
      documentId,
      profileId: payload.profileId,
      retry: payload.retry,
    });
    void kickExtractionQueue();
    return Response.json({ job }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "无法加入识别队列";
    return Response.json({ error: message }, { status: /不存在/.test(message) ? 404 : 400 });
  }
}
