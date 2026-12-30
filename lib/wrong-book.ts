import "server-only";
import { getSqlite, prepareCached } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { documentScopeSql, type EducationScope } from "./education-scope";
import { getApprovedQuestions } from "./question-repository";
import type { QuestionDifficulty, QuestionWithSource } from "./types";

export const PRESET_WRONG_GROUPS = ["培优拔高", "临界生提分", "基础过关"] as const;

/**
 * 错题本两个来源：
 * 1) 自己标记（questions.marked_wrong）——支持按「培优拔高 / 临界生提分 / 基础过关 / 自定义学生」分组管理；
 * 2) 学生错题（submission_scores.score < assignment_items.max_score）——批改数据的聚合视图。
 */

export type WrongQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer: string;
  analysis: string;
  teacherNote?: string;
  difficulty?: QuestionDifficulty | null;
  tags?: string[];
  wrongGroup: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  markedWrong: number;
  wrongCount?: number;
  attemptCount?: number;
};

type RawWrongRow = Omit<WrongQuestion, "options" | "tags"> & {
  optionsJson?: string | null;
};

const plainSelect = `q.id AS id, q.number AS number, q.type AS type, q.stem AS stem,
  q.options_json AS optionsJson, q.answer AS answer, q.analysis AS analysis,
  COALESCE(q.teacher_note, '') AS teacherNote, q.difficulty AS difficulty,
  COALESCE(q.wrong_group, '') AS wrongGroup, q.document_id AS documentId,
  q.page_number AS pageNumber, COALESCE(q.marked_wrong, 0) AS markedWrong, d.name AS documentName`;

const WRONG_TAGS_SQL = `
  SELECT qt.question_id AS questionId, t.name
    FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
    CROSS JOIN question_tags qt ON qt.question_id = ti.id
    JOIN tags t ON t.id = qt.tag_id
   ORDER BY t.name`;

function hydrateWrongRows(rows: RawWrongRow[]): WrongQuestion[] {
  if (!rows.length) return [];
  const sqlite = getSqlite();
  const tagRows = prepareCached(sqlite, WRONG_TAGS_SQL).all(
    JSON.stringify(rows.map((row) => row.id)),
  ) as Array<{ questionId: string; name: string }>;
  const tagsById = new Map<string, string[]>();
  for (const t of tagRows) {
    const list = tagsById.get(t.questionId);
    if (list) list.push(t.name);
    else tagsById.set(t.questionId, [t.name]);
  }
  return rows.map((row) => {
    let options: Array<{ key: string; content: string }> = [];
    if (row.optionsJson) {
      try {
        const parsed = JSON.parse(row.optionsJson);
        if (Array.isArray(parsed)) options = parsed;
      } catch {}
    }
    const rest = { ...row };
    delete rest.optionsJson;
    return {
      ...rest,
      options,
      tags: tagsById.get(row.id) ?? [],
    };
  });
}

export async function getSelfMarkedQuestions(
  ownerId: string,
  options: { scope?: EducationScope; group?: string; tag?: string; limit?: number } = {},
): Promise<WrongQuestion[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(options.scope);
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
  const group = options.group?.trim();
  const tag = options.tag?.trim();
  const groupSql = group === "__ungrouped__"
    ? " AND TRIM(COALESCE(q.wrong_group, '')) = ''"
    : group
      ? " AND COALESCE(q.wrong_group, '') = ?"
      : "";
  const tagSql = tag
    ? " AND EXISTS (SELECT 1 FROM question_tags qt JOIN tags t ON t.id = qt.tag_id WHERE qt.question_id = q.id AND t.name = ?)"
    : "";
  const params: unknown[] = [ownerId, ...filter.params];
  if (group && group !== "__ungrouped__") params.push(group);
  if (tag) params.push(tag);
  params.push(limit);
  const rows = prepareCached(
    sqlite,
    `SELECT ${plainSelect}
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved' AND COALESCE(q.marked_wrong, 0) = 1${filter.sql}${groupSql}${tagSql}
      ORDER BY NULLIF(q.updated_at, '') DESC, d.created_at DESC, q.page_number
      LIMIT ?`,
  ).all(...params) as RawWrongRow[];
  return hydrateWrongRows(rows);
}

