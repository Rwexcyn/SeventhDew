import { normalizeFigureSpec } from "./figure-vector";

/** 图的重绘参数（没有或损坏时返回 null，调用方回退到原图） */
function parseFigureVector(value?: string | null) {
  if (!value) return null;
  try { return normalizeFigureSpec(JSON.parse(value)); } catch { return null; }
}

import { isWordDocument } from "./word-mime";
import { examPairScore, summarizeSiblingPaperNames } from "./paper-pairing";
import { pruneResolvedExtractionIssues } from "./question-extraction";
import { loadWordSummary } from "./word-report";
import { questionUsageDetails, recentUseClause } from "./question-usage";
import { searchGroups, type SearchVocabularyEntry } from "./search-terms";
import { documentScopeSql, documentStageSql, type EducationScope } from "./education-scope";
import "server-only";
import { selectDocumentWindow, type DocumentListOptions, type DocumentListResult } from "./document-list";

import { getSqlite, prepareCached } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { contentTypeForKey, getFile } from "./file-storage";
import type {
  BoundingBox,
  ExtractionIssue,
  Question,
  QuestionAsset,
  QuestionDifficulty,
  QuestionType,
  QuestionWithSource,
  ReviewDocument,
  ReviewPage,
  ReviewSetContext,
  ReviewSetDocument,
  SourceDocument,
  VariationReview,
} from "./types";

type QuestionRow = {
  id: string;
  documentId: string;
  number: string;
  type: string;
  stem: string;
  optionsJson: string | null;
  answer: string;
  analysis: string;
  pageNumber: number;
  bboxJson: string;
  status: string;
  needsHumanReview: number | null;
  missingImagesJson: string;
  extractionIssuesJson: string;
  aiReviewJson: string | null;
  confidence: number;
  difficulty: string | null;
  teacherNote: string | null;
  wrongGroup: string | null;
  markedWrong: number | null;
  folderId: string | null;
  parentQuestionId: string | null;
  parentExternalId: string | null;
  variationKind: string | null;
  variationReviewStatus: string | null;
  variationReviewJson: string | null;
  documentName: string;
  sourceKind: string;
  mimeType?: string | null;
  subject: string | null;
  grade: string | null;
  sourceYear: number | null;
  sourceExamType: string | null;
  sourceRegion: string | null;
  sourceTextbook: string | null;
  sourceSchool: string | null;
  sourceRemovedAt: string | null;
};

type AssetRow = {
  id: string;
  questionId: string;
  kind: string;
  role: string;
  label: string;
  sourceKey: string | null;
  cropKey: string | null;
  vectorJson?: string | null;
  generatedKind?: string | null;
  bboxJson: string;
  pageNumber: number | null;
  pageStorageKey: string | null;
  pageWidth: number | null;
  pageHeight: number | null;
};

type RegionRow = {
  questionId: string;
  page: number;
  bboxJson: string;
};

