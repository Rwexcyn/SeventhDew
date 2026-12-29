"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Camera, Check, ChevronRight, Compass, Ellipsis, FilePlus2, FileStack, FileText, LoaderCircle, PenTool, RefreshCw, ScanText, Search, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { gradeMismatch } from "../lib/grade-from-filename";
import type { WorkbenchSetRecord } from "../lib/workbench-sets";
import { AutomaticAiReviewToggle } from "./AutomaticAiReviewToggle";
import { useUndoDelete } from "./UndoDelete";
import { UploadWorkbench } from "./UploadWorkbench";

const WORKBENCH_EXPANDED_KEY = "jianti-workbench-sets-expanded";

type Group = "all" | "preprocessing" | "pending_review" | "almost_done" | "reviewed";
type Sort = "updated" | "remaining" | "name";

const groups: Array<{ id: Group; title: string }> = [
  { id: "all", title: "全部" },
  { id: "preprocessing", title: "待处理" },
  { id: "pending_review", title: "待审核" },
  { id: "almost_done", title: "差≤3题收尾" },
  { id: "reviewed", title: "已入库" },
];

function isAlmostDone(set: WorkbenchSetRecord) {
  const remaining = Math.max(0, set.questionCount - set.approvedCount);
  return set.group === "pending_review" && set.questionCount > 0 && remaining > 0 && remaining <= 3;
}

const WORKBENCH_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function formatTime(value: string) {
  return WORKBENCH_TIME_FORMATTER.format(new Date(value));
}

function percent(value: number, total: number) {
  if (!total) return 0;
  return Math.min(100, Math.round(value / total * 100));
}

