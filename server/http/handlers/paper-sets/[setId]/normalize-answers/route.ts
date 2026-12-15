import { normalizeSetAnswers } from "../../../../../../lib/answer-normalize";
import { readJsonPayload } from "../../../../../../lib/request-payload";
import { requestOwner } from "../../../../../../lib/server";

/** 按题型规整一套里所有题的答案，并把高把握的题直接入库。 */
export async function POST(request: Request, context: { params: Promise<{ setId: string }> }) {
  const { setId } = await context.params;
  const parsed = await readJsonPayload<{ profileId?: string }>(request);
  if (!parsed.ok) return parsed.response;
  try {
    const outcomes = await normalizeSetAnswers(requestOwner(request), setId, parsed.value.profileId);
    return Response.json({
      total: outcomes.length,
      autoApproved: outcomes.filter((item) => item.confident).length,
      needsReview: outcomes.filter((item) => !item.confident).length,
      items: outcomes.map((item) => ({ number: item.number, type: item.type, confident: item.confident, reason: item.reason })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "答案规整失败";
    return Response.json({ error: message }, { status: 502 });
  }
}