function fileUrl(key: string | null | undefined) {
  if (!key) return null;
  return "/api/files/" + key.split("/").map(encodeURIComponent).join("/");
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

const HYDRATE_ASSETS_SQL = `
  SELECT a.id, a.question_id AS questionId, a.kind, a.role, a.label, a.source_key AS sourceKey,
         a.crop_key AS cropKey, a.bbox_json AS bboxJson, a.vector_json AS vectorJson, a.generated_kind AS generatedKind, p.page_number AS pageNumber,
         p.storage_key AS pageStorageKey, p.width AS pageWidth, p.height AS pageHeight
    FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
    CROSS JOIN question_assets a ON a.question_id = ti.id
    LEFT JOIN pages p ON p.id = a.page_id
   ORDER BY a.position, a.created_at, a.id`;

const HYDRATE_REGIONS_SQL = `
  SELECT qr.question_id AS questionId, qr.page_number AS page, qr.bbox_json AS bboxJson
    FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
    CROSS JOIN question_regions qr ON qr.question_id = ti.id
   ORDER BY qr.position, qr.page_number`;

const HYDRATE_TAGS_SQL = `
  SELECT qt.question_id AS questionId, t.name
    FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
    CROSS JOIN question_tags qt ON qt.question_id = ti.id
    JOIN tags t ON t.id = qt.tag_id
   ORDER BY t.name`;

async function hydrateQuestions(rows: QuestionRow[], ownerId?: string): Promise<QuestionWithSource[]> {
  if (!rows.length) return [];
  const sqlite = getSqlite();
  const ids = rows.map((row) => row.id);
  const idsJson = JSON.stringify(ids);
  const usage = ownerId ? questionUsageDetails(sqlite, ownerId, ids) : undefined;
  const assets = prepareCached(sqlite, HYDRATE_ASSETS_SQL).all(idsJson) as AssetRow[];
  const regions = prepareCached(sqlite, HYDRATE_REGIONS_SQL).all(idsJson) as RegionRow[];
  const tagRows = prepareCached(sqlite, HYDRATE_TAGS_SQL).all(idsJson) as Array<{ questionId: string; name: string }>;

  const assetsByQuestion = new Map<string, AssetRow[]>();
  for (const asset of assets) {
    const list = assetsByQuestion.get(asset.questionId);
    if (list) list.push(asset);
    else assetsByQuestion.set(asset.questionId, [asset]);
  }
  const regionsByQuestion = new Map<string, RegionRow[]>();
  for (const region of regions) {
    const list = regionsByQuestion.get(region.questionId);
    if (list) list.push(region);
    else regionsByQuestion.set(region.questionId, [region]);
  }
  const tagsByQuestion = new Map<string, string[]>();
  for (const tag of tagRows) {
    const list = tagsByQuestion.get(tag.questionId);
    if (list) list.push(tag.name);
    else tagsByQuestion.set(tag.questionId, [tag.name]);
  }

  return rows.map((row) => {
    const questionAssets: QuestionAsset[] = (assetsByQuestion.get(row.id) ?? []).map((asset) => {
      const bbox = parseJson<BoundingBox>(asset.bboxJson, { x: 0, y: 0, width: 10, height: 10 });
      return {
        id: asset.id,
        kind: (["figure", "table", "graph"].includes(asset.kind) ? asset.kind : "figure") as QuestionAsset["kind"],
        role: asset.role === "answer" ? "answer" : "question",
        page: asset.pageNumber ?? row.pageNumber,
        bbox,
        label: asset.label,
        sourceKey: asset.sourceKey ?? asset.pageStorageKey,
        cropKey: asset.cropKey,
        url: fileUrl(asset.cropKey),
        vector: parseFigureVector(asset.vectorJson),
        generatedKind: asset.generatedKind === "vector" ? "vector" : asset.generatedKind === "crop" ? "crop" : asset.generatedKind === "jsxgraph" ? "jsxgraph" : asset.generatedKind === "sculta" ? "sculta" : null,
        width: asset.generatedKind ? undefined : asset.pageWidth ? Math.max(1, Math.round(asset.pageWidth * bbox.width / 100)) : undefined,
        height: asset.generatedKind ? undefined : asset.pageHeight ? Math.max(1, Math.round(asset.pageHeight * bbox.height / 100)) : undefined,
      };
    });
    const questionRegions = (regionsByQuestion.get(row.id) ?? []).map((region) => ({
      page: region.page,
      bbox: parseJson<BoundingBox>(region.bboxJson, { x: 0, y: 0, width: 10, height: 10 }),
    }));
    const legacyBox = parseJson<BoundingBox>(row.bboxJson, { x: 0, y: 0, width: 10, height: 10 });
    return {
      id: row.id,
      number: row.number,
      type: (["single", "multiple", "fill", "answer"].includes(row.type) ? row.type : "answer") as QuestionType,
      stem: row.stem,
      options: parseJson<Question["options"]>(row.optionsJson, []),
      answer: row.answer,
      analysis: row.analysis,
      page: row.pageNumber,
      bbox: legacyBox,
      regions: questionRegions,
      assets: questionAssets,
      lastUsed: usage?.get(row.id)?.lastUsed ?? null,
      usageCount: usage?.get(row.id)?.count ?? 0,
      usageHistory: usage?.get(row.id)?.history ?? [],
      tags: tagsByQuestion.get(row.id) ?? [],
      difficulty: (row.difficulty === "easy" || row.difficulty === "medium" || row.difficulty === "hard" || row.difficulty === "challenge" ? row.difficulty : null) as QuestionDifficulty | null,
      teacherNote: row.teacherNote ?? "",
      wrongGroup: row.wrongGroup ?? "",
      markedWrong: Boolean(row.markedWrong),
      folderId: row.folderId,
      parentQuestionId: row.parentQuestionId,
      parentExternalId: row.parentExternalId,
      variationKind: row.variationKind,
      variationReview: parseJson<VariationReview | null>(row.variationReviewJson, null),
      confidence: row.confidence,
      needsHumanReview: row.needsHumanReview !== 0,
      extractionIssues: pruneResolvedExtractionIssues(
        parseJson<ExtractionIssue[]>(row.extractionIssuesJson, []),
        { answer: row.answer, analysis: row.analysis },
      ),
      aiReview: parseJson<Question["aiReview"]>(row.aiReviewJson, null),
      missingImages: parseJson(row.missingImagesJson, []),
      status: row.status === "approved"
        ? "approved"
        : row.needsHumanReview !== 0
          ? "needs_attention"
          : "pending",
      source: {
        documentId: row.documentId,
        documentName: row.documentName,
        subject: row.subject ?? "未设置学科",
        grade: row.grade ?? "未设置年级",
        year: row.sourceYear,
        examType: row.sourceExamType,
        region: row.sourceRegion,
        textbook: row.sourceTextbook,
        school: row.sourceSchool,
        sourceRemoved: Boolean(row.sourceRemovedAt),
        origin: row.mimeType === "application/x-jianti-manual"
          ? "manual"
          : row.sourceKind === "imported"
            ? "imported"
            : row.sourceKind === "generated"
              ? "generated"
              : "original",
      },
    };
  });
}

const questionSelect = `
  SELECT q.id, q.document_id AS documentId, q.number, q.type, q.stem,
         q.options_json AS optionsJson, q.answer, q.analysis, q.page_number AS pageNumber,
         q.bbox_json AS bboxJson, q.status, q.needs_human_review AS needsHumanReview, q.confidence,
         q.difficulty, COALESCE(q.teacher_note, '') AS teacherNote, COALESCE(q.wrong_group, '') AS wrongGroup, q.marked_wrong AS markedWrong,
         q.missing_images_json AS missingImagesJson,
         q.extraction_issues_json AS extractionIssuesJson,
         q.ai_review_json AS aiReviewJson,
         q.folder_id AS folderId, q.parent_question_id AS parentQuestionId, q.parent_external_id AS parentExternalId, q.variation_kind AS variationKind,
         q.variation_review_status AS variationReviewStatus, q.variation_review_json AS variationReviewJson,
         d.name AS documentName, d.source_kind AS sourceKind, d.mime_type AS mimeType, d.subject, d.grade, d.source_year AS sourceYear,
         d.source_exam_type AS sourceExamType, d.source_region AS sourceRegion,
         d.source_textbook AS sourceTextbook, d.source_school AS sourceSchool, d.source_removed_at AS sourceRemovedAt
    FROM questions q JOIN documents d ON d.id = q.document_id`;

export async function getReviewData(documentId: string, ownerId: string) {
  await ensureDatabase();
  const sqlite = getSqlite();
  const documentRow = prepareCached(
    sqlite,
    `WITH latest_run AS (
       SELECT rm.model, rm.provider
         FROM extraction_runs rm
        WHERE rm.document_id = ? AND rm.model <> 'pending'
        ORDER BY rm.created_at DESC, rm.rowid DESC
        LIMIT 1
     )
     SELECT d.id, d.name, d.paper_set_id AS paperSetId, d.subject, d.grade, d.source_year AS year,
            d.source_exam_type AS examType, d.source_region AS region, d.source_textbook AS textbook, d.source_school AS school,
            d.status, COALESCE(d.source_role, 'paper') AS sourceRole, d.error, d.page_count AS pageCount, d.mime_type AS mimeType,
            j.status AS jobStatus, j.next_attempt_at AS nextAttemptAt,
            j.question_total AS recognitionQuestionTotal,
            j.completed_question_numbers_json AS recognizedQuestionNumbersJson,
            j.stream_phase AS recognitionPhase, j.last_stream_event_at AS recognitionLastEventAt,
            j.stream_message AS recognitionMessage,
            j.profile_id AS modelProfileId,
            COALESCE(mp.display_name, NULLIF(lr.model, 'pending')) AS modelDisplayName,
            COALESCE(mp.model, NULLIF(lr.model, 'pending')) AS modelName,
            COALESCE(mp.provider, lr.provider) AS modelProvider,
            COUNT(q.id) AS questionCount,
            COALESCE(SUM(CASE WHEN q.status = 'approved' THEN 1 ELSE 0 END), 0) AS approvedCount
       FROM documents d LEFT JOIN questions q ON q.document_id = d.id
       LEFT JOIN document_jobs j ON j.document_id = d.id
       LEFT JOIN model_profiles mp ON mp.id = j.profile_id AND mp.owner_id = d.owner_id
       LEFT JOIN latest_run lr ON 1 = 1
      WHERE d.id = ? AND d.owner_id = ? AND d.source_removed_at IS NULL GROUP BY d.id`,
  ).get(documentId, documentId, ownerId) as (Omit<ReviewDocument, "subject" | "grade"> & { subject: string | null; grade: string | null; mimeType: string; paperSetId: string | null }) | undefined;
  if (!documentRow) return null;
  const { mimeType, paperSetId, ...documentFields } = documentRow;
  const wordImport = isWordDocument(mimeType) ? await loadWordSummary(documentId) : null;
  const pages = prepareCached(
    sqlite,
    `SELECT p.id, p.page_number AS pageNumber, p.storage_key AS storageKey, p.width, p.height,
            COALESCE(r.status, 'queued') AS extractionStatus, COALESCE(r.attempt, 0) AS extractionAttempt,
            r.error AS extractionError, r.next_attempt_at AS nextAttemptAt,
            COALESCE(rmp.display_name, NULLIF(r.model, 'pending')) AS modelDisplayName,
            NULLIF(r.model, 'pending') AS modelName, r.provider AS modelProvider
       FROM pages p LEFT JOIN extraction_runs r
         ON r.id = (
           SELECT latest.id FROM extraction_runs latest
            WHERE latest.document_id = p.document_id AND latest.page_number = p.page_number
            ORDER BY latest.created_at DESC, latest.rowid DESC LIMIT 1
         )
       LEFT JOIN model_profiles rmp ON rmp.id = r.model_profile_id
      WHERE p.document_id = ? ORDER BY p.page_number`,
  ).all(documentId) as Array<{
    id: string; pageNumber: number; storageKey: string; width: number; height: number;
    extractionStatus: ReviewPage["extractionStatus"]; extractionAttempt: number; extractionError: string | null; nextAttemptAt: string | null;
    modelDisplayName: string | null; modelName: string | null; modelProvider: string | null;
  }>;
  const questionRows = prepareCached(
    sqlite,
    `${questionSelect} WHERE d.id = ? AND d.owner_id = ?
      ORDER BY q.page_number, CAST(q.number AS INTEGER), q.number, q.created_at`,
  ).all(documentId, ownerId) as QuestionRow[];
  const reviewPages = pages.map((page): ReviewPage => ({
      id: page.id,
      pageNumber: page.pageNumber,
      imageUrl: fileUrl(page.storageKey)!,
      width: page.width,
      height: page.height,
      extractionStatus: page.extractionStatus,
      extractionAttempt: page.extractionAttempt,
      extractionError: page.extractionError,
      nextAttemptAt: page.nextAttemptAt,
      modelDisplayName: page.modelDisplayName,
      modelName: page.modelName,
      modelProvider: page.modelProvider,
    }));
  const { answerPages, setContext } = loadReviewSetContextAndAnswerPages(
    sqlite,
    documentId,
    documentRow.name,
    paperSetId,
    ownerId,
  );
  return {
    document: {
      ...documentFields,
      wordImport,
      subject: documentRow.subject ?? "未设置学科",
      grade: documentRow.grade ?? "未设置年级",
      completedPageCount: reviewPages.filter((page) => page.extractionStatus === "complete").length,
      failedPageCount: reviewPages.filter((page) => page.extractionStatus === "failed").length,
    } satisfies ReviewDocument,
    pages: reviewPages,
    // 同一套里的解析文档页面：审核时要对照原始解析核对，也要在上面框选重新识别。
    answerPages,
    // 同一套/同导入文件夹里的全部兄弟试卷：审核页内直接切换，无需退回工作台。
    setContext,
    questions: await hydrateQuestions(questionRows),
  };
}

/**
 * 单次查询同时加载当前审核文档所属试卷套的兄弟试卷切换上下文与同套解析页面，
 * 避免重复扫描 documents 与逐行相关 COUNT(*) 子查询。
 */
function loadReviewSetContextAndAnswerPages(
  sqlite: ReturnType<typeof getSqlite>,
  documentId: string,
  documentName: string,
  paperSetId: string | null,
  ownerId: string,
) {
  if (!paperSetId) {
    return {
      answerPages: [] as Array<{
        documentId: string;
        documentName: string;
        pages: Array<{ id: string; pageNumber: number; imageUrl: string; width: number; height: number }>;
      }>,
      setContext: null as ReviewSetContext | null,
    };
  }

  const setRow = prepareCached(
    sqlite,
    "SELECT id, name FROM paper_sets WHERE id = ? AND owner_id = ?",
  ).get(paperSetId, ownerId) as { id: string; name: string } | undefined;

  const siblingRows = prepareCached(
    sqlite,
    `WITH set_docs AS (
       SELECT d.id, d.name, COALESCE(d.source_role, 'paper') AS role, d.status,
              d.page_count AS pageCount, d.paired_document_id AS pairedDocumentId, d.created_at
         FROM documents d
        WHERE d.paper_set_id = ? AND d.owner_id = ? AND d.source_removed_at IS NULL
     ),
     q_stats AS (
       SELECT q.document_id AS documentId,
              COUNT(*) AS questionCount,
              SUM(CASE WHEN q.status = 'approved' THEN 1 ELSE 0 END) AS approvedCount
         FROM questions q
         JOIN set_docs sd ON sd.id = q.document_id
        GROUP BY q.document_id
     )
     SELECT sd.id, sd.name, sd.role, sd.status, sd.pageCount, sd.pairedDocumentId,
            j.status AS jobStatus,
            COALESCE(qs.questionCount, 0) AS questionCount,
            COALESCE(qs.approvedCount, 0) AS approvedCount
       FROM set_docs sd
       LEFT JOIN document_jobs j ON j.document_id = sd.id
       LEFT JOIN q_stats qs ON qs.documentId = sd.id
      ORDER BY sd.created_at ASC, sd.id ASC`,
  ).all(paperSetId, ownerId) as Array<{
    id: string;
    name: string;
    role: string;
    status: string;
    pageCount: number;
    pairedDocumentId: string | null;
    jobStatus: string | null;
    questionCount: number;
    approvedCount: number;
  }>;

  const answerCountByPaper = new Map<string, number>();
  const rawPapers: typeof siblingRows = [];
  const rawAnswers: typeof siblingRows = [];
  for (const row of siblingRows) {
    if (row.role === "answer") {
      rawAnswers.push(row);
      if (row.pairedDocumentId) {
        answerCountByPaper.set(row.pairedDocumentId, (answerCountByPaper.get(row.pairedDocumentId) ?? 0) + 1);
      }
    } else {
      rawPapers.push(row);
    }
  }

  // 1) 同套解析页
  const allAnswerDocs = rawAnswers.filter((doc) => doc.id !== documentId);
  let answerPages: Array<{
    documentId: string;
    documentName: string;
    pages: Array<{ id: string; pageNumber: number; imageUrl: string; width: number; height: number }>;
  }> = [];
  if (allAnswerDocs.length) {
    let answerDocs = allAnswerDocs;
    if (rawPapers.length > 1) {
      const directlyPaired = allAnswerDocs.filter((doc) => doc.pairedDocumentId === documentId);
      if (directlyPaired.length) {
        answerDocs = directlyPaired;
      } else {
        const scored = allAnswerDocs
          .map((doc) => ({ doc, score: examPairScore(doc.name, documentName) }))
          .sort((left, right) => right.score - left.score);
        const matched = scored.filter((item) => item.score >= 0.42).map((item) => item.doc);
        answerDocs = matched.length ? matched : scored.map((item) => item.doc);
      }
    }
    const docIdsJson = JSON.stringify(answerDocs.map((doc) => doc.id));
    const allRows = prepareCached(
      sqlite,
      `SELECT p.document_id AS documentId, p.id, p.page_number AS pageNumber, p.storage_key AS storageKey, p.width, p.height
         FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
         CROSS JOIN pages p ON p.document_id = ti.id
        ORDER BY p.document_id, p.page_number`,
    ).all(docIdsJson) as Array<{ documentId: string; id: string; pageNumber: number; storageKey: string; width: number; height: number }>;
    const pagesByDoc = new Map<string, typeof allRows>();
    for (const row of allRows) {
      const list = pagesByDoc.get(row.documentId);
      if (list) list.push(row);
      else pagesByDoc.set(row.documentId, [row]);
    }
    answerPages = answerDocs.map((doc) => ({
      documentId: doc.id,
      documentName: doc.name,
      pages: (pagesByDoc.get(doc.id) ?? []).map((page) => ({
        id: page.id,
        pageNumber: page.pageNumber,
        imageUrl: fileUrl(page.storageKey)!,
        width: page.width,
        height: page.height,
      })).filter((page) => Boolean(page.imageUrl)),
    }));
  }

  // 2) 同套兄弟试卷切换上下文
  let setContext: ReviewSetContext | null = null;
  if (setRow && siblingRows.length >= 2) {
    const sortedPapers = rawPapers.slice().sort((left, right) => {
      const leftHasQ = left.questionCount > 0 ? 0 : 1;
      const rightHasQ = right.questionCount > 0 ? 0 : 1;
      if (leftHasQ !== rightHasQ) return leftHasQ - rightHasQ;
      return left.name.localeCompare(right.name, "zh-CN", { numeric: true });
    });

    const paperShortNames = summarizeSiblingPaperNames(
      sortedPapers.map((doc) => ({ id: doc.id, name: doc.name, questionCount: doc.questionCount, status: doc.status })),
    );
    const answerShortNames = summarizeSiblingPaperNames(
      rawAnswers.map((doc) => ({ id: doc.id, name: doc.name, questionCount: doc.questionCount, status: doc.status })),
    );

    const papers: ReviewSetDocument[] = sortedPapers.map((doc) => ({
      id: doc.id,
      name: doc.name,
      shortName: paperShortNames.get(doc.id) ?? doc.name,
      role: "paper",
      status: doc.status,
      jobStatus: doc.jobStatus,
      pageCount: doc.pageCount,
      questionCount: doc.questionCount,
      approvedCount: doc.approvedCount,
      pairedAnswerCount: answerCountByPaper.get(doc.id) ?? 0,
      pairedDocumentId: doc.pairedDocumentId,
    }));

    const answers: ReviewSetDocument[] = rawAnswers.map((doc) => ({
      id: doc.id,
      name: doc.name,
      shortName: answerShortNames.get(doc.id) ?? doc.name,
      role: "answer",
      status: doc.status,
      jobStatus: doc.jobStatus,
      pageCount: doc.pageCount,
      questionCount: doc.questionCount,
      approvedCount: doc.approvedCount,
      pairedAnswerCount: 0,
      pairedDocumentId: doc.pairedDocumentId,
    }));

    setContext = {
      setId: setRow.id,
      setName: setRow.name,
      papers,
      answers,
    };
  }

  return { answerPages, setContext };
}

export async function getApprovedQuestions(ownerId: string, ids?: string[], scope?: EducationScope) {
  if (ids && !ids.length) return [];
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(scope);
  const rows = ids?.length
    ? prepareCached(
        sqlite,
        `SELECT q.id, q.document_id AS documentId, q.number, q.type, q.stem,
                q.options_json AS optionsJson, q.answer, q.analysis, q.page_number AS pageNumber,
                q.bbox_json AS bboxJson, q.status, q.needs_human_review AS needsHumanReview, q.confidence,
                q.difficulty, COALESCE(q.teacher_note, '') AS teacherNote, COALESCE(q.wrong_group, '') AS wrongGroup, q.marked_wrong AS markedWrong,
                q.missing_images_json AS missingImagesJson,
                q.extraction_issues_json AS extractionIssuesJson,
                q.ai_review_json AS aiReviewJson,
                q.folder_id AS folderId, q.parent_question_id AS parentQuestionId, q.parent_external_id AS parentExternalId, q.variation_kind AS variationKind,
                q.variation_review_status AS variationReviewStatus, q.variation_review_json AS variationReviewJson,
                d.name AS documentName, d.source_kind AS sourceKind, d.mime_type AS mimeType, d.subject, d.grade, d.source_year AS sourceYear,
                d.source_exam_type AS sourceExamType, d.source_region AS sourceRegion,
                d.source_textbook AS sourceTextbook, d.source_school AS sourceSchool, d.source_removed_at AS sourceRemovedAt
           FROM (SELECT DISTINCT value AS id FROM json_each(?)) ti
           CROSS JOIN questions q ON q.id = ti.id
           JOIN documents d ON d.id = q.document_id
          WHERE d.owner_id = ? AND q.status = 'approved'${filter.sql}
          ORDER BY d.created_at DESC, q.page_number, CAST(q.number AS INTEGER), q.number LIMIT 2000`,
      ).all(JSON.stringify(ids), ownerId, ...filter.params) as QuestionRow[]
    : prepareCached(
        sqlite,
        `${questionSelect} WHERE d.owner_id = ? AND q.status = 'approved'${filter.sql}
          ORDER BY d.created_at DESC, q.page_number, CAST(q.number AS INTEGER), q.number LIMIT 2000`,
      ).all(ownerId, ...filter.params) as QuestionRow[];
  const hydrated = await hydrateQuestions(rows, ownerId);
  if (!ids?.length) return hydrated;
  const order = new Map(ids.map((id, index) => [id, index]));
  return hydrated.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export type QuestionSearchOptions = {
  excludeRecentDays?: number;
  hasNote?: boolean;
  sourceKind?: string;
  query?: string;
  type?: string;
  difficulty?: string;
  tag?: string;
  documentId?: string;
  subject?: string;
  grade?: string;
  stage?: string;
  year?: number;
  examType?: string;
  region?: string;
  school?: string;
  textbook?: string;
  folderId?: string;
  page?: number;
  pageSize?: number;
};

function likePattern(value: string) {
  return `%${value.replace(/([%_\\])/g, "\\$1")}%`;
}

export async function searchApprovedQuestions(ownerId: string, options: QuestionSearchOptions = {}) {
  await ensureDatabase();
  const sqlite = getSqlite();
  const clauses = ["d.owner_id = ?", "q.status = 'approved'"];
  const params: Array<string | number> = [ownerId];
  if (options.type && ["single", "multiple", "fill", "answer"].includes(options.type)) {
    clauses.push("q.type = ?"); params.push(options.type);
  }
  if (options.difficulty && ["easy", "medium", "hard", "challenge"].includes(options.difficulty)) {
    clauses.push("q.difficulty = ?"); params.push(options.difficulty);
  }
  if (options.sourceKind === "manual") {
    clauses.push("d.mime_type = 'application/x-jianti-manual'");
  } else if (options.sourceKind === "imported") {
    clauses.push("d.source_kind = 'imported' AND COALESCE(d.mime_type, '') <> 'application/x-jianti-manual'");
  } else if (options.sourceKind && ["uploaded", "generated"].includes(options.sourceKind)) {
    clauses.push("d.source_kind = ?"); params.push(options.sourceKind);
  }
  if (options.documentId) { clauses.push("d.id = ?"); params.push(options.documentId); }
  if (options.subject) { clauses.push("COALESCE(NULLIF(d.subject, ''), '数学') = ?"); params.push(options.subject); }
  if (options.grade) { clauses.push("d.grade = ?"); params.push(options.grade); }
  if (options.stage) { clauses.push(`(${documentStageSql()}) = ?`); params.push(options.stage); }
  if (options.year) { clauses.push("d.source_year = ?"); params.push(options.year); }
  if (options.examType) { clauses.push("d.source_exam_type = ?"); params.push(options.examType); }
  if (options.region) { clauses.push("d.source_region = ?"); params.push(options.region); }
  if (options.school) { clauses.push("d.source_school = ?"); params.push(options.school); }
  if (options.textbook) { clauses.push("d.source_textbook = ?"); params.push(options.textbook); }
  if (options.folderId === "unfiled") clauses.push("q.folder_id IS NULL");
  else if (options.folderId) { clauses.push("q.folder_id = ?"); params.push(options.folderId); }
  if (options.tag) {
    clauses.push("EXISTS (SELECT 1 FROM question_tags sqt JOIN tags st ON st.id = sqt.tag_id WHERE sqt.question_id = q.id AND st.name = ?)");
    params.push(options.tag);
  }
  if (options.hasNote) {
    clauses.push("TRIM(COALESCE(q.teacher_note, '')) <> ''");
  }
  const recent = recentUseClause(options.excludeRecentDays, ownerId, Date.now(), sqlite);
  if (recent.sql) { clauses.push(recent.sql); params.push(...recent.params); }
  const query = options.query?.trim();
  if (query) {
    const vocabulary = prepareCached(
      sqlite,
      `SELECT DISTINCT 'school' AS kind, source_school AS name FROM documents WHERE owner_id=? AND source_school IS NOT NULL
       UNION SELECT DISTINCT 'exam', source_exam_type FROM documents WHERE owner_id=? AND source_exam_type IS NOT NULL`,
    ).all(ownerId, ownerId) as Pick<SearchVocabularyEntry, "name" | "kind">[];
    const groups = searchGroups(query, vocabulary.map(entry => ({ ...entry, aliases: [] })));
    const pattern = "spelling.value ->> 'pattern'";
    const matches = (fields: string[]) => fields.map(field => `${field} LIKE ${pattern} ESCAPE '\\'`).join(" OR ");
    const documentFields = matches(["d.name", "d.source_school", "d.source_exam_type"]);
    const questionFields = matches(["q.stem", "q.answer", "q.analysis", "COALESCE(q.teacher_note, '')", "d.subject", "d.grade", "d.source_region", "d.source_textbook", "CAST(d.source_year AS TEXT)"]);
    const tagMatches = matches(["t.name"]);
    // The whole input is one alternative search. Each group in the split search
    // must match, but any spelling in that group is enough. Binding one JSON
    // value also handles a fragment shared by many schools without large SQL trees.
    const searches = [[[{ text: query, scope: "all" }]]];
    if (groups.length && (groups.length > 1 || groups[0].some(item => item.text !== query))) searches.push(groups);
    const terms = searches.map(search => search.map(group => group.map(item => ({ pattern: likePattern(item.text), scope: item.scope }))));
    clauses.push(`EXISTS (SELECT 1 FROM json_each(?) AS search WHERE NOT EXISTS (
      SELECT 1 FROM json_each(search.value) AS term WHERE NOT EXISTS (
        SELECT 1 FROM json_each(term.value) AS spelling WHERE ${documentFields}
        OR ((spelling.value ->> 'scope') = 'all' AND (${questionFields} OR EXISTS (
          SELECT 1 FROM question_tags qt JOIN tags t ON t.id=qt.tag_id WHERE qt.question_id=q.id AND ${tagMatches}
        )))
      )
    ))`);
    params.push(JSON.stringify(terms));
  }
  const where = clauses.join(" AND ");
  const pageSize = Math.max(1, Math.min(100, Math.floor(options.pageSize ?? 30)));
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const total = (prepareCached(
    sqlite,
    `SELECT COUNT(*) AS total FROM questions q JOIN documents d ON d.id = q.document_id WHERE ${where}`,
  ).get(...params) as { total: number }).total;
  if (total === 0) {
    return {
      questions: [],
      pagination: { page, pageSize, total: 0, pageCount: 1 },
    };
  }
  const rows = prepareCached(
    sqlite,
    `${questionSelect} WHERE ${where}
      ORDER BY d.created_at DESC, q.page_number, CAST(q.number AS INTEGER), q.number
      LIMIT ? OFFSET ?`,
  ).all(...params, pageSize, (page - 1) * pageSize) as QuestionRow[];
  return {
    questions: await hydrateQuestions(rows, ownerId),
    pagination: { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) },
  };
}

export async function getBankData(
  ownerId: string,
  scope?: EducationScope,
  initialFilters?: { pageSize?: number; documentId?: string; tag?: string },
) {
  const result = await searchApprovedQuestions(ownerId, {
    pageSize: initialFilters?.pageSize ?? 30,
    documentId: initialFilters?.documentId,
    tag: initialFilters?.tag,
    ...scope,
  });
  const sqlite = getSqlite();
  const filter = documentScopeSql(scope);
  const params = [ownerId, ...filter.params];
  const stats = prepareCached(
    sqlite,
    `SELECT COUNT(q.id) AS total,
            COALESCE(SUM(CASE WHEN q.status = 'approved' THEN 1 ELSE 0 END), 0) AS approved,
            COALESCE(SUM(CASE WHEN q.status = 'approved' AND EXISTS (SELECT 1 FROM question_assets a WHERE a.question_id = q.id) THEN 1 ELSE 0 END), 0) AS withAssets,
            0 AS papers
       FROM questions q JOIN documents d ON d.id = q.document_id WHERE d.owner_id = ?${filter.sql}`,
  ).get(...params) as { total: number; approved: number; withAssets: number; papers: number };
  stats.papers = (prepareCached(sqlite, `SELECT COUNT(*) AS count FROM papers
    WHERE owner_id = ?${scope ? " AND json_extract(settings_json, '$.subject') = ? AND json_extract(settings_json, '$.stage') = ?" : ""}`)
    .get(...params) as { count: number }).count;
  const tags = prepareCached(
    sqlite,
    `SELECT t.name, COUNT(DISTINCT q.id) AS count
       FROM tags t JOIN question_tags qt ON qt.tag_id = t.id
       JOIN questions q ON q.id = qt.question_id JOIN documents d ON d.id = q.document_id
      WHERE d.owner_id = ?${filter.sql} AND q.status = 'approved'
      GROUP BY t.name
      ORDER BY count DESC, t.name`,
  ).all(...params) as Array<{ name: string; count: number }>;
  const tagCounts: Record<string, number> = Object.fromEntries(tags.map((item) => [item.name, item.count]));

  // 单次按文档聚合替代 4 次重复的 questions JOIN documents 扫描（sources + grades/regions/textbooks facets）
  const docSummaryRows = prepareCached(
    sqlite,
    `SELECT d.id, d.name, d.grade, d.source_year AS year, d.source_exam_type AS examType,
            d.source_region AS region, d.source_textbook AS textbook, d.source_school AS school,
            COUNT(q.id) AS approvedCount
       FROM documents d JOIN questions q ON q.document_id = d.id
      WHERE d.owner_id = ?${filter.sql} AND q.status = 'approved'
      GROUP BY d.id
      ORDER BY d.created_at DESC`,
  ).all(...params) as Array<{
    id: string; name: string; grade: string | null; year: number | null; examType: string | null;
    region: string | null; textbook: string | null; school: string | null; approvedCount: number;
  }>;

  const sources = docSummaryRows.map(({ id, name, year, examType, region, textbook, school }) => ({
    id, name, year, examType, region, textbook, school,
  }));
  const gradeCounts = new Map<string, number>();
  const regionCounts = new Map<string, number>();
  const textbookCounts = new Map<string, number>();
  for (const row of docSummaryRows) {
    const count = row.approvedCount;
    const gradeVal = row.grade ?? "未设置年级";
    gradeCounts.set(gradeVal, (gradeCounts.get(gradeVal) ?? 0) + count);
    const regionVal = row.region && row.region.length > 0 ? row.region : "未设置地区";
    regionCounts.set(regionVal, (regionCounts.get(regionVal) ?? 0) + count);
    const textbookVal = row.textbook && row.textbook.length > 0 ? row.textbook : "未设置教材";
    textbookCounts.set(textbookVal, (textbookCounts.get(textbookVal) ?? 0) + count);
  }
  const byValueAsc = (a: { value: string }, b: { value: string }) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0);
  const byCountDescValueAsc = (a: { value: string; count: number }, b: { value: string; count: number }) =>
    b.count - a.count || byValueAsc(a, b);
  const facets = {
    grades: Array.from(gradeCounts, ([value, count]) => ({ value, count })).sort(byValueAsc),
    regions: Array.from(regionCounts, ([value, count]) => ({ value, count })).sort(byCountDescValueAsc).slice(0, 40),
    textbooks: Array.from(textbookCounts, ([value, count]) => ({ value, count })).sort(byCountDescValueAsc).slice(0, 30),
  };

  const folders = prepareCached(
    sqlite,
    `SELECT f.id, f.parent_id AS parentId, f.name, f.created_at AS createdAt, f.updated_at AS updatedAt,
            COUNT(CASE WHEN d.id IS NOT NULL AND q.status = 'approved' THEN q.id END) AS questionCount
       FROM question_folders f
       LEFT JOIN questions q ON q.folder_id = f.id
       LEFT JOIN documents d ON d.id = q.document_id AND d.owner_id = f.owner_id${filter.sql}
      WHERE f.owner_id = ?${scope ? ' AND f.subject = ? AND f.stage = ?' : ''} GROUP BY f.id ORDER BY f.name COLLATE NOCASE`,
  ).all(...filter.params, ...params) as Array<{ id: string; parentId: string | null; name: string; questionCount: number; createdAt: string; updatedAt: string }>;
  const profileRow = prepareCached(
    sqlite,
    "SELECT preferred_region AS region, preferred_textbook AS textbook, preferred_grades_json AS gradesJson FROM app_settings WHERE owner_id = ?",
  ).get(ownerId) as { region: string | null; textbook: string | null; gradesJson: string } | undefined;
  return {
    ...result,
    stats,
    tags: tags.map((tag) => tag.name),
    tagCounts,
    sources,
    folders,
    facets,
    profile: {
      region: profileRow?.region ?? "全国",
      textbook: profileRow?.textbook ?? "人教版",
      grades: parseJson<string[]>(profileRow?.gradesJson ?? "[]", []),
    },
  };
}

