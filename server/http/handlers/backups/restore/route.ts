import { restoreBackupSnapshot } from "../../../../../lib/backup-manager";
import { readJsonPayload } from "../../../../../lib/request-payload";

export async function POST(request: Request) {
  if (process.env.JIANTI_DEPLOYMENT_MODE === "remote") {
    return Response.json({ error: "远端模式下不支持此操作" }, { status: 403 });
  }
  const parsed = await readJsonPayload<{ dirPath?: unknown; confirm?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  if (typeof parsed.value.dirPath !== "string" || !parsed.value.dirPath.trim()) {
    return Response.json({ error: "缺少备份目录路径" }, { status: 400 });
  }
  if (parsed.value.confirm !== true) {
    return Response.json({ error: "还原数据必须明确确认（confirm: true）" }, { status: 400 });
  }
  try {
    const result = await restoreBackupSnapshot(parsed.value.dirPath);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "备份还原失败" },
      { status: 400 },
    );
  }
}
