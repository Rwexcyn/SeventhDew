import type { PaperSection } from "./paper-templates.ts";
import { typeLabels } from "./question-labels.ts";
import type { QuestionDifficulty, QuestionType, QuestionWithSource } from "./types";

export type MasterStructureId = "gaokao_8335" | "gaokao_8446" | "unit_6222";

export type MasterSectionBlueprint = {
  id: string;
  title: string;
  type: QuestionType;
  count: number;
  defaultScore: number;
  scoreSequence?: number[];
  scoreDetail: string;
};

export type MasterStructurePreset = {
  id: MasterStructureId;
  name: string;
  badge: string;
  description: string;
  totalQuestions: number;
  totalScore: number;
  suggestedMinutes: number;
  sections: MasterSectionBlueprint[];
};

/**
 * 标准整卷结构目录：默认首推新高考 8+3+3+5（19 题 · 150 分 · 120 分钟）。
 */
export const MASTER_STRUCTURE_PRESETS: ReadonlyArray<MasterStructurePreset> = [
  {
    id: "gaokao_8335",
    name: "新高考标准卷（8 + 3 + 3 + 5）",
    badge: "19 题 · 150 分",
    description: "8 单选(40分) + 3 多选(18分) + 3 填空(15分) + 5 解答(13+15+15+17+17=77分)，贴合最新全国新高考标准结构",
    totalQuestions: 19,
    totalScore: 150,
    suggestedMinutes: 120,
    sections: [
      {
        id: "single",
        title: "一、单选题",
        type: "single",
        count: 8,
        defaultScore: 5,
        scoreDetail: "本题共 8 小题，每小题 5 分，共 40 分。在每小题给出的四个选项中，只有一项是符合题目要求的。",
      },
      {
        id: "multiple",
        title: "二、多选题",
        type: "multiple",
        count: 3,
        defaultScore: 6,
        scoreDetail: "本题共 3 小题，每小题 6 分，共 18 分。全部选对的得 6 分，部分选对的得部分分，有选错的得 0 分。",
      },
      {
        id: "fill",
        title: "三、填空题",
        type: "fill",
        count: 3,
        defaultScore: 5,
        scoreDetail: "本题共 3 小题，每小题 5 分，共 15 分。",
      },
      {
        id: "answer",
        title: "四、解答题",
        type: "answer",
        count: 5,
        defaultScore: 15,
        scoreSequence: [13, 15, 15, 17, 17],
        scoreDetail: "本题共 5 小题，共 77 分（分别为 13、15、15、17、17 分）。解答应写出文字说明、证明过程或演算步骤。",
      },
    ],
  },
  {
    id: "gaokao_8446",
    name: "经典新高考卷（8 + 4 + 4 + 6）",
    badge: "22 题 · 150 分",
    description: "8 单选(40分) + 4 多选(20分) + 4 填空(20分) + 6 解答(10+12×5=70分)，适合一轮/二轮大容量综合模考",
    totalQuestions: 22,
    totalScore: 150,
    suggestedMinutes: 120,
    sections: [
      { id: "single", title: "一、单选题", type: "single", count: 8, defaultScore: 5, scoreDetail: "本题共 8 小题，每小题 5 分，共 40 分。" },
      { id: "multiple", title: "二、多选题", type: "multiple", count: 4, defaultScore: 5, scoreDetail: "本题共 4 小题，每小题 5 分，共 20 分。" },
      { id: "fill", title: "三、填空题", type: "fill", count: 4, defaultScore: 5, scoreDetail: "本题共 4 小题，每小题 5 分，共 20 分。" },
      { id: "answer", title: "四、解答题", type: "answer", count: 6, defaultScore: 12, scoreSequence: [10, 12, 12, 12, 12, 12], scoreDetail: "本题共 6 小题，共 70 分。" },
    ],
  },
  {
    id: "unit_6222",
    name: "单元限时周测卷（6 + 2 + 2 + 2）",
    badge: "12 题 · 100 分",
    description: "6 单选(30分) + 2 多选(12分) + 2 填空(10分) + 2 解答(24+24=48分)，适合 45 分钟随堂周测",
    totalQuestions: 12,
    totalScore: 100,
    suggestedMinutes: 45,
    sections: [
      { id: "single", title: "一、单选题", type: "single", count: 6, defaultScore: 5, scoreDetail: "本题共 6 小题，每小题 5 分，共 30 分。" },
      { id: "multiple", title: "二、多选题", type: "multiple", count: 2, defaultScore: 6, scoreDetail: "本题共 2 小题，每小题 6 分，共 12 分。" },
      { id: "fill", title: "三、填空题", type: "fill", count: 2, defaultScore: 5, scoreDetail: "本题共 2 小题，每小题 5 分，共 10 分。" },
      { id: "answer", title: "四、解答题", type: "answer", count: 2, defaultScore: 24, scoreSequence: [24, 24], scoreDetail: "本题共 2 小题，每小题 24 分，共 48 分。" },
    ],
  },
];

