import type { FigureSpec } from "./figure-vector";

export type StudioMode = "blueprint" | "fusion" | "weakness" | "figure";
export type StudioQuestionType = "single" | "multiple" | "fill" | "answer";
export type StudioDifficulty = "基础" | "中档" | "拔高" | "压轴";
export type StudioStyle = "gaokao" | "scenario" | "finale" | "conclusion" | "trap";
export type StudioQualityMode = "strict" | "fast";

export type PythonVerifyResult = {
  status: "passed" | "mismatch" | "skipped" | "error";
  summary: string;
  code?: string;
};

export type StudioScoreBreakdown = {
  rigor: number;
  consistency: number;
  discrimination: number;
  format: number;
};

export type StudioVerification = {
  mode: StudioQualityMode;
  blindAnswer: string | null;
  blindMatch: boolean | null;
  blindReasoning: string;
  pythonCheck: PythonVerifyResult;
  score: number | null;
  breakdown: StudioScoreBreakdown | null;
  issues: string[];
  revised: boolean;
  reviewerModel: string | null;
};

export type StudioOption = {
  key: string;
  content: string;
};

export type StudioCandidate = {
  id: string;
  stem: string;
  type: StudioQuestionType;
  options: StudioOption[];
  answer: string;
  analysis: string;
  difficulty: StudioDifficulty;
  tags: string[];
  designNote: string;
  verifyCode: string | null;
  figureSpec: FigureSpec | null;
  figureSvg: string | null;
  figureCaption: string | null;
  verification: StudioVerification;
  adoptedQuestionId?: string | null;
};

export type StudioWeakPoint = {
  tag: string;
  questionCount: number;
  wrongCount: number;
  reason: string;
  priority: number;
};

export type StudioReferenceQuestion = {
  id: string;
  number: string;
  type: StudioQuestionType;
  difficulty: string;
  stem: string;
  tags: string[];
  hasFigure: boolean;
};

export type StudioModelProfileOption = {
  id: string;
  displayName: string;
  model: string;
  isDefault: boolean;
};

export type StudioContextPayload = {
  ownerId: string;
  subject: string;
  stage: string;
  grade: string;
  tags: string[];
  profiles: StudioModelProfileOption[];
  defaultProfileId: string | null;
  weakPoints: StudioWeakPoint[];
  referenceQuestions: StudioReferenceQuestion[];
};

export const studioDifficultyList: StudioDifficulty[] = ["基础", "中档", "拔高", "压轴"];

export const studioTypeLabels: Record<StudioQuestionType, string> = {
  single: "单选题",
  multiple: "多选题",
  fill: "填空题",
  answer: "解答题",
};

export const studioStylePresets: Array<{
  id: StudioStyle;
  label: string;
  desc: string;
  promptHint: string;
}> = [
  {
    id: "gaokao",
    label: "新高考真题风",
    desc: "表述凝练、计算优雅、贴近近三年高考命题气质",
    promptHint: "严格遵循新高考命题风格：题干凝练规范、条件无冗余、结果数值整洁优雅，贴近近三年全国卷/新高考真题气质。",
  },
  {
    id: "scenario",
    label: "情景应用题",
    desc: "融入科学/工程/生活真实背景，考查数学建模能力",
    promptHint: "结合合理的科学、工程或日常生活真实情景进行数学建模，背景简洁不冗长，数学本质清晰，无常识性错误。",
  },
  {
    id: "finale",
    label: "压轴双问综合",
    desc: "第一问送分铺垫、第二问层层递进突破高区分度",
    promptHint: "若为解答题，设计层层递进的两小问：第(1)问建立基础结论或桥梁，第(2)问迁移突破、体现高区分度思想方法。",
  },
  {
    id: "conclusion",
    label: "二级结论考查",
    desc: "巧妙嵌入切线放缩、焦点三角形、极化恒等式等思想",
    promptHint: "注重考查高中数学常用二级结论与通性通法的结合，既可用常规方法严谨推导，也能用核心结论高效破题。",
  },
  {
    id: "trap",
    label: "易错概念辨析",
    desc: "精准针对定义域、边界取等、增根与符号陷阱设问",
    promptHint: "围绕高频易错点（如定义域限制、端点取等、多解漏解、向量夹角正负、方差与标准差混淆等）精心设计设问与干扰项。",
  },
];

