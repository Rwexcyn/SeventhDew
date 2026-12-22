/**
 * 一键备份时光机（Local + iCloud Drive）核心引擎。
 *
 * 与 scripts/backup.mjs / scripts/backup-utils.mjs / scripts/restore.mjs 保持 100% 清单兼容：
 * - format: "teacher-question-bank-backup", version: 1
 * - 使用 better-sqlite3 在线热备份 (database.backup)，应用运行期间无锁损坏风险
 * - 完整 SHA-256 校验 + SQLite quick_check + foreign_key_check
 * - 还原前自动在本地生成一份「还原前安全保护点」，还原失败自动回滚，绝不丢数据
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, cp, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { dataDirectory, getSqlite, resetSqliteConnection } from "../db";
import { ensureDatabase, resetDatabaseBootstrap } from "../db/bootstrap";

export type BackupLocation = "local" | "icloud";

export type BackupManifestFile = {
  path: string;
  size: number;
  sha256: string;
};

export type BackupManifest = {
  format: "teacher-question-bank-backup";
  version: 1;
  createdAt: string;
  sourceDataRoot: string;
  note?: string;
  location?: BackupLocation;
  files: BackupManifestFile[];
};

export type BackupSnapshotSummary = {
  id: string;
  name: string;
  location: BackupLocation;
  dirPath: string;
  createdAt: string;
  note: string;
  fileCount: number;
  totalBytes: number;
  dbBytes: number;
  manifestValid: boolean;
  error?: string;
};

export type BackupOverview = {
  dataDir: string;
  localRoot: string;
  icloudRoot: string;
  icloudAvailable: boolean;
  icloudReason: string;
  liveStats: {
    questionCount: number;
    documentCount: number;
    paperCount: number;
    dbBytes: number;
    filesBytes: number;
    totalBytes: number;
  };
  lastBackupAt: string | null;
  daysSinceLastBackup: number | null;
  snapshots: BackupSnapshotSummary[];
};

export function localBackupRoot(): string {
  const configured = process.env.JIANTI_BACKUP_DIR?.trim();
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), "backups");
}

export function icloudCloudDocsBase(): string {
  return path.join(os.homedir(), "Library", "Mobile Documents", "com~apple~CloudDocs");
}

export function icloudBackupRoot(): string {
  const configured = process.env.JIANTI_ICLOUD_BACKUP_DIR?.trim();
  if (configured) return path.resolve(configured);
  return path.join(icloudCloudDocsBase(), "JiantiBackups");
}

export async function detectICloudAvailability(): Promise<{ available: boolean; root: string; reason: string }> {
  const root = icloudBackupRoot();
  if (process.env.JIANTI_ICLOUD_BACKUP_DIR?.trim()) {
    return { available: true, root, reason: "已配置自定义云同步目录" };
  }
  if (process.platform !== "darwin") {
    return { available: false, root, reason: "iCloud 云盘仅在 macOS 上自动可用" };
  }
  try {
    const base = icloudCloudDocsBase();
    const info = await stat(base);
    if (info.isDirectory()) {
      return { available: true, root, reason: "macOS iCloud 云盘已就绪，备份将自动同步至多设备" };
    }
    return { available: false, root, reason: "未检测到 iCloud 云盘目录" };
  } catch {
    return { available: false, root, reason: "未登录 iCloud 或未开启 iCloud 云盘同步" };
  }
}

async function sha256File(filename: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filename);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

async function listRegularFiles(root: string, current = root): Promise<string[]> {
  const directory = await lstat(current);
  if (!directory.isDirectory() || directory.isSymbolicLink()) {
    throw new Error(`备份目录不能是符号链接: ${current}`);
  }
  const entries = await readdir(current, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === ".DS_Store") continue;
    const target = path.join(current, entry.name);
    if (entry.isDirectory()) files.push(...await listRegularFiles(root, target));
    else if (entry.isFile()) files.push(target);
    else throw new Error(`备份包含不支持的文件类型或链接: ${target}`);
  }
  return files.sort();
}

async function buildFileManifest(root: string): Promise<BackupManifestFile[]> {
  const files = await listRegularFiles(root);
  return Promise.all(files.map(async (filename) => {
    const metadata = await stat(filename);
    return {
      path: path.relative(root, filename).split(path.sep).join("/"),
      size: metadata.size,
      sha256: await sha256File(filename),
    };
  }));
}

async function directorySizeBytes(dir: string): Promise<number> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) total += await directorySizeBytes(target);
      else if (entry.isFile()) {
        try {
          total += (await stat(target)).size;
        } catch {}
      }
    }
    return total;
  } catch {
    return 0;
  }
}

function isPathInside(candidate: string, parentDir: string): boolean {
  const resolved = path.resolve(candidate);
  const resolvedParent = path.resolve(parentDir);
  return resolved !== resolvedParent && resolved.startsWith(resolvedParent + path.sep);
}

/** 严格限制任意操作只能访问 localBackupRoot 或 icloudBackupRoot 下的一级快照目录 */
export function resolveAllowedSnapshotPath(targetPath: string): { resolved: string; location: BackupLocation } {
  const resolved = path.resolve(targetPath);
  const localRoot = localBackupRoot();
  const icloudRoot = icloudBackupRoot();
  if (isPathInside(resolved, localRoot) && path.dirname(resolved) === localRoot) {
    return { resolved, location: "local" };
  }
  if (isPathInside(resolved, icloudRoot) && path.dirname(resolved) === icloudRoot) {
    return { resolved, location: "icloud" };
  }
  throw new Error("备份路径超出允许的本地或 iCloud 备份目录范围");
}

