import { extractJsonObject } from "./question-studio.ts";
import type { QuestionDifficulty, QuestionType } from "./types";

export type HandwritingStepVerdict = "correct" | "partial" | "wrong" | "missing";

export const HANDWRITING_ERROR_TYPES = [
  "代数变形失误",
  "分类讨论漏解",
  "定义域/边界遗漏",
  "公式/定理误用",
  "计算符号错误",
  "逻辑跳步/论证不严",
] as const;

export type HandwritingErrorType = (typeof HANDWRITING_ERROR_TYPES)[number] | string;

export type HandwritingStepDiagnosis = {
  stepNumber: number;
  studentWork: string;
  earnedScore: number;
  maxScore: number;
  verdict: HandwritingStepVerdict;
  errorType: HandwritingErrorType | null;
  diagnosis: string;
  correction: string | null;
};

export type HandwritingKeyBreakPoint = {
  stepNumber: number;
  errorType: string;
  detail: string;
};

export type HandwritingGradeResult = {
  recognizedQuestionStem: string;
  studentFinalAnswer: string;
  standardAnswer: string;
  totalEarnedScore: number;
  totalMaxScore: number;
  overallVerdict: "full" | "partial" | "zero";
  summary: string;
  keyBreakPoint: HandwritingKeyBreakPoint | null;
  steps: HandwritingStepDiagnosis[];
  suggestedTags: string[];
  encouragement: string;
};

export type RemedialCandidateSummary = {
  id: string;
  type: QuestionType | string;
  parentQuestionId?: string | null;
  difficulty?: QuestionDifficulty | string | null;
  tags: string[];
  hasAnswer?: boolean;
  hasAnalysis?: boolean;
  recentlyUsed?: boolean;
};

export const MAX_HANDWRITING_IMAGES = 3;
export const MAX_HANDWRITING_DATA_URL_LENGTH = 16_000_000;

/**
 * 安全截断包含 LaTeX 公式的题干预览，绝不在 `$...$` / `$$...$$` / `\(...\)` / `\[...\]` 内部切断导致未闭合 `$` 外露。
 */
export function truncateLatexSafe(input: string, maxChars = 90): string {
  const text = String(input ?? "").trim();
  if (!text || maxChars <= 0) return "";
  if (text.length <= maxChars) return text;

  const mathSpanRegex = /\$\$[\s\S]*?\$\$|\$(?:\\.|[^$\\])+\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g;
  let out = "";
  let cursor = 0;

  for (const match of text.matchAll(mathSpanRegex)) {
    const start = match.index ?? 0;
    const token = match[0];

    if (start > cursor) {
      const plain = text.slice(cursor, start);
      if (out.length + plain.length >= maxChars) {
        const remain = Math.max(0, maxChars - out.length);
        out += plain.slice(0, remain);
        return `${out.trimEnd()}…`;
      }
      out += plain;
    }

    if (out.length + token.length > maxChars) {
      if (out.length < maxChars && out.length + token.length <= maxChars + 48) {
        out += token;
      }
      return `${out.trimEnd()}…`;
    }

    out += token;
    cursor = start + token.length;
  }

  if (cursor < text.length) {
    const tail = text.slice(cursor);
    if (out.length + tail.length > maxChars) {
      const remain = Math.max(0, maxChars - out.length);
      // Avoid including a stray unmatched `$` in plain tail
      const slice = tail.slice(0, remain);
      const dollarIdx = slice.indexOf("$");
      const safeSlice = dollarIdx >= 0 ? slice.slice(0, dollarIdx) : slice;
      return `${(out + safeSlice).trimEnd()}…`;
    }
    out += tail;
  }

  return out;
}

