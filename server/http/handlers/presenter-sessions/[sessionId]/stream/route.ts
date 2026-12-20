import { subscribePresenterSession } from "../../../../../../lib/presenter-sync";
import type { SyncSender } from "../../../../../../lib/presenter-ink";

export async function GET(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await context.params;
  const url = new URL(request.url);
  const token = url.searchParams.get("t") ?? "";
  const role: SyncSender = url.searchParams.get("role") === "ipad" ? "ipad" : "host";

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;
  let keepalive: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendEvent = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          cleanup?.();
        }
      };
      const unsubscribe = subscribePresenterSession(sessionId, token, role, sendEvent);
      if (!unsubscribe) {
        controller.enqueue(encoder.encode(`event: error\ndata: {"error":"session_not_found"}\n\n`));
        controller.close();
        return;
      }
      cleanup = () => {
        if (keepalive) {
          clearInterval(keepalive);
          keepalive = undefined;
        }
        unsubscribe();
        try { controller.close(); } catch {}
      };
      keepalive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          cleanup?.();
        }
      }, 20_000);
      request.signal.addEventListener("abort", () => cleanup?.(), { once: true });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