export const studioModeMeta: Array<{
  id: StudioMode;
  title: string;
  subtitle: string;
}> = [
  { id: "blueprint", title: "蓝图原创", subtitle: "选定知识点、题型、难度与风格，从零命制原创题" },
  { id: "fusion", title: "多题融合仿写", subtitle: "勾选 1–3 道好题，提炼思想方法跨情境原创仿写" },
  { id: "weakness", title: "靶向补弱出题", subtitle: "联动错题本与题库储备，定向补齐高频薄弱考点" },
  { id: "figure", title: "带图原创命题", subtitle: "题目、解析与高清矢量几何/函数/统计图一套出齐" },
];

export function studioStylePrompt(style: StudioStyle): string {
  return studioStylePresets.find((item) => item.id === style)?.promptHint ?? studioStylePresets[0].promptHint;
}

export function normalizeQuestionType(value: unknown, fallback: StudioQuestionType = "single"): StudioQuestionType {
  const s = String(value ?? "").trim().toLowerCase();
  if (s === "single" || s === "单选" || s === "单选题") return "single";
  if (s === "multiple" || s === "多选" || s === "多选题") return "multiple";
  if (s === "fill" || s === "填空" || s === "填空题") return "fill";
  if (s === "answer" || s === "解答" || s === "解答题" || s === "大题") return "answer";
  return fallback;
}

export function normalizeDifficulty(value: unknown, fallback: StudioDifficulty = "中档"): StudioDifficulty {
  const s = String(value ?? "").trim();
  if (s === "基础" || s === "中档" || s === "拔高" || s === "压轴") return s;
  if (/易|easy|simple/i.test(s)) return "基础";
  if (/难|hard/i.test(s)) return "拔高";
  if (/压轴|boss|extreme/i.test(s)) return "压轴";
  return fallback;
}

function toHalfWidth(str: string): string {
  return str.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, " ");
}

export function normalizeAnswerForCompare(type: StudioQuestionType, raw: string): string {
  let s = toHalfWidth(String(raw ?? ""))
    .replace(/\\dfrac/g, "\\frac")
    .replace(/\\tfrac/g, "\\frac")
    .replace(/\\left|\\right/g, "")
    .replace(/\\,|\\;|\\!|\\quad|\\qquad/g, "")
    .replace(/\$/g, "")
    .replace(/^[【\[（(]?(?:参考)?答案[】\]）)]?[:：\s]*/u, "")
    .replace(/[。．.]+$/g, "")
    .replace(/[，、；;]/g, ",")
    .trim();

  if (type === "single" || type === "multiple") {
    const letters = s.toUpperCase().replace(/[^A-H]/g, "");
    if (letters) {
      return Array.from(new Set(letters.split(""))).sort().join("");
    }
  }

  s = s.replace(/\s+/g, "").toLowerCase();
  return s;
}

function parseSimpleNumeric(normalized: string): number | null {
  if (!normalized) return null;
  if (/^-?\d+(\.\d+)?$/.test(normalized)) {
    const v = Number(normalized);
    return Number.isFinite(v) ? v : null;
  }
  const plainFrac = /^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(normalized);
  if (plainFrac) {
    const den = Number(plainFrac[2]);
    if (den === 0) return null;
    const v = Number(plainFrac[1]) / den;
    return Number.isFinite(v) ? v : null;
  }
  const latexFrac = /^(-?)\\frac\{(-?\d+(?:\.\d+)?)\}\{(-?\d+(?:\.\d+)?)\}$/.exec(normalized);
  if (latexFrac) {
    const den = Number(latexFrac[3]);
    if (den === 0) return null;
    const sign = latexFrac[1] === "-" ? -1 : 1;
    const v = (sign * Number(latexFrac[2])) / den;
    return Number.isFinite(v) ? v : null;
  }
  return null;
}

export function answersLikelyMatch(type: StudioQuestionType, expected: string, blind: string): boolean {
  const a = normalizeAnswerForCompare(type, expected);
  const b = normalizeAnswerForCompare(type, blind);
  if (!a || !b) return false;
  if (a === b) return true;
  if (type === "single" || type === "multiple") return false;
  const na = parseSimpleNumeric(a);
  const nb = parseSimpleNumeric(b);
  if (na !== null && nb !== null) {
    return Math.abs(na - nb) <= Math.max(1e-6, Math.abs(na) * 1e-5);
  }
  return false;
}

