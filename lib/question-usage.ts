import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { prepareCached } from "./sqlite-cache.ts";
import type { QuestionUsage } from "./types";

export type QuestionUsageSummary = {
  lastUsed: QuestionUsage | null;
  count: number;
  history: QuestionUsage[];
};

const presentationsTableReady = new WeakMap<Database.Database, boolean>();

function hasPresentationsTable(db: Database.Database) {
  if (presentationsTableReady.get(db)) return true;
  const row = prepareCached(db, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'question_presentations'").get();
  if (row) {
    presentationsTableReady.set(db, true);
    return true;
  }
  return false;
}

const USAGE_WITH_PRESENTATIONS_SQL = `
  WITH target_ids AS MATERIALIZED (SELECT DISTINCT value AS id FROM json_each(?))
  SELECT pi.question_id AS questionId, p.id AS paperId, p.title AS paperTitle,
         p.created_at AS usedAt, NULL AS className, 0 AS priority, 'paper' AS kind
    FROM target_ids ti
    CROSS JOIN paper_items pi ON pi.question_id = ti.id
    CROSS JOIN papers p ON p.id = pi.paper_id
   WHERE p.owner_id = ?
  UNION ALL
  SELECT ai.question_id AS questionId, a.paper_id AS paperId, a.title AS paperTitle,
         a.created_at AS usedAt, c.name AS className, 1 AS priority, 'assignment' AS kind
    FROM target_ids ti
    CROSS JOIN assignment_items ai ON ai.question_id = ti.id
    JOIN assignments a ON a.id = ai.assignment_id
    LEFT JOIN assignment_classes ac ON ac.assignment_id = a.id
    LEFT JOIN teaching_classes c ON c.id = ac.class_id AND c.owner_id = a.owner_id
   WHERE a.owner_id = ?
  UNION ALL
  SELECT qp.question_id AS questionId, '' AS paperId,
         COALESCE(NULLIF(qp.title, ''), '课堂投屏讲评') AS paperTitle,
         qp.presented_at AS usedAt, qp.class_name AS className, 2 AS priority, 'presentation' AS kind
    FROM target_ids ti
    CROSS JOIN question_presentations qp ON qp.owner_id = ? AND qp.question_id = ti.id
  ORDER BY 4 DESC, 6 DESC`;

const USAGE_WITHOUT_PRESENTATIONS_SQL = `
  WITH target_ids AS MATERIALIZED (SELECT DISTINCT value AS id FROM json_each(?))
  SELECT pi.question_id AS questionId, p.id AS paperId, p.title AS paperTitle,
         p.created_at AS usedAt, NULL AS className, 0 AS priority, 'paper' AS kind
    FROM target_ids ti
    CROSS JOIN paper_items pi ON pi.question_id = ti.id
    CROSS JOIN papers p ON p.id = pi.paper_id
   WHERE p.owner_id = ?
  UNION ALL
  SELECT ai.question_id AS questionId, a.paper_id AS paperId, a.title AS paperTitle,
         a.created_at AS usedAt, c.name AS className, 1 AS priority, 'assignment' AS kind
    FROM target_ids ti
    CROSS JOIN assignment_items ai ON ai.question_id = ti.id
    JOIN assignments a ON a.id = ai.assignment_id
    LEFT JOIN assignment_classes ac ON ac.assignment_id = a.id
    LEFT JOIN teaching_classes c ON c.id = ac.class_id AND c.owner_id = a.owner_id
   WHERE a.owner_id = ?
  ORDER BY 4 DESC, 6 DESC`;

export function questionUsageDetails(db: Database.Database, ownerId: string, ids: string[]) {
  const result = new Map<string, QuestionUsageSummary>();
  if (!ids.length) return result;
  const idsJson = JSON.stringify(ids);
  const includePresentations = hasPresentationsTable(db);
  const rows = (includePresentations
    ? prepareCached(db, USAGE_WITH_PRESENTATIONS_SQL).all(idsJson, ownerId, ownerId, ownerId)
    : prepareCached(db, USAGE_WITHOUT_PRESENTATIONS_SQL).all(idsJson, ownerId, ownerId)
  ) as Array<QuestionUsage & { questionId: string; kind: "paper" | "assignment" | "presentation" }>;

  for (const row of rows) {
    const entry: QuestionUsage = {
      paperId: row.paperId,
      paperTitle: row.paperTitle,
      usedAt: row.usedAt,
      className: row.className,
      kind: row.kind,
    };
    const existing = result.get(row.questionId);
    if (!existing) {
      result.set(row.questionId, { lastUsed: entry, count: 1, history: [entry] });
    } else {
      existing.count += 1;
      if (existing.history.length < 5) existing.history.push(entry);
    }
  }
  return result;
}

export function questionUsage(db: Database.Database, ownerId: string, ids: string[]) {
  const details = questionUsageDetails(db, ownerId, ids);
  const result = new Map<string, QuestionUsage>();
  for (const [id, summary] of details) {
    if (summary.lastUsed) result.set(id, summary.lastUsed);
  }
  return result;
}

export function recentUseClause(days: number | undefined, ownerId: string, now = Date.now(), db?: Database.Database) {
  if (!days || !Number.isFinite(days) || days < 1) return { sql: "", params: [] as string[] };
  const cutoff = new Date(now - Math.min(3650, days) * 86400000).toISOString();
  const includePresentations = db ? hasPresentationsTable(db) : true;
  if (!includePresentations) {
    return {
      sql: `NOT EXISTS (SELECT 1 FROM paper_items upi JOIN papers up ON up.id=upi.paper_id WHERE upi.question_id=q.id AND up.owner_id=? AND up.created_at>=?)
        AND NOT EXISTS (SELECT 1 FROM assignment_items uai JOIN assignments ua ON ua.id=uai.assignment_id WHERE uai.question_id=q.id AND ua.owner_id=? AND ua.created_at>=?)`,
      params: [ownerId, cutoff, ownerId, cutoff],
    };
  }
  return {
    sql: `NOT EXISTS (SELECT 1 FROM paper_items upi JOIN papers up ON up.id=upi.paper_id WHERE upi.question_id=q.id AND up.owner_id=? AND up.created_at>=?)
      AND NOT EXISTS (SELECT 1 FROM assignment_items uai JOIN assignments ua ON ua.id=uai.assignment_id WHERE uai.question_id=q.id AND ua.owner_id=? AND ua.created_at>=?)
      AND NOT EXISTS (SELECT 1 FROM question_presentations uqp WHERE uqp.question_id=q.id AND uqp.owner_id=? AND uqp.presented_at>=?)`,
    params: [ownerId, cutoff, ownerId, cutoff, ownerId, cutoff],
  };
}

/** 记录课堂投屏讲评履历（同题 20 分钟内同标题自动去重，避免老师反复点开刷爆次数）。 */
export function recordQuestionPresentations(
  db: Database.Database,
  ownerId: string,
  questionIds: string[],
  options: { title?: string; className?: string | null; presentedAt?: string } = {},
) {
  const uniqueIds = Array.from(new Set(questionIds.map((id) => id.trim()).filter(Boolean))).slice(0, 200);
  if (!uniqueIds.length || !hasPresentationsTable(db)) return 0;
  const presentedAt = options.presentedAt ?? new Date().toISOString();
  const dedupCutoff = new Date(Date.parse(presentedAt) - 20 * 60_000).toISOString();
  const title = (options.title ?? "课堂投屏讲评").trim().slice(0, 120) || "课堂投屏讲评";
  const className = options.className?.trim().slice(0, 60) || null;

  const owned = new Set(
    (prepareCached(
      db,
      `SELECT q.id
         FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
         CROSS JOIN questions q ON q.id = ti.id
         JOIN documents d ON d.id = q.document_id
        WHERE d.owner_id = ?`,
    ).all(JSON.stringify(uniqueIds), ownerId) as Array<{ id: string }>).map((row) => row.id),
  );
  const recentCheck = prepareCached(
    db,
    `SELECT 1 FROM question_presentations
      WHERE owner_id = ? AND question_id = ? AND title = ? AND presented_at >= ? LIMIT 1`,
  );
  const insert = prepareCached(
    db,
    `INSERT INTO question_presentations (id, owner_id, question_id, title, class_name, presented_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  let inserted = 0;
  const run = db.transaction(() => {
    for (const questionId of uniqueIds) {
      if (!owned.has(questionId)) continue;
      if (recentCheck.get(ownerId, questionId, title, dedupCutoff)) continue;
      insert.run(randomUUID(), ownerId, questionId, title, className, presentedAt);
      inserted += 1;
    }
  });
  run();
  return inserted;
}
