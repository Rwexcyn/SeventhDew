import type { BoundingBox, Question, QuestionDifficulty } from "./types";

const questionTypes = new Set(["single", "multiple", "fill", "answer"]);
const questionDifficulties = new Set(["easy", "medium", "hard", "challenge"]);
const questionStatuses = new Set(["pending", "approved", "needs_attention"]);
const assetKinds = new Set(["figure", "table", "graph"]);
const assetRoles = new Set(["question", "answer"]);

function isValidOptionalDifficulty(value: unknown) {
  return value === undefined || value === null || value === "" || (typeof value === "string" && questionDifficulties.has(value));
}

export function normalizeDifficulty(value: unknown): QuestionDifficulty | null {
  return typeof value === "string" && questionDifficulties.has(value) ? (value as QuestionDifficulty) : null;
}

function isBoundedString(value: unknown, maxLength: number, allowEmpty = true) {
  return typeof value === "string" && value.length <= maxLength && (allowEmpty || value.trim().length > 0);
}

function isPage(value: unknown) {
  return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 10_000;
}

function isBoundingBox(value: unknown): value is BoundingBox {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const box = value as Record<string, unknown>;
  return [box.x, box.y, box.width, box.height].every((number) => typeof number === "number" && Number.isFinite(number));
}

export function validateQuestionPayload(value: Record<string, unknown>): string | null {
  if (value.extractionIssuesResolved !== undefined && typeof value.extractionIssuesResolved !== "boolean") return "识别异常处理状态无效";
  if (value.imageIssuesResolved !== undefined && typeof value.imageIssuesResolved !== "boolean") return "缺图处理状态无效";
  if (!isBoundedString(value.number, 20, false)) return "题号格式无效";
  if (typeof value.type !== "string" || !questionTypes.has(value.type)) return "题型无效";
  if (!isValidOptionalDifficulty(value.difficulty)) return "难度值无效";
  if (!isBoundedString(value.stem, 50_000, false)) return "题干为空或过长";
  if (!isBoundedString(value.answer, 50_000) || !isBoundedString(value.analysis, 100_000)) return "答案或解析格式无效";
  if (!isPage(value.page) || !isBoundingBox(value.bbox)) return "题目页码或范围无效";
  if (typeof value.status !== "string" || !questionStatuses.has(value.status)) return "审核状态无效";
  if (typeof value.confidence !== "number" || !Number.isFinite(value.confidence)) return "置信度无效";
  if (typeof value.needsHumanReview !== "boolean") return "人工复核状态无效";

  if (value.options !== undefined && (!Array.isArray(value.options) || value.options.length > 20
    || value.options.some((option) => !option || typeof option !== "object" || Array.isArray(option)
      || !isBoundedString((option as Record<string, unknown>).key, 20, false)
      || !isBoundedString((option as Record<string, unknown>).content, 20_000)))) {
    return "选项格式无效";
  }
  if (!Array.isArray(value.tags) || value.tags.length > 32
    || value.tags.some((tag) => !isBoundedString(tag, 32, false))) return "标签格式无效";
  if (value.regions !== undefined && (!Array.isArray(value.regions) || value.regions.length > 12
    || value.regions.some((region) => !region || typeof region !== "object" || Array.isArray(region)
      || !isPage((region as Record<string, unknown>).page)
      || !isBoundingBox((region as Record<string, unknown>).bbox)))) {
    return "题目跨页范围格式无效";
  }
  if (!Array.isArray(value.assets) || value.assets.length > 32
    || value.assets.some((asset) => !asset || typeof asset !== "object" || Array.isArray(asset)
      || !isBoundedString((asset as Record<string, unknown>).id, 100, false)
      || typeof (asset as Record<string, unknown>).kind !== "string"
      || !assetKinds.has((asset as Record<string, unknown>).kind as string)
      || typeof (asset as Record<string, unknown>).role !== "string"
      || !assetRoles.has((asset as Record<string, unknown>).role as string)
      || !isPage((asset as Record<string, unknown>).page)
      || !isBoundingBox((asset as Record<string, unknown>).bbox)
      || !isBoundedString((asset as Record<string, unknown>).label, 500))) {
    return "题图格式无效";
  }
  return null;
}

export function asQuestionPayload(value: Record<string, unknown>) {
  return value as unknown as Question;
}

export type QuestionPatchPayload = {
  type: Question["type"];
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer: string;
  analysis: string;
  tags?: string[];
  difficulty?: QuestionDifficulty | null;
  hasDifficulty?: boolean;
  teacherNote?: string;
  hasTeacherNote?: boolean;
};

export function isTeacherNoteOnlyPatch(value: Record<string, unknown>) {
  const keys = Object.keys(value).filter((key) => value[key] !== undefined);
  return keys.length === 1 && keys[0] === "teacherNote";
}

