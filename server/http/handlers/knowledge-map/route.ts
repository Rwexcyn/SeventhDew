import { requestEducationScope } from "../../../../lib/education-scope";
import { getKnowledgeMapData } from "../../../../lib/knowledge-map-server";
import { requestOwner } from "../../../../lib/server";

export async function GET(request: Request) {
  try {
    const ownerId = requestOwner(request);
    const scope = requestEducationScope(request);
    const data = await getKnowledgeMapData(ownerId, scope);
    return Response.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "知识星图数据加载失败" },
      { status: 500 },
    );
  }
}
