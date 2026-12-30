import "server-only";
import { type EducationScope } from "./education-scope";
import { stageFromGrade } from "./education-taxonomy";
import { getSqlite, prepareCached } from "../db";
import { ensureDatabase } from "../db/bootstrap";

export type WorkbenchSetFile = {
  id: string;
  name: string;
  role: "paper" | "answer";
  status: string;
  pageCount: number;
  questionCount: number;
  approvedCount: number;
};

export type WorkbenchSetRecord = {
  /** 套 id；没有套的历史原卷为 `doc:<documentId>`。 */
  id: string;
  setId: string | null;
  name: string;
  subject: string;
  grade: string;
  stage: string;
  files: WorkbenchSetFile[];
  fileCount: number;
  answerFileCount: number;
  pageCount: number;
  completedPageCount: number;
  failedPageCount: number;
  questionCount: number;
  approvedCount: number;
  /** 工作台分组：待处理 / 待审核 / 已入库。 */
  group: "preprocessing" | "pending_review" | "reviewed";
  /** 识别细节：识别中 / 识别异常 / 已完成。 */
  recognitionStatus: "processing" | "failed" | "ready";
  primaryDocumentId: string | null;
  createdAt: string;
  updatedAt: string;
};

type SetRow = {
  id: string;
  name: string;
  subject: string | null;
  grade: string | null;
  createdAt: string;
  updatedAt: string;
};

type DocumentRow = {
  id: string;
  setId: string | null;
  name: string;
  role: string;
  status: string;
  pageCount: number;
  subject: string;
  grade: string;
  createdAt: string;
  updatedAt: string;
  completedPageCount: number;
  failedPageCount: number;
  jobStatus: string | null;
  questionCount: number;
  approvedCount: number;
};

function buildFile(document: DocumentRow): WorkbenchSetFile {
  return {
    id: document.id,
    name: document.name,
    role: document.role === "answer" ? "answer" : "paper",
    status: document.status,
    pageCount: document.pageCount,
    questionCount: document.questionCount,
    approvedCount: document.approvedCount,
  };
}

function buildSet(set: SetRow | null, documents: DocumentRow[]): WorkbenchSetRecord {
  const files = documents.map(buildFile);
  const paperFiles = files.filter((file) => file.role === "paper");
  // 主入口原卷优先级：有待审题的原卷 > 有题的原卷 > 已就绪原卷 > 按名称自然序，
  // 确保点击套的「审核」直接进入真正待审的试卷，而不是 0 题空任务或已全部审完的卷。
  const primaryFile = paperFiles.slice().sort((left, right) => {
    const leftPending = left.questionCount > left.approvedCount ? 1 : 0;
    const rightPending = right.questionCount > right.approvedCount ? 1 : 0;
    if (leftPending !== rightPending) return rightPending - leftPending;
    const leftHasQ = left.questionCount > 0 ? 1 : 0;
    const rightHasQ = right.questionCount > 0 ? 1 : 0;
    if (leftHasQ !== rightHasQ) return rightHasQ - leftHasQ;
    return right.questionCount - left.questionCount
      || left.name.localeCompare(right.name, "zh-CN", { numeric: true });
  })[0] ?? files[0];
  const primaryDocument = documents.find((document) => document.id === primaryFile.id)!;
  const pageCount = documents.reduce((sum, document) => sum + document.pageCount, 0);
  // 解析文档没有 extraction_runs 时，只要识别状态已完成就算页数完成，
  // 否则套的识别进度会被它们拖成 0/16。
  const completedPageCount = documents.reduce((sum, document) =>
    sum + (document.role === "answer" && ["complete", "reviewing"].includes(document.status)
      ? document.pageCount
      : document.completedPageCount), 0);
  const failedPageCount = documents.reduce((sum, document) => sum + document.failedPageCount, 0);
  const questionCount = paperFiles.reduce((sum, file) => sum + file.questionCount, 0);
  const approvedCount = paperFiles.reduce((sum, file) => sum + file.approvedCount, 0);
  const inFlight = documents.some((document) =>
    ["uploading", "awaiting_model", "extracting"].includes(document.status)
    || ["queued", "processing", "retry_wait", "paused"].includes(document.jobStatus ?? ""));
  const failed = documents.some((document) =>
    document.status === "failed" || document.failedPageCount > 0 || document.jobStatus === "failed");
  const recognitionStatus = failed ? "failed" : inFlight ? "processing" : "ready";
  const group = recognitionStatus !== "ready"
    ? "preprocessing"
    : questionCount > 0 && approvedCount < questionCount
      ? "pending_review"
      : "reviewed";
  const updatedAt = documents.reduce((latest, document) => document.updatedAt > latest ? document.updatedAt : latest, set?.updatedAt ?? primaryDocument.updatedAt);
  return {
    id: set?.id ?? `doc:${primaryDocument.id}`,
    setId: set?.id ?? null,
    name: (set?.name ?? primaryDocument.name).trim() || primaryDocument.name,
    subject: primaryDocument.subject || set?.subject || "",
    grade: primaryDocument.grade || set?.grade || "",
    stage: stageFromGrade(primaryDocument.grade || set?.grade),
    files,
    fileCount: files.length,
    answerFileCount: files.filter((file) => file.role === "answer").length,
    pageCount,
    completedPageCount,
    failedPageCount,
    questionCount,
    approvedCount,
    group,
    recognitionStatus,
    primaryDocumentId: primaryDocument.id,
    createdAt: set?.createdAt ?? primaryDocument.createdAt,
    updatedAt,
  };
}