export type DifficultyRatio = {
  /** 基础题百分比 (0-100) */
  basic: number;
  /** 中档题百分比 (0-100) */
  middle: number;
  /** 拔高+压轴题百分比 (0-100) */
  advanced: number;
};

export const DIFFICULTY_RATIO_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  desc: string;
  ratio: DifficultyRatio;
}> = [
  { id: "352", label: "3 : 5 : 2 标准高考梯度", desc: "基础 30% · 中档 50% · 拔高 20%", ratio: { basic: 30, middle: 50, advanced: 20 } },
  { id: "442", label: "4 : 4 : 2 夯实基础卷", desc: "基础 40% · 中档 40% · 拔高 20%", ratio: { basic: 40, middle: 40, advanced: 20 } },
  { id: "253", label: "2 : 5 : 3 名校联考拔高", desc: "基础 20% · 中档 50% · 拔高 30%", ratio: { basic: 20, middle: 50, advanced: 30 } },
];

export const DEFAULT_GAOKAO_MATH_TAGS = [
  "集合与常用逻辑用语",
  "函数与导数",
  "三角函数",
  "平面向量",
  "数列",
  "立体几何",
  "解析几何",
  "概率与统计",
] as const;

export const DEFAULT_MIDDLE_MATH_TAGS = [
  "数与式",
  "方程与不等式",
  "一次函数与反比例函数",
  "二次函数",
  "三角形与四边形",
  "圆",
  "图形变换与相似",
  "统计与概率",
] as const;

export function normalizeDifficultyRatio(raw?: Partial<DifficultyRatio> | null): DifficultyRatio {
  const b = Math.max(0, Number(raw?.basic ?? 30) || 0);
  const m = Math.max(0, Number(raw?.middle ?? 50) || 0);
  const a = Math.max(0, Number(raw?.advanced ?? 20) || 0);
  const sum = b + m + a;
  if (sum <= 0) return { basic: 30, middle: 50, advanced: 20 };
  const basic = Math.round((b / sum) * 100);
  const middle = Math.round((m / sum) * 100);
  const advanced = Math.max(0, 100 - basic - middle);
  return { basic, middle, advanced };
}

export type MasterBlueprintSlot = {
  slotNumber: number;
  sectionId: string;
  sectionTitle: string;
  indexInSection: number;
  type: QuestionType;
  typeLabel: string;
  score: number;
  targetDifficulty: QuestionDifficulty;
  /** 1.0 (最易送分) -> 4.0 (全卷压轴) 理想难度数值，用于绘制标准锯齿波浪参考曲线 */
  idealDifficultyValue: number;
  targetTag: string;
};

export type MasterResolvedSlot = MasterBlueprintSlot & {
  source: "bank" | "ai" | "gap";
  questionId: string | null;
  matchedTags: string[];
  actualDifficulty: QuestionDifficulty | null;
  gapReason?: string;
};

export type MasterPaperPlan = {
  structure: MasterStructurePreset;
  ratio: DifficultyRatio;
  targetTags: string[];
  slots: MasterResolvedSlot[];
  gaps: MasterResolvedSlot[];
  sections: PaperSection[];
  selectedQuestionIds: string[];
  bankFilledCount: number;
  gapCount: number;
  coveredTags: string[];
  uncoveredTargetTags: string[];
};

const DIFF_NUMERIC: Record<QuestionDifficulty, number> = {
  easy: 1.2,
  medium: 2.3,
  hard: 3.3,
  challenge: 4.0,
};

export function difficultyToNumeric(difficulty?: QuestionDifficulty | null, fallback = 2.2): number {
  if (!difficulty) return fallback;
  return DIFF_NUMERIC[difficulty] ?? fallback;
}

