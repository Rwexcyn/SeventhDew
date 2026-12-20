type RuntimeEvent = "start" | "sample" | "pagehide" | "error" | "unhandled_rejection" | "pdf_start" | "pdf_end" | "pdf_error";
let activePdfs = 0;
let sessionId: string | undefined;
let inFlight = false;
export function changeActivePdfCount(delta: number) { activePdfs = Math.max(0, activePdfs + delta); }

function safeSessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function reportBrowserRuntime(event: RuntimeEvent) {
  if (typeof window === "undefined" || (inFlight && event === "sample")) return;
  try {
    sessionId ??= safeSessionId();
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    const payload = { event, sessionId, activePdfs, visibility: document.visibilityState,
      heapUsed: memory?.usedJSHeapSize, heapTotal: memory?.totalJSHeapSize, heapLimit: memory?.jsHeapSizeLimit,
      domNodes: document.getElementsByTagName("*").length, canvases: document.getElementsByTagName("canvas").length };
    const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(5000)
      : undefined;
    // Only numeric diagnostics; never send document contents, filenames or credentials.
    inFlight = true;
    void fetch("/api/runtime-events", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(payload), keepalive: true, ...(signal ? { signal } : {}) })
      .catch(() => undefined).finally(() => { inFlight = false; });
  } catch {
    inFlight = false;
  }
}
