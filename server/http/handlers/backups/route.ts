import {
  createBackupSnapshot,
  deleteBackupSnapshot,
  getBackupOverview,
  type BackupLocation,
} from "../../../../lib/backup-manager";
import { readJsonPayload } from "../../../../lib/request-payload";

function localOnlyGuard() {
  if (process.env.JIANTI_DEPLOYMENT_MODE === "remote") {
    return Response.json({ error: "远端多租户模式下不支持本地磁盘备份操作" }, { status: 403 });
  }
  return null;
}

export async function GET() {
  const blocked = localOnlyGuard();
  if (blocked) return blocked;
  try {
    const overview = await getBackupOverview();
    return Response.json(overview, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "备份状态读取失败" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const blocked = localOnlyGuard();
  if (blocked) return blocked;
  const parsed = await readJsonPayload<{ target?: unknown; note?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const target: BackupLocation = parsed.value.target === "icloud" ? "icloud" : "local";
  const note = typeof parsed.value.note === "string" ? parsed.value.note : "";
  try {
    const snapshot = await createBackupSnapshot({ target, note });
    return Response.json({ snapshot }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "创建备份失败" },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const blocked = localOnlyGuard();
  if (blocked) return blocked;
  const parsed = await readJsonPayload<{ dirPath?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  if (typeof parsed.value.dirPath !== "string" || !parsed.value.dirPath.trim()) {
    return Response.json({ error: "缺少备份目录路径" }, { status: 400 });
  }
  try {
    const result = await deleteBackupSnapshot(parsed.value.dirPath);
    return Response.json(result);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "删除备份失败" },
      { status: 400 },
    );
  }
}