export function getMasterStructure(structureId?: string | null): MasterStructurePreset {
  return MASTER_STRUCTURE_PRESETS.find((p) => p.id === structureId) ?? MASTER_STRUCTURE_PRESETS[0];
}

/**
 * 构建整卷每一题的目标槽位（例如 1..19 题）：
 * - 每个大题内部遵循「由易到难波浪爬升」（如第 8 题单选压轴、第 11 题多选压轴、第 14 题填空压轴、第 18-19 题解答压轴）；
 * - 全局基础 : 中档 : 拔高题数严格贴合教师设定的 difficultyRatio；
 * - 考点在各大题内交错轮转，确保设定的核心考点均匀覆盖且不扎堆。
 */
export function buildMasterBlueprintSlots(options: {
  structureId?: MasterStructureId | string;
  difficultyRatio?: Partial<DifficultyRatio>;
  targetTags?: string[];
  stage?: string;
  subject?: string;
}): MasterBlueprintSlot[] {
  const structure = getMasterStructure(options.structureId);
  const ratio = normalizeDifficultyRatio(options.difficultyRatio);
  const defaultTags = options.stage === "middle" ? [...DEFAULT_MIDDLE_MATH_TAGS] : [...DEFAULT_GAOKAO_MATH_TAGS];
  const cleanTags = Array.from(new Set((options.targetTags ?? []).map((t) => t.trim()).filter(Boolean)));
  const tagCycle = cleanTags.length > 0
    ? cleanTags
    : options.subject && options.subject !== "数学"
      ? [`${options.subject}核心考点`]
      : defaultTags;

  // Step 1: Compute natural wave progress u in [0, 1] within each section (with slight weight boost for answer finale)
  type RawSlot = {
    slotNumber: number;
    section: MasterSectionBlueprint;
    indexInSection: number;
    score: number;
    waveProgress: number;
    isSectionFinale: boolean;
    isPaperFinale: boolean;
  };

  const rawSlots: RawSlot[] = [];
  let globalNo = 0;
  structure.sections.forEach((sec, secIdx) => {
    for (let i = 0; i < sec.count; i++) {
      globalNo += 1;
      const denom = Math.max(1, sec.count - 1);
      const localProgress = sec.count === 1 ? 0.55 : i / denom;
      // Add tiny section-order tie-breaker so answer finales rank highest globally
      const waveProgress = localProgress * 0.92 + (secIdx / Math.max(1, structure.sections.length - 1)) * 0.08;
      const score = sec.scoreSequence?.[i] ?? sec.defaultScore;
      rawSlots.push({
        slotNumber: globalNo,
        section: sec,
        indexInSection: i,
        score,
        waveProgress,
        isSectionFinale: i === sec.count - 1 && sec.count >= 2,
        isPaperFinale: secIdx === structure.sections.length - 1 && i === sec.count - 1,
      });
    }
  });

  // Step 2: Allocate exact counts of easy / medium / hard+challenge matching ratio
  const total = rawSlots.length;
  const easyQuota = Math.round((total * ratio.basic) / 100);
  let advQuota = Math.round((total * ratio.advanced) / 100);
  if (easyQuota + advQuota > total) {
    advQuota = Math.max(0, total - easyQuota);
  }
  const medQuota = Math.max(0, total - easyQuota - advQuota);

  // Rank slots by waveProgress ascending so early-in-section slots become easy, mid become medium, late become hard/challenge
  const rankedIndices = rawSlots
    .map((s, idx) => ({ idx, w: s.waveProgress, isPaperFinale: s.isPaperFinale }))
    .sort((a, b) => a.w - b.w || a.idx - b.idx);

  const assignedDiff: QuestionDifficulty[] = new Array(total).fill("medium");
  for (let r = 0; r < rankedIndices.length; r++) {
    const slotIdx = rankedIndices[r].idx;
    if (r < easyQuota) {
      assignedDiff[slotIdx] = "easy";
    } else if (r < easyQuota + medQuota) {
      assignedDiff[slotIdx] = "medium";
    } else {
      // Highest 1–2 advanced slots (especially paper finale Q19) become "challenge"
      const isTopFinale = r === rankedIndices.length - 1 && advQuota >= 2;
      assignedDiff[slotIdx] = isTopFinale || rawSlots[slotIdx].isPaperFinale ? "challenge" : "hard";
    }
  }

  // Step 3: Assign rotating target tags so every target tag gets covered across objective & subjective questions
  return rawSlots.map((raw, idx) => {
    const targetDifficulty = assignedDiff[idx];
    const baseVal = difficultyToNumeric(targetDifficulty);
    // Smooth wave value within tier for realistic Gaokao sawtooth curve visualization
    const microOffset = (raw.waveProgress - 0.5) * 0.36;
    const idealDifficultyValue = Math.round(Math.min(4, Math.max(1, baseVal + microOffset)) * 100) / 100;
    // Offset tag rotation for answer section so major questions cover core tags cleanly
    const tagIdx = raw.section.type === "answer"
      ? (raw.indexInSection) % tagCycle.length
      : idx % tagCycle.length;
    return {
      slotNumber: raw.slotNumber,
      sectionId: raw.section.id,
      sectionTitle: raw.section.title,
      indexInSection: raw.indexInSection,
      type: raw.section.type,
      typeLabel: typeLabels[raw.section.type] ?? raw.section.type,
      score: raw.score,
      targetDifficulty,
      idealDifficultyValue,
      targetTag: tagCycle[tagIdx],
    };
  });
}

