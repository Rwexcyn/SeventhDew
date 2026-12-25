import { requestEducationScope } from "../../../../../lib/education-scope";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import { generateLessonMindmapWithAi } from "../../../../../lib/lesson-mindmap-ai";

export async function POST(request: Request) {
  const payload = await readJsonPayload<Record<string, unknown>>(request);
  if (!payload.ok) return payload.response;
  const body = payload.value;
  const scope = requestEducationScope(request);
  const ownerId = requestOwner(request);

  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const grade = typeof body.grade === "string" ? body.grade.trim() : undefined;
  const focus = typeof body.focus === "string" ? body.focus.trim().slice(0, 500) : undefined;
  const profileId = typeof body.profileId === "string" && body.profileId.trim() ? body.profileId.trim() : undefined;

  if (!topic) {
    return Response.json({ error: "请输入要生成思维导图的新课课题。" }, { status: 400 });
  }

  try {
    const result = await generateLessonMindmapWithAi({
      ownerId,
      topic,
      grade,
      focus,
      subject: scope.subject,
      stage: scope.stage,
      profileId,
    });
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI 生成新课导图失败";
    return Response.json({ error: message }, { status: 500 });
  }
}
