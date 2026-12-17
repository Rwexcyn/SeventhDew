import { readJsonPayload } from "../../../../../../lib/request-payload";
import { requestOwner } from "../../../../../../lib/server";
import { deleteLabeledFigureAsset, FigureAiError, generateLabeledFigure, saveLabeledFigure, saveReferenceImage } from "../../../../../../lib/figure-ai";

type Payload = {
  action?: "generate" | "save" | "saveReference" | "deleteAsset";
  assetId?: string;
  description?: string;
  spec?: unknown;
  role?: "question" | "answer";
  caption?: string;
  profileId?: string;
  referenceImage?: string;
  image?: string;
  label?: string;
  generatedKind?: "crop" | "jsxgraph";
};

export async function POST(request: Request, context: { params: Promise<{ questionId: string }> }) {
  const payload = await readJsonPayload<Payload>(request);
  if (!payload.ok) return payload.response;
  const { questionId } = await context.params;
  const ownerId = requestOwner(request);
  const action = payload.value.action ?? "generate";
  try {
    if (action === "generate") {
      const result = await generateLabeledFigure(ownerId, questionId, payload.value.description ?? "", payload.value.profileId, payload.value.referenceImage);
      return Response.json(result);
    }
    if (action === "saveReference") {
      if (!payload.value.image) return Response.json({ error: "缺少裁剪图片" }, { status: 400 });
      const asset = await saveReferenceImage(ownerId, questionId, {
        image: payload.value.image,
        role: payload.value.role,
        label: payload.value.label,
        generatedKind: payload.value.generatedKind,
      });
      return Response.json({ asset });
    }
    if (action === "save") {
      if (!payload.value.spec) return Response.json({ error: "缺少图形参数" }, { status: 400 });
      const asset = await saveLabeledFigure(ownerId, questionId, {
        spec: payload.value.spec,
        role: payload.value.role,
        caption: payload.value.caption,
      });
      return Response.json({ asset });
    }
    if (action === "deleteAsset") {
      if (!payload.value.assetId) return Response.json({ error: "缺少图片 ID" }, { status: 400 });
      const deleted = await deleteLabeledFigureAsset(ownerId, questionId, payload.value.assetId);
      return Response.json({ ok: deleted });
    }
    return Response.json({ error: "不支持的图形操作" }, { status: 400 });
  } catch (error) {
    if (error instanceof FigureAiError) return Response.json({ error: error.message }, { status: 422 });
    return Response.json({ error: error instanceof Error ? error.message : "图形生成失败" }, { status: 500 });
  }
}