function tagMatches(questionTags: string[], targetTag: string): "exact" | "fuzzy" | "none" {
  const cleanTarget = targetTag.trim();
  if (!cleanTarget) return "none";
  for (const tag of questionTags) {
    if (tag === cleanTarget) return "exact";
  }
  for (const tag of questionTags) {
    if (tag.includes(cleanTarget) || cleanTarget.includes(tag)) return "fuzzy";
  }
  return "none";
}

/**
 * 第一阶段（0 Token 确定性规划）：从本地已入库题库中为整卷蓝图优选好题，并精准识别「缺口考点/缺口题位」。
 */
export function planMasterPaperFromBank(
  pool: QuestionWithSource[],
  options: {
    structureId?: MasterStructureId | string;
    difficultyRatio?: Partial<DifficultyRatio>;
    targetTags?: string[];
    excludeRecentDays?: number;
    strictTagCoverage?: boolean;
    stage?: string;
    subject?: string;
    now?: number;
  } = {},
): MasterPaperPlan {
  const structure = getMasterStructure(options.structureId);
  const ratio = normalizeDifficultyRatio(options.difficultyRatio);
  const blueprintSlots = buildMasterBlueprintSlots({
    structureId: structure.id,
    difficultyRatio: ratio,
    targetTags: options.targetTags,
    stage: options.stage,
    subject: options.subject,
  });

  const explicitTargets = Array.from(new Set((options.targetTags ?? []).map((t) => t.trim()).filter(Boolean)));
  const recentDays = Math.max(0, Number(options.excludeRecentDays ?? 90) || 0);
  const cutoff = recentDays > 0 ? (options.now ?? Date.now()) - recentDays * 86_400_000 : 0;

  const isRecentlyUsed = (q: QuestionWithSource): boolean => {
    if (recentDays <= 0) return false;
    const history = q.usageHistory?.length ? q.usageHistory : q.lastUsed ? [q.lastUsed] : [];
    return history.some((u) => Date.parse(u.usedAt) >= cutoff);
  };

  const diffOrder: QuestionDifficulty[] = ["easy", "medium", "hard", "challenge"];
  const usedIds = new Set<string>();
  const tagUsageCount = new Map<string, number>();

  // If teacher specified explicit targetTags and strictTagCoverage !== false,
  // reserve at least 1 slot per explicit targetTag where only matching-tag bank questions qualify (otherwise mark as AI gap!)
  const firstSlotForExplicitTag = new Map<string, number>();
  if (options.strictTagCoverage !== false && explicitTargets.length > 0) {
    for (const slot of blueprintSlots) {
      if (explicitTargets.includes(slot.targetTag) && !firstSlotForExplicitTag.has(slot.targetTag)) {
        firstSlotForExplicitTag.set(slot.targetTag, slot.slotNumber);
      }
    }
  }

  const resolvedSlots: MasterResolvedSlot[] = blueprintSlots.map((slot) => {
    const candidatesOfType = pool.filter((q) => q.type === slot.type && !usedIds.has(q.id));
    const requireTagMatch = firstSlotForExplicitTag.get(slot.targetTag) === slot.slotNumber;
    const targetDiffIdx = diffOrder.indexOf(slot.targetDifficulty);

    const scored = candidatesOfType
      .map((q) => {
        const tm = tagMatches(q.tags, slot.targetTag);
        if (requireTagMatch && tm === "none") return null;

        let score = 0;
        if (tm === "exact") score += 48;
        else if (tm === "fuzzy") score += 28;
        else if (explicitTargets.length > 0 && q.tags.some((qt) => explicitTargets.some((et) => qt === et || qt.includes(et) || et.includes(qt)))) {
          score += 18;
        }

        const qDiffIdx = q.difficulty ? diffOrder.indexOf(q.difficulty) : 1;
        const diffDist = Math.abs(qDiffIdx - targetDiffIdx);
        score += Math.max(0, 26 - diffDist * 10);

        if (q.answer?.trim()) score += 8;
        if (q.analysis?.trim()) score += 8;
        if (!isRecentlyUsed(q)) score += 14;
        else score -= 18;

        // Balance penalty so a single abundant tag doesn't flood the whole paper
        const primaryTag = q.tags[0];
        if (primaryTag) {
          const prior = tagUsageCount.get(primaryTag) ?? 0;
          score -= prior * 7;
        }

        return { q, score };
      })
      .filter((entry): entry is { q: QuestionWithSource; score: number } => Boolean(entry))
      .sort((a, b) => b.score - a.score || a.q.id.localeCompare(b.q.id));

    const best = scored[0]?.q ?? null;
    if (!best) {
      const gapReason = candidatesOfType.length === 0
        ? `题库缺少「${slot.typeLabel}」储备`
        : `题库暂无「#${slot.targetTag}」考点的${slot.typeLabel}`;
      return {
        ...slot,
        source: "gap",
        questionId: null,
        matchedTags: [],
        actualDifficulty: null,
        gapReason,
      };
    }

    usedIds.add(best.id);
    for (const t of best.tags) {
      tagUsageCount.set(t, (tagUsageCount.get(t) ?? 0) + 1);
    }
    return {
      ...slot,
      source: "bank",
      questionId: best.id,
      matchedTags: best.tags,
      actualDifficulty: best.difficulty ?? slot.targetDifficulty,
    };
  });

  return finalizeMasterPlan(structure, ratio, explicitTargets, resolvedSlots);
}

