import { requestEducationScope } from "../../../../lib/education-scope";
import { isEducationStage } from "../../../../lib/education-taxonomy";
import {
  getHandwritingContext,
  runHandwritingGradingWorkflow,
} from "../../../../lib/handwriting-grading-workflow";
import { readJsonPayload } from "../../../../lib/request-payload";
import { requestOwner } from "../../../../lib/server";

export async function GET(request: Request) {
  try {
    const ownerId = requestOwner(request);
    const scope = requestEducationScope(request);
    const url = new URL(request.url);
    const subject = url.searchParams.get("subject")?.trim() || scope.subject;
    const rawStage = url.searchParams.get("stage")?.trim();
    const stage = isEducationStage(rawStage) ? rawStage : scope.stage;
    const payload = await getHandwritingContext(ownerId, { subject, stage });
    return Response.json(payload, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "手写批改上下文加载失败" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const payload = await readJsonPayload<Record<string, unknown>>(request);
  if (!payload.ok) return payload.response;
  const body = payload.value;
  const scope = requestEducationScope(request);
  const ownerId = requestOwner(request);

  try {
    const result = await runHandwritingGradingWorkflow(ownerId, {
      images: body.images ?? body.dataUrl,
      subject: typeof body.subject === "string" && body.subject.trim() ? body.subject.trim() : scope.subject,
      stage: typeof body.stage === "string" && body.stage.trim() ? body.stage.trim() : scope.stage,
      grade: typeof body.grade === "string" ? body.grade : undefined,
      maxScore: Number(body.maxScore) || 12,
      referenceQuestionId: typeof body.referenceQuestionId === "string" ? body.referenceQuestionId.trim() || null : null,
      questionStem: typeof body.questionStem === "string" ? body.questionStem : undefined,
      standardAnswer: typeof body.standardAnswer === "string" ? body.standardAnswer : undefined,
      standardAnalysis: typeof body.standardAnalysis === "string" ? body.standardAnalysis : undefined,
      teacherHint: typeof body.teacherHint === "string" ? body.teacherHint.slice(0, 600) : undefined,
      profileId: typeof body.profileId === "string" && body.profileId.trim() ? body.profileId.trim() : undefined,
      remedialCount: Number(body.remedialCount) || 2,
    });
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "手写解题批改失败";
    const isClientErr = /上传|粘贴|照片|尚未配置|模型不存在|过大|格式/.test(message);
    return Response.json({ error: message }, { status: isClientErr ? 400 : 502 });
  }
}
