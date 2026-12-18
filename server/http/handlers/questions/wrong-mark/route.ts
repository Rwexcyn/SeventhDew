import { markQuestions } from "../../../../../lib/wrong-book";
import { requestOwner } from "../../../../../lib/server";
import { readJsonPayload } from "../../../../../lib/request-payload";

/**
 * POST /api/questions/wrong-mark  { ids: string[], marked: boolean, group?: string }
 * 标记或取消标记错题，并可选归入分层/学生分组（如 培优拔高 / 临界生提分 / 基础过关 / 自定义学生名）。
 */
export async function POST(request: Request) {
  const parsed = await readJsonPayload<{ ids?: unknown; marked?: unknown; group?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const ids = Array.isArray(parsed.value.ids)
    ? parsed.value.ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100).slice(0, 500)
    : [];
  if (!ids.length) return Response.json({ error: "请先选择题目" }, { status: 400 });
  const marked = parsed.value.marked !== false;
  const group = typeof parsed.value.group === "string" ? parsed.value.group : undefined;
  try {
    const changed = markQuestions(requestOwner(request), ids, marked, group);
    return Response.json({ changed, marked, group: group?.trim() ?? undefined });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "标记失败" }, { status: 500 });
  }
}