export function finalizeMasterPlan(
  structure: MasterStructurePreset,
  ratio: DifficultyRatio,
  explicitTargets: string[],
  resolvedSlots: MasterResolvedSlot[],
): MasterPaperPlan {
  const sections: PaperSection[] = structure.sections.map((sec) => {
    const secSlots = resolvedSlots.filter((s) => s.sectionId === sec.id && s.questionId);
    // Preserve exact per-slot scoreSequence aligned to placed questions
    const placedScores = secSlots.map((s) => s.score);
    return {
      id: sec.id,
      title: sec.title,
      scoreDetail: sec.scoreDetail,
      acceptedTypes: [sec.type],
      defaultScore: sec.defaultScore,
      scoreSequence: placedScores.length > 0 ? placedScores : sec.scoreSequence,
      questionIds: secSlots.map((s) => s.questionId!),
    };
  }).filter((sec) => sec.questionIds.length > 0);

  const selectedQuestionIds = sections.flatMap((s) => s.questionIds);
  const gaps = resolvedSlots.filter((s) => !s.questionId);
  const coveredSet = new Set(resolvedSlots.flatMap((s) => s.matchedTags));
  const uncoveredTargetTags = explicitTargets.filter(
    (target) => ![...coveredSet].some((tag) => tag === target || tag.includes(target) || target.includes(tag)),
  );

  return {
    structure,
    ratio,
    targetTags: explicitTargets,
    slots: resolvedSlots,
    gaps,
    sections,
    selectedQuestionIds,
    bankFilledCount: resolvedSlots.length - gaps.length,
    gapCount: gaps.length,
    coveredTags: [...coveredSet],
    uncoveredTargetTags,
  };
}

export type DifficultyCurvePoint = {
  number: number;
  questionId: string | null;
  sectionTitle: string;
  type: QuestionType;
  typeLabel: string;
  tag: string;
  score: number;
  actualValue: number;
  idealValue: number;
  source: "bank" | "ai" | "gap";
};

