import "server-only";
import { getSqlite, prepareCached } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import {
  defaultEducationScope,
  documentStageSql,
  hasEducationScopeCookie,
  normalizeEducationScope,
  scopeFromCookieHeader,
  type EducationScope,
} from "./education-scope";

/**
 * 服务端确定首屏学段/学科：
 * 1. 用户已选过（cookie 存在）→ 严格遵循 cookie；
 * 2. 新环境还没有 cookie → 如果默认「初中·数学」有数据就用默认，否则自动切到数据最多的学段/学科，
 *    避免新浏览器或桌面壳打开时直接落到「0 道题」空状态。
 */
export function resolveInitialEducationScope(ownerId: string, cookie: string | null): EducationScope {
  if (hasEducationScopeCookie(cookie)) return scopeFromCookieHeader(cookie);
  const sqlite = getSqlite();
  const rows = prepareCached(
    sqlite,
    `SELECT COALESCE(NULLIF(d.subject, ''), '数学') AS subject,
            (${documentStageSql("d")}) AS stage,
            COUNT(q.id) AS questionCount,
            COUNT(DISTINCT d.id) AS documentCount
       FROM documents d
       LEFT JOIN questions q ON q.document_id = d.id
      WHERE d.owner_id = ? AND d.source_removed_at IS NULL
        AND COALESCE(d.source_role, 'paper') = 'paper'
      GROUP BY 1, 2
      ORDER BY questionCount DESC, documentCount DESC`,
  ).all(ownerId) as Array<{ subject: string; stage: string; questionCount: number; documentCount: number }>;
  if (!rows.length) return { ...defaultEducationScope };
  const hasDefault = rows.some(
    (row) => row.subject === defaultEducationScope.subject && row.stage === defaultEducationScope.stage,
  );
  if (hasDefault) return { ...defaultEducationScope };
  return normalizeEducationScope({ subject: rows[0].subject, stage: rows[0].stage });
}

export async function resolveRequestEducationScope(ownerId: string, request: Request): Promise<EducationScope> {
  await ensureDatabase();
  const params = new URL(request.url).searchParams;
  const fallback = resolveInitialEducationScope(ownerId, request.headers.get("cookie"));
  return normalizeEducationScope({
    subject: params.get("subject") ?? fallback.subject,
    stage: params.get("stage") ?? fallback.stage,
  });
}
