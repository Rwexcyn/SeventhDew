import { documentScopeSql, documentStageSql, defaultEducationScope, type EducationScope } from "./education-scope";
import "server-only";

import { getSqlite, prepareCached, sqliteTransaction } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { stageFromGrade } from "./education-taxonomy";
import { deleteDocuments } from "./document-bulk-actions";
import { deleteDocumentFile } from "./file-storage";
import { now } from "./server";

export type PaperFolderRecord = {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
};

/** 套内的一份文件（原卷或解析）。 */
export type PaperLibraryFile = {
  id: string;
  name: string;
  role: "paper" | "answer";
  status: string;
  pageCount: number;
  questionCount: number;
  approvedCount: number;
  missingAnswerCount: number;
  missingAnalysisCount: number;
  removed: boolean;
  originalUrl: string | null;
};

/**
 * 试卷库中的一行：上传原卷按「套」聚合，一行为一套；组卷作品一行一份。
 * 套的标题、科目、年级取套内原卷文件，文件夹取 paper_sets.folder_id。
 */
export type PaperLibraryRecord = {
  id: string;
  /** 上传原卷所在套的 id；组卷作品和未归套的历史原卷为 null。 */
  setId: string | null;
  kind: "uploaded" | "assembled";
  grade: string;
  status: string;
  originalUrl: string | null;
  sourceRemoved: boolean;
  approvedCount: number;
  folderId: string | null;
  title: string;
  subtitle: string;
  subject: string;
  stage: string;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
  /** 打开预览 / 审核 / 题库时使用的主文件 id。 */
  primaryDocumentId: string | null;
  files: PaperLibraryFile[];
  answerFileCount: number;
  missingAnswerCount: number;
  missingAnalysisCount: number;
  /** 以下仅上传原卷有值，用于「修改详情」 */
  sourceYear?: number | null;
  sourceExamType?: string;
  sourceRegion?: string;
  sourceTextbook?: string;
  sourceSchool?: string;
};

type SetRow = {
  id: string;
  name: string;
  subject: string | null;
  grade: string | null;
  folderId: string | null;
  createdAt: string;
  updatedAt: string;
};

type DocumentFileRow = {
  id: string;
  setId: string | null;
  name: string;
  role: string;
  status: string;
  pageCount: number;
  subject: string;
  grade: string;
  sourceYear: number | null;
  sourceExamType: string;
  sourceRegion: string;
  sourceTextbook: string;
  sourceSchool: string;
  originalKey: string | null;
  sourceRemovedAt: string | null;
  folderId: string | null;
  createdAt: string;
  updatedAt: string;
  questionCount: number;
  approvedCount: number;
  missingAnswerCount: number;
  missingAnalysisCount: number;
};

type AssembledPaperRow = {
  id: string;
  folderId: string | null;
  title: string;
  subtitle: string;
  createdAt: string;
  updatedAt: string;
  questionCount: number;
  settingsJson: string;
};

function cleanName(value: unknown, label: string) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 60 || /[\\/:*?"<>|]/.test(name)) throw new Error(`${label}需为 1–60 个字符，且不能包含 \\ / : * ? \" < > |`);
  return name;
}

function cleanTitle(value: unknown) {
  const title = typeof value === "string" ? value.trim() : "";
  if (!title || title.length > 160 || /[\u0000-\u001f\u007f]/.test(title)) throw new Error("试卷名称需为 1–160 个字符");
  return title;
}

