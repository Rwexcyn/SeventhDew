import "server-only";

export function backendUrl(path: string) {
  const base = process.env.JIANTI_API_URL ?? "http://127.0.0.1:3051";
  const url = new URL(base);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("JIANTI_API_URL 必须是 HTTP 或 HTTPS 地址");
  return new URL(path, url.origin);
}

export async function proxyBackendRequest(request: Request): Promise<Response> {
  const source = new URL(request.url);
  // 请求体只能读一次，先缓存下来，失败重试时才有东西可发。
  // 注意：读之前就要保留原始 content-type（multipart 的 boundary 在里面），
  // 读之后 headers 里的 content-length 已失效，必须去掉让 fetch 自己算。
  const canHaveBody = !["GET", "HEAD"].includes(request.method) && Boolean(request.body);
  let bodyBuffer: ArrayBuffer | null = null;
  if (canHaveBody) {
    try { bodyBuffer = await request.arrayBuffer(); } catch { bodyBuffer = null; }
  }
  const headers = new Headers(request.headers);
  // expect 必须去掉：客户端（curl 等）上传大文件时会带 Expect: 100-continue，
  // 而 Node 内置的 fetch（undici）不支持这个头，会直接抛
  // UND_ERR_NOT_SUPPORTED "expect header not supported" —— 表现就是上传接口 503。
  for (const header of ["host", "connection", "content-length", "transfer-encoding", "expect"]) headers.delete(header);
  const attempt = async (): Promise<Response> => {
    const init: RequestInit = {
      method: request.method, headers, cache: "no-store",
      // 只受超时约束，不跟随 request.signal：浏览器/客户端侧的 signal 在长上传时
      // 容易提前触发，会让整个上传被判定为失败（用户看到的就是 503）。
      signal: AbortSignal.timeout(20 * 60 * 1000),
    };
    if (bodyBuffer) init.body = bodyBuffer;
    else if (canHaveBody && request.body) { (init as RequestInit & { duplex?: "half" }).body = request.body; (init as RequestInit & { duplex?: "half" }).duplex = "half"; }
    return fetch(backendUrl(source.pathname + source.search), init);
  };
  try {
    let response: Response;
    try {
      response = await attempt();
    } catch (first) {
      // 后端刚重启时会有几百毫秒的拒连窗口，等一下重试一次，避免把 503 甩给用户
      if (!bodyBuffer && canHaveBody) throw first;
      await new Promise(resolve => setTimeout(resolve, 800));
      response = await attempt();
    }
    const responseHeaders = new Headers(response.headers);
    for (const header of ["content-encoding", "content-length", "transfer-encoding", "connection"]) responseHeaders.delete(header);
    if (response.status === 304 || response.status === 204) {
      return new Response(null, { status: response.status, headers: responseHeaders });
    }
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch (error) {
    const requestId = crypto.randomUUID();
    // 以前这里默默吞掉异常，503 时完全看不出是超时、连不上还是上游断开。
    // 记下真实原因（含目标地址和方法），下次排查不用再猜。
    console.error(`[proxy] ${request.method} ${source.pathname} -> ${backendUrl(source.pathname).origin} 失败:`, error instanceof Error ? `${error.name}: ${error.message}` : error,
      // fetch failed 太笼统，把底层 cause 也打出来才看得出是拒连、超时还是写包失败
      error instanceof Error && error.cause ? `cause=${(error.cause as { code?: string; message?: string }).code ?? ""} ${(error.cause as { message?: string }).message ?? ""}` : "");
    return Response.json({ error: "后端服务暂时不可用，请稍后重试", code: "backend_unavailable", retryable: true, requestId }, { status: 503, headers: { "x-request-id": requestId } });
  }
}