export function validateHandwritingImageDataUrls(images: unknown): {
  ok: true;
  dataUrls: string[];
} | {
  ok: false;
  error: string;
} {
  const rawList = Array.isArray(images)
    ? images
    : typeof images === "string" && images.trim()
      ? [images]
      : [];
  if (!rawList.length) {
    return { ok: false, error: "请先上传或粘贴至少 1 张学生手写解题照片" };
  }
  if (rawList.length > MAX_HANDWRITING_IMAGES) {
    return { ok: false, error: `单次最多上传 ${MAX_HANDWRITING_IMAGES} 张手写照片` };
  }
  const dataUrls: string[] = [];
  for (const item of rawList) {
    if (typeof item !== "string") {
      return { ok: false, error: "手写照片格式无效，请重新选择图片" };
    }
    const trimmed = item.trim();
    if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/i.test(trimmed)) {
      return { ok: false, error: "仅支持 PNG / JPG / WebP 格式的手写解题照片" };
    }
    if (trimmed.length > MAX_HANDWRITING_DATA_URL_LENGTH) {
      return { ok: false, error: "单张照片过大，请控制在 12MB 以内" };
    }
    dataUrls.push(trimmed);
  }
  return { ok: true, dataUrls };
}

function roundHalf(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 2) / 2;
}

function clampHalf(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return roundHalf(Math.min(max, Math.max(min, fallback)));
  return roundHalf(Math.min(max, Math.max(min, n)));
}

export function normalizeHandwritingErrorType(raw: unknown): string | null {
  const text = String(raw ?? "").trim();
  if (!text || /^(none|null|无|正确|无错误|-)$/i.test(text)) return null;
  if (/分类讨论|漏解|漏掉|讨论不全/.test(text)) return "分类讨论漏解";
  if (/定义域|边界|端点|取等|增根/.test(text)) return "定义域/边界遗漏";
  if (/变形|移项|通分|因式|化简|同构|换元/.test(text)) return "代数变形失误";
  if (/公式|定理|求导法则|导数公式|法则/.test(text)) return "公式/定理误用";
  if (/符号|正负|算错|计算|加减|乘除/.test(text)) return "计算符号错误";
  if (/跳步|不严|未证|缺少说明|书写/.test(text)) return "逻辑跳步/论证不严";
  return text.slice(0, 24);
}

function normalizeVerdict(raw: unknown, earned: number, max: number): HandwritingStepVerdict {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "missing" || /漏|缺失|未写/.test(v)) return "missing";
  if (v === "correct" || /正确/.test(v)) {
    return earned >= max && max > 0 ? "correct" : earned > 0 ? "partial" : "correct";
  }
  if (v === "wrong" || /错误/.test(v)) return earned > 0 && earned < max ? "partial" : "wrong";
  if (v === "partial" || /部分/.test(v)) return "partial";
  if (max <= 0) return "correct";
  if (earned >= max) return "correct";
  if (earned > 0) return "partial";
  return "wrong";
}