export function validateQuestionPatchPayload(value: Record<string, unknown>): string | null {
  if (isTeacherNoteOnlyPatch(value)) {
    if (!isBoundedString(value.teacherNote, 4_000, true)) return "教学批注过长（最多 4000 字）";
    return null;
  }
  if (typeof value.type !== "string" || !questionTypes.has(value.type)) return "题型无效";
  if (!isValidOptionalDifficulty(value.difficulty)) return "难度值无效";
  if (!isBoundedString(value.stem, 50_000, false)) return "题干为空或过长";
  if (!isBoundedString(value.answer, 50_000) || !isBoundedString(value.analysis, 100_000)) return "答案或解析格式无效";
  if (value.teacherNote !== undefined && !isBoundedString(value.teacherNote, 4_000, true)) return "教学批注过长（最多 4000 字）";
  if (value.options !== undefined && (!Array.isArray(value.options) || value.options.length > 20
    || value.options.some((option) => !option || typeof option !== "object" || Array.isArray(option)
      || !isBoundedString((option as Record<string, unknown>).key, 20, false)
      || !isBoundedString((option as Record<string, unknown>).content, 20_000)))) {
    return "选项格式无效";
  }
  if (value.tags !== undefined && (!Array.isArray(value.tags) || value.tags.length > 32
    || value.tags.some((tag) => !isBoundedString(tag, 32, false)))) {
    return "标签格式无效";
  }
  return null;
}

export function asQuestionPatchPayload(value: Record<string, unknown>): QuestionPatchPayload {
  return {
    type: value.type as Question["type"],
    stem: String(value.stem ?? ""),
    options: Array.isArray(value.options)
      ? value.options.map((option) => ({
          key: String((option as Record<string, unknown>).key).trim(),
          content: String((option as Record<string, unknown>).content),
        }))
      : undefined,
    answer: String(value.answer ?? ""),
    analysis: String(value.analysis ?? ""),
    tags: Array.isArray(value.tags) ? value.tags.map((tag) => String(tag).trim()).filter(Boolean) : undefined,
    difficulty: normalizeDifficulty(value.difficulty),
    hasDifficulty: Object.prototype.hasOwnProperty.call(value, "difficulty"),
    teacherNote: typeof value.teacherNote === "string" ? value.teacherNote.trim() : undefined,
    hasTeacherNote: Object.prototype.hasOwnProperty.call(value, "teacherNote"),
  };
}

export type ManualQuestionPayload = {
  type: Question["type"];
  stem: string;
  options: Array<{ key: string; content: string }>;
  answer: string;
  analysis: string;
  difficulty: QuestionDifficulty | null;
  teacherNote: string;
  tags: string[];
  subject: string;
  grade: string;
  sourceLabel?: string;
  imageDataUrl?: string;
  imageLabel?: string;
};

export function validateManualQuestionPayload(value: Record<string, unknown>): string | null {
  const baseError = validateQuestionPatchPayload({
    ...value,
    answer: value.answer ?? "",
    analysis: value.analysis ?? "",
  });
  if (baseError) return baseError;
  if (value.subject !== undefined && !isBoundedString(value.subject, 32, false)) return "学科无效";
  if (value.grade !== undefined && !isBoundedString(value.grade, 32, false)) return "年级无效";
  if (value.sourceLabel !== undefined && !isBoundedString(value.sourceLabel, 80, true)) return "来源名称过长";
  if (value.imageLabel !== undefined && !isBoundedString(value.imageLabel, 120, true)) return "图片说明过长";
  if (value.imageDataUrl !== undefined && value.imageDataUrl !== "") {
    if (typeof value.imageDataUrl !== "string" || !value.imageDataUrl.startsWith("data:image/") || value.imageDataUrl.length > 16_000_000) {
      return "题图格式无效或图片过大（需小于 12MB）";
    }
  }
  return null;
}

export function asManualQuestionPayload(value: Record<string, unknown>): ManualQuestionPayload {
  const base = asQuestionPatchPayload({
    ...value,
    answer: value.answer ?? "",
    analysis: value.analysis ?? "",
  });
  return {
    type: base.type,
    stem: base.stem,
    options: base.options ?? [],
    answer: base.answer,
    analysis: base.analysis,
    difficulty: normalizeDifficulty(value.difficulty),
    teacherNote: typeof value.teacherNote === "string" ? value.teacherNote.trim() : "",
    tags: base.tags ?? [],
    subject: typeof value.subject === "string" && value.subject.trim() ? value.subject.trim() : "数学",
    grade: typeof value.grade === "string" && value.grade.trim() ? value.grade.trim() : "高一",
    sourceLabel: typeof value.sourceLabel === "string" && value.sourceLabel.trim() ? value.sourceLabel.trim() : undefined,
    imageDataUrl: typeof value.imageDataUrl === "string" && value.imageDataUrl.startsWith("data:image/") ? value.imageDataUrl : undefined,
    imageLabel: typeof value.imageLabel === "string" && value.imageLabel.trim() ? value.imageLabel.trim() : undefined,
  };
}
