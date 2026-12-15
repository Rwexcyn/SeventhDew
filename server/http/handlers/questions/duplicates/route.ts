import { requestEducationScope } from "../../../../../lib/education-scope";
import { findDuplicateQuestions } from "../../../../../lib/question-dedup";
import { requestOwner } from "../../../../../lib/server";

/**
 * GET /api/questions/duplicates?kind=exact|near&limit=800
 * 返回重复题分组（每组保留一份，其余可清理）。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") === "near" ? "near" : "exact";
  try {
    const report = await findDuplicateQuestions(requestOwner(request), {
      scope: requestEducationScope(request),
      kind,
      limit: Number(url.searchParams.get("limit")) || undefined,
    });
    return Response.json(report, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "查重失败" }, { status: 500 });
  }
}