const GET_DOCUMENTS_SQL = `
  WITH target_ids AS MATERIALIZED (SELECT DISTINCT value AS id FROM json_each(?)),
  run_stats AS (
    SELECT r.document_id AS documentId,
           COUNT(DISTINCT CASE WHEN r.status = 'complete' THEN r.page_number END) AS completedPageCount,
           COUNT(DISTINCT CASE WHEN r.status = 'failed' THEN r.page_number END) AS failedPageCount,
           COUNT(DISTINCT CASE WHEN r.status = 'retry_wait' THEN r.page_number END) AS retryWaitPageCount
      FROM target_ids ti
      CROSS JOIN extraction_runs r ON r.document_id = ti.id
     WHERE r.status IN ('complete', 'failed', 'retry_wait')
     GROUP BY r.document_id
  ),
  latest_run AS (
    SELECT documentId, model, provider
      FROM (
        SELECT r.document_id AS documentId, r.model, r.provider,
               ROW_NUMBER() OVER (PARTITION BY r.document_id ORDER BY r.created_at DESC, r.rowid DESC) AS rn
          FROM target_ids ti
          CROSS JOIN extraction_runs r ON r.document_id = ti.id
         WHERE r.model <> 'pending'
      )
     WHERE rn = 1
  )
  SELECT d.id, d.name, COALESCE(d.subject, '未设置学科') AS subject,
         COALESCE(d.grade, '未设置年级') AS grade, d.page_count AS pageCount,
         d.status, COALESCE(d.source_role,'paper') AS sourceRole, d.created_at AS createdAt, COUNT(q.id) AS questionCount,
         COALESCE(SUM(CASE WHEN q.status = 'approved' THEN 1 ELSE 0 END), 0) AS approvedCount,
         COALESCE(rs.completedPageCount, 0) AS completedPageCount,
         COALESCE(rs.failedPageCount, 0) AS failedPageCount,
         COALESCE(rs.retryWaitPageCount, 0) AS retryWaitPageCount,
         j.status AS jobStatus, j.attempt AS jobAttempt,
         j.next_attempt_at AS nextAttemptAt, j.last_error AS lastError,
         j.question_total AS recognitionQuestionTotal,
         COALESCE(json_array_length(j.completed_question_numbers_json), 0) AS recognizedQuestionCount,
         j.ai_review_enabled AS aiReviewEnabled,
         COALESCE(SUM(CASE WHEN json_valid(q.ai_review_json) AND
           (j.document_id IS NULL OR EXISTS (SELECT 1 FROM json_each(j.completed_question_numbers_json) n WHERE n.value = q.number))
           THEN CASE WHEN json_extract(q.ai_review_json, '$.status') IN ('passed', 'issues') THEN 1 ELSE 0 END ELSE 0 END), 0) AS aiReviewedQuestionCount,
         COALESCE(SUM(CASE WHEN json_valid(q.ai_review_json) AND
           (j.document_id IS NULL OR EXISTS (SELECT 1 FROM json_each(j.completed_question_numbers_json) n WHERE n.value = q.number))
           THEN CASE WHEN json_extract(q.ai_review_json, '$.status') = 'failed' THEN 1 ELSE 0 END ELSE 0 END), 0) AS aiReviewFailedQuestionCount,
         j.stream_phase AS recognitionPhase, j.stream_message AS recognitionMessage,
         j.profile_id AS modelProfileId,
         COALESCE(mp.display_name, NULLIF(lr.model, 'pending')) AS modelDisplayName,
         COALESCE(mp.model, NULLIF(lr.model, 'pending')) AS modelName,
         COALESCE(mp.provider, lr.provider) AS modelProvider
    FROM target_ids ti
    CROSS JOIN documents d ON d.id = ti.id
    LEFT JOIN questions q ON q.document_id = d.id
    LEFT JOIN document_jobs j ON j.document_id = d.id
    LEFT JOIN model_profiles mp ON mp.id = j.profile_id AND mp.owner_id = d.owner_id
    LEFT JOIN run_stats rs ON rs.documentId = d.id
    LEFT JOIN latest_run lr ON lr.documentId = d.id
   WHERE d.owner_id = ? AND d.source_removed_at IS NULL
   GROUP BY d.id`;