export async function getStudentWrongQuestions(
  ownerId: string,
  options: { scope?: EducationScope; tag?: string; limit?: number } = {},
): Promise<WrongQuestion[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(options.scope);
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
  const tag = options.tag?.trim();
  const tagSql = tag
    ? " AND EXISTS (SELECT 1 FROM question_tags qt JOIN tags t ON t.id = qt.tag_id WHERE qt.question_id = q.id AND t.name = ?)"
    : "";
  const params: unknown[] = [ownerId, ...filter.params];
  if (tag) params.push(tag);
  params.push(limit);
  const rows = prepareCached(
    sqlite,
    `SELECT ${plainSelect},
       SUM(CASE WHEN ss.score < ai.max_score THEN 1 ELSE 0 END) AS wrongCount,
       COUNT(ss.submission_id) AS attemptCount
       FROM submission_scores ss
       JOIN submissions s ON s.id = ss.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN assignment_items ai ON ai.assignment_id = a.id AND ai.question_id = ss.question_id
       JOIN questions q ON q.id = ss.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE a.owner_id = ? AND s.status = 'graded'${filter.sql}${tagSql}
      GROUP BY q.id
      HAVING SUM(CASE WHEN ss.score < ai.max_score THEN 1 ELSE 0 END) > 0
      ORDER BY wrongCount DESC, attemptCount DESC
      LIMIT ?`,
  ).all(...params) as RawWrongRow[];
  return hydrateWrongRows(rows);
}

export type WrongBookGroupStat = { name: string; count: number };