export function buildHandwritingGradingPrompt(input: {
  subject: string;
  grade: string;
  maxScore: number;
  questionStem?: string;
  standardAnswer?: string;
  standardAnalysis?: string;
  allowedTags?: string[];
  teacherHint?: string;
}) {
  const maxScore = clampHalf(input.maxScore, 2, 40, 12);
  const system = [
    `你是一位经验丰富的${input.grade}${input.subject}阅卷组长，专精于「手写解答题逐行步骤给分与错因精准定位」。`,
    "请仔细辨认学生手写照片中的每一行推导步骤（含涂改后保留的有效步骤），严格参照高考/中考按步给分标准逐行批改：",
    "1. 先给出题目题干（若教师已提供参考原题则直接沿用，否则从照片顶部识别题干；若照片只有作答过程则根据作答反推简明题意）。",
    "2. 将学生的作答拆解为 2–7 个清晰的得分步骤（包含学生漏写但标准答案必需的分类讨论/定义域步骤，漏写步骤 verdict 标为 \"missing\"，earnedScore 为 0）。",
    `3. 所有步骤的 maxScore 之和必须严格等于本题满分 ${maxScore} 分，每步 earnedScore 介于 0 到该步 maxScore 之间（最小粒度 0.5 分）。`,
    "4. 一旦出现错误，必须精准揪出【具体哪一步】犯了哪类错误（errorType 优先从「代数变形失误 / 分类讨论漏解 / 定义域/边界遗漏 / 公式/定理误用 / 计算符号错误 / 逻辑跳步/论证不严」中选择），在 diagnosis 指出具体错因，并在 correction 给出该步正确的 LaTeX 写法。",
    "5. 注意后续步骤若为「前错后继」不可重复恶意扣光，须客观区分独立得分点与依赖得分点。",
    "6. 所有数学公式统一使用标准行内 LaTeX `$...$`。",
    "只返回严格 JSON 对象，不要 markdown 代码块或额外解释。",
  ].join("\n");

  const userLines = [
    `学科与年级：${input.grade} ${input.subject}`,
    `本题满分：${maxScore} 分`,
    input.questionStem?.trim() ? `【参考原题题干】\n${input.questionStem.trim()}` : "【参考原题】未单独提供，请结合照片识别。",
    input.standardAnswer?.trim() ? `【标准答案】\n${input.standardAnswer.trim()}` : "",
    input.standardAnalysis?.trim() ? `【标准解析参考】\n${input.standardAnalysis.trim().slice(0, 1200)}` : "",
    input.teacherHint?.trim() ? `【教师阅卷补充说明】\n${input.teacherHint.trim()}` : "",
    input.allowedTags?.length
      ? `【可选考点标签（请为 suggestedTags 挑选 1–3 个最匹配的考点）】\n${input.allowedTags.slice(0, 50).join("、")}`
      : "",
    `请输出如下 JSON 结构：
{
  "recognizedQuestionStem": "题干文本（含 $...$ 公式）",
  "studentFinalAnswer": "学生最终写出的结论（未写出则填“未得出最终结论”）",
  "standardAnswer": "本题正确标准答案",
  "totalEarnedScore": 0,
  "totalMaxScore": ${maxScore},
  "summary": "一句话总评（指出得分亮点与核心失分原因）",
  "keyBreakPoint": { "stepNumber": 2, "errorType": "分类讨论漏解", "detail": "具体哪一行变形或漏掉哪种情况" },
  "steps": [
    {
      "stepNumber": 1,
      "studentWork": "转录学生该步手写算式（漏写步骤写“【未书写】应讨论...”）",
      "earnedScore": 3,
      "maxScore": 3,
      "verdict": "correct|partial|wrong|missing",
      "errorType": null,
      "diagnosis": "批改点评",
      "correction": null
    }
  ],
  "suggestedTags": ["考点1", "考点2"],
  "encouragement": "给学生的简短订正建议（≤50字）"
}`,
  ].filter(Boolean).join("\n\n");

  return { system, text: userLines, maxScore };
}