export async function verifyBackupSnapshot(backupRoot: string): Promise<{
  ok: true;
  manifest: BackupManifest;
  fileCount: number;
  totalBytes: number;
}> {
  const resolvedRoot = path.resolve(backupRoot);
  const manifestPath = path.join(resolvedRoot, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as BackupManifest;
  if (manifest.format !== "teacher-question-bank-backup" || manifest.version !== 1 || !Array.isArray(manifest.files)) {
    throw new Error("备份清单格式无效");
  }
  const backupDataRoot = path.resolve(resolvedRoot, "data");
  const actualPaths = (await listRegularFiles(backupDataRoot))
    .map((filename) => path.relative(backupDataRoot, filename).split(path.sep).join("/"));
  const declaredPaths = new Set<string>();
  let totalBytes = 0;

  for (const file of manifest.files) {
    if (!file || typeof file.path !== "string" || !file.path.length) throw new Error("备份文件路径无效");
    if (/[\\:\u0000]/.test(file.path) || !file.path.split("/").every((part) => part && part !== "." && part !== "..")) {
      throw new Error(`备份路径不规范: ${file.path}`);
    }
    if (declaredPaths.has(file.path)) throw new Error(`备份清单包含重复文件: ${file.path}`);
    if (!Number.isSafeInteger(file.size) || file.size < 0) throw new Error(`备份文件大小无效: ${file.path}`);
    if (typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error(`备份文件校验和无效: ${file.path}`);
    declaredPaths.add(file.path);
    totalBytes += file.size;
  }

  if (!declaredPaths.has("teacher-question-bank.sqlite3")) throw new Error("备份清单缺少主数据库文件");
  const sortedDeclared = [...declaredPaths].sort();
  const sortedActual = [...actualPaths].sort();
  if (sortedDeclared.length !== sortedActual.length || sortedDeclared.some((p, i) => p !== sortedActual[i])) {
    throw new Error("备份清单与实际文件不一致");
  }

  for (const file of manifest.files) {
    const filename = path.resolve(backupDataRoot, file.path);
    if (!filename.startsWith(backupDataRoot + path.sep)) throw new Error(`备份路径越界: ${file.path}`);
    const metadata = await stat(filename);
    if (metadata.size !== file.size) throw new Error(`文件大小不匹配: ${file.path}`);
    if ((await sha256File(filename)) !== file.sha256) throw new Error(`文件 SHA-256 校验失败: ${file.path}`);
  }

  // Validate SQLite integrity on a temporary copy so the backup stays untouched
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "jianti-backup-check-"));
  try {
    const dbName = "teacher-question-bank.sqlite3";
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      const name = dbName + suffix;
      if (declaredPaths.has(name)) {
        await copyFile(path.join(backupDataRoot, name), path.join(temporaryRoot, name));
      }
    }
    const db = new Database(path.join(temporaryRoot, dbName), { readonly: true, fileMustExist: true });
    try {
      const quickCheck = db.pragma("quick_check", { simple: true });
      if (quickCheck !== "ok") throw new Error(`SQLite quick_check 失败: ${String(quickCheck)}`);
      const fkErrors = db.pragma("foreign_key_check") as unknown[];
      if (fkErrors.length > 0) throw new Error(`SQLite 外键检查发现 ${fkErrors.length} 处异常`);
    } finally {
      db.close();
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }

  return { ok: true, manifest, fileCount: manifest.files.length, totalBytes };
}

