import "server-only";
import { getSqlite, sqliteTransaction } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { getPaperData, getUploadedPaperData } from "./question-repository";
import { now } from "./server";
import type { QuestionWithSource } from "./types";

export type PaperWrongMarkRecord = {
  questionId: string;
  wrongCount: number;
  totalCount: number;
  note: string;
  updatedAt: string;
};

export type PaperReviewPayload = {
  sourceId: string;
  sourceKind: "assembled" | "uploaded";
  title: string;
  questions: Array<QuestionWithSource & { wrongCount: number; totalCount: number; wrongNote: string }>;
};

export async function getPaperReviewData(
  ownerId: string,
  sourceId: string,
  sourceKind: "assembled" | "uploaded",
): Promise<PaperReviewPayload | null> {
  await ensureDatabase();
  const paper = sourceKind === "uploaded"
    ? await getUploadedPaperData(sourceId, ownerId)
    : await getPaperData(sourceId, ownerId);
  if (!paper) return null;

  const sqlite = getSqlite();
  const marks = sqlite.prepare(
    `SELECT question_id AS questionId, wrong_count AS wrongCount, total_count AS totalCount, note, updated_at AS updatedAt
       FROM paper_wrong_marks
      WHERE owner_id = ? AND source_id = ?`,
  ).all(ownerId, sourceId) as PaperWrongMarkRecord[];
  const markMap = new Map(marks.map((m) => [m.questionId, m]));

  return {
    sourceId,
    sourceKind,
    title: paper.title,
    questions: paper.questions.map((q) => {
      const m = markMap.get(q.id);
      return {
        ...q,
        wrongCount: m?.wrongCount ?? 0,
        totalCount: m?.totalCount ?? 0,
        wrongNote: m?.note ?? "",
      };
    }),
  };
}

export async function savePaperWrongMarks(
  ownerId: string,
  sourceId: string,
  sourceKind: "assembled" | "uploaded",
  items: Array<{ questionId: string; wrongCount: number; totalCount?: number; note?: string }>,
) {
  await ensureDatabase();
  const timestamp = now();
  const cleanItems = items
    .filter((item) => typeof item.questionId === "string" && item.questionId.trim() && Number(item.wrongCount) > 0)
    .slice(0, 200);

  sqliteTransaction((tx) => {
    tx.prepare("DELETE FROM paper_wrong_marks WHERE owner_id = ? AND source_id = ?").run(ownerId, sourceId);
    const insert = tx.prepare(
      `INSERT INTO paper_wrong_marks (owner_id, source_id, source_kind, question_id, wrong_count, total_count, note, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const item of cleanItems) {
      const wrongCount = Math.max(1, Math.min(9999, Math.round(Number(item.wrongCount) || 1)));
      const totalCount = Math.max(0, Math.min(9999, Math.round(Number(item.totalCount) || 0)));
      const note = typeof item.note === "string" ? item.note.trim().slice(0, 400) : "";
      insert.run(ownerId, sourceId, sourceKind, item.questionId.trim(), wrongCount, totalCount, note, timestamp);
    }
  });
  return cleanItems.length;
}
