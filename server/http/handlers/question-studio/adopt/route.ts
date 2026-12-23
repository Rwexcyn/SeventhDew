import { requestEducationScope } from "../../../../../lib/education-scope";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import { adoptStudioCandidates } from "../../../../../lib/question-studio-workflow";

export async function POST(request: Request) {
  const payload = await readJsonPayload<Record<string, unknown>>(request);
  if (!payload.ok) return payload.response;
  const body = payload.value;
  const scope = requestEducationScope(request);
  const subject = typeof body.subject === "string" && body.subject.trim() ? body.subject.trim() : scope.subject;
  const stage = typeof body.stage === "string" && body.stage.trim() ? body.stage.trim() : scope.stage;
  const grade = typeof body.grade === "string" && body.grade.trim()
    ? body.grade.trim()
    : stage === "primary" ? "六年级" : stage === "middle" ? "九年级" : "高三";
  const candidates = Array.isArray(body.candidates) ? body.candidates : [];
  if (!candidates.length || candidates.length > 10) {
    return Response.json({ error: "请选择 1–10 道原创候选题入库" }, { status: 400 });
  }

  try {
    const result = await adoptStudioCandidates(requestOwner(request), {
      subject,
      grade,
      candidates: candidates as Parameters<typeof adoptStudioCandidates>[1]["candidates"],
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "采纳入库失败" },
      { status: 500 },
    );
  }
}
