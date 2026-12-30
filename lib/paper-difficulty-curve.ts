import type { PaperSection } from "./paper-templates.ts";
import { typeLabels } from "./question-labels.ts";
import type { QuestionDifficulty, QuestionType, QuestionWithSource } from "./types.ts";

export type DifficultyCurveSlotInput = {
  slotNumber: number;
  questionId: string | null;
  sectionTitle: string;
  type: QuestionType;
  typeLabel: string;
  targetTag: string;
  matchedTags: string[];
  score: number;
  idealDifficultyValue: number;
  actualDifficulty: QuestionDifficulty | null;
  source: "bank" | "ai" | "gap";
};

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

/**
 * 生成整卷难度曲线数据（支持从整卷命题大师蓝图或任意已选组卷 sections 生成）：
 * 对照新高考标准「四段锯齿爬升波浪线」计算吻合度与波峰题号。
 */
export function computePaperDifficultyCurve(input: {
  slots?: DifficultyCurveSlotInput[];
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
