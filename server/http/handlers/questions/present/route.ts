import { getSqlite } from "../../../../../db";
import { ensureDatabase } from "../../../../../db/bootstrap";
import { recordQuestionPresentations } from "../../../../../lib/question-usage";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";

/**
 * POST /api/questions/present { ids: string[], title?: string, className?: string }
 * 记录课堂投屏讲评履历，自动并入防撞题使用记录。
 */
export async function POST(request: Request) {
  await ensureDatabase();
  const parsed = await readJsonPayload<{ ids?: unknown; title?: unknown; className?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const ids = Array.isArray(parsed.value.ids)
    ? parsed.value.ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100).slice(0, 200)
    : [];
  if (!ids.length) return Response.json({ recorded: 0 });
  const title = typeof parsed.value.title === "string" ? parsed.value.title : "课堂投屏讲评";
  const className = typeof parsed.value.className === "string" ? parsed.value.className : null;
  try {
    const recorded = recordQuestionPresentations(getSqlite(), requestOwner(request), ids, { title, className });
    return Response.json({ recorded });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "记录投屏履历失败" }, { status: 500 });
  }
}
