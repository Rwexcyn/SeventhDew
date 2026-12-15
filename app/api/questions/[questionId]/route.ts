import { proxyBackendRequest } from "../../../../lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  return proxyBackendRequest(request);
}

export async function PATCH(request: Request) {
  return proxyBackendRequest(request);
}
