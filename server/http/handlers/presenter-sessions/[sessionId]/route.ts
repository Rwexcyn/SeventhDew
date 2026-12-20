import { z } from "zod";
import { applyPresenterEvent, buildPresenterSnapshot, getPresenterSession } from "../../../../../lib/presenter-sync";
import type { PresenterSyncEvent } from "../../../../../lib/presenter-ink";

const pointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  p: z.number().finite().min(0).max(1).optional(),
});

const strokeSchema = z.object({
  id: z.string().min(1).max(64),
  color: z.string().min(1).max(32),
  width: z.number().finite().min(1).max(32),
  points: z.array(pointSchema).min(1).max(200),
});

const senderSchema = z.enum(["host", "ipad"]);

const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stroke_start"), questionIndex: z.number().int().min(0).max(120), stroke: strokeSchema, sender: senderSchema }),
  z.object({ type: z.literal("stroke_points"), questionIndex: z.number().int().min(0).max(120), strokeId: z.string().min(1).max(64), points: z.array(pointSchema).min(1).max(200), sender: senderSchema }),
  z.object({ type: z.literal("stroke_end"), questionIndex: z.number().int().min(0).max(120), strokeId: z.string().min(1).max(64), sender: senderSchema }),
  z.object({ type: z.literal("undo"), questionIndex: z.number().int().min(0).max(120), sender: senderSchema }),
  z.object({ type: z.literal("clear"), questionIndex: z.number().int().min(0).max(120), sender: senderSchema }),
  z.object({ type: z.literal("laser"), pos: z.object({ x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1) }).nullable(), sender: senderSchema }),
  z.object({ type: z.literal("navigate"), index: z.number().int().min(0).max(120), revealStep: z.number().int().min(0).max(50).optional(), sender: senderSchema }),
  z.object({ type: z.literal("reveal"), revealStep: z.number().int().min(0).max(50), sender: senderSchema }),
  z.object({ type: z.literal("theme"), boardTheme: z.enum(["light", "dark"]), sender: senderSchema }),
]);

export async function GET(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await context.params;
  const token = new URL(request.url).searchParams.get("t") ?? "";
  const session = getPresenterSession(sessionId, token);
  if (!session) return Response.json({ error: "投屏会话不存在或已过期" }, { status: 404 });
  return Response.json(buildPresenterSnapshot(session), { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await context.params;
  const token = new URL(request.url).searchParams.get("t") ?? "";
  const body = await request.json().catch(() => null);
  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "同步指令无效" }, { status: 400 });
  }
  const ok = applyPresenterEvent(sessionId, token, parsed.data as PresenterSyncEvent);
  if (!ok) return Response.json({ error: "投屏会话不存在或已过期" }, { status: 404 });
  return Response.json({ ok: true });
}