export function WorkbenchSets({ initialSets, importOpen = false }: { initialSets: WorkbenchSetRecord[]; importOpen?: boolean }) {
  const router = useRouter();
  const [sets, setSets] = useState(initialSets);
  const [previousSets, setPreviousSets] = useState(initialSets);
  if (previousSets !== initialSets) {
    setPreviousSets(initialSets);
    setSets(initialSets);
  }
  const [group, setGroup] = useState<Group>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [importDialogOpen, setImportDialogOpen] = useState(importOpen);
  const [refreshing, setRefreshing] = useState(false);

  // 恢复展开状态，避免 3 秒轮询或切页返回后展开项丢失
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(window.sessionStorage.getItem(WORKBENCH_EXPANDED_KEY) ?? "[]");
        if (Array.isArray(saved)) setExpanded(saved.filter((item): item is string => typeof item === "string"));
      } catch {}
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // 有套在识别时每 3 秒刷新一次；切后台自动暂停，切回立即刷新，识别完自动停。
  useEffect(() => {
    if (!sets.some((set) => set.group === "preprocessing")) return;
    const triggerRefresh = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      setRefreshing(true);
      router.refresh();
      window.setTimeout(() => setRefreshing(false), 1200);
    };
    const timer = window.setInterval(triggerRefresh, 3000);
    const onVisibilityChange = () => { if (!document.hidden) triggerRefresh(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [sets, router]);

  const counts = useMemo<Record<Group, number>>(() => ({
    all: sets.length,
    preprocessing: sets.filter((set) => set.group === "preprocessing").length,
    pending_review: sets.filter((set) => set.group === "pending_review").length,
    almost_done: sets.filter(isAlmostDone).length,
    reviewed: sets.filter((set) => set.group === "reviewed").length,
  }), [sets]);

  const visibleSets = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("zh-CN");
    return sets
      .filter((set) => group === "all" || (group === "almost_done" ? isAlmostDone(set) : set.group === group))
      .filter((set) => !query || `${set.name} ${set.subject} ${set.grade} ${set.files.map((file) => file.name).join(" ")}`.toLocaleLowerCase("zh-CN").includes(query))
      .toSorted((left, right) => {
        if (sort === "name") return left.name.localeCompare(right.name, "zh-CN");
        if (sort === "remaining") {
          const leftRem = left.questionCount > left.approvedCount ? left.questionCount - left.approvedCount : 9999;
          const rightRem = right.questionCount > right.approvedCount ? right.questionCount - right.approvedCount : 9999;
          return leftRem - rightRem || right.updatedAt.localeCompare(left.updatedAt);
        }
        return right.updatedAt.localeCompare(left.updatedAt);
      });
  }, [sets, group, search, sort]);

  const nextReview = sets.find((set) => set.group === "pending_review" && set.primaryDocumentId);
  const processingPages = sets
    .filter((set) => set.group === "preprocessing")
    .reduce((sum, set) => sum + Math.max(0, set.pageCount - set.completedPageCount), 0);

  function toggleExpanded(id: string) {
    setExpanded((items) => {
      const next = items.includes(id) ? items.filter((item) => item !== id) : [...items, id];
      try { window.sessionStorage.setItem(WORKBENCH_EXPANDED_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }

  function statusOf(set: WorkbenchSetRecord) {
    if (set.recognitionStatus === "failed") return { text: "识别异常", tone: "bad" as const };
    if (set.recognitionStatus === "processing") return { text: "识别中", tone: "info" as const };
    if (set.group === "reviewed") return { text: "已入库", tone: "good" as const };
    if (set.group === "pending_review") return { text: "待审核", tone: "warn" as const };
    return { text: "待处理", tone: "muted" as const };
  }

  return <div className="workbench workbench-sets">
    <header className="wb-header">
      <div className="wb-header-copy">
        <h1>工作台</h1>
        <p>按套识别：套内所有文档出题后，按内容一一对齐</p>
      </div>
      <div className="wb-header-actions">
        <div className="wb-header-toggle-slot">
          <AutomaticAiReviewToggle />
        </div>
        <div className="wb-header-cta-group">
          <Link className="wb-button wb-quiet" href="/bank"><FileStack size={15} />打开题库</Link>
          <Link className="wb-button" href="/papers/new?master=1"><Compass size={15} />整卷命题 (8+3+3+5)</Link>
          <Link className="wb-button" href="/papers/new"><FilePlus2 size={15} />出一份周测</Link>
          {nextReview?.primaryDocumentId && <Link className="wb-button" href={`/review/${nextReview.primaryDocumentId}`}><ScanText size={15} />继续审核</Link>}
          <UploadWorkbench open={importDialogOpen} onOpenChange={setImportDialogOpen} />
        </div>
      </div>
    </header>

    <section className="wb-overview" aria-label="按套工作概况">
      {([
        ["preprocessing", "处理中", counts.preprocessing, `${processingPages} 页待识别`],
        ["pending_review", "待审核", counts.pending_review, "按套进入审核"],
        ["reviewed", "已入库", counts.reviewed, "套内题目已全部入库"],
      ] as const).map(([id, label, value, hint]) => <button type="button" key={id} data-tone={id} data-zero={value === 0 ? "true" : undefined} data-active={group === id ? "true" : undefined} onClick={() => setGroup(id)} aria-label={`${label} ${value} 套，查看对应套`}>
        <span className="wb-metric-label">{label}{id === "preprocessing" ? <LoaderCircle size={16} /> : id === "pending_review" ? <ScanText size={16} /> : <Check size={16} />}</span>
        <span className="wb-metric-value">{value.toLocaleString("zh-CN")}<small>套试卷</small></span>
        <span className="wb-metric-speed">
          <span>{hint}</span>
          {id === "pending_review" && counts.almost_done > 0 && (
            <span
              className="wb-kpi-chip"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                setGroup("almost_done");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  setGroup("almost_done");
                }
              }}
            >
              含 {counts.almost_done} 套差≤3题可收尾
            </span>
          )}
        </span>
      </button>)}
    </section>

    <section className="wb-quick-dock" aria-label="高频教研直达">
      {([
        { href: "/question-studio", title: "AI 原创命题", desc: "蓝图原创 · 盲解校验", tone: "sky", Icon: PenTool },
        { href: "/handwriting-grade", title: "手写步骤批改", desc: "逐行给分 · 漏解揪错", tone: "indigo", Icon: Camera },
        { href: "/knowledge-map?view=mindmap", title: "40 节新课讲义", desc: "翻书目录 · 知识星图", tone: "emerald", Icon: Sparkles },
        { href: "/math-lab", title: "动态画板 2.0", desc: "几何轨迹 · 3D 截面", tone: "amber", Icon: Compass },
      ] as const).map(({ href, title, desc, tone, Icon }) => (
        <Link key={href} href={href} className={`wb-dock-card tone-${tone}`}>
          <span className="wb-dock-icon" aria-hidden="true"><Icon size={18} strokeWidth={2} /></span>
          <span className="wb-dock-copy">
            <strong>{title}</strong>
            <small>{desc}</small>
          </span>
          <ArrowUpRight size={15} className="wb-dock-arrow" aria-hidden="true" />
        </Link>
      ))}
    </section>

    <section className="wb-library" aria-labelledby="sets-heading">
      <div className="wb-library-heading"><h2 id="sets-heading">试卷管理 <span>{sets.length.toLocaleString("zh-CN")} 套</span></h2>{refreshing && <span className="wb-sync"><LoaderCircle size={13} className="spin" />同步中</span>}</div>
      <div className="wb-toolbar">
        <div className="wb-tabs" role="tablist" aria-label="按套处理状态">
          {groups.map((item) => <button type="button" role="tab" aria-selected={group === item.id} key={item.id} onClick={() => setGroup(item.id)}>{item.title}<b>{counts[item.id]}</b></button>)}
        </div>
        <div className="wb-tools">
          <label className="wb-search"><Search size={15} /><input type="search" aria-label="搜索套名或文件名" placeholder="搜索套名 / 文件名" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <select className="wb-sort" aria-label="按套排序" value={sort} onChange={(event) => setSort(event.target.value as Sort)}><option value="updated">最近更新</option><option value="remaining">待审最少优先</option><option value="name">按套名排序</option></select>
        </div>
      </div>

      <div className="wb-table-scroll" tabIndex={0} role="region" aria-label="按套试卷表格">
        <table className="wb-table wb-set-table">
          <caption className="wb-sr-only">按套识别进度</caption>
          <thead><tr><th scope="col">套名</th><th scope="col">学科 / 年级</th><th scope="col">识别进度</th><th scope="col">审核进度</th><th scope="col">状态</th><th scope="col">更新时间</th><th scope="col">操作</th></tr></thead>
          <tbody>{visibleSets.map((set) => {
            const status = statusOf(set);
            const isExpanded = expanded.includes(set.id);
            const pagePercent = percent(set.completedPageCount, set.pageCount);
            const reviewPercent = percent(set.approvedCount, set.questionCount);
            return <SetRow key={set.id} set={set} status={status} expanded={isExpanded} pagePercent={pagePercent} reviewPercent={reviewPercent} onToggle={() => toggleExpanded(set.id)} />;
          })}</tbody>
        </table>
      </div>
      {!visibleSets.length && <div className="paper-library-empty"><FileText size={28} /><h2>{search.trim() ? "没有匹配的试卷套" : group === "preprocessing" ? "没有待处理的套" : group === "pending_review" ? "没有待审核的套" : group === "reviewed" ? "还没有已入库的套" : "还没有试卷套"}</h2><p>{search.trim() ? "试试其他套名或文件名。" : "导入文件夹或手动组队后，这里按套显示识别进度。"}</p>{search.trim() ? <button className="btn" onClick={() => setSearch("")}>清空搜索</button> : <button className="btn btn-primary" onClick={() => setImportDialogOpen(true)}>导入试卷</button>}</div>}
    </section>
  </div>;
}

