import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, getSqlite } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { appSettings, modelProfiles } from "../db/schema";
import { documentScopeSql } from "./education-scope";
import { isEducationStage, stageFromGrade, type EducationStage } from "./education-taxonomy";
import {
  buildHandwritingGradingPrompt,
  parseHandwritingGradeJson,
  rankSameTopicRemedialQuestions,
  validateHandwritingImageDataUrls,
  type HandwritingGradeResult,
} from "./handwriting-grading";
import { getApprovedQuestions } from "./question-repository";
import { getTagCatalog } from "./tag-catalog";
import type { QuestionDifficulty, QuestionType, QuestionWithSource } from "./types";
import { callVisionModel } from "./vision-model";

export type HandwritingReferenceItem = {
  id: string;
  number: string;
  type: QuestionType;
  difficulty: QuestionDifficulty | null;
  stem: string;
  answer: string;
  analysis: string;
  tags: string[];
  documentName: string;
};

export type HandwritingContextPayload = {
  subject: string;
  stage: EducationStage;
  grade: string;
  tags: string[];
  profiles: Array<{ id: string; displayName: string; model: string; isDefault: boolean }>;
  defaultProfileId: string | null;
  referenceQuestions: HandwritingReferenceItem[];
};

function defaultGradeForStage(stage: EducationStage): string {
  if (stage === "primary") return "六年级";
  if (stage === "middle") return "九年级";
  return "高三";
}

export async function getHandwritingContext(
  ownerId: string,
  scopeInput: { subject?: string; stage?: string },
): Promise<HandwritingContextPayload> {
  await ensureDatabase();
  const db = getDb();
  const sqlite = getSqlite();
  const subject = scopeInput.subject?.trim() || "数学";
  const stage: EducationStage = isEducationStage(scopeInput.stage) ? scopeInput.stage : "high";
  const grade = defaultGradeForStage(stage);

  const tags = (await getTagCatalog(ownerId, subject, stage)).map((item) => item.name);
  const setting = await db.query.appSettings.findFirst({ where: eq(appSettings.ownerId, ownerId) });
  const profileRows = await db.query.modelProfiles.findMany({
    where: and(eq(modelProfiles.ownerId, ownerId), eq(modelProfiles.enabled, true)),
    orderBy: [desc(modelProfiles.updatedAt)],
  });
  const profiles = profileRows.map((row) => ({
    id: row.id,
    displayName: row.displayName,
    model: row.model,
    isDefault: row.id === setting?.selectedModelProfileId,
  }));

  const filter = documentScopeSql({ subject, stage });
  const rows = sqlite.prepare(
    `SELECT q.id, q.number, q.type, q.difficulty, q.stem, q.answer, q.analysis, d.name AS documentName,
            (SELECT GROUP_CONCAT(t.name, '||')
               FROM question_tags qt JOIN tags t ON t.id = qt.tag_id
              WHERE qt.question_id = q.id) AS tagList
       FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved'${filter.sql}
      ORDER BY CASE WHEN q.type = 'answer' THEN 0 WHEN q.type = 'fill' THEN 1 ELSE 2 END,
               NULLIF(q.updated_at, '') DESC, d.created_at DESC
      LIMIT 60`,
  ).all(ownerId, ...filter.params) as Array<{
    id: string;
    number: string;
    type: QuestionType;
    difficulty: QuestionDifficulty | null;
    stem: string;
    answer: string;
    analysis: string;
    documentName: string;
    tagList: string | null;
  }>;

  const referenceQuestions: HandwritingReferenceItem[] = rows.map((row) => ({
    id: row.id,
    number: row.number,
    type: row.type,
    difficulty: row.difficulty,
    stem: row.stem.slice(0, 420),
    answer: row.answer.slice(0, 260),
    analysis: row.analysis.slice(0, 600),
    tags: row.tagList ? row.tagList.split("||").filter(Boolean).slice(0, 4) : [],
    documentName: row.documentName,
  }));

  return {
    subject,
    stage,
    grade,
    tags,
    profiles,
    defaultProfileId: setting?.selectedModelProfileId ?? profiles[0]?.id ?? null,
    referenceQuestions,
  };
}