export async function getDocuments(ownerId: string, documentIds?: string[]): Promise<SourceDocument[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const ids = documentIds ?? selectDocumentWindow(sqlite, ownerId).ids;
  if (!ids.length) return [];
  const rows = prepareCached(sqlite, GET_DOCUMENTS_SQL).all(JSON.stringify(ids), ownerId) as SourceDocument[];
  const order = new Map(ids.map((id,index)=>[id,index]));
  return rows.sort((a,b)=>order.get(a.id)!-order.get(b.id)!).map(row => ({ ...row, aiReviewEnabled: Boolean(row.aiReviewEnabled) }));
}

export async function getDocumentPage(ownerId: string, options: DocumentListOptions = {}): Promise<DocumentListResult> {
  await ensureDatabase();
  const { ids, ...metadata } = selectDocumentWindow(getSqlite(), ownerId, options);
  return { ...metadata, documents: await getDocuments(ownerId, ids) };
}

export type SavedPaper = {
  id: string;
  title: string;
  subtitle: string;
  settings: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  questions: QuestionWithSource[];
};

export async function getUploadedPaperData(documentId: string, ownerId: string) {
  await ensureDatabase();
  const sqlite = getSqlite();
  const document = prepareCached(
    sqlite,
    `SELECT id, name AS title, status, COALESCE(subject, '') AS subject, COALESCE(grade, '') AS grade
       FROM documents WHERE id = ? AND owner_id = ? AND source_kind = 'uploaded'`,
  ).get(documentId, ownerId) as { id: string; title: string; status: string; subject: string; grade: string } | undefined;
  if (!document) return null;
  // Read the saved recognition results, including retained questions after source-file deletion.
  const rows = prepareCached(
    sqlite,
    `${questionSelect} WHERE d.id = ? AND d.owner_id = ?
      ORDER BY q.page_number, CAST(q.number AS INTEGER), q.number, q.created_at`,
  ).all(documentId, ownerId) as QuestionRow[];
  return { ...document, questions: await hydrateQuestions(rows) };
}