export function extractJsonObject(raw: string): Record<string, unknown> {
  let clean = String(raw ?? "").trim();
  if (clean.startsWith("```")) {
    const firstNl = clean.indexOf("\n");
    if (firstNl >= 0) clean = clean.slice(firstNl + 1);
  }
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch {
    const start = clean.indexOf("{");
    const end = clean.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("模型未返回有效 JSON 对象");
    parsed = JSON.parse(clean.slice(start, end + 1));
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("模型返回 JSON 顶层必须是对象");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.type === "json_object" && obj.content) {
    if (typeof obj.content === "string") return extractJsonObject(obj.content);
    if (typeof obj.content === "object" && !Array.isArray(obj.content)) {
      return obj.content as Record<string, unknown>;
    }
  }
  return obj;
}

const OPTION_KEYS = ["A", "B", "C", "D", "E", "F", "G", "H"];

function normalizeOptions(type: StudioQuestionType, raw: unknown): StudioOption[] {
  if (type === "fill" || type === "answer") return [];
  if (!Array.isArray(raw)) return [];
  const cleaned = raw
    .map((item) => {
      if (typeof item === "string") return item.replace(/^[A-H][.、．:：\s]+/i, "").trim();
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        return String(rec.content ?? rec.text ?? rec.label ?? "").trim();
      }
      return "";
    })
    .filter(Boolean)
    .slice(0, OPTION_KEYS.length);
  return cleaned.map((content, idx) => ({ key: OPTION_KEYS[idx], content }));
}

export function validatePythonVerifyCode(code: string | null | undefined): { ok: boolean; code: string; reason?: string } {
  const trimmed = String(code ?? "").trim();
  if (!trimmed) return { ok: false, code: "", reason: "未提供程序验算代码" };
  if (trimmed.length > 1200) return { ok: false, code: "", reason: "验算代码过长（超过 1200 字符）" };
  const forbidden = [
    /\b(os|sys|subprocess|socket|urllib|http|requests|pathlib|shutil|ctypes|pickle|builtins|importlib|inspect|signal|threading|multiprocessing)\b/,
    /\b(open|exec|eval|compile|__import__|getattr|setattr|delattr|globals|locals|vars|breakpoint|input|memoryview|type|object)\s*\(/,
    /__[a-zA-Z0-9_]*__/,
  ];
  for (const re of forbidden) {
    if (re.test(trimmed)) {
      return { ok: false, code: "", reason: "验算代码包含沙盒禁止的模块或内置调用" };
    }
  }
  return { ok: true, code: trimmed };
}

export type ParsedStudioDraft = {
  stem: string;
  type: StudioQuestionType;
  options: StudioOption[];
  answer: string;
  analysis: string;
  difficulty: StudioDifficulty;
  tags: string[];
  designNote: string;
  verifyCode: string | null;
};

export function parseStudioCandidatesJson(
  rawContent: string,
  defaults: {
    type: StudioQuestionType;
    difficulty: StudioDifficulty;
    tags: string[];
    allowedTags?: string[];
    maxCount: number;
  },
): ParsedStudioDraft[] {
  const obj = extractJsonObject(rawContent);
  const rawList = Array.isArray(obj.questions)
    ? obj.questions
    : Array.isArray(obj.candidates)
      ? obj.candidates
      : Array.isArray(obj.variations)
        ? obj.variations
        : [];
  const allowedSet = defaults.allowedTags && defaults.allowedTags.length ? new Set(defaults.allowedTags) : null;

  const out: ParsedStudioDraft[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const stem = String(item.stem ?? "").trim();
    const answer = String(item.answer ?? "").trim();
    const analysis = String(item.analysis ?? "").trim();
    if (!stem || !answer) continue;
    const type = normalizeQuestionType(item.type, defaults.type);
    const options = normalizeOptions(type, item.options);
    if ((type === "single" || type === "multiple") && options.length < 2) continue;
    const difficulty = normalizeDifficulty(item.difficulty, defaults.difficulty);
    const rawTags = Array.isArray(item.tags) ? item.tags.map((t) => String(t).trim()).filter(Boolean) : [];
    const filteredTags = rawTags
      .filter((t) => (!allowedSet || allowedSet.has(t)))
      .slice(0, 3);
    const tags = Array.from(new Set(filteredTags.length ? filteredTags : defaults.tags.slice(0, 3)));
    const designNote = String(item.designNote ?? item.design_note ?? item.changeNote ?? "").trim().slice(0, 260);
    const rawVerify = typeof item.verifyCode === "string"
      ? item.verifyCode
      : typeof item.verify_code === "string"
        ? item.verify_code
        : "";
    const verifyCode = rawVerify.trim() ? rawVerify.trim().slice(0, 1200) : null;
    out.push({
      stem,
      type,
      options,
      answer,
      analysis: analysis || "略（请教师核对解题步骤）。",
      difficulty,
      tags,
      designNote,
      verifyCode,
    });
    if (out.length >= defaults.maxCount) break;
  }

  if (!out.length) {
    throw new Error("模型未生成符合格式要求的有效原创题");
  }
  return out;
}

export type ParsedBlindSolution = {
  index: number;
  blindAnswer: string;
  reasoning: string;
};

export function parseBlindSolveJson(rawContent: string): ParsedBlindSolution[] {
  const obj = extractJsonObject(rawContent);
  const list = Array.isArray(obj.solutions) ? obj.solutions : [];
  return list
    .map((entry, idx) => {
      if (!entry || typeof entry !== "object") return null;
      const rec = entry as Record<string, unknown>;
      const index = Number.isInteger(rec.index) && Number(rec.index) > 0 ? Number(rec.index) : idx + 1;
      const blindAnswer = String(rec.blindAnswer ?? rec.answer ?? "").trim();
      const reasoning = String(rec.reasoning ?? rec.analysis ?? "").trim().slice(0, 600);
      return { index, blindAnswer, reasoning };
    })
    .filter((x): x is ParsedBlindSolution => Boolean(x));
}

export type ParsedScorecardItem = {
  index: number;
  blindMatch: boolean | null;
  score: number;
  breakdown: StudioScoreBreakdown;
  issues: string[];
};

function clampScore(value: unknown, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(max, Math.round(n)));
}

