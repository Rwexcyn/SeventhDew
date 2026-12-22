import { resetDatabaseBootstrap } from "../../../../db/bootstrap";
import { resetSqliteConnection } from "../../../../db";
import { proxyBackendRequest } from "../../../../lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // Release any SQLite handle held by the Next.js server process (e.g. layout branding)
  // before and after the backend swaps the live data directory so multi-process restore
  // immediately reflects the restored database without requiring a restart.
  resetSqliteConnection();
  resetDatabaseBootstrap();
  const response = await proxyBackendRequest(request);
  resetSqliteConnection();
  resetDatabaseBootstrap();
  return response;
}
