import { getSqlite } from "../../../../db";
import { ensureDatabase } from "../../../../db/bootstrap";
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
