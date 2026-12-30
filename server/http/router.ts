import { routes } from "./routes";
import { result, toResponse } from "../core/result";
import { readModel } from "./read-models";
import { runtimeLog } from "../../lib/runtime-log.mjs";

type Params = Record<string, string | string[]>;
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
type RouteEntry = (typeof routes)[number];
type LoadedRouteModule = Record<string, Handler>;

type CompiledSegment =
  | { kind: "static"; value: string }
  | { kind: "param"; name: string }
  | { kind: "catchall"; name: string };

type CompiledRoute = {
  route: RouteEntry;
  methods: Set<string>;
  segments: CompiledSegment[];
  hasCatchall: boolean;
  cachedModule?: LoadedRouteModule;
};

export function matchPath(pattern: string, path: string): Params | null {
  const expected = pattern.split("/").filter(Boolean);
  const actual = path.split("/").filter(Boolean);
  const params: Params = {};
  for (let index = 0; index < expected.length; index++) {
    const segment = expected[index];
    if (segment.startsWith("[...")) {
      if (actual.length <= index) return null;
      params[segment.slice(4, -1)] = actual.slice(index).map(decodeURIComponent);
      return params;
    }
    if (actual[index] === undefined) return null;
    if (segment.startsWith("[")) params[segment.slice(1, -1)] = decodeURIComponent(actual[index]);
    else if (segment !== actual[index]) return null;
  }
  return expected.length === actual.length ? params : null;
}

const sortedRoutes = [...routes].sort((left, right) => {
  const dynamic = (path: string) => (path.match(/\[/g) ?? []).length;
  return dynamic(left.path) - dynamic(right.path) || right.path.length - left.path.length;
});

const staticRoutes = new Map<string, CompiledRoute>();
const dynamicRoutes: CompiledRoute[] = [];

for (const route of sortedRoutes) {
  const rawSegments = route.path.split("/").filter(Boolean);
  let isDynamic = false;
  let hasCatchall = false;
  const segments: CompiledSegment[] = rawSegments.map((segment) => {
    if (segment.startsWith("[...")) {
      isDynamic = true;
      hasCatchall = true;
      return { kind: "catchall", name: segment.slice(4, -1) };
    }
    if (segment.startsWith("[")) {
      isDynamic = true;
      return { kind: "param", name: segment.slice(1, -1) };
    }
    return { kind: "static", value: segment };
  });
  const compiled: CompiledRoute = {
    route,
    methods: new Set(route.methods),
    segments,
    hasCatchall,
  };
  if (!isDynamic) {
    staticRoutes.set(`/${rawSegments.join("/")}`, compiled);
  } else {
    dynamicRoutes.push(compiled);
  }
}

function matchCompiled(compiled: CompiledRoute, actual: string[]): Params | null {
  const { segments, hasCatchall } = compiled;
  if (!hasCatchall && actual.length !== segments.length) return null;
  if (hasCatchall && actual.length < segments.length) return null;
  const params: Params = {};
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (segment.kind === "catchall") {
      params[segment.name] = actual.slice(index).map(decodeURIComponent);
      return params;
    }
    if (segment.kind === "param") {
      params[segment.name] = decodeURIComponent(actual[index]);
    } else if (segment.value !== actual[index]) {
      return null;
    }
  }
  return params;
}

export function matchCompiledRoute(pathname: string): { compiled: CompiledRoute; params: Params } | null {
  const exact = staticRoutes.get(pathname);
  if (exact) return { compiled: exact, params: {} };
  const actual = pathname.split("/").filter(Boolean);
  const normalized = `/${actual.join("/")}`;
  if (normalized !== pathname) {
    const normalizedHit = staticRoutes.get(normalized);
    if (normalizedHit) return { compiled: normalizedHit, params: {} };
  }
  for (const compiled of dynamicRoutes) {
    const params = matchCompiled(compiled, actual);
    if (params) return { compiled, params };
  }
  return null;
}

async function dispatch(request: Request, pathname: string): Promise<Response> {
  try {
    if (pathname === "/api/view" && request.method === "POST") return await readModel(request);
    const matched = matchCompiledRoute(pathname);
    if (!matched) return toResponse(result({ error: "接口不存在" }, { status: 404 }));
    const { compiled, params } = matched;
    if (!compiled.methods.has(request.method)) {
      return toResponse(result({ error: "请求方法不支持", code: "method_not_allowed" }, { status: 405 }));
    }
    const handlerModule = compiled.cachedModule
      ?? (compiled.cachedModule = (await compiled.route.load()) as unknown as LoadedRouteModule);
    const handler = handlerModule[request.method];
    return await handler(request, { params: Promise.resolve(params) });
  } catch (error) {
    if (error instanceof URIError) return toResponse(result({ error: "接口路径编码无效" }, { status: 400 }));
    console.error("[api] request failed", error);
    return toResponse(result({ error: "服务内部错误，请查看服务日志", code: "internal_error" }, { status: 500 }));
  }
}

export async function dispatchRequest(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const requestId = crypto.randomUUID();
  const pathname = new URL(request.url).pathname;
  let response: Response;
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("content-type")?.includes("application/json")) {
    const rawText = await request.text().catch(() => "");
    let payload: unknown = null;
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = null;
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      response = toResponse(result({ error: "请求内容必须是有效的 JSON 对象", requestId }, { status: 400 }));
      response.headers.set("x-request-id", requestId);
      return response;
    }
    let consumed = false;
    Object.defineProperty(request, "json", {
      configurable: true,
      value: () => {
        if (!consumed) {
          consumed = true;
          return Promise.resolve(payload);
        }
        return Promise.resolve(structuredClone(payload));
      },
    });
    Object.defineProperty(request, "text", {
      configurable: true,
      value: () => Promise.resolve(rawText),
    });
  }
  response = await dispatch(request, pathname);
  if (response.status >= 400) {
    const body = response.headers.get("content-type")?.includes("application/json") ? await response.json().catch(() => null) : null;
    if (body && typeof body === "object" && !Array.isArray(body)) {
      response = toResponse(result({ ...body, requestId }, { status: response.status }));
    } else response = toResponse(result({ error: response.status === 404 ? "资源不存在" : "请求处理失败", requestId }, { status: response.status }));
  }
  response.headers.set("x-request-id", requestId);
  const durationMs = Math.round(performance.now() - startedAt);
  if (durationMs >= 1000 || response.status >= 500) runtimeLog("request_slow_or_failed", {
    requestId, method: request.method, pathname,
    status: response.status, durationMs,
  });
  return response;
}