export async function getWrongBookGroups(ownerId: string, scope?: EducationScope): Promise<WrongBookGroupStat[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(scope);
  const rows = prepareCached(
    sqlite,
    `SELECT COALESCE(NULLIF(TRIM(q.wrong_group), ''), '') AS name, COUNT(*) AS count
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved' AND COALESCE(q.marked_wrong, 0) = 1${filter.sql}
      GROUP BY name
      ORDER BY count DESC, name`,
  ).all(ownerId, ...filter.params) as WrongBookGroupStat[];
  return rows.filter((r) => r.name.length > 0);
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
  const selfMarked = (prepareCached(
    sqlite,
    `SELECT COUNT(*) AS total FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved' AND COALESCE(q.marked_wrong, 0) = 1${filter.sql}`,
  ).get(ownerId, ...filter.params) as { total: number }).total;

  const studentWrong = (prepareCached(
    sqlite,
    `SELECT COUNT(DISTINCT ss.question_id) AS total
       FROM submission_scores ss
       JOIN submissions s ON s.id = ss.submission_id
       JOIN assignments a ON a.id = s.assignment_id
       JOIN assignment_items ai ON ai.assignment_id = a.id AND ai.question_id = ss.question_id
       JOIN questions q ON q.id = ss.question_id
       JOIN documents d ON d.id = q.document_id
      WHERE a.owner_id = ? AND s.status = 'graded' AND ss.score < ai.max_score${filter.sql}`,
  ).get(ownerId, ...filter.params) as { total: number }).total;

  const affected = prepareCached(
    sqlite,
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

/** 标记 / 取消标记错题，并可选设置分层或学生个人分组。只动本人题目。 */
export function markQuestions(ownerId: string, questionIds: string[], marked: boolean, group?: string) {
  const sqlite = getSqlite();
  if (!questionIds.length) return 0;
  const placeholders = questionIds.map(() => "?").join(",");
  if (typeof group === "string") {
    const cleanGroup = group.trim().slice(0, 40);
    const result = sqlite.prepare(
      `UPDATE questions SET marked_wrong = ?, wrong_group = ?
        WHERE id IN (${placeholders})
          AND document_id IN (SELECT id FROM documents WHERE owner_id = ?)`,
    ).run(marked ? 1 : 0, marked ? cleanGroup : "", ...questionIds, ownerId);
    return result.changes;
  }
  const result = sqlite.prepare(
    `UPDATE questions SET marked_wrong = ?
      WHERE id IN (${placeholders})
        AND document_id IN (SELECT id FROM documents WHERE owner_id = ?)`,
  ).run(marked ? 1 : 0, ...questionIds, ownerId);
  return result.changes;
}

export type RemedialMatch = {
  sourceQuestionId: string;
  sourceNumber: string;
  tags: string[];
  similarQuestions: QuestionWithSource[];
};

/**
 * 为一组高频错题智能匹配「二次过关卷」巩固题：
 * 1) 优先选用题库中已生成的该错题 AI 变式（parent_question_id 命中）；
 * 2) 其次按「同知识点重叠数 + 同题型 + 相近难度 + 未在近期用过」打分匹配题库相似题；
 * 3) 自动去重，并支持是否保留原错题一起拼卷。
 */
export async function buildRemedialPlan(
  ownerId: string,
  sourceIds: string[],
  options: { perQuestion?: number; includeOriginals?: boolean } = {},
): Promise<{ pairs: RemedialMatch[]; recommendedIds: string[] }> {
  await ensureDatabase();
  const uniqueSources = Array.from(new Set(sourceIds.filter(Boolean))).slice(0, 30);
  if (!uniqueSources.length) return { pairs: [], recommendedIds: [] };

  const sources = await getApprovedQuestions(ownerId, uniqueSources);
  if (!sources.length) return { pairs: [], recommendedIds: [] };

  const sqlite = getSqlite();
  const sourceTypes = Array.from(new Set(sources.map((src) => src.type)));
  const typeSlots = sourceTypes.map(() => "?").join(",");
  const srcSlots = uniqueSources.map(() => "?").join(",");
  type LightCandidate = {
    id: string;
    type: string;
    parentQuestionId: string | null;
    difficulty: string | null;
    subject: string;
    usedBefore: number;
    tags: string[];
  };
  const rawCandidates = sqlite.prepare(
    `SELECT q.id, q.type, q.parent_question_id AS parentQuestionId, q.difficulty,
            COALESCE(NULLIF(d.subject, ''), '未设置学科') AS subject,
            CASE WHEN EXISTS (
              SELECT 1 FROM paper_items pi JOIN papers p ON p.id = pi.paper_id
               WHERE pi.question_id = q.id AND p.owner_id = ?
            ) OR EXISTS (
              SELECT 1 FROM assignment_items ai JOIN assignments a ON a.id = ai.assignment_id
               WHERE ai.question_id = q.id AND a.owner_id = ?
            ) THEN 1 ELSE 0 END AS usedBefore
       FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved'
        AND q.id NOT IN (${srcSlots})
        AND (q.parent_question_id IN (${srcSlots}) OR q.type IN (${typeSlots})
             OR EXISTS (SELECT 1 FROM question_tags qt JOIN question_tags sqt ON sqt.tag_id = qt.tag_id
                         WHERE qt.question_id = q.id AND sqt.question_id IN (${srcSlots})))
      ORDER BY d.created_at DESC
      LIMIT 2000`,
  ).all(ownerId, ownerId, ownerId, ...uniqueSources, ...uniqueSources, ...sourceTypes, ...uniqueSources) as Array<Omit<LightCandidate, "tags">>;

  const tagMap = new Map<string, string[]>();
  if (rawCandidates.length) {
    const candIds = rawCandidates.map((c) => c.id);
    const candTagRows = prepareCached(sqlite, WRONG_TAGS_SQL).all(
      JSON.stringify(candIds),
    ) as Array<{ questionId: string; name: string }>;
    for (const row of candTagRows) {
      const list = tagMap.get(row.questionId);
      if (list) list.push(row.name);
      else tagMap.set(row.questionId, [row.name]);
    }
  }
  const pool: LightCandidate[] = rawCandidates.map((cand) => ({
    ...cand,
    tags: tagMap.get(cand.id) ?? [],
  }));

  const sourceIdSet = new Set(uniqueSources);
  const usedIds = new Set<string>(uniqueSources);
  const perQuestion = Math.max(1, Math.min(3, Math.floor(options.perQuestion ?? 1)));
  const diffOrder = ["easy", "medium", "hard", "challenge"];

  const planned: Array<{ src: QuestionWithSource; pickedIds: string[] }> = [];
  const allPickedIds: string[] = [];

  for (const src of sources) {
    const srcTags = new Set(src.tags);
    const srcDiffIdx = src.difficulty ? diffOrder.indexOf(src.difficulty) : 1;

    const scored = pool
      .filter((cand) => !usedIds.has(cand.id) && !sourceIdSet.has(cand.id))
      .map((cand) => {
        let score = 0;
        if (cand.parentQuestionId === src.id) score += 100;
        const overlap = cand.tags.filter((t) => srcTags.has(t)).length;
        score += overlap * 18;
        if (cand.type === src.type) score += 12;
        if (cand.subject === src.source.subject) score += 6;
        const candDiffIdx = cand.difficulty ? diffOrder.indexOf(cand.difficulty) : 1;
        score += Math.max(0, 6 - Math.abs(candDiffIdx - srcDiffIdx) * 3);
        if (!cand.usedBefore) score += 4;
        return { id: cand.id, score, overlap };
      })
      .filter((item) => item.score >= 22 || item.overlap > 0)
      .sort((a, b) => b.score - a.score);

    const pickedIds = scored.slice(0, perQuestion).map((item) => item.id);
    for (const id of pickedIds) {
      usedIds.add(id);
      allPickedIds.push(id);
    }
    planned.push({ src, pickedIds });
  }

  const hydratedPicked = allPickedIds.length
    ? await getApprovedQuestions(ownerId, allPickedIds)
    : [];
  const hydratedById = new Map(hydratedPicked.map((q) => [q.id, q]));

  const pairs: RemedialMatch[] = [];
  const recommendedIds: string[] = [];
  for (const { src, pickedIds } of planned) {
    const picked = pickedIds.map((id) => hydratedById.get(id)).filter((q): q is QuestionWithSource => Boolean(q));
    if (options.includeOriginals) recommendedIds.push(src.id);
    for (const p of picked) recommendedIds.push(p.id);
    pairs.push({
      sourceQuestionId: src.id,
      sourceNumber: src.number,
      tags: src.tags,
      similarQuestions: picked,
    });
  }

  return { pairs, recommendedIds };
}
