/**
 * 试卷库展示层的纯函数兜底（不读写数据库）：
 * 1. 标题 / 套内文件名若是 UUID 或 24 位以上十六进制这类机器生成脏值，只换展示文案；
 * 2. subtitle 里的「建议用时 N 分钟」在 5–600 之外时，保存前阻止并给出提示，列表里显示「建议用时异常」。
 */

export type PaperDisplayKind = "uploaded" | "assembled";
export type PaperFileRole = "paper" | "answer";

export const UNNAMED_ASSEMBLED_PAPER = "未命名组卷";
export const UNNAMED_UPLOADED_PAPER = "未命名原卷";
export const SUGGESTED_MINUTES_MIN = 5;
export const SUGGESTED_MINUTES_MAX = 600;
export const SUGGESTED_MINUTES_ABNORMAL = "建议用时异常";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_HEX_PATTERN = /^[0-9a-f]{24,}$/i;
const FILE_EXTENSION_PATTERN = /\.[a-z0-9]{1,8}$/i;

/** 每次调用新建正则，避免全局 lastIndex 在匹配之间互相影响。 */
function suggestedMinutesPattern() {
  return /建议用时\s*[:：]?\s*([+-]?\d+(?:\.\d+)?)\s*分钟/g;
}

function stripOpaqueDecoration(value: string) {
  return value.trim().replace(/^[{(\[]+/, "").replace(/[})\]]+$/, "").trim();
}

/** 标题 / 文件名是否为 UUID 或 24 位以上十六进制这类机器生成值（允许带文件扩展名或花括号）。 */
export function isOpaquePaperTitle(title: string | null | undefined): boolean {
  if (typeof title !== "string") return false;
  const trimmed = title.trim();
  if (!trimmed) return false;
  const core = stripOpaqueDecoration(trimmed.replace(FILE_EXTENSION_PATTERN, ""));
  return UUID_PATTERN.test(core) || LONG_HEX_PATTERN.test(core);
}

/** 列表、确认框、重命名输入框、搜索都使用同一套可读标题，避免把 UUID 暴露给老师。 */
export function paperDisplayTitle(title: string | null | undefined, kind: PaperDisplayKind): string {
  const trimmed = typeof title === "string" ? title.trim() : "";
  if (!trimmed || isOpaquePaperTitle(trimmed)) {
    return kind === "assembled" ? UNNAMED_ASSEMBLED_PAPER : UNNAMED_UPLOADED_PAPER;
  }
  return trimmed;
}

/** 套内文件名同样兜底：只替换机器生成的文件名，保留扩展名方便老师辨认文件类型。 */
export function paperDisplayFileName(name: string | null | undefined, role: PaperFileRole): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) return role === "answer" ? "未命名解析" : "未命名原卷";
  if (!isOpaquePaperTitle(trimmed)) return trimmed;
  const extension = trimmed.match(FILE_EXTENSION_PATTERN)?.[0] ?? "";
  return `${role === "answer" ? "未命名解析" : "未命名原卷"}${extension}`;
}

type SuggestedMinutesMatch = { value: number; raw: string };

function suggestedMinutesMatches(subtitle: string): SuggestedMinutesMatch[] {
  return Array.from(subtitle.matchAll(suggestedMinutesPattern()), (match) => ({
    value: Number(match[1]),
    raw: match[1],
  }));
}

function isValidSuggestedMinutes(minutes: number) {
  return Number.isFinite(minutes) && minutes >= SUGGESTED_MINUTES_MIN && minutes <= SUGGESTED_MINUTES_MAX;
}

/**
 * 保存 / 更新组卷前调用：返回可直接展示给老师的错误信息；合法（含没有「建议用时」）时返回 null。
 * 多个「建议用时」时逐个检查，任何一个越界都阻止保存。
 */
export function validatePaperSubtitle(subtitle: string | null | undefined): string | null {
  const text = typeof subtitle === "string" ? subtitle : "";
  for (const match of suggestedMinutesMatches(text)) {
    if (isValidSuggestedMinutes(match.value)) continue;
    return `副标题中的建议用时需在 ${SUGGESTED_MINUTES_MIN}–${SUGGESTED_MINUTES_MAX} 分钟之间（当前为 ${match.raw} 分钟），请修改后再保存`;
  }
  return null;
}

/** 试卷库展示：异常的建议用时只显示「建议用时异常」，不把离谱数字展示给老师；其余文字原样保留。 */
export function paperDisplaySubtitle(subtitle: string | null | undefined): string {
  const text = typeof subtitle === "string" ? subtitle.trim() : "";
  if (!text) return "";
  return text.replace(suggestedMinutesPattern(), (match, raw) => (
    isValidSuggestedMinutes(Number(raw)) ? match : SUGGESTED_MINUTES_ABNORMAL
  ));
}

/** 搜索走老师实际看到的标题 / 副标题，避免 UUID 与异常用时通过搜索间接暴露。 */
export function paperSearchText(paper: {
  kind: PaperDisplayKind;
  title: string;
  subtitle: string;
  subject: string;
  grade: string;
}): string {
  const title = paperDisplayTitle(paper.title, paper.kind);
  const subtitle = paper.kind === "uploaded" ? "" : paperDisplaySubtitle(paper.subtitle);
  return [title, subtitle, paper.subject, paper.grade].filter(Boolean).join(" ").toLocaleLowerCase("zh-CN");
}