export function parseHandwritingGradeJson(
  rawContent: string,
  options: {
    maxScore?: number;
    fallbackStem?: string;
    fallbackAnswer?: string;
    allowedTags?: string[];
    fallbackTags?: string[];
  } = {},
): HandwritingGradeResult {
  const targetMaxScore = clampHalf(options.maxScore, 2, 40, 12);
  const obj = extractJsonObject(rawContent);

  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const parsedSteps: HandwritingStepDiagnosis[] = rawSteps
    .map((entry, idx) => {
      if (!entry || typeof entry !== "object") return null;
      const rec = entry as Record<string, unknown>;
      const stepMax = clampHalf(rec.maxScore, 0.5, targetMaxScore, Math.max(1, roundHalf(targetMaxScore / Math.max(1, rawSteps.length))));
      const stepEarned = clampHalf(rec.earnedScore, 0, stepMax, 0);
      const verdict = normalizeVerdict(rec.verdict, stepEarned, stepMax);
      const finalEarned = verdict === "missing" ? 0 : stepEarned;
      const errorType = verdict === "correct" ? null : normalizeHandwritingErrorType(rec.errorType);
      const studentWork = String(rec.studentWork ?? rec.work ?? "").trim() || (verdict === "missing" ? "【手写缺失步骤】" : "（步骤转录略）");
      const diagnosis = String(rec.diagnosis ?? rec.comment ?? "").trim()
        || (verdict === "correct" ? "推导严谨，步骤得分。" : "此处推导存在疏漏。");
      const rawCorrection = String(rec.correction ?? "").trim();
      const correction = verdict === "correct" || !rawCorrection ? null : rawCorrection;
      return {
        stepNumber: idx + 1,
        studentWork,
        earnedScore: finalEarned,
        maxScore: stepMax,
        verdict,
        errorType: errorType ?? (verdict === "correct" ? null : verdict === "missing" ? "分类讨论漏解" : "代数变形失误"),
        diagnosis,
        correction,
      };
    })
    .filter((item): item is HandwritingStepDiagnosis => Boolean(item))
    .slice(0, 10);

  if (parsedSteps.length === 0) {
    throw new Error("模型未能从照片中解析出有效的解题步骤，请确保手写字迹清晰后重试");
  }

  // Reconcile step maxScores so their sum matches targetMaxScore cleanly
  const sumStepMax = parsedSteps.reduce((acc, s) => acc + s.maxScore, 0);
  if (Math.abs(sumStepMax - targetMaxScore) >= 0.5 && sumStepMax > 0) {
    const ratio = targetMaxScore / sumStepMax;
    let allocatedMax = 0;
    for (let i = 0; i < parsedSteps.length; i++) {
      const s = parsedSteps[i];
      const nextMax = i === parsedSteps.length - 1
        ? Math.max(0.5, roundHalf(targetMaxScore - allocatedMax))
        : Math.max(0.5, roundHalf(s.maxScore * ratio));
      allocatedMax += nextMax;
      const nextEarned = s.verdict === "correct"
        ? nextMax
        : s.verdict === "missing"
          ? 0
          : clampHalf(s.earnedScore * ratio, 0, nextMax, 0);
      parsedSteps[i] = {
        ...s,
        maxScore: nextMax,
        earnedScore: Math.min(nextMax, nextEarned),
      };
    }
  }

  const computedEarned = roundHalf(
    Math.min(
      targetMaxScore,
      Math.max(0, parsedSteps.reduce((acc, s) => acc + s.earnedScore, 0)),
    ),
  );

  // Derive or normalize keyBreakPoint
  let keyBreakPoint: HandwritingKeyBreakPoint | null = null;
  if (obj.keyBreakPoint && typeof obj.keyBreakPoint === "object") {
    const kb = obj.keyBreakPoint as Record<string, unknown>;
    const detail = String(kb.detail ?? "").trim();
    const stepNo = Number(kb.stepNumber);
    if (detail) {
      keyBreakPoint = {
        stepNumber: Number.isInteger(stepNo) && stepNo >= 1 && stepNo <= parsedSteps.length ? stepNo : 1,
        errorType: normalizeHandwritingErrorType(kb.errorType) ?? "关键失分点",
        detail,
      };
    }
  }
  if (!keyBreakPoint) {
    const firstFault = parsedSteps.find((s) => s.verdict !== "correct");
    if (firstFault) {
      keyBreakPoint = {
        stepNumber: firstFault.stepNumber,
        errorType: firstFault.errorType ?? "步骤失分",
        detail: firstFault.diagnosis,
      };
    }
  }

  const allowedSet = options.allowedTags?.length ? new Set(options.allowedTags) : null;
  const rawTags = Array.isArray(obj.suggestedTags)
    ? obj.suggestedTags.map((t) => String(t ?? "").trim()).filter(Boolean)
    : [];
  const validTags = rawTags.filter((t) => !allowedSet || allowedSet.has(t));
  const mergedTags = Array.from(
    new Set(validTags.length ? validTags : [...(options.fallbackTags ?? []), ...rawTags]),
  ).filter(Boolean).slice(0, 4);

  const overallVerdict: "full" | "partial" | "zero" =
    computedEarned >= targetMaxScore ? "full" : computedEarned <= 0 ? "zero" : "partial";

  return {
    recognizedQuestionStem:
      String(obj.recognizedQuestionStem ?? "").trim()
      || options.fallbackStem?.trim()
      || "解答题（已根据学生手写作答过程批改）",
    studentFinalAnswer: String(obj.studentFinalAnswer ?? "").trim() || "未得出完整结论",
    standardAnswer: String(obj.standardAnswer ?? "").trim() || options.fallbackAnswer?.trim() || "详见下方各步订正写法",
    totalEarnedScore: computedEarned,
    totalMaxScore: targetMaxScore,
    overallVerdict,
    summary:
      String(obj.summary ?? "").trim()
      || (overallVerdict === "full"
        ? "解题思路清晰，步骤完整规范，满分通过！"
        : `共得 ${computedEarned} / ${targetMaxScore} 分，建议重点复盘第 ${keyBreakPoint?.stepNumber ?? 1} 步（${keyBreakPoint?.errorType ?? "关键变形"}）。`),
    keyBreakPoint,
    steps: parsedSteps,
    suggestedTags: mergedTags,
    encouragement:
      String(obj.encouragement ?? "").trim().slice(0, 120)
      || "订正完错步后，马上重做下方配好的 2 道同考点巩固题，把这一类题彻底拿下！",
  };
}

