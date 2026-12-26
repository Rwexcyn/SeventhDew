/**
 * 零依赖前端接口响应校验器（与 lib/api-contracts.ts 的 Zod 契约严格等价）。
 * 仅供浏览器端组件使用，避免将 ~386 KB 的 Zod v4 运行时与全语种语言包打入首屏 JS chunk。
 */
import { documentStatuses, type DocumentStatus } from "./document-state.ts";

export const MAX_IMPORT_BATCH_SIZE = 1000;

const DOCUMENT_STATUS_SET = new Set<string>(documentStatuses);
const JOB_STATUS_SET = new Set<string>(["queued", "processing", "retry_wait", "paused", "complete", "failed"]);
const PAGE_STATUS_SET = new Set<string>(["queued", "running", "retry_wait", "paused", "complete", "failed"]);
const PREP_STATUS_SET = new Set<string>(["queued", "processing", "retry_wait", "complete", "failed"]);
const QUESTION_NUMBER_RE = /^[1-9]\d*$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableOptionalString(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === "string";
}

function isIntInRange(value: unknown, min: number, max = Infinity): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export type ClientUploadResponse = {
  id: string;
  status?: DocumentStatus;
  pageCount?: number;
  preparationQueued?: boolean;
  name?: string;
  namingWarning?: string;
  [key: string]: unknown;
};

export function parseUploadResponse(raw: unknown): ClientUploadResponse {
  if (!isPlainObject(raw)) throw new Error("无效上传响应格式");
  if (typeof raw.id !== "string" || raw.id.length < 1) throw new Error("上传响应缺少有效 id");
  if (raw.status !== undefined && (typeof raw.status !== "string" || !DOCUMENT_STATUS_SET.has(raw.status))) {
    throw new Error("上传响应 status 无效");
  }
  if (raw.pageCount !== undefined && !isIntInRange(raw.pageCount, 0, 250)) {
    throw new Error("上传响应 pageCount 无效");
  }
  if (raw.preparationQueued !== undefined && typeof raw.preparationQueued !== "boolean") {
    throw new Error("上传响应 preparationQueued 无效");
  }
  if (raw.name !== undefined && typeof raw.name !== "string") {
    throw new Error("上传响应 name 无效");
  }
  if (raw.namingWarning !== undefined && typeof raw.namingWarning !== "string") {
    throw new Error("上传响应 namingWarning 无效");
  }
  return raw as ClientUploadResponse;
}

export type ClientProgressPage = {
  pageId: string;
  pageNumber: number;
  imageUrl: string;
  width: number;
  height: number;
  status: "queued" | "running" | "retry_wait" | "paused" | "complete" | "failed";
  attempt: number;
  error?: string | null;
  nextAttemptAt?: string | null;
  modelDisplayName?: string | null;
  modelName?: string | null;
  modelProvider?: string | null;
  [key: string]: unknown;
};

export type ClientProgressResponse = {
  document: {
    id: string;
    status: DocumentStatus;
    pageCount: number;
    error?: string | null;
    [key: string]: unknown;
  };
  job?: {
    status: "queued" | "processing" | "retry_wait" | "paused" | "complete" | "failed";
    nextAttemptAt?: string | null;
    lastError?: string | null;
    [key: string]: unknown;
  } | null;
  recognition: {
    questionTotal: number | null;
    completedQuestionNumbers: string[];
    completedQuestionCount: number;
    percent: number;
    phase: string;
    lastEventAt: string | null;
    message: string | null;
  };
  pages: ClientProgressPage[];
  processorAvailable?: boolean;
  preparation?: {
    status: "queued" | "processing" | "retry_wait" | "complete" | "failed";
    completedPages: number;
    lastError?: string | null;
    nextAttemptAt?: string | null;
  } | null;
  [key: string]: unknown;
};

