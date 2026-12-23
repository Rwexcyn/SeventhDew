import { requestEducationScope } from "../../../../../lib/education-scope";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import {
  normalizeDifficulty,
  normalizeQuestionType,
  type StudioMode,
  type StudioQualityMode,
  type StudioStyle,
} from "../../../../../lib/question-studio";
import { runQuestionStudioWorkflow } from "../../../../../lib/question-studio-workflow";

const VALID_MODES = new Set<StudioMode>(["blueprint", "fusion", "weakness", "figure"]);
const VALID_STYLES = new Set<StudioStyle>(["gaokao", "scenario", "finale", "conclusion", "trap"]);

export async function POST(request: Request) {
  const payload = await readJsonPayload<Record<string, unknown>>(request);
  if (!payload.ok) return payload.response;
  const body = payload.value;
  const scope = requestEducationScope(request);
  const ownerId = requestOwner(request);

  const rawMode = String(body.mode ?? "blueprint");
  const mode: StudioMode = VALID_MODES.has(rawMode as StudioMode) ? rawMode as StudioMode : "blueprint";
  const rawStyle = String(body.style ?? "gaokao");
  const style: StudioStyle = VALID_STYLES.has(rawStyle as StudioStyle) ? rawStyle as StudioStyle : "gaokao";
  const qualityMode: StudioQualityMode = body.qualityMode === "fast" ? "fast" : "strict";
  const count = Math.max(1, Math.min(5, Math.round(Number(body.count) || 2)));
  const subject = typeof body.subject === "string" && body.subject.trim() ? body.subject.trim() : scope.subject;
  const stage = typeof body.stage === "string" && body.stage.trim() ? body.stage.trim() : scope.stage;
  const grade = typeof body.grade === "string" && body.grade.trim()
    ? body.grade.trim()
    : stage === "primary" ? "六年级" : stage === "middle" ? "九年级" : "高三";
  const tags = Array.isArray(body.tags)
    ? Array.from(new Set(body.tags.map((t) => String(t).trim()).filter(Boolean))).slice(0, 6)
    : [];
  const referenceQuestionIds = Array.isArray(body.referenceQuestionIds)
    ? Array.from(new Set(body.referenceQuestionIds.map((id) => String(id).trim()).filter(Boolean))).slice(0, 3)
    : [];
  const instructions = typeof body.instructions === "string" ? body.instructions.trim().slice(0, 1000) : "";
  const generatorProfileId = typeof body.generatorProfileId === "string" && body.generatorProfileId.trim()
    ? body.generatorProfileId.trim() : undefined;
  const reviewerProfileId = typeof body.reviewerProfileId === "string" && body.reviewerProfileId.trim()
    ? body.reviewerProfileId.trim() : undefined;

  try {
    const result = await runQuestionStudioWorkflow({
      ownerId,
      mode,
      subject,
      stage,
      grade,
      tags,
      type: normalizeQuestionType(body.type, "single"),
      difficulty: normalizeDifficulty(body.difficulty, "中档"),
      style,
      count,
      instructions,
      referenceQuestionIds,
      qualityMode,
      autoFigure: Boolean(body.autoFigure) || mode === "figure",
      generatorProfileId,
      reviewerProfileId,
    });
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "原创命题生成失败";
    const status = /尚未配置|模型不存在/.test(message) ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
}