export async function getPaperData(paperId: string, ownerId: string): Promise<SavedPaper | null> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const paper = prepareCached(
    sqlite,
    `SELECT id, title, COALESCE(subtitle, '') AS subtitle, settings_json AS settingsJson,
            created_at AS createdAt, updated_at AS updatedAt
       FROM papers WHERE id = ? AND owner_id = ?`,
  ).get(paperId, ownerId) as { id: string; title: string; subtitle: string; settingsJson: string; createdAt: string; updatedAt: string } | undefined;
  if (!paper) return null;
  // Existing references remain visible if a question later returns to review.
  // Saving still requires approval; do not silently drop such references.
  const rows = prepareCached(
    sqlite,
    `${questionSelect} JOIN paper_items pi ON pi.question_id = q.id
      WHERE pi.paper_id = ? AND d.owner_id = ? ORDER BY pi.position`,
  ).all(paperId, ownerId) as QuestionRow[];
  const questions = await hydrateQuestions(rows, ownerId);
  return {
    id: paper.id,
    title: paper.title,
    subtitle: paper.subtitle,
    settings: parseJson<Record<string, unknown>>(paper.settingsJson, {}),
    createdAt: paper.createdAt,
    updatedAt: paper.updatedAt,
    questions,
  };
}

export async function getPaperPrintData(paperId: string, ownerId: string) {
  const paper = await getPaperData(paperId, ownerId);
  if (!paper) return null;
  const questions = await Promise.all(paper.questions.map(async (question) => ({
    ...question,
    assets: await Promise.all(question.assets.map(async (asset) => {
      if (!asset.cropKey) return asset;
      try {
        const bytes = await getFile(asset.cropKey);
        return { ...asset, url: `data:${contentTypeForKey(asset.cropKey)};base64,${bytes.toString("base64")}` };
      } catch {
        return { ...asset, url: null };
      }
    })),
  })));
  return { ...paper, questions };
}
