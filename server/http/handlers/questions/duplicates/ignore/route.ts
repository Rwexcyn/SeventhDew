import { ignoreDuplicateGroup, unignoreDuplicateGroup } from "../../../../../../lib/question-dedup";
import { readJsonPayload } from "../../../../../../lib/request-payload";
import { requestOwner } from "../../../../../../lib/server";

/**
 * POST /api/questions/duplicates/ignore
 * 老师判定「这几道其实不是重复」，之后不再出现在查重结果里。
 * body: { ids: string[], action?: "ignore" | "unignore" }
 */
export async function POST(request: Request) {
  const parsed = await readJsonPayload<{ ids?: unknown; action?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const ids = Array.isArray(parsed.value.ids) ? parsed.value.ids.map(String).filter(Boolean) : [];
  if (!ids.length) return Response.json({ error: "缺少题目编号" }, { status: 400 });
  try {
    const ownerId = requestOwner(request);
    const outcome = parsed.value.action === "unignore"
      ? await unignoreDuplicateGroup(ownerId, ids)
      : await ignoreDuplicateGroup(ownerId, ids);
    return Response.json(outcome);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "操作失败" }, { status: 500 });
  }
}
