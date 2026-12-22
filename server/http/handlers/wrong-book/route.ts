import { requestEducationScope } from "../../../../lib/education-scope";
import {
  getSelfMarkedQuestions,
  getStudentWrongQuestions,
  getWrongBookGroups,
  getWrongBookStats,
  PRESET_WRONG_GROUPS,
} from "../../../../lib/wrong-book";
import { requestOwner } from "../../../../lib/server";

/**
 * GET /api/wrong-book?mode=self|student&group=...
 * self：自己标记的错题（支持分层/学生分组）；student：批改数据的错题聚合。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") === "student" ? "student" : "self";
  const group = url.searchParams.get("group") ?? undefined;
  const tag = url.searchParams.get("tag") ?? undefined;
  const scope = requestEducationScope(request);
  const limit = Number(url.searchParams.get("limit")) || undefined;
  try {
    const ownerId = requestOwner(request);
    const [questions, stats, groups] = await Promise.all([
      mode === "student"
        ? getStudentWrongQuestions(ownerId, { scope, tag, limit })
        : getSelfMarkedQuestions(ownerId, { scope, group, tag, limit }),
      getWrongBookStats(ownerId, scope),
      getWrongBookGroups(ownerId, scope),
    ]);
    return Response.json(
      { mode, questions, stats, groups, presetGroups: PRESET_WRONG_GROUPS },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "错题本读取失败" }, { status: 500 });
  }
}