async function scanBackupDir(root: string, location: BackupLocation): Promise<BackupSnapshotSummary[]> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const results: BackupSnapshotSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const dirPath = path.join(root, entry.name);
    const manifestPath = path.join(dirPath, "manifest.json");
    try {
      const raw = await readFile(manifestPath, "utf8");
      const manifest = JSON.parse(raw) as BackupManifest;
      if (manifest.format !== "teacher-question-bank-backup" || !Array.isArray(manifest.files)) continue;
      const totalBytes = manifest.files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
      const dbFile = manifest.files.find((f) => f.path === "teacher-question-bank.sqlite3");
      results.push({
        id: `${location}:${entry.name}`,
        name: entry.name,
        location,
        dirPath,
        createdAt: manifest.createdAt || new Date(0).toISOString(),
        note: typeof manifest.note === "string" ? manifest.note : "",
        fileCount: manifest.files.length,
        totalBytes,
        dbBytes: dbFile?.size ?? 0,
        manifestValid: Boolean(dbFile),
      });
    } catch (err) {
      // Only include folders that look like backup folders
      if (/^(backup-|pre-restore-)/.test(entry.name)) {
        results.push({
          id: `${location}:${entry.name}`,
          name: entry.name,
          location,
          dirPath,
          createdAt: new Date(0).toISOString(),
          note: "",
          fileCount: 0,
          totalBytes: 0,
          dbBytes: 0,
          manifestValid: false,
          error: err instanceof Error ? err.message : "清单损坏",
        });
      }
    }
  }
  return results;
}

export async function getBackupOverview(): Promise<BackupOverview> {
  await ensureDatabase();
  const dataRoot = path.resolve(dataDirectory());
  const localRoot = localBackupRoot();
  const icloud = await detectICloudAvailability();

  const sqlite = getSqlite();
  const questionCount = (sqlite.prepare("SELECT COUNT(*) AS c FROM questions WHERE status = 'approved'").get() as { c: number }).c;
  const documentCount = (sqlite.prepare("SELECT COUNT(*) AS c FROM documents").get() as { c: number }).c;
  const paperCount = (sqlite.prepare("SELECT COUNT(*) AS c FROM papers").get() as { c: number }).c;

  const dbPath = path.join(dataRoot, "teacher-question-bank.sqlite3");
  let dbBytes = 0;
  try { dbBytes = (await stat(dbPath)).size; } catch {}
  const filesBytes = await directorySizeBytes(path.join(dataRoot, "files"));

  const [localSnapshots, icloudSnapshots] = await Promise.all([
    scanBackupDir(localRoot, "local"),
    icloud.available ? scanBackupDir(icloud.root, "icloud") : Promise.resolve([]),
  ]);
  const snapshots = [...localSnapshots, ...icloudSnapshots]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const latestValid = snapshots.find((s) => s.manifestValid);
  const lastBackupAt = latestValid?.createdAt ?? null;
  const daysSinceLastBackup = lastBackupAt
    ? Math.max(0, Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / 86400_000))
    : null;

  return {
    dataDir: dataRoot,
    localRoot,
    icloudRoot: icloud.root,
    icloudAvailable: icloud.available,
    icloudReason: icloud.reason,
    liveStats: {
      questionCount,
      documentCount,
      paperCount,
      dbBytes,
      filesBytes,
      totalBytes: dbBytes + filesBytes,
    },
    lastBackupAt,
    daysSinceLastBackup,
    snapshots,
  };
}

