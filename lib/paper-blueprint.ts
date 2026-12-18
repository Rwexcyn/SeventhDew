import { scoreForQuestion, type PaperSection } from "./paper-templates.ts";
import { difficultyLabels, typeLabels } from "./question-labels.ts";
import type { QuestionDifficulty, QuestionType, QuestionWithSource } from "./types";

export type BlueprintRow = {
  number: number;
  questionId: string;
  sectionTitle: string;
  type: QuestionType;
  typeLabel: string;
  difficulty: QuestionDifficulty | null;
  difficultyLabel: string;
  tags: string[];
  score: number;
  estimatedMinutes: number;
  recentlyUsedLabel: string | null;
};

export type BlueprintAlert = {
  level: "warn" | "info" | "ok";
  text: string;
};

export type PaperBlueprint = {
  questionCount: number;
  totalScore: number;
  estimatedMinutes: number;
  difficulty: {
    easy: number;
    medium: number;
    hard: number;
    challenge: number;
    unmarked: number;
    /** 合并为 基础(easy) : 中档(medium) : 拔高(hard+challenge) 百分比 */
    tierPercents: { basic: number; middle: number; advanced: number };
  };
  types: Array<{ type: QuestionType; label: string; count: number; score: number; percent: number }>;
  knowledge: Array<{ tag: string; count: number; score: number; percent: number }>;
  recentUsedCount: number;
  alerts: BlueprintAlert[];
  rows: BlueprintRow[];
};

const BASE_MINUTES: Record<QuestionType, number> = {
  single: 2.5,
  multiple: 4,
  fill: 3,
  answer: 11,
};

const DIFFICULTY_FACTOR: Record<QuestionDifficulty, number> = {
  easy: 0.78,
  medium: 1.0,
  hard: 1.25,
  challenge: 1.5,
};

export function estimateQuestionMinutes(type: QuestionType, difficulty?: QuestionDifficulty | null) {
  const base = BASE_MINUTES[type] ?? 5;
  const factor = difficulty ? (DIFFICULTY_FACTOR[difficulty] ?? 1) : 1;
  return Math.round(base * factor * 10) / 10;
}

/**
 * 计算当前试卷的「双向细目表与试卷体检报告」：
 * - 总分、预估作答时长
 * - 难中易梯度（对照 3:5:2 黄金比例）
 * - 知识点分值与题量分布
 * - 防撞题（近期在其他卷/作业/课堂用过的题目）检测与教研诊断提示
 */
