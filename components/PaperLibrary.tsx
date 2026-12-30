"use client";
import { useUndoDelete } from "./UndoDelete";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { CalendarPlus, ChevronRight, ClipboardList, FilePlus2, FileText, Files, Folder, FolderPlus, Inbox, MoreHorizontal, Pencil, Plus, Search, Sparkles, Tag, Trash2, TriangleAlert } from "lucide-react";
import { isEducationStage, stageLabel } from "../lib/education-taxonomy";
import { gradeMismatch } from "../lib/grade-from-filename";
import { paperDisplayFileName, paperDisplaySubtitle, paperDisplayTitle, paperSearchText } from "../lib/paper-display";
import type { PaperFolderRecord, PaperLibraryFile, PaperLibraryRecord } from "../lib/paper-library";
import { SelectionCheckbox } from "./SelectionCheckbox";
import { useTeacherMode } from "./AppShell";
import { GenerateAnalysisButton, RecognizeSetButton } from "./paper-library/SetAiActions";

const PostExamReviewDialog = dynamic(
  () => import("./PostExamReviewDialog").then((m) => m.PostExamReviewDialog),
  { ssr: false },
);

type RenameTarget = { kind: "folder" | "paper" | "uploaded"; id: string; name: string } | null;
type SortMode = "updated" | "name" | "questions";

const statusLabels: Record<string, string> = {
  uploading: "上传中", awaiting_model: "待识别", extracting: "识别中", reviewing: "待审核",
  failed: "识别失败", complete: "已入库", saved: "已保存", unrecognized: "未识别", source_removed: "原文件已删除",
};

const PAPER_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function formatTime(value: string) {
  return PAPER_TIME_FORMATTER.format(new Date(value));
}

/** 套内单份文件的状态：解析文件「完成」的标志是答案已对齐，不是有没有题。 */
function fileState(file: PaperLibraryFile) {
  if (file.removed) return { text: "已删除", tone: "muted" as const };
  if (file.status === "failed") return { text: "识别失败", tone: "bad" as const };
  if (file.role === "answer") {
    return file.status === "extracting"
      ? { text: "对齐中", tone: "muted" as const }
      : { text: "已对齐", tone: "good" as const };
  }
  if (!file.questionCount) return { text: file.status === "extracting" ? "识别中" : "未识别", tone: "muted" as const };
  if (file.approvedCount >= file.questionCount) return { text: "已审完", tone: "good" as const };
  return { text: `待审核 ${file.approvedCount}/${file.questionCount}`, tone: "muted" as const };
}

