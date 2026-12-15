import type { QuestionDifficulty, QuestionType } from "./types";

export const typeLabels: Record<QuestionType, string> = {
  single: "单选题",
  multiple: "多选题",
  fill: "填空题",
  answer: "解答题",
};

export const difficultyLabels: Record<QuestionDifficulty, string> = {
  easy: "基础",
  medium: "中档",
  hard: "拔高",
  challenge: "压轴",
};

export const difficultyOrder: QuestionDifficulty[] = ["easy", "medium", "hard", "challenge"];

export function isQuestionDifficulty(value: unknown): value is QuestionDifficulty {
  return value === "easy" || value === "medium" || value === "hard" || value === "challenge";
}
