import { markQuestions } from "../../../../../lib/wrong-book";
import { requestOwner } from "../../../../../lib/server";
import { readJsonPayload } from "../../../../../lib/request-payload";

/**
 * POST /api/questions/wrong-mark  { ids: string[], marked: boolean }
 * 标记或取消标记错题（自己的错题本）。
 */
export async function POST(request: Request) {
  const parsed = await readJsonPayload<{ ids?: unknown; marked?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const ids = Array.isArray(parsed.value.ids)
    ? parsed.value.ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100).slice(0, 500)
    : [];
  if (!ids.length) return Response.json({ error: "请先选择题目" }, { status: 400 });
  const marked = parsed.value.marked !== false;
  try {
    const changed = markQuestions(requestOwner(request), ids, marked);
    return Response.json({ changed, marked });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "标记失败" }, { status: 500 });
  }
}