/**
 * 纯函数：从候选池中为手写错题智能优选 N 道（默认 2 道）同考点重练题。
 * 优先级：原题同源变式 > 考点标签重合度 > 解答题/同题型 > 含完整解析 > 中档/拔高适配难度 > 近期未用。
 */
export function rankSameTopicRemedialQuestions<T extends RemedialCandidateSummary>(
  candidates: T[],
  options: {
    targetTags: string[];
    excludeIds?: string[];
    referenceQuestionId?: string | null;
    preferredType?: QuestionType | string;
    count?: number;
  },
): T[] {
  const count = Math.max(1, Math.min(6, Math.floor(options.count ?? 2)));
  const exclude = new Set((options.excludeIds ?? []).filter(Boolean));
  if (options.referenceQuestionId) exclude.add(options.referenceQuestionId);

  const normalizedTargets = options.targetTags.map((t) => t.trim()).filter(Boolean);
  const targetSet = new Set(normalizedTargets);
  const preferredType = options.preferredType || "answer";

  const scored = candidates
    .filter((cand) => cand.id && !exclude.has(cand.id))
    .map((cand) => {
      let score = 0;
      if (options.referenceQuestionId && cand.parentQuestionId === options.referenceQuestionId) {
        score += 120;
      }
      let exactOverlap = 0;
      let fuzzyOverlap = 0;
      for (const tag of cand.tags) {
        if (targetSet.has(tag)) {
          exactOverlap += 1;
        } else if (normalizedTargets.some((target) => tag.includes(target) || target.includes(tag))) {
          fuzzyOverlap += 1;
        }
      }
      score += exactOverlap * 32 + fuzzyOverlap * 14;
      if (cand.type === preferredType) score += 16;
      else if (cand.type === "answer") score += 10;
      if (cand.hasAnswer !== false) score += 5;
      if (cand.hasAnalysis !== false) score += 6;
      if (cand.difficulty === "medium" || cand.difficulty === "中档") score += 6;
      else if (cand.difficulty === "hard" || cand.difficulty === "拔高") score += 5;
      else if (cand.difficulty === "easy" || cand.difficulty === "基础") score += 3;
      if (!cand.recentlyUsed) score += 5;
      return { cand, score, hasTagMatch: exactOverlap > 0 || fuzzyOverlap > 0 };
    })
    .sort((a, b) => b.score - a.score || a.cand.id.localeCompare(b.cand.id));

  // Prefer questions that match at least one target tag; fall back to highest-scored scope items if bank is small
  const matched = scored.filter((item) => item.hasTagMatch || (options.referenceQuestionId && item.cand.parentQuestionId === options.referenceQuestionId));
  const pool = matched.length >= count ? matched : scored;
  return pool.slice(0, count).map((item) => item.cand);
}

