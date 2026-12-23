import { requestEducationScope } from "../../../../../lib/education-scope";
import { requestOwner } from "../../../../../lib/server";
import { getStudioContext } from "../../../../../lib/question-studio-workflow";

export async function GET(request: Request) {
  try {
    const ownerId = requestOwner(request);
    const scope = requestEducationScope(request);
    const url = new URL(request.url);
    const subject = url.searchParams.get("subject")?.trim() || scope.subject;
    const stage = url.searchParams.get("stage")?.trim() || scope.stage;
    const payload = await getStudioContext(ownerId, { subject, stage });
    return Response.json(payload, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "命题工坊上下文加载失败" },
      { status: 500 },
    );
  }
}
