import { proxyBackendRequest } from "../../../lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  return proxyBackendRequest(request);
}

export async function POST(request: Request) {
  return proxyBackendRequest(request);
}
