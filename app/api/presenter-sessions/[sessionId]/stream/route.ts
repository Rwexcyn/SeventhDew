import { backendUrl } from "../../../../../lib/backend-client";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const source = new URL(request.url);
  const target = backendUrl(source.pathname + source.search);
  const headers = new Headers(request.headers);
  for (const h of ["host", "connection", "content-length", "transfer-encoding", "expect"]) headers.delete(h);
  const upstream = await fetch(target, {
    method: "GET",
    headers,
    cache: "no-store",
    signal: request.signal,
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