export function PaperLibrary({ initialFolders, initialPapers, requestedFolderId }: { initialFolders: PaperFolderRecord[]; initialPapers: PaperLibraryRecord[]; requestedFolderId: string | null }) {
  const router = useRouter();
  const requestDelete = useUndoDelete();
  const { mode } = useTeacherMode();
  const [folders, setFolders] = useState(initialFolders);
  const [papers, setPapers] = useState(initialPapers);
  const [previousPapers, setPreviousPapers] = useState(initialPapers);
  if (previousPapers !== initialPapers) {
    setPreviousPapers(initialPapers);
    setPapers(initialPapers);
    setFolders(initialFolders);
  }
  const [search, setSearch] = useState("");
  const [createParentId, setCreateParentId] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<RenameTarget>(null);
  const [renameValue, setRenameValue] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  const [kind, setKind] = useState<"all" | "uploaded" | "assembled">("all");
  // 年级/科目筛选：空串 = 不限
  const [gradeFilter, setGradeFilter] = useState("");
  // 正在编辑详情的试卷（null = 弹窗关闭）
  const [detailTarget, setDetailTarget] = useState<PaperLibraryRecord | null>(null);
  // 批量修改：null = 弹窗关闭；对象里的空串表示「这一项不改」
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [batchDraft, setBatchDraft] = useState({
    subject: "", grade: "", sourceYear: "", sourceExamType: "", sourceRegion: "",
  });
  const [detailDraft, setDetailDraft] = useState<{
    title: string; subject: string; grade: string;
    sourceYear: string; sourceExamType: string; sourceRegion: string;
    sourceTextbook: string; sourceSchool: string;
  } | null>(null);
  const [subjectFilter, setSubjectFilter] = useState("");
  const [yearFilter, setYearFilter] = useState("");
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewPaperTarget, setReviewPaperTarget] = useState<{ sourceId: string; sourceKind: "assembled" | "uploaded"; title: string } | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  // 展开显示套内「原卷 / 解析」文件；refresh 或切页返回后仍按 id 保持展开
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(window.sessionStorage.getItem("jianti-paper-library-expanded") ?? "[]");
        if (Array.isArray(saved)) setExpandedKeys(saved.filter((item): item is string => typeof item === "string"));
      } catch {}
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const selectionScope = JSON.stringify([requestedFolderId, search, kind, sortMode, gradeFilter, subjectFilter, yearFilter]);
  const [previousScope, setPreviousScope] = useState(selectionScope);
  if (previousScope !== selectionScope) {
    setPreviousScope(selectionScope);
    setSelectedKeys([]);
    setNotice("");
  }
  const requestedFolder = requestedFolderId && requestedFolderId !== "root" ? folders.find((folder) => folder.id === requestedFolderId) : undefined;
  const allPapersView = !requestedFolderId || (!!requestedFolderId && requestedFolderId !== "root" && !requestedFolder);
  const rootView = requestedFolderId === "root";
  const currentFolderId = requestedFolder?.id ?? null;
  const currentFolder = requestedFolder;
  const createParent = createParentId ? folders.find((folder) => folder.id === createParentId) : undefined;

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setCreateParentId(undefined);
      setRenameTarget(null);
      setOpenMenu(null);
      setError("");
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const closeOutsideMenu = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".asset-menu")) close();
    };
    window.addEventListener("resize", close);
    document.addEventListener("scroll", closeOutsideMenu, true);
    document.addEventListener("pointerdown", closeOutsideMenu);
    return () => {
      window.removeEventListener("resize", close);
      document.removeEventListener("scroll", closeOutsideMenu, true);
      document.removeEventListener("pointerdown", closeOutsideMenu);
    };
  }, [openMenu]);

  const folderById = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders]);

  const breadcrumbs = useMemo(() => {
    const path: PaperFolderRecord[] = [];
    let cursor = currentFolder;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      path.unshift(cursor);
      cursor = cursor.parentId ? folderById.get(cursor.parentId) : undefined;
    }
    return path;
  }, [currentFolder, folderById]);

  const folderPathMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const folder of folders) {
      const names = [folder.name];
      let parent = folder.parentId ? folderById.get(folder.parentId) : undefined;
      const visited = new Set([folder.id]);
      while (parent && !visited.has(parent.id)) {
        visited.add(parent.id);
        names.unshift(parent.name);
        parent = parent.parentId ? folderById.get(parent.parentId) : undefined;
      }
      map.set(folder.id, names.join(" / "));
    }
    return map;
  }, [folders, folderById]);

  const folderPath = useCallback((folder: PaperFolderRecord) => folderPathMap.get(folder.id) ?? folder.name, [folderPathMap]);

  const folderChildCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const folder of folders) {
      if (folder.parentId) counts.set(folder.parentId, (counts.get(folder.parentId) ?? 0) + 1);
    }
    for (const paper of papers) {
      if (paper.folderId) counts.set(paper.folderId, (counts.get(paper.folderId) ?? 0) + 1);
    }
    return counts;
  }, [folders, papers]);

  const selectedKeySet = useMemo(() => new Set(selectedKeys), [selectedKeys]);
  const expandedKeySet = useMemo(() => new Set(expandedKeys), [expandedKeys]);

  const deferredSearch = useDeferredValue(search);
  const normalizedSearch = deferredSearch.trim().toLocaleLowerCase("zh-CN");
  const { visibleFolders, gradeOptions, subjectOptions, yearOptions, visiblePapers, sets, fileCount, assembledCount } = useMemo(() => {
    const locFolders = allPapersView ? [] : folders.filter((folder) => folder.parentId === currentFolderId);
    const locPapers = allPapersView ? papers : papers.filter((paper) => paper.folderId === currentFolderId);
    const visFolders = (normalizedSearch
      ? folders.filter((folder) => `${folderPath(folder)} ${folder.name}`.toLocaleLowerCase("zh-CN").includes(normalizedSearch))
      : locFolders).toSorted((left, right) => left.name.localeCompare(right.name, "zh-CN"));
    const grades = [...new Set(papers.map((paper) => paper.grade).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"));
    const subjects = [...new Set(papers.map((paper) => paper.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"));
    const years = [...new Set(papers.map((paper) => paper.sourceYear).filter((year): year is number => typeof year === "number" && year > 0))]
      .sort((a, b) => b - a);
    const visPapers = locPapers.filter((paper) => (kind === "all" || paper.kind === kind)
      && (!gradeFilter || paper.grade === gradeFilter)
      && (!subjectFilter || paper.subject === subjectFilter)
      && (!yearFilter || String(paper.sourceYear ?? "") === yearFilter)
      && paperSearchText(paper).includes(normalizedSearch))
      .toSorted((left, right) => sortMode === "name" ? paperDisplayTitle(left.title, left.kind).localeCompare(paperDisplayTitle(right.title, right.kind), "zh-CN")
        : sortMode === "questions" ? right.questionCount - left.questionCount : Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
    const uploadedSets = papers.filter((paper) => paper.kind === "uploaded");
    const totalFiles = uploadedSets.reduce((sum, paper) => sum + paper.files.filter((file) => !file.removed).length, 0);
    return {
      visibleFolders: visFolders,
      gradeOptions: grades,
      subjectOptions: subjects,
      yearOptions: years,
      visiblePapers: visPapers,
      sets: uploadedSets,
      fileCount: totalFiles,
      assembledCount: papers.length - uploadedSets.length,
    };
  }, [allPapersView, currentFolderId, folders, papers, normalizedSearch, folderPath, kind, gradeFilter, subjectFilter, yearFilter, sortMode]);
  const selectedPapers = useMemo(
    () => visiblePapers.filter((paper) => selectedKeySet.has(paperKey(paper))),
    [visiblePapers, selectedKeySet],
  );
  const allSelected = visiblePapers.length > 0 && selectedPapers.length === visiblePapers.length;
  const canDeleteSelection = selectedPapers.length > 0 && selectedPapers.every(paper => paper.kind === "assembled" || !paper.sourceRemoved);
  const selectedRecognizableSets = selectedPapers.filter(
    (paper) => paper.kind === "uploaded" && Boolean(paper.setId) && paper.files.filter((file) => !file.removed).length > 1,
  );

  function togglePaper(paper: PaperLibraryRecord) {
    const key = paperKey(paper);
    setSelectedKeys(items => items.includes(key) ? items.filter(item => item !== key) : [...items, key]);
  }

  function toggleExpanded(paper: PaperLibraryRecord) {
    const key = paperKey(paper);
    setExpandedKeys((keys) => {
      const next = keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key];
      try { window.sessionStorage.setItem("jianti-paper-library-expanded", JSON.stringify(next)); } catch {}
      return next;
    });
  }

  async function batchRecognizeSets() {
    if (busy || !selectedRecognizableSets.length) return;
    setError(""); setNotice("");
    await run(async () => {
      let okCount = 0;
      const failures: string[] = [];
      for (let i = 0; i < selectedRecognizableSets.length; i += 1) {
        const paper = selectedRecognizableSets[i];
        setNotice(`正在按套识别 ${i + 1} / ${selectedRecognizableSets.length}：${paperDisplayTitle(paper.title, paper.kind)}…`);
        try {
          const response = await fetch(`/api/paper-sets/${paper.setId}/recognize`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          });
          const result = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(result.error ?? "按套识别失败");
          okCount += 1;
        } catch (caught) {
          failures.push(`${paperDisplayTitle(paper.title, paper.kind)}：${caught instanceof Error ? caught.message : "请求失败"}`);
        }
      }
      setNotice(`批量按套识别完成：成功 ${okCount} 套${failures.length ? `，失败 ${failures.length} 套` : ""}`);
      setError(failures.join("；"));
      setSelectedKeys([]);
      router.refresh();
    });
  }

  /** 批量修改：只提交非空字段，空串表示这一项不动。组卷作品只支持改名称，这里跳过它。 */
  async function batchEdit() {
    if (busy || !selectedPapers.length) return;
    const targets = selectedPapers.filter((paper) => paper.kind === "uploaded");
    if (!targets.length) { setError("组卷作品暂不支持批量修改详情，请单独修改"); return; }
    const patch: Record<string, unknown> = {};
    const subject = batchDraft.subject.trim();
    const grade = batchDraft.grade.trim();
    const year = batchDraft.sourceYear.trim();
    const examType = batchDraft.sourceExamType.trim();
    const region = batchDraft.sourceRegion.trim();
    if (subject) patch.subject = subject;
    if (grade) patch.grade = grade;
    if (year) patch.year = Number(year);
    if (examType) patch.examType = examType;
    if (region) patch.region = region;
    if (!Object.keys(patch).length) { setError("请至少填写一项要修改的内容"); return; }

    setError(""); setNotice("");
    await run(async () => {
      const succeeded = new Set<string>();
      const failures: string[] = [];
      for (const paper of targets) {
        try {
          const response = await fetch(apiPath(paper), {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(patch),
          });
          const result = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(result.error ?? "修改失败");
          succeeded.add(paperKey(paper));
        } catch (caught) {
          failures.push(`${paperDisplayTitle(paper.title, paper.kind)}：${caught instanceof Error ? caught.message : "请求失败"}`);
        }
      }
      setPapers((items) => items.map((item) => succeeded.has(paperKey(item))
        ? {
            ...item,
            subject: subject || item.subject,
            grade: grade || item.grade,
            sourceYear: year ? Number(year) : item.sourceYear,
            sourceExamType: examType || item.sourceExamType,
            sourceRegion: region || item.sourceRegion,
            updatedAt: new Date().toISOString(),
          }
        : item));
      setSelectedKeys([]);
      setBatchEditOpen(false);
      setBatchDraft({ subject: "", grade: "", sourceYear: "", sourceExamType: "", sourceRegion: "" });
      setNotice(`已批量修改 ${succeeded.size} 份试卷${failures.length ? `，${failures.length} 份失败：${failures[0]}` : ""}`);
      if (failures.length) setError(failures.join("；"));
      router.refresh();
    });
  }

  async function batchManage(action: "move" | "delete", folderId: string | null = null) {
    if (busy || !selectedPapers.length || (action === "delete" && !canDeleteSelection)) return;
    const uploads = selectedPapers.filter(paper => paper.kind === "uploaded").length;
    if (action === "delete" && !await requestDelete(`已选 ${selectedPapers.length} 份资源（含 ${uploads} 套原卷文件，保留入库题目）`)) return;
    setNotice("");
    await run(async () => {
      const succeeded = new Set<string>();
      const failures: string[] = [];
      // Existing endpoints are not a cross-resource transaction: retain failed selections for retry.
      for (const paper of selectedPapers) {
        try {
          const response = await fetch(apiPath(paper), {
            method: action === "move" ? "PATCH" : "DELETE",
            headers: { "content-type": "application/json" },
            body: action === "move" ? JSON.stringify(moveBody(paper, folderId))
              : paper.kind === "uploaded" ? JSON.stringify({ mode: "source_only" }) : JSON.stringify({}),
          });
          const result = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(result.error ?? "操作失败");
          succeeded.add(paperKey(paper));
        } catch (caught) { failures.push(`${paperDisplayTitle(paper.title, paper.kind)}：${caught instanceof Error ? caught.message : "请求失败"}`); }
      }
      setPapers(items => items.flatMap(paper => !succeeded.has(paperKey(paper)) ? [paper]
        : action === "move" ? [{ ...paper, folderId }]
          : paper.kind === "uploaded" ? [markSourcesRemoved(paper)] : []));
      setSelectedKeys(items => items.filter(key => !succeeded.has(key)));
      setNotice(`已${action === "move" ? "移动" : "删除"} ${succeeded.size} 份${failures.length ? `，${failures.length} 份失败，保留选择可重试` : ""}${action === "delete" && uploads ? "；原卷文件已移除，题目已保留" : ""}`);
      setError(failures.join("；"));
      setOpenMenu(null);
      router.refresh();
    });
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); } catch (caught) { setError(caught instanceof Error ? caught.message : "操作失败，请重试"); }
    finally { setBusy(false); }
  }

  function apiPath(paper: PaperLibraryRecord) {
    if (paper.kind === "assembled") return `/api/papers/${paper.id}`;
    return paper.setId ? `/api/paper-sets/${paper.setId}` : `/api/documents/${paper.id}`;
  }
  function paperKey(paper: PaperLibraryRecord) { return `${paper.kind}:${paper.id}`; }
  function moveBody(paper: PaperLibraryRecord, folderId: string | null) {
    if (paper.kind === "assembled") return { folderId };
    return paper.setId ? { folderId } : { paperFolderId: folderId };
  }
  function markSourcesRemoved(paper: PaperLibraryRecord): PaperLibraryRecord {
    return {
      ...paper,
      sourceRemoved: true,
      status: "source_removed",
      originalUrl: null,
      files: paper.files.map((file) => ({ ...file, removed: true, originalUrl: null })),
    };
  }

  function openFolder(folderId: string | null) {
    if (busy) return;
    setSelectedKeys([]);
    setSearch("");
    setOpenMenu(null);
    router.push(folderId ? `/papers?folder=${encodeURIComponent(folderId)}` : "/papers?folder=root");
  }

  function openAllPapers() {
    if (busy) return;
    setSelectedKeys([]);
    setSearch("");
    setOpenMenu(null);
    router.push("/papers");
  }

  function beginCreateFolder(parentId: string | null) {
    setCreateParentId(parentId);
    setNewFolderName("");
    setError("");
  }

  function closeCreateFolder() {
    setCreateParentId(undefined);
    setNewFolderName("");
    setError("");
  }

  function openDetail(paper: PaperLibraryRecord) {
    setError("");
    setDetailTarget(paper);
    setDetailDraft({
      // 原来直接展示 UUID 会让老师无从下手；这里预填可读兜底名，保存后才真正写回数据库。
      title: paperDisplayTitle(paper.title, paper.kind),
      subject: paper.subject ?? "",
      grade: paper.grade ?? "",
      sourceYear: paper.sourceYear ? String(paper.sourceYear) : "",
      sourceExamType: paper.sourceExamType ?? "",
      sourceRegion: paper.sourceRegion ?? "",
      sourceTextbook: paper.sourceTextbook ?? "",
      sourceSchool: paper.sourceSchool ?? "",
    });
  }

  function closeDetail() {
    setDetailTarget(null);
    setDetailDraft(null);
    setError("");
  }

  /** 保存详情：原卷套走 paper-sets 接口（标题落套、元数据同步到套内文件），组卷作品只能改标题 */
  async function saveDetail() {
    if (!detailTarget || !detailDraft) return;
    setBusy(true); setError("");
    try {
      const uploaded = detailTarget.kind === "uploaded";
      const title = detailDraft.title.trim();
      // 兜底名只是展示：老师没有主动改名称时不把 UUID 原值改写成「未命名原卷」，避免顺手改详情就动了库里的原值。
      const titleChanged = title !== paperDisplayTitle(detailTarget.title, detailTarget.kind);
      const body = uploaded
        ? {
            ...(titleChanged ? { name: title } : {}),
            subject: detailDraft.subject.trim(),
            grade: detailDraft.grade.trim(),
            year: detailDraft.sourceYear.trim() ? Number(detailDraft.sourceYear.trim()) : null,
            examType: detailDraft.sourceExamType.trim() || null,
            region: detailDraft.sourceRegion.trim() || null,
            textbook: detailDraft.sourceTextbook.trim() || null,
            school: detailDraft.sourceSchool.trim() || null,
          }
        : titleChanged ? { title } : {};
      const response = await fetch(apiPath(detailTarget), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error ?? "保存失败");
      }
      setPapers((items) => items.map((item) => item.id === detailTarget.id && item.kind === detailTarget.kind
        ? {
            ...item,
            title: titleChanged ? title : item.title,
            subject: detailDraft.subject.trim(),
            grade: detailDraft.grade.trim(),
            sourceYear: detailDraft.sourceYear.trim() ? Number(detailDraft.sourceYear.trim()) : null,
            sourceExamType: detailDraft.sourceExamType.trim(),
            sourceRegion: detailDraft.sourceRegion.trim(),
            sourceTextbook: detailDraft.sourceTextbook.trim(),
            sourceSchool: detailDraft.sourceSchool.trim(),
            updatedAt: new Date().toISOString(),
          }
        : item));
      setNotice(`已更新「${paperDisplayTitle(title, detailTarget.kind)}」的详情`);
      closeDetail();
      // 改科目/年级可能把套移出当前学段或让文件夹失效，交给服务端重新算。
      if (uploaded) router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  /**
   * 文件名写着「高一」但识别结果标成高三时的一键改正。
   * 改年级会把题目整体挪到对应学段，所以换完刷新列表，让当前筛选保持一致。
   */
  async function fixGrade(paper: PaperLibraryRecord, grade: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(apiPath(paper), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ grade }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error ?? "改年级失败");
      }
      setPapers((items) => items.map((item) => item.id === paper.id && item.kind === paper.kind ? { ...item, grade } : item));
      setNotice(`已把「${paperDisplayTitle(paper.title, paper.kind)}」的年级改为${grade}，题目已转入${grade}题库`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "改年级失败");
    } finally {
      setBusy(false);
    }
  }

  function closeRename() {
    setRenameTarget(null);
    setRenameValue("");
    setError("");
  }

  async function createFolder() {
    if (createParentId === undefined) return;
    const response = await fetch("/api/paper-folders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: newFolderName, parentId: createParentId }) });
    const result = await response.json().catch(() => ({})) as { folder?: PaperFolderRecord; error?: string };
    if (!response.ok || !result.folder) { setError(result.error ?? "无法创建文件夹"); return; }
    setFolders((items) => [...items, result.folder!]); setNewFolderName(""); setCreateParentId(undefined); setError(""); router.refresh();
  }

  async function renameItem() {
    if (!renameTarget) return;
    const uploaded = papers.find((paper) => paper.kind === "uploaded" && paper.id === renameTarget.id);
    // 上传原卷先按套改名；没有套的历史原卷才改文件名。组卷作品改 title。
    const targetUrl = renameTarget.kind === "folder" ? `/api/paper-folders/${renameTarget.id}`
      : renameTarget.kind === "paper" ? `/api/papers/${renameTarget.id}`
        : uploaded?.setId ? `/api/paper-sets/${uploaded.setId}` : `/api/documents/${renameTarget.id}`;
    const body = renameTarget.kind === "paper" ? { title: renameValue } : { name: renameValue };
    const response = await fetch(targetUrl, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) { setError(result.error ?? "重命名失败"); return; }
    if (renameTarget.kind === "folder") setFolders((items) => items.map((item) => item.id === renameTarget.id ? { ...item, name: renameValue.trim() } : item));
    else setPapers((items) => items.map((item) => item.id === renameTarget.id && item.kind === (renameTarget.kind === "paper" ? "assembled" : "uploaded") ? { ...item, title: renameValue.trim() } : item));
    setRenameTarget(null); setOpenMenu(null); setError(""); router.refresh();
  }

  async function movePaper(paper: PaperLibraryRecord, folderId: string | null) {
    const response = await fetch(apiPath(paper), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(moveBody(paper, folderId)) });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) { setError(result.error ?? "移动失败"); return; }
    setSelectedKeys([]);
    setPapers((items) => items.map((item) => paperKey(item) === paperKey(paper) ? { ...item, folderId } : item)); setOpenMenu(null); setError(""); router.refresh();
  }

  async function removeFolder(folder: PaperFolderRecord) {
    if (!await requestDelete(`空文件夹“${folder.name}”`)) return;
    const response = await fetch(`/api/paper-folders/${folder.id}`, { method: "DELETE" });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) { setError(result.error ?? "删除失败"); return; }
    setFolders((items) => items.filter((item) => item.id !== folder.id)); setOpenMenu(null); setError(""); router.refresh();
  }

  async function removePaper(paper: PaperLibraryRecord) {
    const displayTitle = paperDisplayTitle(paper.title, paper.kind);
    if (!await requestDelete(paper.kind === "uploaded" ? `“${displayTitle}”的原卷文件（含解析，保留已入库题目及组卷引用）` : `组卷作品“${displayTitle}”（不删除题库中的题目）`)) return;
    const response = await fetch(apiPath(paper), { method: "DELETE", headers: { "content-type": "application/json" }, body: paper.kind === "uploaded" ? JSON.stringify({ mode: "source_only" }) : JSON.stringify({}) });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) { setError(result.error ?? "删除失败"); return; }
    setSelectedKeys(items => items.filter(key => key !== paperKey(paper)));
    setPapers((items) => paper.kind === "uploaded" ? items.map((item) => paperKey(item) === paperKey(paper) ? markSourcesRemoved(item) : item) : items.filter((item) => paperKey(item) !== paperKey(paper)));
    setOpenMenu(null); setError(""); router.refresh();
  }

  function beginRename(target: NonNullable<RenameTarget>) {
    setRenameTarget(target); setRenameValue(target.name); setOpenMenu(null); setError("");
  }

  function treeChildren(parentId: string | null, depth = 0): React.ReactNode {
    return folders.filter((folder) => folder.parentId === parentId).map((folder) => {
      const itemCount = folderChildCounts.get(folder.id) ?? 0;
      return <div key={folder.id}><button type="button" className={folder.id === currentFolderId ? "active" : ""} style={{ paddingLeft: `${10 + depth * 13}px` }} onClick={() => openFolder(folder.id)}><Folder size={13} /><span>{folder.name}</span><b>{itemCount}</b></button>{treeChildren(folder.id, depth + 1)}</div>;
    });
  }

  function menuToggle(key: string, details: HTMLDetailsElement) {
    if (details.open) {
      const menu = details.querySelector<HTMLDivElement>(":scope > div");
      if (menu) {
        const anchor = details.getBoundingClientRect();
        const bounds = menu.getBoundingClientRect();
        const margin = 12;
        const gap = 6;
        const spaceBelow = window.innerHeight - anchor.bottom - margin;
        const spaceAbove = anchor.top - margin;
        const top = spaceBelow < bounds.height + gap && spaceAbove > spaceBelow
          ? Math.max(margin, anchor.top - bounds.height - gap)
          : Math.max(margin, Math.min(anchor.bottom + gap, window.innerHeight - bounds.height - margin));
        menu.style.left = `${Math.max(margin, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - margin))}px`;
        menu.style.top = `${Math.round(top)}px`;
      }
      setOpenMenu(key);
    }
    else setOpenMenu((current) => current === key ? null : current);
  }

  async function toggleFileRole(fileId: string, currentRole: "paper" | "answer") {
    const nextRole: "paper" | "answer" = currentRole === "answer" ? "paper" : "answer";
    await run(async () => {
      const response = await fetch(`/api/documents/${fileId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceRole: nextRole }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "切换文件角色失败");
      setPapers((items) => items.map((item) => {
        if (!item.files.some((f) => f.id === fileId)) return item;
        const files = item.files.map((f) => f.id === fileId ? { ...f, role: nextRole } : f);
        return {
          ...item,
          files,
          answerFileCount: files.filter((f) => !f.removed && f.role === "answer").length,
        };
      }));
      setNotice(`已切换为「${nextRole === "answer" ? "解析" : "原卷"}」`);
      router.refresh();
    });
  }

  async function reconcileSetRoles(setId: string, title: string) {
    await run(async () => {
      const response = await fetch(`/api/paper-sets/${setId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reconcile_roles" }),
      });
      const result = await response.json().catch(() => ({})) as {
        error?: string;
        paperCount?: number;
        answerCount?: number;
        updatedCount?: number;
      };
      if (!response.ok) throw new Error(result.error ?? "智能识别原卷/解析失败");
      setNotice(`「${title}」已完成角色纠偏：${result.paperCount ?? 0} 份原卷 · ${result.answerCount ?? 0} 份解析`);
      router.refresh();
    });
  }

  return <div className="paper-library-page">
    <header className="paper-library-header"><div><h1>试卷库</h1><p>{sets.length} 套原卷 · {fileCount} 份文件 · {assembledCount} 份组卷作品</p></div><div className="resource-actions"><Link href="/?import=1" className="btn"><FileText size={16} />上传原卷</Link><Link href="/papers/new" className="btn btn-primary"><Plus size={17} /> 新建组卷</Link></div></header>
    <div className="resource-tabs" role="tablist" aria-label="试卷类型">{([['all', '全部试卷', papers.length], ['uploaded', '上传原卷', sets.length], ['assembled', '组卷作品', assembledCount]] as const).map(([value, label, count]) => <button key={value} role="tab" aria-selected={kind === value} disabled={busy} onClick={() => { setKind(value); setOpenMenu(null); }}>{label}<span>{count}</span></button>)}<button className="resource-folder-toggle" aria-expanded={foldersOpen} onClick={() => setFoldersOpen(!foldersOpen)}><Folder size={15} /> 文件夹管理</button></div>
    <div className={`paper-library-shell asset-library${foldersOpen || !allPapersView ? " with-folders" : ""}`}>
      {(foldersOpen || !allPapersView) && <aside className="paper-folder-tree">
        <button type="button" className={allPapersView ? "active" : ""} onClick={openAllPapers}><Files size={14} /><span>所有文件夹</span></button>
        <button type="button" className={rootView ? "active" : ""} onClick={() => openFolder(null)}><Inbox size={14} /><span>未分文件夹</span></button>
        <div className="paper-folder-heading paper-folder-heading-spaced"><strong>我的文件夹</strong><button type="button" aria-label="新建主文件夹" onClick={() => beginCreateFolder(null)}><Plus size={14} /></button></div>
        {treeChildren(null)}
      </aside>}
      <main className="paper-library-main">
        <div className="paper-library-toolbar">
          <nav className="paper-breadcrumbs" aria-label="当前位置">
            {allPapersView ? <strong>{kind === "uploaded" ? "上传原卷" : kind === "assembled" ? "组卷作品" : "全部试卷"}</strong> : rootView ? <button type="button" onClick={() => openFolder(null)}>未分文件夹</button> : <><button type="button" onClick={openAllPapers}>试卷库</button>{breadcrumbs.map((folder) => <span key={folder.id}><ChevronRight size={12} /><button type="button" onClick={() => openFolder(folder.id)}>{folder.name}</button></span>)}</>}
            <span className="asset-result-count">{visiblePapers.length} 份{normalizedSearch ? "匹配" : ""}</span>
          </nav>
          <div className="paper-library-controls">
            <label className="paper-library-search"><Search size={13} /><input aria-label="搜索当前范围试卷" placeholder="搜索试卷名称、学科…" disabled={busy} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <select aria-label="按年级筛选" disabled={busy} value={gradeFilter} onChange={(event) => setGradeFilter(event.target.value)}>
              <option value="">全部年级</option>
              {gradeOptions.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
            </select>
            <select aria-label="按科目筛选" disabled={busy} value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)}>
              <option value="">全部科目</option>
              {subjectOptions.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
            </select>
            <select aria-label="按年份筛选" disabled={busy} value={yearFilter} onChange={(event) => setYearFilter(event.target.value)}>
              <option value="">全部年份</option>
              {yearOptions.map((year) => <option key={year} value={String(year)}>{year} 年</option>)}
            </select>
            {(gradeFilter || subjectFilter || yearFilter) && <button type="button" className="btn btn-small" disabled={busy} onClick={() => { setGradeFilter(""); setSubjectFilter(""); setYearFilter(""); }}>清除筛选</button>}
            <select aria-label="试卷排序" disabled={busy} value={sortMode} onChange={(event) => setSortMode(event.target.value as SortMode)}><option value="updated">最近更新</option><option value="name">按名称</option><option value="questions">题目最多</option></select>

            {!allPapersView && <button type="button" className="btn btn-small" onClick={() => beginCreateFolder(currentFolderId)}><FolderPlus size={14} /> {currentFolderId ? "新建子文件夹" : "新建文件夹"}</button>}
          </div>
        </div>
        {error && createParentId === undefined && !renameTarget && <p className="paper-library-error">{error}</p>}
        {visibleFolders.length > 0 && <div className="asset-folders">{visibleFolders.map(folder => <div key={folder.id}><button className="btn" onClick={() => openFolder(folder.id)}><Folder size={15} /> {folder.name}</button><button className="btn btn-small" aria-label={`重命名${folder.name}`} onClick={() => beginRename({ kind: "folder", id: folder.id, name: folder.name })}><Pencil size={13} /></button><button className="btn btn-small" aria-label={`删除空文件夹${folder.name}`} disabled={busy} onClick={() => void run(() => removeFolder(folder))}><Trash2 size={13} /></button></div>)}</div>}
        {selectedPapers.length > 0 && <p className="resource-selection-hint">全选范围：当前筛选结果 · 切换类型、文件夹、搜索或排序会清空选择</p>}
        {notice && <p className="resource-operation-notice" role="status">{notice}</p>}
        {selectedPapers.length > 0 && <div className="resource-bulkbar" role="region" aria-label="试卷批量操作" aria-busy={busy}>
          <strong>已选 {selectedPapers.length} 份</strong>
          <label>移动到<select aria-label="批量移动试卷" value="" disabled={busy} onChange={event => { if (event.target.value) void batchManage("move", event.target.value === "unfiled" ? null : event.target.value); }}><option value="" disabled>选择文件夹</option><option value="unfiled">未分文件夹</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folderPath(folder)}</option>)}</select></label>
          <button className="btn" disabled={busy} onClick={() => { setError(""); setBatchEditOpen(true); }}><Pencil size={14} />批量修改详情</button>
          {selectedRecognizableSets.length > 0 && <button className="btn" disabled={busy} onClick={() => void batchRecognizeSets()}><Sparkles size={14} />批量按套识别 ({selectedRecognizableSets.length})</button>}
          <button className="btn resource-danger" disabled={busy || !canDeleteSelection} onClick={() => void batchManage("delete")}><Trash2 size={14} />批量删除</button>
          <button className="btn" disabled={busy} onClick={() => setSelectedKeys([])}>取消选择</button>
          {!canDeleteSelection && <span>包含已删除原文件的记录，请取消选择该记录后删除</span>}
          {busy && <span role="status">正在处理，请稍候…</span>}
        </div>}
        <div className="asset-table-scroll"><table className="asset-table"><thead><tr><th className="asset-selection"><SelectionCheckbox label="全选当前筛选结果" checked={allSelected} indeterminate={selectedPapers.length > 0 && !allSelected} disabled={busy || !visiblePapers.length} onChange={() => setSelectedKeys(allSelected ? [] : visiblePapers.map(paperKey))} /></th><th className="asset-name-column">试卷名称</th><th>学科 / 年级</th><th>题量</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead><tbody>
          {visiblePapers.map(paper => {
            const menuKey = paperKey(paper);
            const uploaded = paper.kind === "uploaded";
            const displayTitle = paperDisplayTitle(paper.title, paper.kind);
            const expanded = expandedKeySet.has(menuKey);
            const selectedRow = selectedKeySet.has(menuKey);
            const previewUrl = uploaded
              ? paper.primaryDocumentId ? `/papers/uploaded/${paper.primaryDocumentId}` : null
              : `/papers/${paper.id}/preview`;
            const editUrl = uploaded
              ? paper.primaryDocumentId ? `/review/${paper.primaryDocumentId}` : null
              : `/papers/${paper.id}`;
            const status = uploaded
              ? paper.status === "reviewing" ? `待审核 ${paper.approvedCount}/${paper.questionCount}` : statusLabels[paper.status] ?? paper.status
              : paper.questionCount === 0 ? "空白草稿" : statusLabels[paper.status] ?? paper.status;
            const gradeNotice = uploaded ? gradeMismatch(displayTitle, paper.grade) : null;
            const liveFiles = paper.files.filter((file) => !file.removed);
            const subtitle = uploaded
              ? paper.sourceRemoved ? "原文件已删除 · 可查看处理后的试卷"
                : [`${liveFiles.length} 份文件`, paper.answerFileCount ? `${paper.answerFileCount} 份解析` : "无解析", paper.missingAnalysisCount ? `缺解析 ${paper.missingAnalysisCount}` : "", paper.sourceYear ? `${paper.sourceYear} 年` : ""].filter(Boolean).join(" · ")
              : paperDisplaySubtitle(paper.subtitle) || "可继续编排与导出";
            // 类型不再单占一列：并进副标题，给试卷名称让出宽度（文件夹展开时尤其明显）。
            const typeLabel = uploaded ? "原卷套" : "组卷作品";
            return <Fragment key={menuKey}>
              <tr data-kind={paper.kind} aria-selected={selectedRow}>
                <td className="asset-selection"><SelectionCheckbox label={`选择试卷 ${displayTitle}`} checked={selectedRow} disabled={busy} onChange={() => togglePaper(paper)} /></td>
                <td className="asset-name-column">
                  <div className="asset-identity">
                    {uploaded
                      ? <button type="button" className="asset-expand-toggle" aria-expanded={expanded} aria-label={`${expanded ? "收起" : "展开"} ${displayTitle} 的文件`} onClick={() => toggleExpanded(paper)}><ChevronRight size={15} /></button>
                      : <span className="asset-expand-spacer" aria-hidden="true" />}
                    <span className={`asset-type-icon ${paper.kind}`} aria-hidden="true">{uploaded ? <FileText size={21} strokeWidth={1.7} /> : <FilePlus2 size={21} strokeWidth={1.7} />}</span>
                    <div>
                      {previewUrl
                        ? <Link className="asset-title" title={displayTitle} href={previewUrl}>{displayTitle}</Link>
                        : <span className="asset-title" title={displayTitle}>{displayTitle}</span>}
                      <small title={`${typeLabel} · ${subtitle}`}>{typeLabel} · {subtitle}</small>
                    </div>
                  </div>
                </td>
                <td className="asset-scope-cell"><span className="asset-scope-text">{[paper.grade || (paper.stage ? stageLabel(isEducationStage(paper.stage) ? paper.stage : "middle") : ""), paper.subject].filter(Boolean).join(" · ") || "未设置"}</span>
                  {gradeNotice && <button type="button" className="grade-conflict" disabled={busy} title={`文件名写的是${gradeNotice.expected}，当前标的是${gradeNotice.actual}。点击把这份卷子和它的题目转到${gradeNotice.expected}`} onClick={() => void fixGrade(paper, gradeNotice.expected)}><TriangleAlert size={12} aria-hidden="true" />改为{gradeNotice.expected}</button>}
                </td>
                <td>{paper.questionCount} 题{uploaded && paper.questionCount > paper.approvedCount && <small>{paper.approvedCount} 题已入库</small>}</td>
                <td><span className={`asset-status asset-pill ${/已入库|已完成/.test(status) ? "good" : /删除|异常|失败|缺少/.test(status) ? "bad" : /待审核|识别中/.test(status) ? "warn" : /空白/.test(status) ? "muted" : "info"}`}><i aria-hidden="true" />{status}</span></td>
                <td><time dateTime={paper.updatedAt}>{formatTime(paper.updatedAt)}</time></td>
                <td><div className="asset-row-actions">{previewUrl ? <Link href={uploaded ? previewUrl : editUrl!}>{uploaded ? "查看重建原卷" : "继续编辑"}</Link> : <span>缺少原卷</span>}
                  {paper.questionCount > 0 && (!uploaded || Boolean(paper.primaryDocumentId)) && (
                    <button
                      type="button"
                      className="paper-post-exam-trigger"
                      title="考后高频错题登记、投屏讲评与一键生成二次过关卷"
                      onClick={() => setReviewPaperTarget({
                        sourceId: uploaded ? paper.primaryDocumentId! : paper.id,
                        sourceKind: uploaded ? "uploaded" : "assembled",
                        title: displayTitle,
                      })}
                    ><ClipboardList size={13} /> 考后讲评</button>
                  )}
                  <details className="asset-menu" open={openMenu === menuKey} onToggle={event => menuToggle(menuKey, event.currentTarget)}><summary aria-label={`${displayTitle} 操作`}><MoreHorizontal size={18} /></summary><div>
                    {uploaded
                      ? <>{paper.originalUrl && <a href={paper.originalUrl} download>导出原卷文件</a>}{paper.sourceRemoved
                          ? <button type="button" onClick={() => toggleExpanded(paper)}>查看套内文件</button>
                          : editUrl && <Link href={editUrl}>查看识别结果 / 审核</Link>}
                        {paper.approvedCount > 0 && paper.primaryDocumentId && <><Link href={`/bank?documentId=${paper.primaryDocumentId}`}>进入相关题目</Link><Link href={`/papers/new?ids=&from=${paper.primaryDocumentId}`}>用它重新组卷</Link></>}
                      </>
                      : <><Link href={`/papers/${paper.id}/preview`} target="_blank">预览试卷</Link><a href={`/api/papers/${paper.id}/pdf`}>下载试卷 PDF</a><a href={`/api/papers/${paper.id}/pdf?answers=1`}>下载答案解析</a>{mode === "school" && <Link href={`/assignments/new?paper=${paper.id}`}><CalendarPlus size={13} /> 布置作业</Link>}</>}
                    <button disabled={busy} onClick={() => { setOpenMenu(null); openDetail(paper); }}>修改详情</button>
                    <button disabled={busy} onClick={() => beginRename({ kind: uploaded ? "uploaded" : "paper", id: paper.id, name: displayTitle })}>仅重命名</button>
                    <label>移动到文件夹<select aria-label={`移动${displayTitle}`} disabled={busy} value={paper.folderId ?? ""} onChange={event => void run(() => movePaper(paper, event.target.value || null))}><option value="">未分文件夹</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folderPath(folder)}</option>)}</select></label>
                    {(!uploaded || !paper.sourceRemoved) && <button className="danger" disabled={busy} onClick={() => void run(() => removePaper(paper))}>{uploaded ? "删除原文件（保留题目）" : "删除组卷作品"}</button>}
                  </div></details></div></td>
              </tr>
              {expanded && uploaded && <tr className="asset-expand-row"><td className="asset-expand-cell" colSpan={7}>
                <div className="asset-expand-panel">
                  <ul className="paper-set-files asset-set-files">
                    {paper.files.length ? paper.files.map((file) => {
                      const state = fileState(file);
                      const displayName = paperDisplayFileName(file.name, file.role);
                      return <li key={file.id} className={file.removed ? "removed" : ""}>
                        {file.removed ? (
                          <span className={`file-icon${file.role === "answer" ? " muted" : ""}`}>{file.role === "answer" ? "解析" : "原卷"}</span>
                        ) : (
                          <button
                            type="button"
                            className={`file-icon wb-file-role-btn ${file.role}${file.role === "answer" ? " muted" : ""}`}
                            disabled={busy}
                            title={`当前为「${file.role === "answer" ? "解析" : "原卷"}」，点击切换为「${file.role === "answer" ? "原卷" : "解析"}」`}
                            onClick={() => void toggleFileRole(file.id, file.role)}
                          >
                            {file.role === "answer" ? "解析" : "原卷"}
                          </button>
                        )}
                        {file.removed
                          ? <span className="asset-file-name" title={displayName}>{displayName}</span>
                          : <Link href={`/review/${file.id}`} title={displayName}>{displayName}</Link>}
                        <span className="file-meta">{file.pageCount} 页{file.role === "paper" ? ` · ${file.questionCount} 题` : ""}</span>
                        <span className={`file-status ${state.tone}`}>{state.text}</span>
                      </li>;
                    }) : <li className="file-empty">这套还没有文件</li>}
                  </ul>
                  {paper.setId ? <div className="asset-expand-actions">
                    {liveFiles.length > 1 && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void reconcileSetRoles(paper.setId!, displayTitle)}><Tag size={13} /> 智能识别原卷/解析</button>}
                    <RecognizeSetButton setId={paper.setId} hasQuestions={paper.questionCount > 0} missingAnswers={paper.missingAnswerCount} multiFile={liveFiles.length > 1} />
                    {paper.missingAnalysisCount > 0 && <GenerateAnalysisButton setId={paper.setId} count={paper.missingAnalysisCount} />}
                    {editUrl && <Link className="btn btn-small" href={editUrl}>打开审核</Link>}
                  </div> : <p className="asset-expand-hint">这份原卷还没归入套；重新导入同名文件时会自动归档。</p>}
                </div>
              </td></tr>}
            </Fragment>;
          })}
        </tbody></table></div>
        {!visiblePapers.length && <div className="paper-library-empty"><FileText size={28} /><h2>{normalizedSearch ? "没有匹配的试卷" : !allPapersView ? "当前文件夹没有此类试卷" : kind === "uploaded" ? "还没有上传原卷" : kind === "assembled" ? "还没有组卷作品" : "还没有试卷资产"}</h2><p>{normalizedSearch ? "试试其他名称，或清空搜索条件。" : "上传原卷后可识别入库；从题库选题组卷并保存后，可在这里继续编辑。"}</p>{normalizedSearch ? <button className="btn" onClick={() => setSearch("")}>清空搜索</button> : <Link href={kind === "uploaded" ? "/?import=1" : "/papers/new"} className="btn">{kind === "uploaded" ? "上传原卷" : "新建组卷"}</Link>}</div>}
        {reviewPaperTarget && (
          <PostExamReviewDialog
            sourceId={reviewPaperTarget.sourceId}
            sourceKind={reviewPaperTarget.sourceKind}
            paperTitle={reviewPaperTarget.title}
            onClose={() => setReviewPaperTarget(null)}
          />
        )}

      </main>
    </div>
    {createParentId !== undefined && <div className="paper-library-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCreateFolder(); }}><form role="dialog" aria-modal="true" aria-labelledby="create-folder-title" onSubmit={(event) => { event.preventDefault(); void run(createFolder); }}><span className="paper-library-modal-icon"><FolderPlus size={18} /></span><h2 id="create-folder-title">{createParentId ? "新建子文件夹" : "新建主文件夹"}</h2><p>{createParentId ? `创建位置：试卷库 / ${createParent ? folderPath(createParent) : "当前文件夹"}` : "创建位置：试卷库未分文件夹"}</p><label><span>文件夹名称</span><input autoFocus placeholder="例如：2026 二模" value={newFolderName} onChange={(event) => setNewFolderName(event.target.value)} /></label>{error && <p className="paper-library-modal-error">{error}</p>}<div><button type="button" className="btn" onClick={closeCreateFolder}>取消</button><button type="submit" className="btn btn-primary" disabled={busy || !newFolderName.trim()}>创建</button></div></form></div>}
    {batchEditOpen && <div className="paper-library-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setBatchEditOpen(false); setError(""); } }}>
      <form role="dialog" aria-modal="true" aria-labelledby="batch-edit-title" onSubmit={(event) => { event.preventDefault(); void batchEdit(); }}>
        <h2 id="batch-edit-title">批量修改 {selectedPapers.filter((paper) => paper.kind === "uploaded").length} 套原卷</h2>
        <p className="batch-edit-hint">只填要改的项，留空表示保持原样。组卷作品不在批量范围内。</p>
        <div className="detail-grid">
          <label><span>科目</span><input value={batchDraft.subject} maxLength={60} placeholder="不改请留空" onChange={(event) => setBatchDraft({ ...batchDraft, subject: event.target.value })} /></label>
          <label><span>年级</span><input value={batchDraft.grade} maxLength={60} placeholder="不改请留空" onChange={(event) => setBatchDraft({ ...batchDraft, grade: event.target.value })} /></label>
        </div>
        <div className="detail-grid">
          <label><span>年份</span><input value={batchDraft.sourceYear} inputMode="numeric" placeholder="不改请留空" onChange={(event) => setBatchDraft({ ...batchDraft, sourceYear: event.target.value })} /></label>
          <label><span>考试类型</span><input value={batchDraft.sourceExamType} maxLength={120} placeholder="不改请留空" onChange={(event) => setBatchDraft({ ...batchDraft, sourceExamType: event.target.value })} /></label>
        </div>
        <label><span>地区</span><input value={batchDraft.sourceRegion} maxLength={200} placeholder="不改请留空" onChange={(event) => setBatchDraft({ ...batchDraft, sourceRegion: event.target.value })} /></label>
        {error && <p className="paper-library-modal-error">{error}</p>}
        <div><button type="button" className="btn" onClick={() => { setBatchEditOpen(false); setError(""); setBatchDraft({ subject: "", grade: "", sourceYear: "", sourceExamType: "", sourceRegion: "" }); }}>取消</button><button type="submit" className="btn btn-primary" disabled={busy}>应用到全部</button></div>
      </form>
    </div>}

    {detailTarget && detailDraft && <div className="paper-library-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetail(); }}>
      <form role="dialog" aria-modal="true" aria-labelledby="detail-title" onSubmit={(event) => { event.preventDefault(); void saveDetail(); }}>
        <h2 id="detail-title">修改试卷详情</h2>
        <label><span>试卷名称</span><input autoFocus value={detailDraft.title} maxLength={160} onChange={(event) => setDetailDraft({ ...detailDraft, title: event.target.value })} /></label>
        <div className="detail-grid">
          <label><span>科目</span><input value={detailDraft.subject} maxLength={60} placeholder="数学" onChange={(event) => setDetailDraft({ ...detailDraft, subject: event.target.value })} /></label>
          <label><span>年级</span><input value={detailDraft.grade} maxLength={60} placeholder="高一 / 高二 / 九年级" onChange={(event) => setDetailDraft({ ...detailDraft, grade: event.target.value })} /></label>
        </div>
        {detailTarget.kind === "uploaded" && <>
          <div className="detail-grid">
            <label><span>年份</span><input value={detailDraft.sourceYear} inputMode="numeric" placeholder="2026" onChange={(event) => setDetailDraft({ ...detailDraft, sourceYear: event.target.value })} /></label>
            <label><span>考试类型</span><input value={detailDraft.sourceExamType} maxLength={120} placeholder="期末考试 / 一模" onChange={(event) => setDetailDraft({ ...detailDraft, sourceExamType: event.target.value })} /></label>
          </div>
          <div className="detail-grid">
            <label><span>地区</span><input value={detailDraft.sourceRegion} maxLength={200} placeholder="浙江杭州" onChange={(event) => setDetailDraft({ ...detailDraft, sourceRegion: event.target.value })} /></label>
            <label><span>学校</span><input value={detailDraft.sourceSchool} maxLength={200} placeholder="杭州第二中学" onChange={(event) => setDetailDraft({ ...detailDraft, sourceSchool: event.target.value })} /></label>
          </div>
          <label><span>教材版本</span><input value={detailDraft.sourceTextbook} maxLength={200} placeholder="人教A版" onChange={(event) => setDetailDraft({ ...detailDraft, sourceTextbook: event.target.value })} /></label>
        </>}
        {error && <p className="paper-library-modal-error">{error}</p>}
        <div><button type="button" className="btn" onClick={closeDetail}>取消</button><button type="submit" className="btn btn-primary" disabled={busy || !detailDraft.title.trim()}>保存</button></div>
      </form>
    </div>}

    {renameTarget && <div className="paper-library-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeRename(); }}><form role="dialog" aria-modal="true" aria-labelledby="rename-title" onSubmit={(event) => { event.preventDefault(); void run(renameItem); }}><h2 id="rename-title">重命名{renameTarget.kind === "folder" ? "文件夹" : "试卷"}</h2><label><span>新名称</span><input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} /></label>{error && <p className="paper-library-modal-error">{error}</p>}<div><button type="button" className="btn" onClick={closeRename}>取消</button><button type="submit" className="btn btn-primary" disabled={busy || !renameValue.trim()}>保存</button></div></form></div>}
  </div>;
}
