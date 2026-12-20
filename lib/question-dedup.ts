import "server-only";
import { createHash } from "node:crypto";
import { getSqlite } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { documentScopeSql, type EducationScope } from "./education-scope";

/**
 * 题目查重：精确（题干归一化后哈希相同）+ 近似（数字归一化后哈希相同）。
 * 归一化只消掉「排版噪声」——空白、标点、全角半角、LaTeX 包裹差异，
 * 不改题意，所以同一道题的不同排版能命中。
 */

const FULL_WIDTH_OFFSET = 0xfee0;

export function normalizeStem(stem: string) {
  if (!stem) return "";
  return stem
    // 全角转半角
    .replace(/[\uff01-\uff5e]/g, (char) => String.fromCharCode(char.charCodeAt(0) - FULL_WIDTH_OFFSET))
    .replace(/\u3000/g, " ")
    // 去掉题号前缀，如 “1.” “1、” “（1）” “第1题”
    .replace(/^\s*(第\s*\d+\s*题|[（(]?\s*\d{1,3}\s*[.、．)）])\s*/, "")
    // LaTeX 装饰：$ 包裹、\left \right、\mathrm 不影响题意
    .replace(/\\left|\\right|\\displaystyle|\\mathrm|\\textstyle/g, "")
    .replace(/[${}]/g, "")
    // 标点与空白统一
    .replace(/[\s\u00a0]+/g, "")
    .replace(/[，,。.、；;：:！!？?"'“”‘’（）()【】[\]《》<>·~～\-—_]/g, "")
    .toLowerCase();
}

/** 近似形状：数字统一成占位符，“同型不同数”的题落到同一组。 */
export function stemShape(stem: string) {
  return normalizeStem(stem).replace(/\d+(\.\d+)?/g, "#");
}

/**
 * 把选项数组归一化成可比较的字符串。
 * 选择题/判断题的选项本身就是题目的一部分——题干一模一样、选项不同，是两道不同的题，
 * 不能算重复。所以指纹必须把选项（含文字）一起算进去。
 */
export function normalizeOptions(optionsJson: string | null | undefined): string {
  if (!optionsJson) return "";
  try {
    const parsed = JSON.parse(optionsJson) as unknown;
    if (!Array.isArray(parsed)) return normalizeStem(String(parsed));
    return parsed
      .map((option) => {
        const item = option as { key?: unknown; content?: unknown };
        const key = String(item.key ?? "").trim().toUpperCase();
        const content = normalizeStem(String(item.content ?? ""));
        return `${key}=${content}`;
      })
      // 键顺序不参与比较：A/B 换了位置但内容相同，仍是同一组选项
      .sort()
      .join("|");
  } catch {
    return normalizeStem(optionsJson);
  }
}

export function hashOf(value: string) {
  return value ? createHash("sha256").update(value).digest("hex") : null;
}

/** 精确指纹 = 题干 + 选项，两者都一致才算同一道题。 */
export function contentHashOf(stem: string, optionsJson?: string | null) {
  const stemPart = normalizeStem(stem);
  if (!stemPart) return null;
  const optionsPart = normalizeOptions(optionsJson);
  return hashOf(optionsPart ? `${stemPart}##${optionsPart}` : stemPart);
}

/** 近似形状 = 数字占位后的题干 + 选项形状。选项也占位，这样「同型不同数」仍能命中。 */
export function shapeOf(stem: string, optionsJson?: string | null) {
  const stemPart = stemShape(stem);
  if (!stemPart) return "";
  const optionsPart = normalizeOptions(optionsJson).replace(/\d+(\.\d+)?/g, "#");
  return optionsPart ? `${stemPart}##${optionsPart}` : stemPart;
}

type HashRow = { id: string; stem: string; optionsJson: string | null; contentHash: string | null };

/**
 * 按需补齐/校正内容哈希。查重是低频操作，回填放在这里而不是侵入全部写入路径：
 * 历史数据、Excel 导入、AI 生成题都能被覆盖，且无需改 4 处 INSERT。
 *
 * 注意：指纹算法加入选项后，旧 content_hash 全部失效（会让「题干同、选项不同」误判重复），
 * 所以这里不做「有值就跳过」，而是每次都按当前算法重算并覆盖。
 */
export async function backfillContentHashes(ownerId: string, scope?: EducationScope, force = false) {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(scope);
  const missingClause = force ? "" : " AND (q.content_hash IS NULL OR q.content_hash = '')";
  const rows = sqlite.prepare(
    `SELECT q.id AS id, q.stem AS stem, q.options_json AS optionsJson, q.content_hash AS contentHash
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved'
        AND COALESCE(d.source_role, 'paper') = 'paper'${missingClause}${filter.sql}`,
  ).all(ownerId, ...filter.params) as HashRow[];
  if (!rows.length) return 0;
  const update = sqlite.prepare("UPDATE questions SET content_hash = ? WHERE id = ?");
  let changed = 0;
  const run = sqlite.transaction((items: HashRow[]) => {
    for (const item of items) {
      const hash = contentHashOf(item.stem, item.optionsJson);
      if (!hash || hash === item.contentHash) continue;
      update.run(hash, item.id);
      changed += 1;
    }
  });
  run(rows);
  return changed;
}

export type DuplicateQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  /** 选项 JSON（[{"key":"A","content":"..."}]），审核对比时要一起看 */
  optionsJson?: string | null;
  answer: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  status: string;
  createdAt: string;
};

export type DuplicateGroup = {
  key: string;
  kind: "exact" | "near";
  /** 精确重复时是内容哈希；近似重复时是形状哈希。 */
  fingerprint: string;
  count: number;
  questions: DuplicateQuestion[];
};

export type DuplicateReport = {
  kind: "exact" | "near";
  groups: DuplicateGroup[];
  scanned: number;
  duplicateGroupCount: number;
  duplicateQuestionCount: number;
  /** 可清理的多余份数（每组保留一份）。 */
  removableCount: number;
  backfilled: number;
};

const selectFields = `q.id AS id, q.number AS number, q.type AS type, q.stem AS stem,
  q.options_json AS optionsJson,
  q.answer AS answer, q.document_id AS documentId, q.page_number AS pageNumber,
  q.status AS status, q.created_at AS createdAt, d.name AS documentName`;

export async function findDuplicateQuestions(
  ownerId: string,
  options: { scope?: EducationScope; kind?: "exact" | "near"; limit?: number } = {},
): Promise<DuplicateReport> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const kind = options.kind === "near" ? "near" : "exact";
  const backfilled = await backfillContentHashes(ownerId, options.scope);
  const filter = documentScopeSql(options.scope);
  // 未传 limit 时全量扫描当前学段全部已入库原卷题目，避免超过 800 题后漏扫早期旧题。
  const explicitLimit = typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit > 0
    ? Math.max(1, Math.floor(options.limit))
    : null;

  if (kind === "exact") {
    const scannedRow = sqlite.prepare(
      `SELECT COUNT(*) AS n
         FROM questions q JOIN documents d ON d.id = q.document_id
        WHERE d.owner_id = ? AND q.status = 'approved'
          AND COALESCE(d.source_role, 'paper') = 'paper'${filter.sql}`,
    ).get(ownerId, ...filter.params) as { n: number };
    const limitClause = explicitLimit ? "\n        LIMIT ?" : "";
    const queryParams = explicitLimit
      ? [ownerId, ...filter.params, ownerId, ...filter.params, explicitLimit]
      : [ownerId, ...filter.params, ownerId, ...filter.params];
    const rows = sqlite.prepare(
      `SELECT ${selectFields}, q.content_hash AS hash
         FROM questions q JOIN documents d ON d.id = q.document_id
        WHERE d.owner_id = ? AND q.status = 'approved'
          AND COALESCE(d.source_role, 'paper') = 'paper'${filter.sql}
          AND q.content_hash IS NOT NULL AND q.content_hash <> ''
          AND q.content_hash IN (
            SELECT content_hash FROM questions q2 JOIN documents d2 ON d2.id = q2.document_id
             WHERE d2.owner_id = ? AND q2.status = 'approved'
               AND COALESCE(d2.source_role, 'paper') = 'paper'${documentScopeSql(options.scope, "d2").sql}
               AND q2.content_hash IS NOT NULL AND q2.content_hash <> ''
             GROUP BY q2.content_hash HAVING COUNT(*) > 1)
        ORDER BY q.content_hash, d.created_at DESC, q.page_number, CAST(q.number AS INTEGER)${limitClause}`,
    ).all(...queryParams) as Array<DuplicateQuestion & { hash: string }>;
    const buckets = new Map<string, DuplicateQuestion[]>();
    for (const row of rows) {
      const { hash, optionsJson: _optionsJson, ...question } = row;
      const list = buckets.get(hash) ?? [];
      list.push(question);
      buckets.set(hash, list);
    }
    const groups: DuplicateGroup[] = [];
    for (const [hash, list] of buckets) {
      if (list.length < 2) continue;
      groups.push({ key: hash.slice(0, 12), kind: "exact", fingerprint: hash.slice(0, 12), count: list.length, questions: list });
    }
    groups.sort((a, b) => b.count - a.count);
    const scanned = explicitLimit ? Math.min(scannedRow.n, explicitLimit) : scannedRow.n;
    return summarize(kind, filterIgnored(ownerId, groups), scanned, backfilled);
  }

  // 近似：拉取当前学段全部已入库原卷题目，在内存里按形状分组。
  const nearLimitClause = explicitLimit ? "\n      LIMIT ?" : "";
  const nearParams = explicitLimit ? [ownerId, ...filter.params, explicitLimit] : [ownerId, ...filter.params];
  const rows = sqlite.prepare(
    `SELECT ${selectFields}
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved'
        AND COALESCE(d.source_role, 'paper') = 'paper'${filter.sql}
      ORDER BY d.created_at DESC, q.page_number, CAST(q.number AS INTEGER)${nearLimitClause}`,
  ).all(...nearParams) as DuplicateQuestion[];
  const buckets = new Map<string, DuplicateQuestion[]>();
  for (const row of rows) {
    const shape = shapeOf(row.stem, row.optionsJson);
    if (shape.length < 8) continue; // 太短的题干近似无意义
    const list = buckets.get(shape) ?? [];
    list.push(row);
    buckets.set(shape, list);
  }
  const groups: DuplicateGroup[] = [];
  for (const [shape, list] of buckets) {
    if (list.length < 2) continue;
    groups.push({ key: hashOf(shape)?.slice(0, 12) ?? shape.slice(0, 12), kind: "near", fingerprint: shape.slice(0, 40), count: list.length, questions: list });
  }
  groups.sort((a, b) => b.count - a.count);
  return summarize(kind, filterIgnored(ownerId, groups), rows.length, backfilled);
}