export function parseProgressResponse(raw: unknown): ClientProgressResponse {
  if (!isPlainObject(raw)) throw new Error("无效进度响应");

  const doc = raw.document;
  if (!isPlainObject(doc)) throw new Error("进度响应缺少 document");
  if (typeof doc.id !== "string") throw new Error("进度响应 document.id 无效");
  if (typeof doc.status !== "string" || !DOCUMENT_STATUS_SET.has(doc.status)) {
    throw new Error("进度响应 document.status 无效");
  }
  if (!isIntInRange(doc.pageCount, 0, 250)) throw new Error("进度响应 document.pageCount 无效");
  if (!isNullableOptionalString(doc.error)) throw new Error("进度响应 document.error 无效");

  if (raw.job !== undefined && raw.job !== null) {
    if (!isPlainObject(raw.job)) throw new Error("进度响应 job 无效");
    if (typeof raw.job.status !== "string" || !JOB_STATUS_SET.has(raw.job.status)) {
      throw new Error("进度响应 job.status 无效");
    }
    if (!isNullableOptionalString(raw.job.nextAttemptAt) || !isNullableOptionalString(raw.job.lastError)) {
      throw new Error("进度响应 job 字段无效");
    }
  }

  const rec = raw.recognition;
  if (!isPlainObject(rec)) throw new Error("进度响应缺少 recognition");
  if (rec.questionTotal !== null && !isIntInRange(rec.questionTotal, 1)) {
    throw new Error("进度响应 recognition.questionTotal 无效");
  }
  if (
    !Array.isArray(rec.completedQuestionNumbers) ||
    !rec.completedQuestionNumbers.every((item) => typeof item === "string" && QUESTION_NUMBER_RE.test(item))
  ) {
    throw new Error("进度响应 completedQuestionNumbers 无效");
  }
  if (!isIntInRange(rec.completedQuestionCount, 0)) {
    throw new Error("进度响应 completedQuestionCount 无效");
  }
  if (typeof rec.percent !== "number" || !Number.isFinite(rec.percent) || rec.percent < 0 || rec.percent > 100) {
    throw new Error("进度响应 percent 无效");
  }
  if (typeof rec.phase !== "string") throw new Error("进度响应 phase 无效");
  if (
    (rec.lastEventAt !== null && typeof rec.lastEventAt !== "string") ||
    (rec.message !== null && typeof rec.message !== "string")
  ) {
    throw new Error("进度响应 recognition 消息字段无效");
  }

  if (!Array.isArray(raw.pages)) throw new Error("进度响应缺少 pages 数组");
  for (const page of raw.pages) {
    if (!isPlainObject(page)) throw new Error("进度响应 page 无效");
    if (typeof page.pageId !== "string") throw new Error("进度响应 pageId 无效");
    if (!isIntInRange(page.pageNumber, 1, 250)) throw new Error("进度响应 pageNumber 无效");
    if (typeof page.imageUrl !== "string") throw new Error("进度响应 imageUrl 无效");
    if (!isIntInRange(page.width, 1) || !isIntInRange(page.height, 1)) {
      throw new Error("进度响应页面尺寸无效");
    }
    if (typeof page.status !== "string" || !PAGE_STATUS_SET.has(page.status)) {
      throw new Error("进度响应 page.status 无效");
    }
    if (!isIntInRange(page.attempt, 0)) throw new Error("进度响应 page.attempt 无效");
    if (
      !isNullableOptionalString(page.error) ||
      !isNullableOptionalString(page.nextAttemptAt) ||
      !isNullableOptionalString(page.modelDisplayName) ||
      !isNullableOptionalString(page.modelName) ||
      !isNullableOptionalString(page.modelProvider)
    ) {
      throw new Error("进度响应页面文本字段无效");
    }
  }

  if (raw.processorAvailable !== undefined && typeof raw.processorAvailable !== "boolean") {
    throw new Error("进度响应 processorAvailable 无效");
  }

  if (raw.preparation !== undefined && raw.preparation !== null) {
    if (!isPlainObject(raw.preparation)) throw new Error("进度响应 preparation 无效");
    if (typeof raw.preparation.status !== "string" || !PREP_STATUS_SET.has(raw.preparation.status)) {
      throw new Error("进度响应 preparation.status 无效");
    }
    if (!isIntInRange(raw.preparation.completedPages, 0)) {
      throw new Error("进度响应 preparation.completedPages 无效");
    }
    if (
      !isNullableOptionalString(raw.preparation.lastError) ||
      !isNullableOptionalString(raw.preparation.nextAttemptAt)
    ) {
      throw new Error("进度响应 preparation 错误字段无效");
    }
  }

  return raw as ClientProgressResponse;
}
