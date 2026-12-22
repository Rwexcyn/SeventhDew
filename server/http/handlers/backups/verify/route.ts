import { resolveAllowedSnapshotPath, verifyBackupSnapshot } from "../../../../../lib/backup-manager";
import { readJsonPayload } from "../../../../../lib/request-payload";

export async function POST(request: Request) {
  if (process.env.JIANTI_DEPLOYMENT_MODE === "remote") {
    return Response.json({ error: "远端模式下不支持此操作" }, { status: 403 });
  }
  const parsed = await readJsonPayload<{ dirPath?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  if (typeof parsed.value.dirPath !== "string" || !parsed.value.dirPath.trim()) {
    return Response.json({ error: "缺少备份目录路径" }, { status: 400 });
  }
  try {
    const { resolved } = resolveAllowedSnapshotPath(parsed.value.dirPath);
    const result = await verifyBackupSnapshot(resolved);
    return Response.json({
      ok: true,
      fileCount: result.fileCount,
      totalBytes: result.totalBytes,
      createdAt: result.manifest.createdAt,
    });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "备份校验失败" },
      { status: 422 },
    );
  }
}