export function analyzePaperBlueprint(
  questions: QuestionWithSource[],
  sections: PaperSection[],
  options: { currentPaperId?: string; recentDays?: number; now?: number } = {},
): PaperBlueprint {
  const questionMap = new Map(questions.map((question) => [question.id, question]));
  const recentDays = options.recentDays ?? 90;
  const cutoff = (options.now ?? Date.now()) - recentDays * 86_400_000;

  const rows: BlueprintRow[] = [];
  const typeStats = new Map<QuestionType, { count: number; score: number }>();
  const tagStats = new Map<string, { count: number; score: number }>();
  const diffCounts = { easy: 0, medium: 0, hard: 0, challenge: 0, unmarked: 0 };

  let totalScore = 0;
  let totalMinutes = 0;
  let recentUsedCount = 0;
  let globalNumber = 0;

  for (const section of sections) {
    section.questionIds.forEach((questionId, sectionIndex) => {
      const question = questionMap.get(questionId);
      if (!question) return;
      globalNumber += 1;
      const score = Math.max(0, Number(scoreForQuestion(section, sectionIndex)) || 0);
      const minutes = estimateQuestionMinutes(question.type, question.difficulty);
      totalScore += score;
      totalMinutes += minutes;

      const tEntry = typeStats.get(question.type) ?? { count: 0, score: 0 };
      tEntry.count += 1;
      tEntry.score += score;
      typeStats.set(question.type, tEntry);

      if (question.difficulty) diffCounts[question.difficulty] += 1;
      else diffCounts.unmarked += 1;

      const uniqueTags = Array.from(new Set(question.tags.filter(Boolean)));
      const shareScore = uniqueTags.length ? score / uniqueTags.length : 0;
      for (const tag of uniqueTags) {
        const entry = tagStats.get(tag) ?? { count: 0, score: 0 };
        entry.count += 1;
        entry.score += shareScore;
        tagStats.set(tag, entry);
      }

      // 撞题检测：忽略当前正在编辑的这份试卷本身
      const otherUsage = (question.usageHistory?.length ? question.usageHistory : question.lastUsed ? [question.lastUsed] : [])
        .find((item) => (!options.currentPaperId || item.paperId !== options.currentPaperId) && Date.parse(item.usedAt) >= cutoff);
      let recentlyUsedLabel: string | null = null;
      if (otherUsage) {
        recentUsedCount += 1;
        const kindTag = otherUsage.kind === "presentation" ? "课堂讲过" : otherUsage.kind === "assignment" ? "作业考过" : "曾组入";
        const date = new Date(otherUsage.usedAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
        recentlyUsedLabel = `${kindTag}：${otherUsage.paperTitle}（${date}）`;
      }

      rows.push({
        number: globalNumber,
        questionId: question.id,
        sectionTitle: section.title,
        type: question.type,
        typeLabel: typeLabels[question.type] ?? question.type,
        difficulty: question.difficulty ?? null,
        difficultyLabel: question.difficulty ? difficultyLabels[question.difficulty] : "未标注",
        tags: uniqueTags,
        score,
        estimatedMinutes: minutes,
        recentlyUsedLabel,
      });
    });
  }

  const questionCount = rows.length;
  const labeledDiff = questionCount - diffCounts.unmarked;
  const basic = labeledDiff ? Math.round((diffCounts.easy / labeledDiff) * 100) : 0;
  const middle = labeledDiff ? Math.round((diffCounts.medium / labeledDiff) * 100) : 0;
  const advanced = labeledDiff ? Math.max(0, 100 - basic - middle) : 0;

  const types = (["single", "multiple", "fill", "answer"] as QuestionType[])
    .filter((type) => typeStats.has(type))
    .map((type) => {
      const item = typeStats.get(type)!;
      return {
        type,
        label: typeLabels[type],
        count: item.count,
        score: item.score,
        percent: totalScore > 0 ? Math.round((item.score / totalScore) * 100) : Math.round((item.count / Math.max(1, questionCount)) * 100),
      };
    });

  const knowledge = [...tagStats.entries()]
    .map(([tag, item]) => ({
      tag,
      count: item.count,
      score: Math.round(item.score * 10) / 10,
      percent: totalScore > 0
        ? Math.round((item.score / totalScore) * 100)
        : Math.round((item.count / Math.max(1, questionCount)) * 100),
    }))
    .sort((a, b) => b.score - a.score || b.count - a.count || a.tag.localeCompare(b.tag, "zh-CN"));

  const alerts: BlueprintAlert[] = [];
  if (questionCount > 0) {
    if (recentUsedCount > 0) {
      alerts.push({ level: "warn", text: `防撞题提醒：有 ${recentUsedCount} 道题在近 ${recentDays} 天内已组卷或课堂讲过` });
    }
    if (labeledDiff >= 4) {
      if (advanced >= 40) {
        alerts.push({ level: "warn", text: `拔高/压轴题占比偏高（${advanced}%），常规测试建议控制在 20% 左右` });
      } else if (basic < 15 && questionCount >= 6) {
        alerts.push({ level: "info", text: `基础送分题偏少（${basic}%），学生上手可能会觉得门槛偏高` });
      }
    }
    if (diffCounts.unmarked > 0 && diffCounts.unmarked >= Math.ceil(questionCount * 0.4)) {
      alerts.push({ level: "info", text: `还有 ${diffCounts.unmarked} 道题未标注难度，补标后梯度体检更准确` });
    }
    if (knowledge.length >= 2 && questionCount >= 6 && knowledge[0].percent >= 48) {
      alerts.push({ level: "info", text: `「${knowledge[0].tag}」占比达 ${knowledge[0].percent}%，更偏向专题训练而非综合检测` });
    }
    if (questionCount >= 8 && !typeStats.has("answer")) {
      alerts.push({ level: "info", text: "当前全是客观题，未包含解答题" });
    }
    if (!alerts.length) {
      alerts.push({ level: "ok", text: "题型、难度梯度与知识点分布均衡，可直接出卷" });
    }
  }

  return {
    questionCount,
    totalScore,
    estimatedMinutes: Math.round(totalMinutes),
    difficulty: {
      ...diffCounts,
      tierPercents: { basic, middle, advanced },
    },
    types,
    knowledge,
    recentUsedCount,
    alerts,
    rows,
  };
}