/** 去掉老师已判定「不重复」的组。 */
function filterIgnored(ownerId: string, groups: DuplicateGroup[]) {
  const ignored = getIgnoredGroupKeys(ownerId);
  if (!ignored.size) return groups;
  return groups.filter((group) => !ignored.has(groupIgnoreKey(group.questions.map((question) => question.id))));
}


/** 一组题目的「签字」：题目 id 排序后拼起来，用来说明「这一组已经被判为不重复」。 */
export function groupIgnoreKey(questionIds: string[]) {
  return createHash("sha256").update([...questionIds].sort().join(",")).digest("hex").slice(0, 32);
}

/** 读取已被老师标记为「不重复」的组签字。 */
export function getIgnoredGroupKeys(ownerId: string): Set<string> {
  const rows = getSqlite().prepare("SELECT pair_key AS key FROM duplicate_ignores WHERE owner_id = ?")
    .all(ownerId) as Array<{ key: string }>;
  return new Set(rows.map((row) => row.key));
}

/** 标记某组「不是重复」。 */
export async function ignoreDuplicateGroup(ownerId: string, questionIds: string[]) {
  await ensureDatabase();
  if (!questionIds.length) return { ignored: 0 };
  const key = groupIgnoreKey(questionIds);
  getSqlite().prepare(
    "INSERT OR IGNORE INTO duplicate_ignores (owner_id, pair_key, created_at) VALUES (?, ?, ?)",
  ).run(ownerId, key, new Date().toISOString());
  return { ignored: 1, key };
}

/** 取消某组的「不重复」标记。 */
export async function unignoreDuplicateGroup(ownerId: string, questionIds: string[]) {
  await ensureDatabase();
  if (!questionIds.length) return { removed: 0 };
  const key = groupIgnoreKey(questionIds);
  const info = getSqlite().prepare("DELETE FROM duplicate_ignores WHERE owner_id = ? AND pair_key = ?").run(ownerId, key);
  return { removed: info.changes };
}

function summarize(kind: "exact" | "near", groups: DuplicateGroup[], scanned: number, backfilled: number): DuplicateReport {
  const duplicateQuestionCount = groups.reduce((total, group) => total + group.count, 0);
  return {
    kind,
    groups,
    scanned,
    duplicateGroupCount: groups.length,
    duplicateQuestionCount,
    removableCount: duplicateQuestionCount - groups.length,
    backfilled,
  };
}
