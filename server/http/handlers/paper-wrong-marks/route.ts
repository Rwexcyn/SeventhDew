import { getPaperReviewData, savePaperWrongMarks } from "../../../../lib/paper-review";
import { readJsonPayload } from "../../../../lib/request-payload";
import { requestOwner } from "../../../../lib/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sourceId = url.searchParams.get("sourceId")?.trim() ?? "";
  const sourceKind = url.searchParams.get("sourceKind") === "uploaded" ? "uploaded" : "assembled";
  if (!sourceId) return Response.json({ error: "缺少试卷 ID" }, { status: 400 });
  const data = await getPaperReviewData(requestOwner(request), sourceId, sourceKind);
  if (!data) return Response.json({ error: "试卷不存在" }, { status: 404 });
  return Response.json(data, { headers: { "cache-control": "no-store" } });
}

export async function PUT(request: Request) {
  const parsed = await readJsonPayload<{
    sourceId?: unknown;
    sourceKind?: unknown;
    items?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;
  const sourceId = typeof parsed.value.sourceId === "string" ? parsed.value.sourceId.trim() : "";
  if (!sourceId) return Response.json({ error: "缺少试卷 ID" }, { status: 400 });
  const sourceKind = parsed.value.sourceKind === "uploaded" ? "uploaded" : "assembled";
  const items = Array.isArray(parsed.value.items)
    ? (parsed.value.items as Array<{ questionId: string; wrongCount: number; totalCount?: number; note?: string }>)
    : [];
  try {
    const savedCount = await savePaperWrongMarks(requestOwner(request), sourceId, sourceKind, items);
    return Response.json({ saved: true, count: savedCount });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "保存错题登记失败" }, { status: 500 });
  }
}
