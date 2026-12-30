import { getSqlite } from "../../../../db";
import { ensureDatabase } from "../../../../db/bootstrap";
import { reconcileAllSetRoles } from "../../../../lib/set-recognition";
import { requestOwner } from "../../../../lib/server";


// 供导入面板「归入已有套」下拉使用：列出当前用户最近的套。
// 与试卷库页面读的是同一张 paper_sets 表，这里只回 id + 名称 + 文件数。
export async function GET(request: Request) {
  await ensureDatabase();
  const ownerId = requestOwner(request);
  const url = new URL(request.url);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 20));
  const sqlite = getSqlite();
  const sets = sqlite.prepare(
    `SELECT ps.id, ps.name, COUNT(d.id) AS fileCount
       FROM paper_sets ps
       LEFT JOIN documents d ON d.paper_set_id = ps.id AND d.source_removed_at IS NULL
      WHERE ps.owner_id = ?
      GROUP BY ps.id
      ORDER BY ps.created_at DESC
      LIMIT ?`,
  ).all(ownerId, limit) as Array<{ id: string; name: string; fileCount: number }>;
  return Response.json({ sets });
}

// 批量无损纠偏：由工作台或客户端显式触发，一次性纠正多套的原卷/解析角色与配对关系。
export async function PATCH(request: Request) {
  const raw = await request.json().catch(() => null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return Response.json({ error: "请求体必须为 JSON 对象" }, { status: 400 });
  }
  const payload = raw as { action?: unknown; setIds?: unknown };
  if (payload.action !== "reconcile_roles") {
    return Response.json({ error: "不支持的批量操作" }, { status: 400 });
  }
  let setIds: string[] | undefined;
  if (payload.setIds !== undefined) {
    if (
      !Array.isArray(payload.setIds)
      || payload.setIds.length === 0
      || payload.setIds.length > 200
      || payload.setIds.some((id) => typeof id !== "string" || !id.trim())
    ) {
      return Response.json({ error: "setIds 必须为 1–200 项非空字符串数组" }, { status: 400 });
    }
    setIds = payload.setIds.map((id) => id.trim());
  }
  try {
    return Response.json(await reconcileAllSetRoles(requestOwner(request), setIds));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "批量角色纠偏失败" }, { status: 400 });
  }
}