export function parseScorecardJson(rawContent: string): ParsedScorecardItem[] {
  const obj = extractJsonObject(rawContent);
  const list = Array.isArray(obj.reviews) ? obj.reviews : [];
  return list
    .map((entry, idx) => {
      if (!entry || typeof entry !== "object") return null;
      const rec = entry as Record<string, unknown>;
      const index = Number.isInteger(rec.index) && Number(rec.index) > 0 ? Number(rec.index) : idx + 1;
      const bd = rec.breakdown && typeof rec.breakdown === "object" ? rec.breakdown as Record<string, unknown> : {};
      const breakdown: StudioScoreBreakdown = {
        rigor: clampScore(bd.rigor, 30, 24),
        consistency: clampScore(bd.consistency, 30, 24),
        discrimination: clampScore(bd.discrimination, 20, 16),
        format: clampScore(bd.format, 20, 17),
      };
      const rawScore = Number(rec.score);
      const score = Number.isFinite(rawScore)
        ? clampScore(rawScore, 100, 80)
        : clampScore(breakdown.rigor + breakdown.consistency + breakdown.discrimination + breakdown.format, 100, 80);
      const blindMatch = typeof rec.blindMatch === "boolean" ? rec.blindMatch : null;
      const issues = Array.isArray(rec.issues)
        ? rec.issues.map((x) => String(x).trim()).filter(Boolean).slice(0, 6)
        : [];
      return { index, blindMatch, score, breakdown, issues };
    })
    .filter((x): x is ParsedScorecardItem => Boolean(x));
}

export function defaultVerification(mode: StudioQualityMode, pythonCheck?: PythonVerifyResult): StudioVerification {
  return {
    mode,
    blindAnswer: null,
    blindMatch: null,
    blindReasoning: "",
    pythonCheck: pythonCheck ?? { status: "skipped", summary: mode === "fast" ? "快速模式未执行验算" : "未附带程序验算" },
    score: null,
    breakdown: null,
    issues: [],
    revised: false,
    reviewerModel: null,
  };
}
