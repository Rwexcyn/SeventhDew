import { deletePaperSet, updatePaperSet } from "../../../../../lib/paper-library";
import { reconcileSetRoles } from "../../../../../lib/set-recognition";
import { requestOwner } from "../../../../../lib/server";


// 试卷库里的一行 = 一套：标题/文件夹落在套上，科目年级等元数据同步到套内全部文件。
export async function PATCH(request: Request, context: { params: Promise<{ setId: string }> }) {
  const { setId } = await context.params;
  const raw = await request.json().catch(() => null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return Response.json({ error: "请求体必须为 JSON 对象" }, { status: 400 });
  }
  const payload = raw as {
    action?: unknown;
    name?: unknown;
    folderId?: unknown;
    subject?: unknown;
    grade?: unknown;
    year?: unknown;
    examType?: unknown;
    region?: unknown;
    textbook?: unknown;
    school?: unknown;
  };
  try {
    if (payload.action === "reconcile_roles") {
      return Response.json(await reconcileSetRoles(requestOwner(request), setId));
    }
    return Response.json(await updatePaperSet(requestOwner(request), setId, payload));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "无法更新试卷" }, { status: 400 });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ setId: string }> }) {
  const { setId } = await context.params;
  try {
    return Response.json(await deletePaperSet(requestOwner(request), setId));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "无法删除试卷" }, { status: 400 });
  }
}