export async function createBackupSnapshot(options: {
  target: BackupLocation;
  note?: string;
  prefix?: string;
}): Promise<BackupSnapshotSummary> {
  await ensureDatabase();
  const dataRoot = path.resolve(dataDirectory());
  const icloud = await detectICloudAvailability();
  if (options.target === "icloud" && !icloud.available) {
    throw new Error(`无法备份到 iCloud：${icloud.reason}`);
  }
  const baseRoot = options.target === "icloud" ? icloud.root : localBackupRoot();
  if (baseRoot === dataRoot || baseRoot.startsWith(dataRoot + path.sep)) {
    throw new Error("备份目录不能位于数据目录内部");
  }

  await mkdir(baseRoot, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const prefix = options.prefix || "backup";
  const folderName = `${prefix}-${timestamp}-${randomBytes(2).toString("hex")}`;
  const destination = path.join(baseRoot, folderName);
  const backupDataRoot = path.join(destination, "data");
  // Non-recursive mkdir guarantees we never collide with or delete a pre-existing snapshot
  await mkdir(destination);
  await mkdir(backupDataRoot);

  try {
    const sourceDb = path.join(dataRoot, "teacher-question-bank.sqlite3");
    await stat(sourceDb);
    await getSqlite().backup(path.join(backupDataRoot, "teacher-question-bank.sqlite3"));

    for (const relative of ["files", "model-traces", ".model-key-secret"]) {
      const src = path.join(dataRoot, relative);
      try {
        await cp(src, path.join(backupDataRoot, relative), { recursive: true, errorOnExist: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
      }
    }

    const files = await buildFileManifest(backupDataRoot);
    const note = (options.note ?? "").trim().slice(0, 120);
    const manifest: BackupManifest = {
      format: "teacher-question-bank-backup",
      version: 1,
      createdAt: new Date().toISOString(),
      sourceDataRoot: dataRoot,
      ...(note ? { note } : {}),
      location: options.target,
      files,
    };
    await writeFile(path.join(destination, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

    const verified = await verifyBackupSnapshot(destination);
    const dbFile = verified.manifest.files.find((f) => f.path === "teacher-question-bank.sqlite3");
    return {
      id: `${options.target}:${folderName}`,
      name: folderName,
      location: options.target,
      dirPath: destination,
      createdAt: verified.manifest.createdAt,
      note,
      fileCount: verified.fileCount,
      totalBytes: verified.totalBytes,
      dbBytes: dbFile?.size ?? 0,
      manifestValid: true,
    };
  } catch (err) {
    // Clean up partial failed backup folder
    try { await rm(destination, { recursive: true, force: true }); } catch {}
    throw err;
  }
}

let restoreInFlight = false;

export async function restoreBackupSnapshot(backupPath: string): Promise<{
  restoredFrom: string;
  safetySnapshot: BackupSnapshotSummary;
}> {
  if (restoreInFlight) {
    throw new Error("当前已有还原任务正在执行，请等待完成后再试");
  }
  restoreInFlight = true;
  try {
    const { resolved } = resolveAllowedSnapshotPath(backupPath);
    await verifyBackupSnapshot(resolved);

    const sourceData = path.join(resolved, "data");
    const targetData = path.resolve(dataDirectory());
    if (sourceData === targetData || sourceData.startsWith(targetData + path.sep)) {
      throw new Error("不能从当前数据目录内部恢复");
    }

    // 1) Create an automatic pre-restore safety snapshot BEFORE touching live data
    const safetySnapshot = await createBackupSnapshot({
      target: "local",
      prefix: "pre-restore",
      note: `还原前自动保护点（还原源：${path.basename(resolved)}）`,
    });

    // 2) Close cached SQLite handle cleanly so WAL/SHM files can be moved safely
    resetSqliteConnection();
    resetDatabaseBootstrap();

    const tempSwap = `${targetData}.swap-${Date.now()}`;
    const stageDir = `${targetData}.restoring-${Date.now()}`;
    let movedOld = false;
    try {
      await cp(sourceData, stageDir, { recursive: true, errorOnExist: true });
      await rename(targetData, tempSwap);
      movedOld = true;
      await rename(stageDir, targetData);
      // Re-open and verify database bootstrap immediately
      await ensureDatabase();
      // Clean up old swap copy now that safetySnapshot already preserves full prior state
      await rm(tempSwap, { recursive: true, force: true }).catch(() => {});
      return { restoredFrom: resolved, safetySnapshot };
    } catch (err) {
      await rm(stageDir, { recursive: true, force: true }).catch(() => {});
      if (movedOld) {
        await rm(targetData, { recursive: true, force: true }).catch(() => {});
        await rename(tempSwap, targetData).catch(() => {});
      }
      resetSqliteConnection();
      resetDatabaseBootstrap();
      await ensureDatabase().catch(() => {});
      throw err;
    }
  } finally {
    restoreInFlight = false;
  }
}

async function isRecognizedBackupDir(resolved: string): Promise<boolean> {
  if (/^(backup-|pre-restore-)/.test(path.basename(resolved))) return true;
  try {
    const raw = await readFile(path.join(resolved, "manifest.json"), "utf8");
    const manifest = JSON.parse(raw) as Partial<BackupManifest>;
    return manifest.format === "teacher-question-bank-backup" && Array.isArray(manifest.files);
  } catch {
    return false;
  }
}

export async function deleteBackupSnapshot(backupPath: string): Promise<{ deleted: string }> {
  const { resolved } = resolveAllowedSnapshotPath(backupPath);
  const info = await lstat(resolved);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error("只能删除真实的备份快照目录，不允许删除符号链接或非目录路径");
  }
  if (!(await isRecognizedBackupDir(resolved))) {
    throw new Error("该目录不是有效的备份快照（缺少有效清单或备份命名规范），已拒绝删除");
  }
  await rm(resolved, { recursive: true, force: true });
  return { deleted: resolved };
}