/**
 * 内置零 Token 高仿真手写解答题样本（含逼真手写笔迹 SVG 与逐行步骤诊断结果），
 * 方便教师未配模型前即刻预览「步骤给分 + 漏解揪错 + 题库配题」完整闭环。
 */
export const BUILTIN_HANDWRITING_SAMPLE: {
  title: string;
  subject: string;
  grade: string;
  svgDataUrl: string;
  result: HandwritingGradeResult;
} = (() => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 470" width="760" height="470">
  <defs>
    <pattern id="grid" width="760" height="38" patternUnits="userSpaceOnUse">
      <line x1="0" y1="38" x2="760" y2="38" stroke="#d8e6f5" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="760" height="470" rx="14" fill="#fcfdff"/>
  <rect x="16" y="16" width="728" height="438" rx="10" fill="url(#grid)" stroke="#c7dcf2" stroke-width="1.4"/>
  <line x1="66" y1="16" x2="66" y2="454" stroke="#f2b8c0" stroke-width="1.3"/>
  <text x="82" y="46" fill="#2c4a6b" font-size="15" font-weight="700" font-family="PingFang SC, Microsoft YaHei, sans-serif">18.（12分）已知函数 f(x) = e^x - ax - 1 (a ∈ R)，讨论 f(x) 的单调区间并求极小值。</text>
  <g fill="#1b3556" font-family="Kaiti SC, KaiTi, STKaiti, Georgia, serif" font-size="20">
    <text x="84" y="96">解：函数的定义域为 R ，求导得：</text>
    <text x="118" y="134" font-style="italic">f '(x) = e^x - a</text>
    <text x="84" y="174">令 f '(x) = 0 ，得 e^x = a ，解得 x = ln a</text>
    <text x="84" y="214">当 x &lt; ln a 时，f '(x) &lt; 0 ，f(x) 单调递减；</text>
    <text x="84" y="252">当 x &gt; ln a 时，f '(x) &gt; 0 ，f(x) 单调递增。</text>
    <text x="84" y="292">∴ f(x) 在 (-∞, ln a) 递减，在 (ln a, +∞) 递增。</text>
    <text x="84" y="334">∴ 当 x = ln a 时取得极小值：</text>
    <text x="118" y="372" font-style="italic">f(ln a) = e^{ln a} - a ln a - 1 = a + a ln a - 1</text>
    <text x="84" y="414">答：单调减区间 (-∞, ln a)，增区间 (ln a, +∞)，极小值 a + a ln a - 1 。</text>
  </g>
  <!-- Red teacher/AI grading annotations overlay -->
  <g stroke="#e03e52" fill="none" stroke-width="2.2" stroke-linecap="round">
    <path d="M312 122 l9 10 l18 -20"/>
    <rect x="80" y="152" width="435" height="30" rx="6" stroke-dasharray="5 4"/>
    <line x1="428" y1="376" x2="452" y2="376" stroke-width="2.8"/>
    <circle cx="440" cy="367" r="14"/>
  </g>
  <g fill="#d63348" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="13.5" font-weight="700">
    <text x="350" y="132">+3分 求导与定义域正确</text>
    <text x="528" y="173">⚠ 漏讨论 a ≤ 0！（此时 ln a 无意义，扣 3 分）</text>
    <text x="502" y="372">⚠ 移项符号写反：应为 a - a ln a - 1（扣 2 分）</text>
    <text x="615" y="54" font-size="24">得分：7 / 12</text>
  </g>
</svg>`;
  const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

  return {
    title: "高三导数含参单调性手写答卷样本（含分类讨论漏解 + 变形符号失误）",
    subject: "数学",
    grade: "高三",
    svgDataUrl,
    result: {
      recognizedQuestionStem: "已知函数 $f(x) = e^x - ax - 1\\ (a \\in \\mathbb{R})$，讨论 $f(x)$ 的单调区间并求 $f(x)$ 的极小值。",
      studentFinalAnswer: "减区间 $(-\\infty, \\ln a)$，增区间 $(\\ln a, +\\infty)$，极小值 $a + a\\ln a - 1$",
      standardAnswer: "① 当 $a \\le 0$ 时，$f(x)$ 在 $(-\\infty, +\\infty)$ 上单调递增，无极小值；② 当 $a > 0$ 时，减区间为 $(-\\infty, \\ln a)$，增区间为 $(\\ln a, +\\infty)$，极小值为 $a - a\\ln a - 1$。",
      totalEarnedScore: 7,
      totalMaxScore: 12,
      overallVerdict: "partial",
      summary: "定义域与求导基础扎实，但直接对参数 $a$ 取对数 $\\ln a$ 导致漏掉 $a \\le 0$ 的分类讨论（失 3 分），且最后一步代入极小值时把 $-a\\ln a$ 误写成 $+a\\ln a$（失 2 分）。",
      keyBreakPoint: {
        stepNumber: 2,
        errorType: "分类讨论漏解",
        detail: "第 3 行直接令 $e^x = a$ 得 $x = \\ln a$，忽略了 $a \\le 0$ 时方程无解且 $f'(x) = e^x - a > 0$ 恒成立。",
      },
      steps: [
        {
          stepNumber: 1,
          studentWork: "函数的定义域为 $\\mathbb{R}$，求导得 $f'(x) = e^x - a$",
          earnedScore: 3,
          maxScore: 3,
          verdict: "correct",
          errorType: null,
          diagnosis: "定义域声明完整，导函数计算完全正确。",
          correction: null,
        },
        {
          stepNumber: 2,
          studentWork: "【手写缺失】未讨论 $a \\le 0$ 的情形，直接令 $e^x = a$ 取 $\\ln a$",
          earnedScore: 0,
          maxScore: 3,
          verdict: "missing",
          errorType: "分类讨论漏解",
          diagnosis: "因为 $e^x > 0$，只有 $a > 0$ 时才能取 $\\ln a$；漏掉了 $a \\le 0$ 时 $f'(x) > 0$ 恒成立、无极值的重要分支。",
          correction: "补充：当 $a \\le 0$ 时，$f'(x) = e^x - a > 0$ 在 $\\mathbb{R}$ 上恒成立，故 $f(x)$ 在 $(-\\infty, +\\infty)$ 单调递增，无极小值。",
        },
        {
          stepNumber: 3,
          studentWork: "当 $x < \\ln a$ 时 $f'(x) < 0$ 递减；当 $x > \\ln a$ 时 $f'(x) > 0$ 递增",
          earnedScore: 3,
          maxScore: 3,
          verdict: "correct",
          errorType: null,
          diagnosis: "在 $a > 0$ 分支下的导数正负号判断与单调区间书写规范准确，给满该分支步骤分。",
          correction: null,
        },
        {
          stepNumber: 4,
          studentWork: "$f(\\ln a) = e^{\\ln a} - a\\ln a - 1 = a + a\\ln a - 1$",
          earnedScore: 1,
          maxScore: 3,
          verdict: "partial",
          errorType: "计算符号错误",
          diagnosis: "准确指出了极小值点 $x = \\ln a$ 并写出代入式（得 1 分），但化简时将 $-a\\ln a$ 的负号抄成了 $+a\\ln a$（扣 2 分）。",
          correction: "当 $a > 0$ 时，极小值 $f(\\ln a) = e^{\\ln a} - a\\ln a - 1 = a - a\\ln a - 1$。",
        },
      ],
      suggestedTags: ["导数", "函数与导数", "函数的单调性与最值"],
      encouragement: "看到含参方程 e^x = a 时先画一条数轴标出 a ≤ 0 与 a > 0 的分界点，就能稳稳拿回这 5 分！",
    },
  };
})();