function SetRow({ set, status, expanded, pagePercent, reviewPercent, onToggle }: {
  set: WorkbenchSetRecord;
  status: { text: string; tone: "good" | "warn" | "info" | "muted" | "bad" };
  expanded: boolean;
  pagePercent: number;
  reviewPercent: number;
  onToggle: () => void;
}) {
  const router = useRouter();
  const requestDelete = useUndoDelete();
  const [rowBusy, setRowBusy] = useState<"" | "retry" | "delete" | "recognize">("");
  const [rowError, setRowError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const reviewUrl = set.primaryDocumentId ? `/review/${set.primaryDocumentId}` : null;
  const previewUrl = set.primaryDocumentId ? `/papers/uploaded/${set.primaryDocumentId}` : null;
  const mismatch = gradeMismatch(set.name, set.grade);
  const remainingCount = Math.max(0, set.questionCount - set.approvedCount);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  async function recognizeSet() {
    if (rowBusy || !set.setId) return;
    setMenuOpen(false);
    setRowBusy("recognize");
    setRowError("");
    try {
      const response = await fetch(`/api/paper-sets/${set.setId}/recognize`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "按套识别失败");
      router.refresh();
    } catch (caught) {
      setRowError(caught instanceof Error ? caught.message : "按套识别失败");
    } finally {
      setRowBusy("");
    }
  }

  async function retryFailed() {
    if (rowBusy) return;
    const targets = set.files.filter((file) => file.status === "failed" || file.status === "awaiting_model");
    const docsToRetry = targets.length ? targets : set.files;
    if (!docsToRetry.length) return;
    setRowBusy("retry");
    setRowError("");
    try {
      for (const file of docsToRetry) {
        const response = await fetch(`/api/documents/${file.id}/queue`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ retry: true }),
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(payload.error ?? "重试失败");
        }
      }
      router.refresh();
    } catch (caught) {
      setRowError(caught instanceof Error ? caught.message : "重试失败");
    } finally {
      setRowBusy("");
    }
  }

  async function removeSet() {
    if (rowBusy) return;
    const targetUrl = set.setId ? `/api/paper-sets/${set.setId}` : set.primaryDocumentId ? `/api/documents/${set.primaryDocumentId}` : "";
    if (!targetUrl) return;
    if (!await requestDelete(`“${set.name}”的原卷文件（含解析，保留已入库题目）`)) return;
    setRowBusy("delete");
    setRowError("");
    try {
      const response = await fetch(targetUrl, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "source_only" }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "删除失败");
      router.refresh();
    } catch (caught) {
      setRowError(caught instanceof Error ? caught.message : "删除失败");
    } finally {
      setRowBusy("");
    }
  }

  return <>
    <tr className={expanded ? "set-row expanded" : "set-row"}>
      <td>
        <div className="wb-set-name">
          <button type="button" className="wb-set-toggle" aria-expanded={expanded} aria-label={`${expanded ? "收起" : "展开"} ${set.name} 的文件`} onClick={onToggle}><ChevronRight size={14} /></button>
          <div><strong title={set.name}>{set.name}</strong><small>{set.fileCount} 份文件{set.answerFileCount ? ` · ${set.answerFileCount} 份解析` : " · 无解析"}</small></div>
        </div>
      </td>
      <td>
        <span className="wb-cell-primary wb-scope-line">{set.grade || "未设置年级"} · {set.subject || "未设置学科"}</span>
        {mismatch && <Link className="wb-grade-warn" href="/papers" title={`套名含「${mismatch.expected}」，当前标为「${mismatch.actual}」，前往试卷库一键改正`}><TriangleAlert size={11} /> 应为{mismatch.expected}</Link>}
      </td>
      <td>
        <div className={`wb-set-progress${pagePercent >= 100 ? " done" : ""}`} title={`已完成 ${set.completedPageCount}/${set.pageCount} 页${set.failedPageCount ? `，${set.failedPageCount} 页失败` : ""}`}>
          <span>{set.pageCount ? `${set.completedPageCount}/${set.pageCount} 页` : "—"}</span>
          <div role="progressbar" aria-label={`${set.name} 识别进度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pagePercent}><i style={{ width: `${pagePercent}%` }} /></div>
        </div>
      </td>
      <td>
        <div className={`wb-set-progress${reviewPercent >= 100 ? " done" : ""}`} title={set.questionCount ? `已入库 ${set.approvedCount}/${set.questionCount} 题` : "暂无题目"}>
          <span>{set.questionCount ? `${set.approvedCount}/${set.questionCount} 题` : "—"}</span>
          <div role="progressbar" aria-label={`${set.name} 审核进度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={reviewPercent}><i style={{ width: `${reviewPercent}%` }} /></div>
        </div>
      </td>
      <td><span className={`wb-set-status wb-status-pill ${status.tone}`}><i aria-hidden="true" />{status.text}</span></td>
      <td><time dateTime={set.updatedAt}>{formatTime(set.updatedAt)}</time></td>
      <td><div className="wb-row-actions wb-row-actions-clean">
        {reviewUrl && (
          <Link className={`wb-row-primary ${remainingCount > 0 ? "is-review" : "is-view"}`} href={reviewUrl}>
            {remainingCount > 0 ? `审核 (${remainingCount})` : "查看"}
          </Link>
        )}
        <div ref={menuRef} className={`wb-more-wrap${menuOpen ? " open" : ""}`}>
          <button type="button" className="wb-more-trigger" aria-label={`更多操作 · ${set.name}`} aria-expanded={menuOpen} aria-haspopup="menu" disabled={Boolean(rowBusy)} onClick={() => setMenuOpen((value) => !value)}>
            {rowBusy ? <LoaderCircle size={14} className="spin" /> : <Ellipsis size={15} />}
          </button>
          {menuOpen && (
            <div className="wb-more-menu" role="menu">
              {previewUrl && <Link role="menuitem" href={previewUrl} onClick={() => setMenuOpen(false)}><FileText size={13} /> 重建原卷</Link>}
              {set.setId && set.fileCount > 1 && <button type="button" role="menuitem" onClick={() => void recognizeSet()}><ScanText size={13} /> 按套重新识别</button>}
              {set.recognitionStatus === "failed" && <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); void retryFailed(); }}><RefreshCw size={13} /> 重试失败</button>}
              {(set.setId || set.primaryDocumentId) && <button type="button" role="menuitem" className="danger" onClick={() => { setMenuOpen(false); void removeSet(); }}><Trash2 size={13} /> 删除原文件（保留题目）</button>}
            </div>
          )}
        </div>
        {rowError && <small role="alert" title={rowError}>{rowError.slice(0, 18)}</small>}
      </div></td>
    </tr>
    {expanded && <tr className="wb-set-files-row"><td colSpan={7}>
      <ul className="wb-set-files">
        {set.files.map((file) => <li key={file.id}>
          <span className={`wb-file-role ${file.role}`}>{file.role === "answer" ? "解析" : "原卷"}</span>
          <Link href={`/review/${file.id}`}>{file.name}</Link>
          <span className="wb-file-meta">{file.pageCount} 页{file.role === "paper" ? ` · ${file.questionCount} 题` : ""}</span>
        </li>)}
      </ul>
    </td></tr>}
  </>;
}
