import "server-only";
import { getSqlite, prepareCached } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { documentScopeSql, type EducationScope } from "./education-scope";
import {
  buildKnowledgeStarMap,
  type KnowledgeStarMapData,
  type StarSampleQuestion,
  type TagCoOccurrence,
  type TagStarStats,
} from "./knowledge-map";
import type { QuestionDifficulty } from "./types";

type RawTagAggRow = {
  name: string;
  totalCount: number;
  wrongCount: number;
  variationCount: number;
  hardCount: number;
  recentCount: number;
};

type RawSampleRow = {
  tagName: string;
  id: string;
  number: string;
  type: string;
  stem: string;
  difficulty: string | null;
  markedWrong: number;
  documentName: string;
};

type RawCoOccurRow = {
  a: string;
  b: string;
  count: number;
};

export async function getKnowledgeMapData(
  ownerId: string,
  scope: EducationScope,
): Promise<KnowledgeStarMapData> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(scope);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400 * 1000).toISOString();

  const aggRows = prepareCached(
    sqlite,
    `SELECT t.name AS name,
            COUNT(DISTINCT q.id) AS totalCount,
            SUM(CASE WHEN COALESCE(q.marked_wrong, 0) = 1 THEN 1 ELSE 0 END) AS wrongCount,
            SUM(CASE WHEN q.parent_question_id IS NOT NULL AND TRIM(q.parent_question_id) != '' THEN 1 ELSE 0 END) AS variationCount,
            SUM(CASE WHEN q.difficulty IN ('hard', 'challenge') THEN 1 ELSE 0 END) AS hardCount,
            SUM(CASE WHEN COALESCE(q.updated_at, q.created_at) >= ? THEN 1 ELSE 0 END) AS recentCount
       FROM question_tags qt
       JOIN tags t ON t.id = qt.tag_id
       JOIN questions q ON q.id = qt.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved'${filter.sql}
      GROUP BY t.name
      ORDER BY totalCount DESC, t.name ASC`,
  ).all(thirtyDaysAgo, ownerId, ...filter.params) as RawTagAggRow[];

  // Fetch up to 4 representative preview questions per tag using a window function
  const sampleRows = prepareCached(
    sqlite,
    `WITH ranked AS (
       SELECT t.name AS tagName, q.id, q.number, q.type, q.stem, q.difficulty,
              COALESCE(q.marked_wrong, 0) AS markedWrong, d.name AS documentName,
              ROW_NUMBER() OVER (
                PARTITION BY t.name
                ORDER BY COALESCE(q.marked_wrong, 0) DESC, q.updated_at DESC, q.id DESC
              ) AS rn
         FROM question_tags qt
         JOIN tags t ON t.id = qt.tag_id
         JOIN questions q ON q.id = qt.question_id
         JOIN documents d ON d.id = q.document_id
        WHERE d.owner_id = ? AND q.status = 'approved'${filter.sql}
     )
     SELECT tagName, id, number, type, stem, difficulty, markedWrong, documentName
       FROM ranked
      WHERE rn <= 4`,
  ).all(ownerId, ...filter.params) as RawSampleRow[];

  const samplesByTag = new Map<string, StarSampleQuestion[]>();
  for (const row of sampleRows) {
    const list = samplesByTag.get(row.tagName);
    const sample: StarSampleQuestion = {
      id: row.id,
      number: row.number,
      type: row.type,
      stem: row.stem.slice(0, 140),
      difficulty: (row.difficulty as QuestionDifficulty | null) ?? null,
      markedWrong: Boolean(row.markedWrong),
      documentName: row.documentName,
    };
    if (list) list.push(sample);
    else samplesByTag.set(row.tagName, [sample]);
  }

  // Co-occurrence links between tags appearing on the same question
  const coRows = prepareCached(
    sqlite,
    `SELECT t1.name AS a, t2.name AS b, COUNT(*) AS count
       FROM question_tags qt1
       JOIN question_tags qt2 ON qt1.question_id = qt2.question_id AND qt1.tag_id < qt2.tag_id
       JOIN tags t1 ON t1.id = qt1.tag_id
       JOIN tags t2 ON t2.id = qt2.tag_id
       JOIN questions q ON q.id = qt1.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved'${filter.sql}
      GROUP BY t1.name, t2.name
     HAVING COUNT(*) >= 1
      ORDER BY count DESC
      LIMIT 60`,
  ).all(ownerId, ...filter.params) as RawCoOccurRow[];

  const tags: TagStarStats[] = aggRows.map((row) => ({
    name: row.name,
    totalCount: Number(row.totalCount) || 0,
    wrongCount: Number(row.wrongCount) || 0,
    variationCount: Number(row.variationCount) || 0,
    hardCount: Number(row.hardCount) || 0,
    recentCount: Number(row.recentCount) || 0,
    sampleQuestions: samplesByTag.get(row.name) ?? [],
  }));

  const coOccurrences: TagCoOccurrence[] = coRows.map((row) => ({
    a: row.a,
    b: row.b,
    count: Number(row.count) || 0,
  }));

  return buildKnowledgeStarMap({
    subject: scope.subject,
    stage: scope.stage,
    tags,
    coOccurrences,
  });
}
