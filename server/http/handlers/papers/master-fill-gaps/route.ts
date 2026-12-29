import { requestEducationScope } from "../../../../../lib/education-scope";
import { fillMasterPaperGapsWithAi, type GapSlotRequest } from "../../../../../lib/paper-master-workflow";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import type { QuestionDifficulty, QuestionType } from "../../../../../lib/types";

const VALID_TYPES = new Set<QuestionType>(["single", "multiple", "fill", "answer"]);
const VALID_DIFFS = new Set<QuestionDifficulty>(["easy", "medium", "hard", "challenge"]);

export async function POST(request: Request) {
  const payload = await readJsonPayload<Record<string, unknown>>(request);
  if (!payload.ok) return payload.response;
  const body = payload.value;
  const scope = requestEducationScope(request);
  const ownerId = requestOwner(request);

  const rawGaps = Array.isArray(body.gaps) ? body.gaps : [];
  const gaps: GapSlotRequest[] = rawGaps
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const rec = entry as Record<string, unknown>;
      const slotNumber = Math.max(1, Math.min(50, Math.round(Number(rec.slotNumber) || 1)));
      const rawType = String(rec.type ?? "single");
      const type: QuestionType = VALID_TYPES.has(rawType as QuestionType) ? (rawType as QuestionType) : "single";
      const rawDiff = String(rec.targetDifficulty ?? "medium");
      const targetDifficulty: QuestionDifficulty = VALID_DIFFS.has(rawDiff as QuestionDifficulty)
        ? (rawDiff as QuestionDifficulty)
        : "medium";
      const score = Math.max(1, Math.min(40, Math.round(Number(rec.score) || 5)));
      const targetTag = String(rec.targetTag ?? "").trim().slice(0, 40) || "综合核心考点";
      return { slotNumber, type, score, targetDifficulty, targetTag };
    })
    .filter((item): item is GapSlotRequest => Boolean(item))
    .slice(0, 19);

  if (!gaps.length) {
    return Response.json({ filled: [] });
  }

  try {
    const result = await fillMasterPaperGapsWithAi(ownerId, {
      subject: typeof body.subject === "string" && body.subject.trim() ? body.subject.trim() : scope.subject,
      stage: typeof body.stage === "string" && body.stage.trim() ? body.stage.trim() : scope.stage,
      grade: typeof body.grade === "string" && body.grade.trim() ? body.grade.trim() : undefined,
      paperTitle: typeof body.paperTitle === "string" ? body.paperTitle.slice(0, 120) : undefined,
      profileId: typeof body.profileId === "string" && body.profileId.trim() ? body.profileId.trim() : undefined,
      gaps,
    });
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "缺口考点 AI 补题失败";
    const status = /尚未配置|模型不存在/.test(message) ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
}