function optionalText(value: unknown, label: string, max: number) {
  if (value === undefined) return undefined;
  if (value === null) return "";
  if (typeof value !== "string") throw new Error(`${label}格式无效`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${label}不能超过 ${max} 个字符`);
  return text;
}

function optionalYear(value: unknown) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const year = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new Error("年份需在 1900–2200 之间");
  return year;
}

function fileUrl(key: string | null, removed: boolean) {
  return key && !removed ? `/api/files/${key.split("/").map(encodeURIComponent).join("/")}` : null;
}

function toLibraryFile(document: DocumentFileRow): PaperLibraryFile {
  const removed = Boolean(document.sourceRemovedAt);
  return {
    id: document.id,
    name: document.name,
    role: document.role === "answer" ? "answer" : "paper",
    status: document.status,
    pageCount: document.pageCount,
    questionCount: document.questionCount,
    approvedCount: document.approvedCount,
    missingAnswerCount: document.missingAnswerCount,
    missingAnalysisCount: document.missingAnalysisCount,
    removed,
    originalUrl: fileUrl(document.originalKey, removed),
  };
}

/** 一行（套）的状态：看有题的原卷文件；解析只负责提供答案。 */
function uploadedStatus(files: PaperLibraryFile[], questionCount: number, approvedCount: number) {
  const live = files.filter((file) => !file.removed);
  if (!live.length) return "source_removed";
  if (live.some((file) => file.status === "failed")) return "failed";
  const inFlight = live.find((file) => file.status === "extracting")
    ?? live.find((file) => file.status === "uploading")
    ?? live.find((file) => file.status === "awaiting_model");
  if (inFlight) return inFlight.status;
  if (!questionCount) return "unrecognized";
  return approvedCount >= questionCount ? "complete" : "reviewing";
}

function inScope(subject: string, grade: string, scope?: EducationScope) {
  if (!scope) return true;
  return (subject || "数学") === scope.subject && stageFromGrade(grade) === scope.stage;
}

function buildSetRecord(set: SetRow, documents: DocumentFileRow[]): PaperLibraryRecord {
  const files = documents.map(toLibraryFile);
  const paperFiles = files.filter((file) => file.role === "paper");
  // 文件夹导入可能出现多份 paper 角色（例如两份原卷变体）；用题目最多的那份做重建原卷。
  const byQuestions = (left: PaperLibraryFile, right: PaperLibraryFile) => right.questionCount - left.questionCount;
  const primary = paperFiles.filter((file) => !file.removed).sort(byQuestions)[0]
    ?? paperFiles.slice().sort(byQuestions)[0]
    ?? files.find((file) => !file.removed) ?? files[0];
  const primaryDocument = documents.find((document) => document.id === primary.id)!;
  const livePapers = paperFiles.filter((file) => !file.removed);
  const questionCount = paperFiles.reduce((sum, file) => sum + file.questionCount, 0);
  const approvedCount = paperFiles.reduce((sum, file) => sum + file.approvedCount, 0);
  const statusFiles = paperFiles.length ? paperFiles : files;
  const updatedAt = documents.reduce((latest, document) => document.updatedAt > latest ? document.updatedAt : latest, set.updatedAt);
  return {
    id: set.id,
    setId: set.id,
    kind: "uploaded",
    title: set.name.trim() || primary.name,
    subtitle: "",
    subject: primaryDocument.subject || set.subject || "",
    grade: primaryDocument.grade || set.grade || "",
    stage: stageFromGrade(primaryDocument.grade || set.grade),
    folderId: set.folderId,
    status: uploadedStatus(statusFiles, questionCount, approvedCount),
    originalUrl: primary.originalUrl,
    sourceRemoved: files.every((file) => file.removed),
    approvedCount,
    questionCount,
    createdAt: set.createdAt,
    updatedAt,
    primaryDocumentId: primary.id,
    files,
    answerFileCount: files.filter((file) => file.role === "answer" && !file.removed).length,
    missingAnswerCount: livePapers.reduce((sum, file) => sum + file.missingAnswerCount, 0),
    missingAnalysisCount: livePapers.reduce((sum, file) => sum + file.missingAnalysisCount, 0),
    sourceYear: primaryDocument.sourceYear,
    sourceExamType: primaryDocument.sourceExamType,
    sourceRegion: primaryDocument.sourceRegion,
    sourceTextbook: primaryDocument.sourceTextbook,
    sourceSchool: primaryDocument.sourceSchool,
  };
}

/** 历史数据里可能有没挂进套的上传原卷，先按单文件一行显示，不丢数据。 */
function buildOrphanRecord(document: DocumentFileRow): PaperLibraryRecord {
  const file = toLibraryFile(document);
  const status = uploadedStatus([file], file.questionCount, file.approvedCount);
  return {
    id: document.id,
    setId: null,
    kind: "uploaded",
    title: document.name,
    subtitle: "",
    subject: document.subject,
    grade: document.grade,
    stage: stageFromGrade(document.grade),
    folderId: document.folderId,
    status,
    originalUrl: file.originalUrl,
    sourceRemoved: file.removed,
    approvedCount: file.approvedCount,
    questionCount: file.questionCount,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    primaryDocumentId: document.id,
    files: [file],
    answerFileCount: file.role === "answer" && !file.removed ? 1 : 0,
    missingAnswerCount: file.removed ? 0 : file.missingAnswerCount,
    missingAnalysisCount: file.removed ? 0 : file.missingAnalysisCount,
    sourceYear: document.sourceYear,
    sourceExamType: document.sourceExamType,
    sourceRegion: document.sourceRegion,
    sourceTextbook: document.sourceTextbook,
    sourceSchool: document.sourceSchool,
  };
}

export async function getPaperLibrary(ownerId: string, scope?: EducationScope) {
  await ensureDatabase();
  const sqlite = getSqlite();
  const filter = documentScopeSql(scope);
  const folders = prepareCached(
    sqlite,
    `SELECT id, parent_id AS parentId, name, created_at AS createdAt, updated_at AS updatedAt
       FROM paper_folders WHERE owner_id = ?${scope ? ' AND subject = ? AND stage = ?' : ''} ORDER BY name COLLATE NOCASE`,
  ).all(ownerId, ...filter.params) as PaperFolderRecord[];
  const assembledRows = prepareCached(
    sqlite,
    `SELECT p.id, p.folder_id AS folderId, p.title, COALESCE(p.subtitle, '') AS subtitle,
       p.settings_json AS settingsJson, p.created_at AS createdAt, p.updated_at AS updatedAt,
       COUNT(pi.question_id) AS questionCount
     FROM papers p LEFT JOIN paper_items pi ON pi.paper_id = p.id
     WHERE p.owner_id = ?${scope ? " AND json_extract(p.settings_json, '$.subject') = ? AND json_extract(p.settings_json, '$.stage') = ?" : ''} GROUP BY p.id ORDER BY p.updated_at DESC`,
  ).all(ownerId, ...filter.params) as AssembledPaperRow[];
  const papers: PaperLibraryRecord[] = assembledRows.map(({ settingsJson, ...paper }) => {
    let settings: Record<string, unknown> = {};
    try { settings = JSON.parse(settingsJson) as Record<string, unknown>; } catch { /* use empty metadata */ }
    return {
      ...paper, setId: null, kind: "assembled", grade: typeof settings.grade === "string" ? settings.grade : "",
      status: "saved", originalUrl: null, sourceRemoved: false, approvedCount: paper.questionCount,
      subject: typeof settings.subject === "string" ? settings.subject : "",
      stage: typeof settings.stage === "string" ? settings.stage : "",
      primaryDocumentId: null, files: [], answerFileCount: 0, missingAnswerCount: 0, missingAnalysisCount: 0,
    };
  });

  // 上传原卷按套聚合。读全量后在内存里按「原卷文件」判学段：
  // 套的 subject/grade 历史上不准，只有文件上的元数据可信用。
  const setRows = prepareCached(
    sqlite,
    `SELECT id, name, subject, grade, folder_id AS folderId, created_at AS createdAt, updated_at AS updatedAt
       FROM paper_sets WHERE owner_id = ?`,
  ).all(ownerId) as SetRow[];
  const documentRows = prepareCached(
    sqlite,
    `WITH uploaded_docs AS MATERIALIZED (
       SELECT id, paper_set_id, name, source_role, status, page_count, subject, grade,
              source_year, source_exam_type, source_region, source_textbook, source_school,
              original_key, source_removed_at, paper_folder_id, created_at, updated_at
         FROM documents
        WHERE owner_id = ? AND source_kind = 'uploaded'
     ),
     q_stats AS (
       SELECT q.document_id AS documentId,
              COUNT(*) AS questionCount,
              SUM(CASE WHEN q.status = 'approved' THEN 1 ELSE 0 END) AS approvedCount,
              SUM(CASE WHEN q.answer = '' OR q.answer IS NULL THEN 1 ELSE 0 END) AS missingAnswerCount,
              SUM(CASE WHEN q.analysis = '' OR q.analysis IS NULL THEN 1 ELSE 0 END) AS missingAnalysisCount
         FROM uploaded_docs ud
         CROSS JOIN questions q ON q.document_id = ud.id
        GROUP BY q.document_id
     )
     SELECT d.id, d.paper_set_id AS setId, d.name, COALESCE(d.source_role, 'paper') AS role, d.status,
            d.page_count AS pageCount, COALESCE(d.subject, '') AS subject, COALESCE(d.grade, '') AS grade,
            d.source_year AS sourceYear, COALESCE(d.source_exam_type, '') AS sourceExamType,
            COALESCE(d.source_region, '') AS sourceRegion, COALESCE(d.source_textbook, '') AS sourceTextbook,
            COALESCE(d.source_school, '') AS sourceSchool, d.original_key AS originalKey,
            d.source_removed_at AS sourceRemovedAt, d.paper_folder_id AS folderId,
            d.created_at AS createdAt, d.updated_at AS updatedAt,
            COALESCE(qs.questionCount, 0) AS questionCount,
            COALESCE(qs.approvedCount, 0) AS approvedCount,
            COALESCE(qs.missingAnswerCount, 0) AS missingAnswerCount,
            COALESCE(qs.missingAnalysisCount, 0) AS missingAnalysisCount
       FROM uploaded_docs d
       LEFT JOIN q_stats qs ON qs.documentId = d.id
      ORDER BY d.created_at`,
  ).all(ownerId) as DocumentFileRow[];
  const setIds = new Set(setRows.map((set) => set.id));
  const documentsBySet = new Map<string, DocumentFileRow[]>();
  const orphans: DocumentFileRow[] = [];
  for (const document of documentRows) {
    if (document.setId && setIds.has(document.setId)) {
      const list = documentsBySet.get(document.setId) ?? [];
      list.push(document);
      documentsBySet.set(document.setId, list);
    } else {
      orphans.push(document);
    }
  }
  for (const set of setRows) {
    const documents = documentsBySet.get(set.id);
    if (!documents?.length) continue;
    const record = buildSetRecord(set, documents);
    if (inScope(record.subject, record.grade, scope)) papers.push(record);
  }
  for (const document of orphans) {
    if (!inScope(document.subject, document.grade, scope)) continue;
    papers.push(buildOrphanRecord(document));
  }
  papers.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { folders, papers };
}

export async function createPaperFolder(ownerId: string, nameValue: unknown, parentId: string | null, scope: EducationScope = defaultEducationScope) {
  await ensureDatabase();
  const name = cleanName(nameValue, "文件夹名称");
  const id = crypto.randomUUID();
  const timestamp = now();
  sqliteTransaction((transaction) => {
    if (parentId && !transaction.prepare("SELECT 1 FROM paper_folders WHERE id = ? AND owner_id = ? AND subject = ? AND stage = ?").get(parentId, ownerId, scope.subject, scope.stage)) {
      throw new Error("上级文件夹不存在");
    }
    const duplicate = transaction.prepare(
      "SELECT id FROM paper_folders WHERE owner_id = ? AND subject = ? AND stage = ? AND parent_id IS ? AND name = ? COLLATE NOCASE",
    ).get(ownerId, scope.subject, scope.stage, parentId, name);
    if (duplicate) throw new Error("当前目录已有同名文件夹");
    transaction.prepare(
      "INSERT INTO paper_folders (id, owner_id, parent_id, name, created_at, updated_at, subject, stage) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, ownerId, parentId, name, timestamp, timestamp, scope.subject, scope.stage);
  });
  return { id, parentId, name, createdAt: timestamp, updatedAt: timestamp } satisfies PaperFolderRecord;
}

export async function renamePaperFolder(ownerId: string, folderId: string, nameValue: unknown) {
  await ensureDatabase();
  const name = cleanName(nameValue, "文件夹名称");
  sqliteTransaction((transaction) => {
    const folder = transaction.prepare("SELECT parent_id AS parentId, subject, stage FROM paper_folders WHERE id = ? AND owner_id = ?").get(folderId, ownerId) as { parentId: string | null; subject: string; stage: string } | undefined;
    if (!folder) throw new Error("文件夹不存在");
    const duplicate = transaction.prepare(
      "SELECT id FROM paper_folders WHERE owner_id = ? AND subject = ? AND stage = ? AND parent_id IS ? AND name = ? COLLATE NOCASE AND id <> ?",
    ).get(ownerId, folder.subject, folder.stage, folder.parentId, name, folderId);
    if (duplicate) throw new Error("当前目录已有同名文件夹");
    transaction.prepare("UPDATE paper_folders SET name = ?, updated_at = ? WHERE id = ? AND owner_id = ?").run(name, now(), folderId, ownerId);
  });
  return { renamed: true };
}

export async function deletePaperFolder(ownerId: string, folderId: string) {
  await ensureDatabase();
  sqliteTransaction((transaction) => {
    if (!transaction.prepare("SELECT 1 FROM paper_folders WHERE id = ? AND owner_id = ?").get(folderId, ownerId)) {
      throw new Error("文件夹不存在");
    }
    const contents = transaction.prepare(
      `SELECT (SELECT COUNT(*) FROM paper_folders WHERE parent_id = ? AND owner_id = ?) +
              (SELECT COUNT(*) FROM papers WHERE folder_id = ? AND owner_id = ?) +
              (SELECT COUNT(*) FROM documents WHERE paper_folder_id = ? AND owner_id = ?) +
              (SELECT COUNT(*) FROM paper_sets WHERE folder_id = ? AND owner_id = ?) AS count`,
    ).get(folderId, ownerId, folderId, ownerId, folderId, ownerId, folderId, ownerId) as { count: number };
    if (contents.count) throw new Error("文件夹不为空，请先移动或删除其中内容");
    transaction.prepare("DELETE FROM paper_folders WHERE id = ? AND owner_id = ?").run(folderId, ownerId);
  });
  return { deleted: true };
}

/** 修改一套试卷：标题/文件夹落在 paper_sets 上，科目年级等元数据同步到套内全部文件。 */
export async function updatePaperSet(ownerId: string, setId: string, input: {
  name?: unknown;
  folderId?: unknown;
  subject?: unknown;
  grade?: unknown;
  year?: unknown;
  examType?: unknown;
  region?: unknown;
  textbook?: unknown;
  school?: unknown;
}) {
  await ensureDatabase();
  const name = input.name !== undefined ? cleanTitle(input.name) : undefined;
  const subject = optionalText(input.subject, "科目", 60);
  const grade = optionalText(input.grade, "年级", 60);
  const examType = optionalText(input.examType, "考试类型", 120);
  const region = optionalText(input.region, "地区", 200);
  const textbook = optionalText(input.textbook, "教材版本", 200);
  const school = optionalText(input.school, "学校", 200);
  const year = optionalYear(input.year);
  let folderId: string | null | undefined;
  if (input.folderId !== undefined) {
    if (input.folderId !== null && typeof input.folderId !== "string") throw new Error("目标文件夹无效");
    folderId = input.folderId ? input.folderId : null;
  }
  const timestamp = now();
  sqliteTransaction((transaction) => {
    const set = transaction.prepare(
      "SELECT id, subject, grade, folder_id AS folderId FROM paper_sets WHERE id = ? AND owner_id = ?",
    ).get(setId, ownerId) as Pick<SetRow, "id" | "subject" | "grade" | "folderId"> | undefined;
    if (!set) throw new Error("试卷不存在");
    if (name !== undefined && transaction.prepare(
      "SELECT id FROM paper_sets WHERE owner_id = ? AND name = ? COLLATE NOCASE AND id <> ?",
    ).get(ownerId, name, setId)) {
      throw new Error("已有同名试卷，请换一个名称");
    }
    const primary = transaction.prepare(
      `SELECT subject, grade FROM documents WHERE paper_set_id = ? AND owner_id = ?
        ORDER BY (source_role = 'paper') DESC, (source_removed_at IS NULL) DESC, created_at LIMIT 1`,
    ).get(setId, ownerId) as { subject: string | null; grade: string | null } | undefined;
    const nextSubject = subject !== undefined ? subject : (primary?.subject ?? set.subject ?? "");
    const nextGrade = grade !== undefined ? grade : (primary?.grade ?? set.grade ?? "");
    let nextFolderId = folderId !== undefined ? folderId : set.folderId;
    if (nextFolderId) {
      const folder = transaction.prepare(
        "SELECT subject, stage FROM paper_folders WHERE id = ? AND owner_id = ?",
      ).get(nextFolderId, ownerId) as { subject: string; stage: string } | undefined;
      if (!folder) throw new Error("目标文件夹不存在");
      if (folder.subject !== (nextSubject || "数学") || folder.stage !== stageFromGrade(nextGrade)) {
        if (folderId !== undefined) throw new Error("目标文件夹与试卷的科目/学段不一致");
        nextFolderId = null;
      }
    }
    transaction.prepare(
      "UPDATE paper_sets SET name = COALESCE(?, name), subject = ?, grade = ?, folder_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?",
    ).run(name ?? null, nextSubject || null, nextGrade || null, nextFolderId, timestamp, setId, ownerId);

    const assignments: string[] = [];
    const values: unknown[] = [];
    const add = (column: string, value: unknown) => { assignments.push(`${column} = ?`); values.push(value); };
    if (subject !== undefined) add("subject", subject || null);
    if (grade !== undefined) add("grade", grade || null);
    if (year !== undefined) add("source_year", year);
    if (examType !== undefined) add("source_exam_type", examType || null);
    if (region !== undefined) add("source_region", region || null);
    if (textbook !== undefined) add("source_textbook", textbook || null);
    if (school !== undefined) add("source_school", school || null);
    if (assignments.length) {
      transaction.prepare(
        `UPDATE documents SET ${assignments.join(", ")}, updated_at = ? WHERE paper_set_id = ? AND owner_id = ?`,
      ).run(...values, timestamp, setId, ownerId);
    }
    if (subject !== undefined || grade !== undefined) {
      // 改科目/学段后，旧的文件夹和题目文件夹链接可能已经越界，按文档接口同样的规则清掉。
      transaction.prepare(
        `UPDATE documents AS d SET paper_folder_id = NULL WHERE d.paper_set_id = ? AND d.owner_id = ?
          AND d.paper_folder_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM paper_folders f
            WHERE f.id = d.paper_folder_id AND f.owner_id = d.owner_id
              AND f.subject = COALESCE(NULLIF(d.subject, ''), '数学') AND f.stage = (${documentStageSql("d")}))`,
      ).run(setId, ownerId);
      transaction.prepare(
        `UPDATE questions SET folder_id = NULL
          WHERE document_id IN (SELECT id FROM documents WHERE paper_set_id = ? AND owner_id = ?)
            AND folder_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM question_folders f JOIN documents d ON d.id = questions.document_id
              WHERE f.id = questions.folder_id AND f.owner_id = d.owner_id
                AND f.subject = COALESCE(NULLIF(d.subject, ''), '数学') AND f.stage = (${documentStageSql("d")}))`,
      ).run(setId, ownerId);
    }
  });
  return { updated: true };
}

/** 删除套内全部原文件（保留已入库题目），套本身和题目引用都保留。 */
export async function deletePaperSet(ownerId: string, setId: string) {
  await ensureDatabase();
  const sqlite = getSqlite();
  if (!sqlite.prepare("SELECT 1 FROM paper_sets WHERE id = ? AND owner_id = ?").get(setId, ownerId)) {
    throw new Error("试卷不存在");
  }
  const documentIds = (sqlite.prepare(
    "SELECT id FROM documents WHERE paper_set_id = ? AND owner_id = ? AND source_removed_at IS NULL",
  ).all(setId, ownerId) as Array<{ id: string }>).map((row) => row.id);
  if (!documentIds.length) throw new Error("原文件已删除");
  const outcome = sqliteTransaction((transaction) => deleteDocuments(transaction, {
    ownerId, documentIds, mode: "source_only", timestamp: now(),
  }));
  const removedFiles = await Promise.allSettled(outcome.fileKeys.map((key) => deleteDocumentFile(key)));
  return {
    deleted: outcome.deleted,
    mode: "source_only",
    questionsRetained: true,
    fileDeleteFailures: removedFiles.filter((result) => result.status === "rejected").length,
  };
}

export async function updateLibraryPaper(ownerId: string, paperId: string, input: { title?: unknown; folderId?: unknown }) {
  await ensureDatabase();
  const title = input.title !== undefined ? cleanName(input.title, "试卷名称") : undefined;
  const folderId = input.folderId !== undefined
    ? typeof input.folderId === "string" && input.folderId ? input.folderId : null
    : undefined;
  sqliteTransaction((transaction) => {
    const paper = transaction.prepare("SELECT id, settings_json AS settingsJson FROM papers WHERE id = ? AND owner_id = ?").get(paperId, ownerId) as { id: string; settingsJson: string } | undefined;
    if (!paper) throw new Error("试卷不存在");
    const settings = JSON.parse(paper.settingsJson) as EducationScope;
    if (folderId && !transaction.prepare("SELECT 1 FROM paper_folders WHERE id = ? AND owner_id = ? AND subject = ? AND stage = ?").get(folderId, ownerId, settings.subject, settings.stage)) {
      throw new Error("目标文件夹不存在");
    }
    const timestamp = now();
    if (title !== undefined) transaction.prepare("UPDATE papers SET title = ?, updated_at = ? WHERE id = ? AND owner_id = ?").run(title, timestamp, paperId, ownerId);
    if (folderId !== undefined) transaction.prepare("UPDATE papers SET folder_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?").run(folderId, timestamp, paperId, ownerId);
  });
  return { updated: true };
}

export async function deleteLibraryPaper(ownerId: string, paperId: string) {
  await ensureDatabase();
  const result = getSqlite().prepare("DELETE FROM papers WHERE id = ? AND owner_id = ?").run(paperId, ownerId);
  if (!result.changes) throw new Error("试卷不存在");
  return { deleted: true };
}
