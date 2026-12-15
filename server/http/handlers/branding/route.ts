import { ensureDatabase } from "../../../../db/bootstrap";
import { getBranding, saveBranding } from "../../../../lib/branding";
import { requestOwner } from "../../../../lib/server";

export async function GET(request: Request) {
  await ensureDatabase();
  return Response.json({ branding: getBranding(requestOwner(request)) });
}

export async function PATCH(request: Request) {
  await ensureDatabase();
  const payload = await request.json().catch(() => ({})) as { title?: unknown; subtitle?: unknown; footnote?: unknown };
  try {
    return Response.json({ branding: saveBranding(requestOwner(request), payload) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "保存失败" }, { status: 400 });
  }
}
