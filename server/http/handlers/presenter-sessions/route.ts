import { z } from "zod";
import { createPresenterSession } from "../../../../lib/presenter-sync";
import { requestOwner } from "../../../../lib/server";

const pointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  p: z.number().finite().min(0).max(1).optional(),
});

const strokeSchema = z.object({
  id: z.string().min(1).max(64),
  color: z.string().min(1).max(32),
  width: z.number().finite().min(1).max(32),
  points: z.array(pointSchema).max(4000),
});

const questionSchema = z.object({
  id: z.string().min(1).max(128),
  number: z.string().max(40).optional(),
  type: z.string().min(1).max(32),
  stem: z.string().max(20_000),
  options: z.array(z.object({ key: z.string().max(16), content: z.string().max(4000) })).max(12).optional(),
  answer: z.string().max(8000).nullable().optional(),
  analysis: z.string().max(20_000).nullable().optional(),
  teacherNote: z.string().max(4000).nullable().optional(),
  difficulty: z.string().max(32).nullable().optional(),
  tags: z.array(z.string().max(64)).max(20).optional(),
  sourceLabel: z.string().max(200).optional(),
  assets: z.array(z.object({
    id: z.string().min(1).max(128),
    role: z.string().max(32),
    url: z.string().max(2000).nullable().optional(),
    label: z.string().max(200).optional(),
  })).max(20).optional(),
});

const createSchema = z.object({
  title: z.string().max(120).default("课堂投屏"),
  questions: z.array(questionSchema).min(1).max(120),
  index: z.number().int().min(0).max(120).optional(),
  revealStep: z.number().int().min(0).max(50).optional(),
  boardTheme: z.enum(["light", "dark"]).optional(),
  strokesByIndex: z.record(z.string(), z.array(strokeSchema).max(400)).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "投屏会话参数无效" }, { status: 400 });
  }
  const strokesByIndex: Record<number, z.infer<typeof strokeSchema>[]> = {};
  if (parsed.data.strokesByIndex) {
    for (const [k, v] of Object.entries(parsed.data.strokesByIndex)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && idx < 120) strokesByIndex[idx] = v;
    }
  }
  const { id, token, lanIps } = createPresenterSession(requestOwner(request), {
    title: parsed.data.title,
    questions: parsed.data.questions,
    index: parsed.data.index,
    revealStep: parsed.data.revealStep,
    boardTheme: parsed.data.boardTheme,
    strokesByIndex,
  });
  const port = Number(process.env.JIANTI_WEB_PORT || 3050);
  const primaryIp = lanIps[0] ?? "127.0.0.1";
  const lanUrl = `http://${primaryIp}:${port}/present/${id}?t=${encodeURIComponent(token)}`;
  return Response.json({ sessionId: id, token, lanUrl, lanIps, port });
}