export type PaperDifficultyCurve = {
  points: DifficultyCurvePoint[];
  averageDifficulty: number;
  peakNumbers: number[];
  waveAlignmentScore: number;
  sectionBoundaries: Array<{ afterNumber: number; title: string }>;
};

/**
 * 生成整卷难度曲线数据（支持从整卷命题大师蓝图或任意已选组卷 sections 生成）：
 * 对照新高考标准「四段锯齿爬升波浪线」计算吻合度与波峰题号。
 */
export function computePaperDifficultyCurve(input: {
  slots?: MasterResolvedSlot[];
  questions?: QuestionWithSource[];
  sections?: PaperSection[];
}): PaperDifficultyCurve {
  const points: DifficultyCurvePoint[] = [];
  const sectionBoundaries: Array<{ afterNumber: number; title: string }> = [];

  if (input.slots && input.slots.length > 0) {
    let lastSec = "";
    input.slots.forEach((slot, idx) => {
      if (slot.sectionTitle !== lastSec) {
        if (idx > 0) sectionBoundaries.push({ afterNumber: idx, title: slot.sectionTitle });
        lastSec = slot.sectionTitle;
      }
      const actualVal = slot.actualDifficulty
        ? difficultyToNumeric(slot.actualDifficulty, slot.idealDifficultyValue)
        : slot.idealDifficultyValue;
      points.push({
        number: slot.slotNumber,
        questionId: slot.questionId,
        sectionTitle: slot.sectionTitle,
        type: slot.type,
        typeLabel: slot.typeLabel,
        tag: slot.matchedTags[0] || slot.targetTag || "综合考点",
        score: slot.score,
        actualValue: actualVal,
        idealValue: slot.idealDifficultyValue,
        source: slot.source,
      });
    });
  } else if (input.questions && input.sections) {
    const qMap = new Map(input.questions.map((q) => [q.id, q]));
    let globalNo = 0;
    input.sections.forEach((sec, secIdx) => {
      const validIds = sec.questionIds.filter((id) => qMap.has(id));
      if (!validIds.length) return;
      if (globalNo > 0) {
        sectionBoundaries.push({ afterNumber: globalNo, title: sec.title });
      }
      validIds.forEach((qid, idxInSec) => {
        const q = qMap.get(qid)!;
        globalNo += 1;
        const denom = Math.max(1, validIds.length - 1);
        const localU = validIds.length === 1 ? 0.5 : idxInSec / denom;
        const idealVal = Math.round((1.25 + localU * 2.35 + (secIdx / Math.max(1, input.sections!.length - 1)) * 0.35) * 100) / 100;
        const actualVal = difficultyToNumeric(q.difficulty, idealVal);
        const score = sec.scoreSequence?.[idxInSec] ?? sec.defaultScore ?? 5;
        points.push({
          number: globalNo,
          questionId: q.id,
          sectionTitle: sec.title,
          type: q.type,
          typeLabel: typeLabels[q.type] ?? q.type,
          tag: q.tags[0] || "未标注考点",
          score,
          actualValue: actualVal,
          idealValue: Math.min(4, idealVal),
          source: q.teacherNote?.includes("整卷智能命题大师") || q.teacherNote?.includes("AI 原创命题") ? "ai" : "bank",
        });
      });
    });
  }

  if (!points.length) {
    return {
      points: [],
      averageDifficulty: 0,
      peakNumbers: [],
      waveAlignmentScore: 100,
      sectionBoundaries: [],
    };
  }

  const avg = Math.round((points.reduce((acc, p) => acc + p.actualValue, 0) / points.length) * 100) / 100;
  const meanAbsDiff = points.reduce((acc, p) => acc + Math.abs(p.actualValue - p.idealValue), 0) / points.length;
  const waveAlignmentScore = Math.max(40, Math.min(100, Math.round(100 - meanAbsDiff * 24)));

  const peakNumbers = points
    .filter((p, idx) => {
      const next = points[idx + 1];
      const prev = points[idx - 1];
      const isBeforeDrop = next ? p.actualValue > next.actualValue + 0.3 : true;
      const isLocalHigh = !prev || p.actualValue >= prev.actualValue;
      return p.actualValue >= 3.0 && isBeforeDrop && isLocalHigh;
    })
    .map((p) => p.number);

  return {
    points,
    averageDifficulty: avg,
    peakNumbers,
    waveAlignmentScore,
    sectionBoundaries,
  };
}
