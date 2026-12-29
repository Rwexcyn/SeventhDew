import { requestEducationScope } from "../../../../../lib/education-scope";
import { isEducationStage } from "../../../../../lib/education-taxonomy";
import { matchRemedialQuestionsFromBank } from "../../../../../lib/handwriting-grading-workflow";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import type { QuestionType } from "../../../../../lib/types";

export async function POST(request: Request) {
  const payload = await readJsonPayload<Record<string, unknown>>(request);
  if (!payload.ok) return payload.response;
  const body = payload.value;
  const scope = requestEducationScope(request);
  const ownerId = requestOwner(request);

  const subject = typeof body.subject === "string" && body.subject.trim() ? body.subject.trim() : scope.subject;
  const rawStage = typeof body.stage === "string" ? body.stage.trim() : "";
  const stage = isEducationStage(rawStage) ? rawStage : scope.stage;
  const targetTags = Array.isArray(body.tags)
    ? body.tags.map((t) => String(t ?? "").trim()).filter(Boolean).slice(0, 8)
    : [];
  const excludeIds = Array.isArray(body.excludeIds)
    ? body.excludeIds.map((x) => String(x ?? "").trim()).filter(Boolean)
    : [];
  const referenceQuestionId = typeof body.referenceQuestionId === "string" ? body.referenceQuestionId.trim() || null : null;
  const rawType = String(body.preferredType ?? "answer");
  const preferredType: QuestionType = (["single", "multiple", "fill", "answer"] as const).includes(rawType as QuestionType)
    ? (rawType as QuestionType)
    : "answer";
  const count = Math.max(1, Math.min(4, Math.floor(Number(body.count) || 2)));

  try {
    const questions = await matchRemedialQuestionsFromBank(ownerId, {
      subject,
      stage,
      targetTags,
      referenceQuestionId,
      excludeIds,
      preferredType,
      count,
    });
    return Response.json({ questions });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "同考点巩固题匹配失败" },
      { status: 500 },
    );
  }
}
