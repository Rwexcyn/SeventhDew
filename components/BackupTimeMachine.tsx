"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  HardDrive,
  History,
  LoaderCircle,
  RefreshCcw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { BackupLocation, BackupOverview, BackupSnapshotSummary } from "../lib/backup-manager";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return "未知时间";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function BackupTimeMachine() {
  const router = useRouter();
  const [overview, setOverview] = useState<BackupOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<string>("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [verifiedMap, setVerifiedMap] = useState<Record<string, string>>({});
  const [restoreTarget, setRestoreTarget] = useState<BackupSnapshotSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/backups", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error || `读取备份信息失败（${res.status}）`);
      setOverview(data as BackupOverview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "备份状态读取失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!restoreTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyAction) setRestoreTarget(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [restoreTarget, busyAction]);

  const runBackup = async (target: BackupLocation) => {
    if (busyAction) return;
    setBusyAction(`create:${target}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/backups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target, note }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "备份创建失败");
      setNote("");
      setNotice(
        target === "icloud"
          ? "已创建 iCloud 云盘备份并通过 SHA-256 与 SQLite 完整性校验！"
          : "已创建本地备份快照并通过 SHA-256 与 SQLite 完整性校验！",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "备份失败");
    } finally {
      setBusyAction("");
    }
  };

  const verifySnapshot = async (snap: BackupSnapshotSummary) => {
    if (busyAction) return;
    setBusyAction(`verify:${snap.id}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/backups/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dirPath: snap.dirPath }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "校验未通过");
      setVerifiedMap((prev) => ({
        ...prev,
        [snap.id]: `已通过（${data.fileCount} 个文件 SHA-256 + SQLite 完好）`,
      }));
      setNotice(`快照「${snap.name}」完整性体检 100% 通过！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "校验失败");
    } finally {
      setBusyAction("");
    }
  };

  const confirmRestore = async () => {
    if (!restoreTarget || busyAction) return;
    setBusyAction(`restore:${restoreTarget.id}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/backups/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dirPath: restoreTarget.dirPath, confirm: true }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "还原失败");
      setRestoreTarget(null);
      setNotice("时光还原成功！还原前的当前数据已自动存入本地保护点，随时可撤回。");
      await load();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "还原失败");
    } finally {
      setBusyAction("");
    }
  };

  const deleteSnapshot = async (snap: BackupSnapshotSummary) => {
    if (busyAction) return;
    if (!window.confirm(`确定删除备份快照「${snap.name}」吗？删除后无法恢复该历史点。`)) return;
    setBusyAction(`delete:${snap.id}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/backups", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dirPath: snap.dirPath }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "删除失败");
      setNotice(`已清理备份快照 ${snap.name}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyAction("");
    }
  };

  return (
    <div className="boost-page backup-page">
      <header className="boost-header">
        <div className="boost-title-group">
          <div className="boost-kicker"><History size={13} /> 数据安全守护 · SHA-256 + SQLite 热快照</div>
          <h1>一键备份时光机</h1>
          <p>支持本地磁盘与 macOS iCloud 云盘双轨存档。每次还原前都会自动保留一份「还原前保护点」，放心大胆做题库整理。</p>
        </div>
        <button type="button" className="boost-icon-btn" onClick={() => void load()} disabled={loading} title="刷新备份列表">
          <RefreshCcw size={15} className={loading ? "spin" : ""} />
        </button>
      </header>

      {notice && <div className="boost-notice-banner" role="status"><CheckCircle2 size={16} /> {notice}</div>}
      {error && <div className="boost-error-banner" role="alert"><AlertTriangle size={16} /> {error}</div>}

      <section className="backup-health-grid">
        <div className="backup-stat-card">
          <div className="backup-stat-icon"><Database size={18} /></div>
          <div>
            <strong>{overview?.liveStats.questionCount ?? 0} 题 · {overview?.liveStats.paperCount ?? 0} 卷</strong>
            <span>当前实时题库规模（{overview?.liveStats.documentCount ?? 0} 份原卷）</span>
          </div>
        </div>
        <div className="backup-stat-card">
          <div className="backup-stat-icon"><HardDrive size={18} /></div>
          <div>
            <strong>{formatBytes(overview?.liveStats.totalBytes ?? 0)}</strong>
            <span>数据库 {formatBytes(overview?.liveStats.dbBytes ?? 0)} + 附件 {formatBytes(overview?.liveStats.filesBytes ?? 0)}</span>
          </div>
        </div>
        <div className={`backup-stat-card${overview?.icloudAvailable ? " ok" : " muted"}`}>
          <div className="backup-stat-icon">{overview?.icloudAvailable ? <Cloud size={18} /> : <CloudOff size={18} />}</div>
          <div>
            <strong>{overview?.icloudAvailable ? "iCloud 云盘已就绪" : "仅本地模式"}</strong>
            <span>{overview?.icloudReason || "检测中…"}</span>
          </div>
        </div>
        <div className={`backup-stat-card${overview && (overview.daysSinceLastBackup === null || overview.daysSinceLastBackup >= 7) ? " warn" : " ok"}`}>
          <div className="backup-stat-icon"><ShieldCheck size={18} /></div>
          <div>
            <strong>
              {overview?.lastBackupAt
                ? overview.daysSinceLastBackup === 0
                  ? "今日已备份"
                  : `${overview.daysSinceLastBackup} 天前备份`
                : "尚未备份"}
            </strong>
            <span>{overview?.lastBackupAt ? formatTime(overview.lastBackupAt) : "建议现在创建第一份快照"}</span>
          </div>
        </div>
      </section>

      <section className="backup-action-panel">
        <div className="backup-note-box">
          <label>
            <span>快照备注（可选，方便日后按节点回溯）</span>
            <input
              value={note}
              maxLength={120}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：高三一轮函数专题整理完成 / 期中考试组卷前存档"
            />
          </label>
        </div>
        <div className="backup-action-buttons">
          <button
            type="button"
            className="boost-btn primary"
            disabled={Boolean(busyAction)}
            onClick={() => void runBackup("local")}
          >
            {busyAction === "create:local" ? <LoaderCircle size={15} className="spin" /> : <HardDrive size={15} />}
            一键本地备份
          </button>
          <button
            type="button"
            className="boost-btn icloud"
            disabled={Boolean(busyAction) || !overview?.icloudAvailable}
            onClick={() => void runBackup("icloud")}
            title={overview?.icloudAvailable ? `备份至 ${overview.icloudRoot}` : overview?.icloudReason}
          >
            {busyAction === "create:icloud" ? <LoaderCircle size={15} className="spin" /> : <Cloud size={15} />}
            一键备份到 iCloud 云盘
          </button>
        </div>
        {overview && (
          <div className="backup-paths-footnote">
            <span>本地目录：<code>{overview.localRoot}</code></span>
            <span>iCloud 目录：<code>{overview.icloudRoot}</code></span>
          </div>
        )}
      </section>

      <section className="backup-timeline-panel">
        <div className="backup-timeline-head">
          <h2>时光轴快照（共 {overview?.snapshots.length ?? 0} 个存档点）</h2>
          <span>与命令行 <code>npm run backup</code> / <code>npm run restore</code> 100% 互通</span>
        </div>

        {loading && !overview ? (
          <div className="backup-empty"><LoaderCircle size={20} className="spin" /> 正在扫描本地与 iCloud 快照…</div>
        ) : !overview?.snapshots.length ? (
          <div className="backup-empty">
            <History size={28} />
            <p>还没有任何历史快照。点上方「一键本地备份」或「一键备份到 iCloud 云盘」，3 秒即可生成带 SHA-256 防篡改校验的完整快照。</p>
          </div>
        ) : (
          <div className="backup-timeline-list">
            {overview.snapshots.map((snap) => (
              <article key={snap.id} className={`backup-snap-card${snap.manifestValid ? "" : " broken"}`}>
                <div className="backup-snap-main">
                  <div className="backup-snap-badges">
                    <span className={`snap-loc-pill ${snap.location}`}>
                      {snap.location === "icloud" ? <Cloud size={12} /> : <HardDrive size={12} />}
                      {snap.location === "icloud" ? "iCloud 云盘" : "本地磁盘"}
                    </span>
                    {snap.name.startsWith("pre-restore-") && (
                      <span className="snap-auto-pill">还原前自动保护点</span>
                    )}
                    <time>{formatTime(snap.createdAt)}</time>
                  </div>
                  <h3>{snap.note || snap.name}</h3>
                  <div className="backup-snap-meta">
                    <span>目录：{snap.name}</span>
                    <span>文件数：{snap.fileCount}</span>
                    <span>总大小：{formatBytes(snap.totalBytes)}（数据库 {formatBytes(snap.dbBytes)}）</span>
                  </div>
                  {verifiedMap[snap.id] && (
                    <div className="backup-snap-verified"><CheckCircle2 size={13} /> {verifiedMap[snap.id]}</div>
                  )}
                  {snap.error && <div className="backup-snap-broken">清单异常：{snap.error}</div>}
                </div>
                <div className="backup-snap-actions">
                  <button
                    type="button"
                    className="boost-btn subtle small"
                    disabled={Boolean(busyAction)}
                    onClick={() => void verifySnapshot(snap)}
                  >
                    {busyAction === `verify:${snap.id}` ? <LoaderCircle size={13} className="spin" /> : <ShieldCheck size={13} />}
                    完整性体检
                  </button>
                  <button
                    type="button"
                    className="boost-btn warn small"
                    disabled={Boolean(busyAction) || !snap.manifestValid}
                    onClick={() => setRestoreTarget(snap)}
                  >
                    <RotateCcw size={13} /> 时光还原
                  </button>
                  <button
                    type="button"
                    className="boost-icon-btn danger"
                    disabled={Boolean(busyAction)}
                    onClick={() => void deleteSnapshot(snap)}
                    title="删除此快照"
                    aria-label="删除此快照"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {restoreTarget && (
        <div className="ml-modal-backdrop" onClick={() => !busyAction && setRestoreTarget(null)}>
          <div className="ml-modal" role="dialog" aria-modal="true" aria-label="确认时光还原" onClick={(e) => e.stopPropagation()}>
            <header className="ml-modal-head">
              <h3><RotateCcw size={16} /> 确认还原到此历史快照？</h3>
            </header>
            <div className="ml-modal-body">
              <p style={{ margin: 0, lineHeight: 1.65 }}>
                即将把题库、试卷、批注与图片附件恢复到 <strong>{formatTime(restoreTarget.createdAt)}</strong>（{restoreTarget.note || restoreTarget.name}）。
              </p>
              <div className="backup-restore-safety-box">
                <ShieldCheck size={16} />
                <span>安全兜底：还原执行前，系统会自动把您<strong>当前最新数据</strong>完整存为一份「还原前自动保护点」放在本地，若后悔随时可一键切回！</span>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
                <button type="button" className="boost-btn subtle" disabled={Boolean(busyAction)} onClick={() => setRestoreTarget(null)}>
                  取消
                </button>
                <button type="button" className="boost-btn warn" disabled={Boolean(busyAction)} onClick={() => void confirmRestore()}>
                  {busyAction.startsWith("restore:") ? <LoaderCircle size={14} className="spin" /> : <RotateCcw size={14} />}
                  确认并立即还原
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