/**
 * 工作台按套聚合：一行 = 一套，识别/审核进度取套内所有文档合计。
 * 未挂套的历史原卷按单文件套兜底，避免数据消失。
 */
export async function getWorkbenchSets(ownerId: string, scope?: EducationScope): Promise<WorkbenchSetRecord[]> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const sets = prepareCached(
    sqlite,
    `SELECT id, name, subject, grade, created_at AS createdAt, updated_at AS updatedAt
       FROM paper_sets WHERE owner_id = ?`,
  ).all(ownerId) as SetRow[];
  const documents = prepareCached(
    sqlite,
    `WITH owner_docs AS MATERIALIZED (
       SELECT id, paper_set_id, name, source_role, status, page_count, subject, grade, created_at, updated_at
         FROM documents
        WHERE owner_id = ? AND source_removed_at IS NULL
     ),
     run_stats AS (
       SELECT r.document_id AS documentId,
              COUNT(DISTINCT CASE WHEN r.status = 'complete' THEN r.page_number END) AS completedPageCount,
              COUNT(DISTINCT CASE WHEN r.status = 'failed' THEN r.page_number END) AS failedPageCount
         FROM owner_docs od
         CROSS JOIN extraction_runs r ON r.document_id = od.id
        WHERE r.status IN ('complete', 'failed')
        GROUP BY r.document_id
     ),
     q_stats AS (
       SELECT q.document_id AS documentId,
              COUNT(*) AS questionCount,
              SUM(CASE WHEN q.status = 'approved' THEN 1 ELSE 0 END) AS approvedCount
         FROM owner_docs od
         CROSS JOIN questions q ON q.document_id = od.id
        GROUP BY q.document_id
     )
     SELECT d.id, d.paper_set_id AS setId, d.name, COALESCE(d.source_role, 'paper') AS role, d.status,
            d.page_count AS pageCount, COALESCE(d.subject, '') AS subject, COALESCE(d.grade, '') AS grade,
            d.created_at AS createdAt, d.updated_at AS updatedAt,
            COALESCE(rs.completedPageCount, 0) AS completedPageCount,
            COALESCE(rs.failedPageCount, 0) AS failedPageCount,
            j.status AS jobStatus,
            COALESCE(qs.questionCount, 0) AS questionCount,
            COALESCE(qs.approvedCount, 0) AS approvedCount
       FROM owner_docs d
       LEFT JOIN document_jobs j ON j.document_id = d.id
       LEFT JOIN run_stats rs ON rs.documentId = d.id
       LEFT JOIN q_stats qs ON qs.documentId = d.id
      ORDER BY d.created_at, CASE WHEN COALESCE(d.source_role, 'paper') = 'paper' THEN 0 ELSE 1 END, d.id`,
  ).all(ownerId) as DocumentRow[];
  const setIds = new Set(sets.map((set) => set.id));
  const bySet = new Map<string, DocumentRow[]>();
  const orphans: DocumentRow[] = [];
  for (const document of documents) {
    if (document.setId && setIds.has(document.setId)) {
      const list = bySet.get(document.setId) ?? [];
      list.push(document);
      bySet.set(document.setId, list);
    } else {
      orphans.push(document);
    }
  }
  const records: WorkbenchSetRecord[] = [];
  for (const set of sets) {
    const list = bySet.get(set.id);
    if (!list?.length) continue;
    const record = buildSet(set, list);
    if (scope && ((record.subject || "数学") !== scope.subject || stageFromGrade(record.grade) !== scope.stage)) continue;
    records.push(record);
  }
  for (const document of orphans) {
    const record = buildSet(null, [document]);
    if (scope && ((record.subject || "数学") !== scope.subject || stageFromGrade(record.grade) !== scope.stage)) continue;
    records.push(record);
  }
  records.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return records;
}
