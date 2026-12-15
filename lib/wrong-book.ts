import "server-only";
import { getSqlite } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { documentScopeSql, type EducationScope } from "./education-scope";

/**
 * 错题本两个来源：
 * 1) 自己标记（questions.marked_wrong）——无学生体系时的轻量用法；
 * 2) 学生错题（submission_scores.score < assignment_items.max_score）——批改数据的聚合视图，
 *    不新建表，直接复用已有作业批改链路。
 */

export type WrongQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  answer: string;
  analysis: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  markedWrong: number;
  wrongCount?: number;
  attemptCount?: number;
};

const plainSelect = `q.id AS id, q.number AS number, q.type AS type, q.stem AS stem,
  q.answer AS answer, q.analysis AS analysis, q.document_id AS documentId,
  q.page_number AS pageNumber, COALESCE(q.marked_wrong, 0) AS markedWrong, d.name AS documentName`;

export async function getSelfMarkedQuestions(
  ownerId: string,
  options: { scope?: EducationScope; limit?: number } = {},
): Promise<WrongQuestion[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(options.scope);
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
  return sqlite.prepare(
    `SELECT ${plainSelect}
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved' AND COALESCE(q.marked_wrong, 0) = 1${filter.sql}
      ORDER BY NULLIF(q.updated_at, '') DESC, d.created_at DESC, q.page_number
      LIMIT ?`,
  ).all(ownerId, ...filter.params, limit) as WrongQuestion[];
}

export async function getStudentWrongQuestions(
  ownerId: string,
  options: { scope?: EducationScope; limit?: number } = {},
): Promise<WrongQuestion[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(options.scope);
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
  return sqlite.prepare(
    `SELECT ${plainSelect},
       SUM(CASE WHEN ss.score < ai.max_score THEN 1 ELSE 0 END) AS wrongCount,
       COUNT(ss.submission_id) AS attemptCount
       FROM submission_scores ss
       JOIN submissions s ON s.id = ss.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN assignment_items ai ON ai.assignment_id = a.id AND ai.question_id = ss.question_id
       JOIN questions q ON q.id = ss.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE a.owner_id = ? AND s.status = 'graded'${filter.sql}
      GROUP BY q.id
      HAVING SUM(CASE WHEN ss.score < ai.max_score THEN 1 ELSE 0 END) > 0
      ORDER BY wrongCount DESC, attemptCount DESC
      LIMIT ?`,
  ).all(ownerId, ...filter.params, limit) as WrongQuestion[];
}

export type WrongBookStats = {
  selfMarked: number;
  studentWrong: number;
  affectedStudents: number;
  gradedSubmissions: number;
};

export async function getWrongBookStats(ownerId: string, scope?: EducationScope): Promise<WrongBookStats> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(scope);
  const selfMarked = (sqlite.prepare(
    `SELECT COUNT(*) AS total FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved' AND COALESCE(q.marked_wrong, 0) = 1${filter.sql}`,
  ).get(ownerId, ...filter.params) as { total: number }).total;

  const studentWrong = (sqlite.prepare(
    `SELECT COUNT(DISTINCT ss.question_id) AS total
       FROM submission_scores ss
       JOIN submissions s ON s.id = ss.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN assignment_items ai ON ai.assignment_id = a.id AND ai.question_id = ss.question_id
       JOIN questions q ON q.id = ss.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE a.owner_id = ? AND s.status = 'graded' AND ss.score < ai.max_score${filter.sql}`,
  ).get(ownerId, ...filter.params) as { total: number }).total;

  const affected = sqlite.prepare(
    `SELECT COUNT(DISTINCT s.student_id) AS total, COUNT(DISTINCT s.id) AS graded
       FROM submission_scores ss
       JOIN submissions s ON s.id = ss.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN assignment_items ai ON ai.assignment_id = a.id AND ai.question_id = ss.question_id
      WHERE a.owner_id = ? AND s.status = 'graded' AND ss.score < ai.max_score`,
  ).get(ownerId) as { total: number; graded: number };

  return {
    selfMarked,
    studentWrong,
    affectedStudents: affected.total ?? 0,
    gradedSubmissions: affected.graded ?? 0,
  };
}

/** 标记 / 取消标记错题。只动本人、已入库的题。 */
export function markQuestions(ownerId: string, questionIds: string[], marked: boolean) {
  const sqlite = getSqlite();
  if (!questionIds.length) return 0;
  const placeholders = questionIds.map(() => "?").join(",");
  const result = sqlite.prepare(
    `UPDATE questions SET marked_wrong = ?
      WHERE id IN (${placeholders})
        AND document_id IN (SELECT id FROM documents WHERE owner_id = ?)`,
  ).run(marked ? 1 : 0, ...questionIds, ownerId);
  return result.changes;
}