export async function matchRemedialQuestionsFromBank(
  ownerId: string,
  options: {
    subject: string;
    stage: EducationStage;
    targetTags: string[];
    referenceQuestionId?: string | null;
    excludeIds?: string[];
    preferredType?: QuestionType;
    count?: number;
  },
): Promise<QuestionWithSource[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql({ subject: options.subject, stage: options.stage });

  const rawRows = sqlite.prepare(
    `SELECT q.id, q.type, q.parent_question_id AS parentQuestionId, q.difficulty,
            CASE WHEN TRIM(COALESCE(q.answer, '')) <> '' THEN 1 ELSE 0 END AS hasAnswer,
            CASE WHEN TRIM(COALESCE(q.analysis, '')) <> '' THEN 1 ELSE 0 END AS hasAnalysis,
            CASE WHEN EXISTS (
              SELECT 1 FROM paper_items pi JOIN papers p ON p.id = pi.paper_id
               WHERE pi.question_id = q.id AND p.owner_id = ?
            ) THEN 1 ELSE 0 END AS recentlyUsed
       FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ? AND q.status = 'approved'${filter.sql}
      ORDER BY NULLIF(q.updated_at, '') DESC, d.created_at DESC
      LIMIT 1500`,
  ).all(ownerId, ownerId, ...filter.params) as Array<{
    id: string;
    type: QuestionType;
    parentQuestionId: string | null;
    difficulty: QuestionDifficulty | null;
    hasAnswer: number;
    hasAnalysis: number;
    recentlyUsed: number;
  }>;

  if (!rawRows.length) return [];

  const ids = rawRows.map((r) => r.id);
  const tagMap = new Map<string, string[]>();
  // Batch SQLite IN clause safely under 900 params
  for (let offset = 0; offset < ids.length; offset += 500) {
    const chunk = ids.slice(offset, offset + 500);
    const tagRows = sqlite.prepare(
      `SELECT qt.question_id AS questionId, t.name
         FROM question_tags qt JOIN tags t ON t.id = qt.tag_id
        WHERE qt.question_id IN (${chunk.map(() => "?").join(",")})`,
    ).all(...chunk) as Array<{ questionId: string; name: string }>;
    for (const row of tagRows) {
      const list = tagMap.get(row.questionId);
      if (list) list.push(row.name);
      else tagMap.set(row.questionId, [row.name]);
    }
  }

  const summaries = rawRows.map((row) => ({
    id: row.id,
    type: row.type,
    parentQuestionId: row.parentQuestionId,
    difficulty: row.difficulty,
    tags: tagMap.get(row.id) ?? [],
    hasAnswer: Boolean(row.hasAnswer),
    hasAnalysis: Boolean(row.hasAnalysis),
    recentlyUsed: Boolean(row.recentlyUsed),
  }));

  const ranked = rankSameTopicRemedialQuestions(summaries, {
    targetTags: options.targetTags,
    excludeIds: options.excludeIds,
    referenceQuestionId: options.referenceQuestionId,
    preferredType: options.preferredType ?? "answer",
    count: options.count ?? 2,
  });

  if (!ranked.length) return [];
  const pickedIds = ranked.map((r) => r.id);
  const hydrated = await getApprovedQuestions(ownerId, pickedIds);
  const byId = new Map(hydrated.map((q) => [q.id, q]));
  return pickedIds.map((id) => byId.get(id)).filter((q): q is QuestionWithSource => Boolean(q));
}

export async function runHandwritingGradingWorkflow(
  ownerId: string,
  input: {
    images: unknown;
    subject?: string;
    stage?: string;
    grade?: string;
    maxScore?: number;
    referenceQuestionId?: string | null;
    questionStem?: string;
    standardAnswer?: string;
    standardAnalysis?: string;
    teacherHint?: string;
    profileId?: string;
    remedialCount?: number;
  },
): Promise<{
  gradeResult: HandwritingGradeResult;
  remedialQuestions: QuestionWithSource[];
  modelName: string;
}> {
  await ensureDatabase();
  const validated = validateHandwritingImageDataUrls(input.images);
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const subject = input.subject?.trim() || "数学";
  const stage: EducationStage = isEducationStage(input.stage)
    ? input.stage
    : input.grade
      ? stageFromGrade(input.grade)
      : "high";
  const grade = input.grade?.trim() || defaultGradeForStage(stage);

  let refQuestion: QuestionWithSource | null = null;
  if (input.referenceQuestionId) {
    const found = await getApprovedQuestions(ownerId, [input.referenceQuestionId]);
    refQuestion = found[0] ?? null;
  }

  const allowedTags = (await getTagCatalog(ownerId, subject, stage)).map((item) => item.name);
  const effectiveStem = input.questionStem?.trim() || refQuestion?.stem || "";
  const effectiveAnswer = input.standardAnswer?.trim() || refQuestion?.answer || "";
  const effectiveAnalysis = input.standardAnalysis?.trim() || refQuestion?.analysis || "";

  const prompt = buildHandwritingGradingPrompt({
    subject,
    grade,
    maxScore: input.maxScore ?? 12,
    questionStem: effectiveStem,
    standardAnswer: effectiveAnswer,
    standardAnalysis: effectiveAnalysis,
    allowedTags,
    teacherHint: input.teacherHint,
  });

  const visionRes = await callVisionModel({
    ownerId,
    profileId: input.profileId || undefined,
    purpose: "other",
    system: prompt.system,
    text: prompt.text,
    images: validated.dataUrls.map((dataUrl, idx) => ({
      page: idx + 1,
      dataUrl,
      label: `学生手写解题照片 ${idx + 1}`,
    })),
    jsonMode: true,
    maxOutputTokens: 6000,
  });

  const gradeResult = parseHandwritingGradeJson(visionRes.content, {
    maxScore: prompt.maxScore,
    fallbackStem: effectiveStem,
    fallbackAnswer: effectiveAnswer,
    allowedTags,
    fallbackTags: refQuestion?.tags ?? [],
  });

  const targetTags = gradeResult.suggestedTags.length
    ? gradeResult.suggestedTags
    : refQuestion?.tags ?? [];

  const remedialQuestions = await matchRemedialQuestionsFromBank(ownerId, {
    subject,
    stage,
    targetTags,
    referenceQuestionId: refQuestion?.id ?? null,
    preferredType: refQuestion?.type ?? "answer",
    count: input.remedialCount ?? 2,
  });

  return {
    gradeResult,
    remedialQuestions,
    modelName: visionRes.profile.displayName,
  };
}
