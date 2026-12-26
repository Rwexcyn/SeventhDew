"use client";

import { MAX_WORD_BYTES } from "../lib/word-mime";
import { folderSetName, paperSetName } from "../lib/paper-pairing";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, FolderOpen, LibraryBig, FileText, LoaderCircle, Plus, UploadCloud, X } from "lucide-react";
import { educationStages, gradesByStage, stageFromGrade, stageLabel } from "../lib/education-taxonomy";
import { createDynamicConcurrencyController, DEFAULT_UPLOAD_CONCURRENCY, MAX_UPLOAD_CONCURRENCY } from "../lib/upload-concurrency";
import { useEducationScope } from "./AppShell";
import dynamic from "next/dynamic";
import { fetchUploadJson } from "../lib/upload-request";
import { MAX_IMPORT_BATCH_SIZE, parseUploadResponse } from "../lib/client-contracts";
import { persistPendingUploads, readPendingUploads, removePendingUpload, type PendingUpload } from "../lib/pending-uploads";
import { WorkbenchDialog } from "./WorkbenchDialog";
import { browserPdfConcurrency, renderPdfPages, PDF_RESOURCE_OPTIONS, type RenderedPage } from "../lib/pdf-render";
import { reportBrowserRuntime, changeActivePdfCount } from "../lib/browser-runtime";
import { imagePaperFile, type PreparedImagePage } from "../lib/client-image-paper";

const ImagePaperInput = dynamic(
  () => import("./ImagePaperInput").then((m) => m.ImagePaperInput),
  { ssr: false },
);

type Stage = "idle" | "rendering" | "uploading" | "error";
const PAPER_ACCEPT = ".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.doc,application/msword";
function isPaperFile(file: File) {
  const name = file.name.toLowerCase();
  return name.endsWith(".pdf") || name.endsWith(".docx") || name.endsWith(".doc") || file.type === "application/pdf";
}
type UploadTask = { id: string; fileName: string; stage: Stage; message: string; pageCount: number; completedPages: number; questionTotal?: number | null; completedQuestionCount?: number; documentId?: string; renderer?: string; modelDisplayName?: string };
type QueueSnapshot = {
  concurrency?: number;
  activeCount?: number;
  queuedCount?: number;
  paused?: boolean;
  pauseReason?: string | null;
  pausedCount?: number;
  error?: string;
};
type WorkbenchModelProfile = {
  id: string;
  displayName: string;
  model: string;
  apiKeyMask: string | null;
};
type ModelProfilesResponse = {
  profiles?: WorkbenchModelProfile[];
  selectedProfileId?: string;
  error?: string;
};

async function renderPdf(
  file: File,
  onReady: (pageCount: number) => Promise<void>,
  onPage: (page: RenderedPage, pageNumber: number, pageCount: number) => Promise<void>,
) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  changeActivePdfCount(1);
  reportBrowserRuntime("pdf_start");
  try {
    await renderPdfPages(pdfjs.getDocument({ ...PDF_RESOURCE_OPTIONS, data: await file.arrayBuffer(), canvasMaxAreaInBytes: 32 * 1024 * 1024 }), onReady, onPage);
  } catch (error) {
    reportBrowserRuntime("pdf_error");
    throw error;
  } finally {
    changeActivePdfCount(-1);
    reportBrowserRuntime("pdf_end");
  }
}

export function UploadWorkbench({ open, onOpenChange: setOpen }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [recoverable, setRecoverable] = useState<PendingUpload[]>([]);
  const { subject, stage } = useEducationScope();
  useEffect(() => { void readPendingUploads().then(items => setRecoverable(items.filter(item => item.metadata.subject === subject && stageFromGrade(item.metadata.grade) === stage))).catch(() => undefined); }, [subject, stage]);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  // 可选：导入前手动标注角色（默认 auto 自动判断；对非标准命名扫描件可点一下切成 原卷/解析）
  const [fileRoles, setFileRoles] = useState<Record<string, "auto" | "paper" | "answer">>({});
  const activeBatchRolesRef = useRef<Record<string, "auto" | "paper" | "answer">>({});
  const fileRoleKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;
  const cycleFileRole = (file: File) => {
    const key = fileRoleKey(file);
    setFileRoles(prev => {
      const cur = prev[key] ?? "auto";
      const next = cur === "auto" ? "paper" : cur === "paper" ? "answer" : "auto";
      return { ...prev, [key]: next };
    });
  };
  // 组队：把这次选的几份文件标记成"同一套卷"（1 份原卷 + N 份解析）
  const [groupMode, setGroupMode] = useState(true);
  const [groupName, setGroupName] = useState("");
  const lastGroupSuggestionRef = useRef("");
  // 文件夹导入时，每份文件所属的「套文件夹」名字（与 selectedFiles 同序）。
  // 用它当套名，就不必依赖文件名里有没有「试卷/解析」这类字眼。
  const [fileFolders, setFileFolders] = useState<Array<string | null>>([]);
  // 「归入已有套」：单独导入（或分次补文件）时，直接挂到某套下面，不再靠标题相似度猜。
  const [paperSets, setPaperSets] = useState<Array<{ id: string; name: string; fileCount: number }>>([]);
  const [targetSetId, setTargetSetId] = useState("");
  const [importKind, setImportKind] = useState<"pdf" | "images">("pdf");
  const [imagePages, setImagePages] = useState<PreparedImagePage[]>([]);
  const [imageTitle, setImageTitle] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [fileError, setFileError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const concurrencyRef = useRef(DEFAULT_UPLOAD_CONCURRENCY);
  const concurrencyDraftDirtyRef = useRef(false);
  const batchControllerRef = useRef<{ setConcurrency: (value: unknown) => void } | null>(null);
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [importNotice, setImportNotice] = useState("");
  const [namingWarnings, setNamingWarnings] = useState<string[]>([]);
  const [concurrencyDraft, setConcurrencyDraft] = useState(String(DEFAULT_UPLOAD_CONCURRENCY));
  const [appliedConcurrency, setAppliedConcurrency] = useState(DEFAULT_UPLOAD_CONCURRENCY);
  const [concurrencySaving, setConcurrencySaving] = useState(false);
  const [concurrencyFeedback, setConcurrencyFeedback] = useState("");
  const [concurrencyError, setConcurrencyError] = useState(false);
  const [queueCounts, setQueueCounts] = useState({ active: 0, queued: 0 });
  const [queuePaused, setQueuePaused] = useState(false);
  const [queuePauseReason, setQueuePauseReason] = useState("");
  const [batchActive, setBatchActive] = useState(false);
  const [modelProfiles, setModelProfiles] = useState<WorkbenchModelProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [modelLoading, setModelLoading] = useState(true);
  const [modelSaving, setModelSaving] = useState(false);
  const [modelFeedback, setModelFeedback] = useState("");
  const [modelError, setModelError] = useState(false);
  const [teachingProfile, setTeachingProfile] = useState({ region: "全国", textbook: "", grades: [] as string[] });
  const [uploadGrade, setUploadGrade] = useState("");
  const profileGrade = teachingProfile.grades.find((grade) => gradesByStage[stage].includes(grade));
  const effectiveGrade = gradesByStage[stage].includes(uploadGrade) ? uploadGrade : profileGrade ?? educationStages.find((item) => item.value === stage)?.defaultGrade ?? "九年级";
  const targetBank = `${stageLabel(stage)} · ${subject}`;
  const sourceMeta = {
    subject,
    grade: effectiveGrade,
    sourceYear: "",
    sourceExamType: "",
    sourceRegion: teachingProfile.region === "全国" ? "" : teachingProfile.region,
    sourceTextbook: teachingProfile.textbook,
    sourceSchool: "",
  };
  const uploadDisabled = batchActive || modelLoading || modelSaving;

  function syncQueueSettings(result: QueueSnapshot, syncDraft = false) {
    if (typeof result.concurrency === "number") {
      concurrencyRef.current = result.concurrency;
      setAppliedConcurrency(result.concurrency);
      batchControllerRef.current?.setConcurrency(browserPdfConcurrency(result.concurrency));
      if (syncDraft || !concurrencyDraftDirtyRef.current) setConcurrencyDraft(String(result.concurrency));
    }
    setQueueCounts({ active: Number(result.activeCount ?? 0), queued: Number(result.queuedCount ?? 0) });
    setQueuePaused(Boolean(result.paused));
    setQueuePauseReason(result.pauseReason ?? "");
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch("/api/teacher-profile", { cache: "no-store" })
      .then(async (response) => response.ok ? response.json() : null)
      .then((result: { profile?: { region?: string; textbook?: string; grades?: string[] } } | null) => {
        if (cancelled || !result?.profile) return;
        setTeachingProfile({
          region: result.profile.region ?? "全国",
          textbook: result.profile.textbook ?? "",
          grades: Array.isArray(result.profile.grades) ? result.profile.grades : [],
        });
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch("/api/extraction-queue?summary=1", { cache: "no-store" })
      .then(async (response) => ({ response, result: await response.json() as QueueSnapshot }))
      .then(({ response, result }) => {
        if (cancelled || !response.ok) return;
        syncQueueSettings(result, true);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    if (!open) return;
    void fetch("/api/model-profiles", { cache: "no-store" })
      .then(async (response) => ({ response, result: await response.json() as ModelProfilesResponse }))
      .then(({ response, result }) => {
        if (cancelled) return;
        if (!response.ok) throw new Error(result.error ?? "无法读取模型配置");
        setModelProfiles(result.profiles ?? []);
        setSelectedProfileId(result.selectedProfileId ?? "");
        setModelError(false);
      })
      .catch((error) => {
        if (cancelled) return;
        setModelError(true);
        setModelFeedback(error instanceof Error ? error.message : "无法读取模型配置");
      })
      .finally(() => { if (!cancelled) setModelLoading(false); });
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    if (!open) return;
    void fetch("/api/paper-sets?limit=30", { cache: "no-store" })
      .then(async (response) => ({ response, result: await response.json() as { sets?: Array<{ id: string; name: string; fileCount: number }> } }))
      .then(({ response, result }) => { if (!cancelled && response.ok && Array.isArray(result.sets)) setPaperSets(result.sets); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [open]);

  function handOffTask(taskId: string) {
    void removePendingUpload(taskId).then(() => setRecoverable(items => items.filter(item => item.id !== taskId))).catch(() => undefined);
    setTasks(items => items.filter(item => item.id !== taskId));
    setImportNotice(`原卷已保存到「${targetBank}」，后续分页、识别和审核进度请在试卷管理中查看。`);
  }

  function patchTask(taskId: string, patch: Partial<UploadTask>) {
    setTasks((items) => items.map((item) => item.id === taskId ? { ...item, ...patch } : item));
  }

  async function applyConcurrency() {
    const concurrency = Number(concurrencyDraft);
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_UPLOAD_CONCURRENCY) {
      setConcurrencyError(true);
      setConcurrencyFeedback(`请输入 1–${MAX_UPLOAD_CONCURRENCY} 的整数`);
      return false;
    }
    setConcurrencySaving(true);
    setConcurrencyError(false);
    setConcurrencyFeedback("");
    try {
      const response = await fetch("/api/extraction-queue", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ concurrency }),
      });
      const result = await response.json().catch(() => ({})) as QueueSnapshot;
      if (!response.ok || typeof result.concurrency !== "number") throw new Error(result.error ?? "并发设置应用失败");
      concurrencyDraftDirtyRef.current = false;
      syncQueueSettings(result, true);
      setConcurrencyFeedback(`已应用：同时处理 ${result.concurrency} 份试卷`);
      return true;
    } catch (error) {
      setConcurrencyError(true);
      setConcurrencyFeedback(error instanceof Error ? error.message : "并发设置应用失败");
      return false;
    } finally {
      setConcurrencySaving(false);
    }
  }

  async function selectModel(profileId: string) {
    const previousProfileId = selectedProfileId;
    const profile = modelProfiles.find((item) => item.id === profileId);
    setSelectedProfileId(profileId);
    setModelSaving(true);
    setModelError(false);
    setModelFeedback("");
    try {
      const response = await fetch("/api/model-profiles", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ selectedProfileId: profileId }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "识别模型切换失败");
      setModelFeedback(`已选择 ${profile?.displayName ?? "识别模型"}，之后加入队列的试卷将使用它`);
    } catch (error) {
      setSelectedProfileId(previousProfileId);
      setModelError(true);
      setModelFeedback(error instanceof Error ? error.message : "识别模型切换失败");
    } finally {
      setModelSaving(false);
    }
  }

  async function ensureModelReady(profileId?: string) {
    const response = await fetch("/api/model-profiles", { cache: "no-store" });
    const result = await response.json().catch(() => ({})) as ModelProfilesResponse;
    if (!response.ok) throw new Error(result.error ?? "无法读取模型配置");
    const selected = result.profiles?.find((profile) => profile.id === (profileId ?? result.selectedProfileId));
    if (!selected?.apiKeyMask) throw new Error("识题模型尚未配置 API Key，请先到“模型配置”填写并测试连接。");
  }

  /** 这份文件属于哪套、是什么角色（没组队也没选已有套就返回 null，后端沿用自动判定） */
  const groupFor = (fileNameValue: string): { setId?: string; setName?: string; declared?: boolean } | null => {
    if (targetSetId) return { setId: targetSetId, declared: true };
    const index = selectedFiles.findIndex((item) => item.name === fileNameValue);
    // 文件夹导入：文件夹/子文件夹名就是套名；手动导入：老师勾「这几份是同一套」。
    // 两种方式都只声明「它们是一套」，不再标谁是原卷/解析，角色识别后按内容判断。
    const folderLabel = index >= 0 ? fileFolders[index]?.trim() : "";
    if (folderLabel) return { setName: folderLabel, declared: true };
    const label = groupName.trim();
    if (!groupMode || !label || selectedFiles.length < 2) return null;
    return { setName: label, declared: true };
  };

  async function processFile(file: File, taskId: string, metadata: typeof sourceMeta, profileId?: string) {
    patchTask(taskId, { stage: "uploading", message: "正在保存原卷并整理试卷名称…" });
    const uploadUrl = `/api/documents?${new URLSearchParams({ subject: metadata.subject, stage: stageFromGrade(metadata.grade) })}`;
    let persistedDocumentId: string | undefined;
    try {
      const provisional = new FormData();
      // 文件夹导入时 file.name 可能带目录前缀（形如「文件夹/文件.docx」），
      // 直接上传会让后端把路径当文件名，扩展名也被截坏。统一改成最后的纯文件名。
      const cleanName = file.name.split("/").pop() || file.name;
      const uploadFile = cleanName === file.name ? file : new File([file], cleanName, { type: file.type, lastModified: file.lastModified });
      provisional.append("file", uploadFile);
      provisional.append("pageCount", "0");
      if (profileId) provisional.append("profileId", profileId);
      const group = groupFor(file.name);
      if (group) { if (group.setId) { provisional.append("paperSetId", group.setId); if (group.declared) provisional.append("paperSetMode", "folder"); } else if (group.setName) { provisional.append("paperSetName", group.setName); if (group.declared) provisional.append("paperSetMode", "folder"); } }
      const chosenRole = activeBatchRolesRef.current[fileRoleKey(file)];
      if (chosenRole === "paper" || chosenRole === "answer") provisional.append("sourceRole", chosenRole);
      Object.entries(metadata).forEach(([key, value]) => provisional.append(key, value));
      const provisionalResult = parseUploadResponse(await fetchUploadJson(uploadUrl, { method: "POST", body: provisional }));
      if (!provisionalResult.id) throw new Error("原卷预登记失败");
      if (provisionalResult.namingWarning) setNamingWarnings(previous => [...previous, `${file.name}：${provisionalResult.namingWarning}`]);
      if (provisionalResult.name) patchTask(taskId, { fileName: provisionalResult.name });
      const currentDocumentId = provisionalResult.id;
      persistedDocumentId = currentDocumentId;
      patchTask(taskId, { documentId: currentDocumentId });
      router.refresh();
      if (provisionalResult.status === "complete") {
        handOffTask(taskId);
        return;
      }
      if (provisionalResult.preparationQueued) {
        handOffTask(taskId);
        return;
      }
      const name = file.name.toLowerCase();
      if (name.endsWith(".docx") || name.endsWith(".doc")) throw new Error("导入 Word 需要后台文档处理服务，请使用 npm run local:python 启动。");
      if (file.type !== "application/pdf" && !name.endsWith(".pdf")) throw new Error("当前仅支持 PDF 或 Word（.docx / .doc）试卷。");
      await renderPdf(file, async (pageCount) => {
        patchTask(taskId, { pageCount, renderer: "pdf.js", stage: "uploading", message: `共 ${pageCount} 页，正在逐页渲染并安全保存…` });
        const original = new FormData();
        // 同预登记：PDF 走这条路上传时也要用纯文件名
        const pdfClean = file.name.split("/").pop() || file.name;
        original.append("file", pdfClean === file.name ? file : new File([file], pdfClean, { type: file.type, lastModified: file.lastModified }));
        original.append("pageCount", String(pageCount));
        const originalGroup = groupFor(file.name);
        if (originalGroup) { if (originalGroup.setId) { original.append("paperSetId", originalGroup.setId); if (originalGroup.declared) original.append("paperSetMode", "folder"); } else if (originalGroup.setName) { original.append("paperSetName", originalGroup.setName); if (originalGroup.declared) original.append("paperSetMode", "folder"); } }
        const pdfRole = activeBatchRolesRef.current[fileRoleKey(file)];
        if (pdfRole === "paper" || pdfRole === "answer") original.append("sourceRole", pdfRole);
        Object.entries(metadata).forEach(([key, value]) => original.append(key, value));
        const documentResult = await fetchUploadJson<{ id?: string }>(uploadUrl, { method: "POST", body: original });
        if (!documentResult.id) throw new Error("原卷保存失败");
        if (documentResult.id !== currentDocumentId) throw new Error("原卷登记与分页任务不一致");
        router.refresh();
      }, async (page, pageNumber, pageCount) => {
        const form = new FormData();
        form.append("page", page.blob, "page-" + pageNumber + ".jpg");
        form.append("pageNumber", String(pageNumber));
        form.append("width", String(page.width));
        form.append("height", String(page.height));
        const pageResult = await fetchUploadJson<{ id?: string }>("/api/documents/" + currentDocumentId + "/pages", { method: "POST", body: form });
        if (!pageResult.id) throw new Error(`第 ${pageNumber} 页保存失败`);
        patchTask(taskId, { completedPages: pageNumber, message: `页面证据已安全保存（${pageNumber}/${pageCount}）…` });
      });
      try {
        await ensureModelReady(profileId);
      } catch (error) {
        const message = (error instanceof Error ? error.message : "识题模型尚未配置") + " 原卷和分页图已经安全保存，请选择模型后开始识别。";
        await fetchUploadJson(`/api/documents/${currentDocumentId}`, {
          method: "PATCH", headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "awaiting_model", error: message }),
        });
        handOffTask(taskId);
        router.refresh();
        return;
      }
      await fetchUploadJson(`/api/documents/${currentDocumentId}/queue`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ retry: true, profileId }),
      });
      handOffTask(taskId);
      router.refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : "处理失败，请稍后再试";
      patchTask(taskId, { stage: "error", message });
      if (persistedDocumentId) {
        await fetch(`/api/documents/${persistedDocumentId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "failed", error: message }),
        }).catch(() => undefined);
      }
      router.refresh();
    }
  }

  async function processFiles(files: File[]) {
    if (!files.length || uploadDisabled) return false;
    if (files.length > MAX_IMPORT_BATCH_SIZE) { setFileError(`每批最多导入 ${MAX_IMPORT_BATCH_SIZE} 份试卷，请分批上传。`); return false; }
    setNamingWarnings([]);
    setBatchActive(true);
    const metadata = { ...sourceMeta };
    const batchProfileId = selectedProfileId || undefined;
    const batchProfile = modelProfiles.find((profile) => profile.id === batchProfileId);
    const queued = files.map((file) => ({ id: crypto.randomUUID(), file, fileName: file.name, metadata, profileId: batchProfileId }));
    try { await persistPendingUploads(queued); }
    catch { setBatchActive(false); setSelectedFiles(files); setFileError("浏览器无法保存待上传文件，请释放本地空间后重试；文件尚未开始上传。"); return false; }
    setRecoverable(queued);
    setImportNotice("");
    setTasks(queued.map((item) => ({
      id: item.id, fileName: item.file.name, stage: "idle" as Stage, message: "等待处理…", pageCount: 0, completedPages: 0,
      modelDisplayName: batchProfile?.displayName,
    })));
    const controller = createDynamicConcurrencyController(
      queued,
      browserPdfConcurrency(concurrencyRef.current),
      (item) => processFile(item.file, item.id, metadata, batchProfileId),
    );
    batchControllerRef.current = controller;
    try {
      await controller.promise;
    } finally {
      if (batchControllerRef.current === controller) batchControllerRef.current = null;
      setBatchActive(false);
    }
    return true;
  }

  async function resumePendingUploads() {
    if (batchActive || !recoverable.length) return;
    setBatchActive(true);
    const queued = [...recoverable];
    setTasks(queued.map(item => ({ id: item.id, fileName: item.fileName, stage: "idle", message: "等待恢复导入…", pageCount: 0, completedPages: 0 })));
    const controller = createDynamicConcurrencyController(queued, browserPdfConcurrency(concurrencyRef.current), item => processFile(new File([item.file], item.fileName, { type: item.file.type || "application/pdf" }), item.id, item.metadata, item.profileId));
    batchControllerRef.current = controller;
    try { await controller.promise; }
    finally { batchControllerRef.current = null; setBatchActive(false); }
  }

  /**
   * 处理「选择文件夹」：浏览器给的每个 File 都带 webkitRelativePath，
   * 形如「学考/2024年7月浙江省学考真题/2024年7月浙江省学考试卷.docx」。
   *
   * 规则（等价于用户提的「逐层打开直到看见文档，再用上一级文件夹名当套名」）：
   *   - 取文档所在目录名作为套名，同一目录下的文件归到同一套；
   *   - 若选中的文件夹顶层直接就是文档（没有子文件夹），用选中文件夹本身的名字；
   *   - 只收 PDF / Word，其它格式静默跳过，不打断整批导入。
   */
  function chooseFolder(fileList: FileList | null) {
    if (!fileList || batchActive || submitting) return;
    const all = Array.from(fileList);

    // 先把每一项整理成 { file, parts }：
    //   parts 是相对路径的各层，形如 [选中文件夹, 子文件夹?, 文件名]
    //   file 统一重命名成纯文件名，避免「文件夹/文件.docx」这种名字流到后端。
    type Entry = { file: File; parts: string[] };
    const entries: Entry[] = all.map((file) => {
      const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
      const parts = relative.split("/").filter(Boolean);
      const cleanName = parts.length ? parts[parts.length - 1] : file.name.split("/").pop() ?? file.name;
      const file_ = cleanName === file.name
        ? file
        : new File([file], cleanName, { type: file.type, lastModified: file.lastModified });
      return { file: file_, parts };
    });

    const docs = entries.filter((entry) => isPaperFile(entry.file));
    const skipped = entries.length - docs.length;
    if (!docs.length) {
      setFileError("这个文件夹里没有找到 PDF 或 Word 试卷。");
      return;
    }

    // 分套规则（用户确认）：
    //   - 文件在子文件夹里 → 直接父文件夹名 = 一套（每个子文件夹各一套）；
    //   - 文件直接在选中的文件夹里 → 选中的文件夹名 = 一套；
    //   - 单文件选择 → 仍按卷名生成套名。
    const folders = docs.map(({ file, parts }) => folderSetName(parts, file.name));

    chooseFiles(docs.map((entry) => entry.file), folders);
    if (skipped > 0) setFileError(`已忽略 ${skipped} 个非试卷文件（只导入 PDF / Word）。`);
  }

  /** added: 每份文件来自哪个套文件夹（文件夹导入时才有值）；单文件选择时为 null */
  function chooseFiles(files: File[], addedFolders: Array<string | null> = []) {
    if (batchActive || submitting) return;
    setFileError("");
    if (files.some(file => !isPaperFile(file))) {
      setFileError("仅支持 PDF 或 Word（.docx / .doc）试卷，请移除其他格式的文件后重新选择。");
      return;
    }
    const combined = [...selectedFiles];
    const combinedFolders = [...fileFolders];
    files.forEach((file, index) => {
      const existing = combined.findIndex(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified);
      if (existing >= 0) return;
      combined.push(file);
      combinedFolders.push(addedFolders[index] ?? null);
    });
    if (combined.length > MAX_IMPORT_BATCH_SIZE) { setFileError(`每批最多导入 ${MAX_IMPORT_BATCH_SIZE} 份试卷，请分批上传。`); return; }
    if (combined.some(file => file.size === 0)) { setFileError("文件为空，请选择有效的 PDF 或 Word 试卷。"); return; }
    if (combined.some(file => /\.docx?$/i.test(file.name) && file.size > MAX_WORD_BYTES)) { setFileError("单份 Word 文件不能超过 60 MB。"); return; }
    if (combined.some(file => file.size > 100 * 1024 * 1024)) { setFileError("单份原卷不能超过 100 MB，请压缩后上传。"); return; }
    setSelectedFiles(combined);
    setFileFolders(combinedFolders);
  }

  async function startImport() {
    if (!(importKind === "images" ? imagePages.length : selectedFiles.length) || uploadDisabled || submitting || imageBusy || modelError) return;
    setSubmitting(true);
    try {
      if (concurrencyDraftDirtyRef.current && !await applyConcurrency()) return;
      const files = importKind === "images" ? [await imagePaperFile(imagePages, imageTitle || imagePages[0].sourceName.replace(/\.[^.]+$/, ""))] : [...selectedFiles];
      activeBatchRolesRef.current = { ...fileRoles };
      setSelectedFiles([]);
      setFileFolders([]);
      setFileRoles({});
      setFileError("");
      const persisted = await processFiles(files);
      if (persisted && importKind === "images") { setImagePages([]); setImageTitle(""); }
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "导入失败，请重试");
    } finally { setSubmitting(false); }
  }

  function openDrawer() {
    if (!batchActive && !submitting) { setTasks([]); setImportNotice(""); }
    setModelLoading(true); setModelFeedback(""); setOpen(true);
  }
  const selectedModel = modelProfiles.find(profile => profile.id === selectedProfileId);
  const unconfiguredModel = !modelLoading && !modelError && !selectedModel?.apiKeyMask;
  const uploadInBrowser = batchActive || submitting;
  const selectedCount = importKind === "images" ? (imagePages.length ? 1 : 0) : selectedFiles.length;

  /** 套名从第一份文件名推：去掉扩展名和「试卷/全解析/答案/解析」等后缀，少让老师打字 */
  const suggestGroupName = (files: File[]) => {
    const first = files[0];
    return first ? paperSetName(first.name) : "";
  };

  // 选中的文件变了就更新套名建议（用户改过的套名不覆盖）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (selectedFiles.length === 0) {
        setGroupName("");
        lastGroupSuggestionRef.current = "";
        return;
      }
      const next = suggestGroupName(selectedFiles);
      setGroupName((current) => (!current || current === lastGroupSuggestionRef.current ? next : current));
      lastGroupSuggestionRef.current = next;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedFiles]);

  return <>
    {recoverable.length > 0 && !batchActive && <button className="wb-button" type="button" onClick={() => { setOpen(true); void resumePendingUploads(); }}>恢复未完成导入（{recoverable.length}）</button>}
    {uploadInBrowser && <button type="button" className="wb-button wb-quiet" onClick={openDrawer}><LoaderCircle size={14} className="spin" />正在导入 · {tasks.length}</button>}
    <button type="button" className="wb-button wb-primary" onClick={openDrawer}><Plus size={16} />导入试卷</button>
    <WorkbenchDialog open={open} className="wb-import-dialog" titleId="import-title" onClose={() => setOpen(false)}>
      <header className="wb-dialog-header"><div><h2 id="import-title">导入试卷</h2><p>上传 PDF、Word 或图片，识别后进入待审核列表</p></div><button type="button" className="wb-icon-button" aria-label="关闭导入" onClick={() => setOpen(false)}><X size={19} /></button></header>
      <div className="wb-dialog-body wb-import-layout">
        <section className="wb-import-settings" aria-labelledby="import-settings-title">
          <section className="wb-import-destination" aria-label="目标题库">
            <LibraryBig size={20} aria-hidden="true" /><div><span>目标题库</span><strong>{targetBank}</strong><p>如需更换，请关闭窗口后切换导航中的教学范围。</p></div>
          </section>
          <div className="wb-import-section-heading"><h3 id="import-settings-title">识别设置</h3></div>
        <fieldset className="wb-import-fields" disabled={uploadInBrowser}>
          <legend className="wb-sr-only">试卷信息</legend>
          <div className="wb-field"><label htmlFor="import-grade">年级</label><select id="import-grade" value={effectiveGrade} onChange={event => setUploadGrade(event.target.value)}>{gradesByStage[stage].map(grade => <option key={grade}>{grade}</option>)}</select></div>
          <div className="wb-field"><div className="wb-field-heading"><label htmlFor="import-model">识别模型</label><Link href="/settings/models">管理模型</Link></div>
            <select id="import-model" aria-label="选择识别模型" value={selectedProfileId} disabled={modelLoading || modelSaving || modelProfiles.length === 0} onChange={event => void selectModel(event.target.value)}>
              <option value="" disabled>{modelLoading ? "正在读取模型…" : modelProfiles.length ? "请选择识别模型" : "暂无可用模型"}</option>
              {modelProfiles.map(profile => <option value={profile.id} key={profile.id}>{profile.displayName}</option>)}
            </select>
            {modelFeedback && <p className={modelError ? "wb-field-error" : "wb-field-hint"} role="status">{modelFeedback}</p>}
            {unconfiguredModel && <p className="wb-field-hint">{selectedModel ? "当前模型尚未配置 API Key。" : modelProfiles.length ? "尚未选择识别模型。" : "尚未配置识别模型。"}可先上传并保存原卷，配置模型后在试卷详情继续识别。</p>}
          </div>
        </fieldset>
        <details className="wb-import-advanced">
          <summary>高级设置<span>识题规则 · 并行数量</span></summary>
          <div className="wb-field"><div className="wb-field-heading"><span>识题规则</span><Link href="/settings/skills">查看与定制</Link></div><p className="wb-field-hint">自动使用当前年级、学科已启用的个人规则；未设置时使用默认规则。{teachingProfile.textbook && `教材：${teachingProfile.textbook}`}</p></div>
        <div className="wb-field wb-concurrency"><div className="wb-field-heading"><label htmlFor="import-concurrency">并行试卷数</label><span>已应用 {appliedConcurrency} 份</span></div>
          <div className="wb-input-action"><input id="import-concurrency" aria-label="同时处理试卷数" type="number" inputMode="numeric" min="1" max={MAX_UPLOAD_CONCURRENCY} value={concurrencyDraft} onChange={event => { concurrencyDraftDirtyRef.current = true; setConcurrencyDraft(event.target.value); setConcurrencyFeedback(""); }} onKeyDown={event => { if (event.key === "Enter") void applyConcurrency(); }} /><button type="button" className="wb-button" disabled={concurrencySaving} onClick={() => void applyConcurrency()}>{concurrencySaving ? "应用中…" : "应用"}</button></div>
          <p className="wb-field-hint">同时识别 1–{MAX_UPLOAD_CONCURRENCY} 份试卷。模型限额较低时，请调小数量。</p>
          {concurrencyFeedback && <p role="status" className={concurrencyError ? "wb-field-error" : "wb-field-hint"}>{concurrencyFeedback}</p>}
          {queuePaused && <p className="wb-field-hint" title={queuePauseReason}>识别队列已暂停，可在“待处理”列表中继续。</p>}
          {(queueCounts.active > 0 || queueCounts.queued > 0) && <p className="wb-field-hint">处理中 {queueCounts.active} 份 · 等待 {queueCounts.queued} 份</p>}
        </div>
        </details>
        </section>
        <section className="wb-import-files" aria-labelledby="import-files-title">
          <div className="wb-import-section-heading"><h3 id="import-files-title">试卷文件</h3><p>批量添加试卷，确认文件后开始导入</p></div>
        <div className="wb-import-kind" role="group" aria-label="导入方式">
          <button type="button" className="wb-button" aria-pressed={importKind === "pdf"} disabled={uploadInBrowser || imageBusy} onClick={() => { setImportKind("pdf"); setFileError(""); }}>PDF / Word 试卷</button>
          <button type="button" className="wb-button" aria-pressed={importKind === "images"} disabled={uploadInBrowser || imageBusy} onClick={() => { setImportKind("images"); setFileError(""); }}>图片组卷</button>
        </div>
        {importKind === "images" ? <div className="wb-field wb-import-upload">
          <label htmlFor="image-paper-title">试卷名称</label><input id="image-paper-title" value={imageTitle} maxLength={160} placeholder="例如：九年级数学周练" disabled={uploadInBrowser || imageBusy} onChange={event => setImageTitle(event.target.value)} />
          <ImagePaperInput pages={imagePages} onChange={setImagePages} disabled={uploadInBrowser} onBusy={setImageBusy} onError={setFileError} />
          {fileError && <p role="alert" className="wb-field-error">{fileError}</p>}
        </div> : <div className="wb-field wb-import-upload"><span>PDF 或 Word 文件</span>
          <input ref={inputRef} className="wb-sr-only" type="file" multiple accept={PAPER_ACCEPT} aria-label="选择 PDF 或 Word 文件" disabled={uploadInBrowser} onChange={event => { chooseFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
          {/* 文件夹导入：用文件夹名当套名，避免「文件夹叫XX真题、文件叫XX试卷」裂成两套 */}
          <input
            ref={folderInputRef}
            className="wb-sr-only"
            type="file"
            multiple
            // @ts-expect-error webkitdirectory 是浏览器私有属性，React 类型里没有
            webkitdirectory="true"
            directory="true"
            aria-label="选择试卷文件夹"
            disabled={uploadInBrowser}
            onChange={event => { chooseFolder(event.target.files); event.target.value = ""; }}
          />
          <button type="button" className={`wb-drop-zone${dragging ? " dragging" : ""}`} disabled={uploadInBrowser} onClick={() => inputRef.current?.click()} onDragOver={event => { event.preventDefault(); if (!uploadInBrowser) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); chooseFiles(Array.from(event.dataTransfer.files)); }}>
            <UploadCloud size={26} /><strong>点击选择或拖放 PDF 或 Word（.docx / .doc）</strong><span>支持多选，每批最多 {MAX_IMPORT_BATCH_SIZE} 份</span>
          </button>
          {/* 整目录导入：套名直接取文件夹名，比逐份挑文件更省心 */}
          <div className="wb-folder-row">
            <button type="button" className="wb-folder-button" disabled={uploadInBrowser} onClick={() => folderInputRef.current?.click()}>
              <FolderOpen size={15} /> 选择整个文件夹
            </button>
            <span className="wb-folder-hint">文件夹名会成为套名；子文件夹各算一套，原卷/解析由识别内容自动判断</span>
          </div>
          {fileError && <p role="alert" className="wb-field-error">{fileError}</p>}
          <p className="wb-field-hint">PDF 最大 100 MB，Word 最大 60 MB。试卷名称会自动整理，识别进度可在工作台查看。</p>
          {selectedFiles.length > 0 && <div className="wb-file-selection"><div><strong>已选 {selectedFiles.length} 份</strong><button className="wb-text-button" type="button" disabled={uploadInBrowser} onClick={() => { setSelectedFiles([]); setFileFolders([]); setFileRoles({}); }}>清空</button></div><ul>{selectedFiles.map((file, index) => { const roleChoice = fileRoles[fileRoleKey(file)] ?? "auto"; return <li key={`${file.name}-${file.lastModified}`}><FileText size={16} /><span title={file.name}>{file.name}<small>{file.size >= 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.ceil(file.size / 1024))} KB`}</small></span><button type="button" className={`wb-role-chip ${roleChoice}`} disabled={uploadInBrowser} title="点击切换文件角色：自动判断 → 原卷 → 解析" onClick={() => cycleFileRole(file)}>{roleChoice === "answer" ? "解析" : roleChoice === "paper" ? "原卷" : "自动"}</button><button type="button" className="wb-icon-button" aria-label={`移除 ${file.name}`} disabled={uploadInBrowser} onClick={() => { setSelectedFiles(files => files.filter((_, i) => i !== index)); setFileFolders(list => list.filter((_, i) => i !== index)); }}><X size={15} /></button></li>; })}</ul>{paperSets.length > 0 && !fileFolders.some(Boolean) && <div className="wb-group-bar"><label className="wb-set-pick">归入已有套<select value={targetSetId} disabled={uploadInBrowser} onChange={(event) => { setTargetSetId(event.target.value); if (event.target.value) setGroupMode(false); }}><option value="">（不指定，自动配对）</option>{paperSets.map((set) => <option key={set.id} value={set.id}>{set.name}{set.fileCount ? ` · ${set.fileCount} 份` : ""}</option>)}</select></label></div>}{selectedFiles.length > 1 && !targetSetId && !fileFolders.some(Boolean) && <div className="wb-group-bar"><label><input type="checkbox" checked={groupMode} onChange={(event) => setGroupMode(event.target.checked)} /> 这几份是同一套</label>{groupMode && <label className="wb-group-name">套名<input value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="如 2026年4月嘉兴二模" /></label>}{groupMode && <span className="wb-group-hint">默认自动判断原卷/解析；非标准文件名可点击右侧「自动」手动切换</span>}</div>}</div>}
        </div>}
        {importNotice && <p className="wb-field-hint" role="status">{importNotice}</p>}
        {namingWarnings.length > 0 && <details className="wb-field-hint"><summary>{namingWarnings.length} 份试卷未能自动整理名称，已保留原名</summary><ul>{namingWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
        {tasks.length > 0 && <section className="wb-upload-tasks" aria-label="导入任务"><h3>导入任务 <span>{tasks.length}</span></h3>
          {uploadInBrowser && <p className="wb-field-hint">可关闭导入窗口查看列表；原卷上传完成前，请保持此页面打开。</p>}
          <div aria-live="polite">{tasks.map(task => <article key={task.id} className={task.stage === "error" ? "error" : ""}>
            {task.stage === "error" ? <AlertCircle size={16} /> : <LoaderCircle size={16} className="spin" />}
            <div><strong title={task.fileName}>{task.fileName}</strong><p>{task.message}</p>{task.documentId && <Link href={`/review/${task.documentId}`}>查看试卷</Link>}</div>
          </article>)}</div>
        </section>}
        </section>
      </div>
      <footer className="wb-dialog-footer"><span>目标：{targetBank} · {selectedCount ? importKind === "images" ? `${imagePages.length} 页图片合成 1 份试卷` : `已选 ${selectedCount} 份试卷` : uploadInBrowser ? "正在安全保存原卷…" : tasks.length ? "部分文件导入失败，请查看提示" : importNotice ? "后续进度请在试卷管理中查看" : "选择文件后开始导入"}</span><button type="button" className="wb-button" onClick={() => setOpen(false)}>{tasks.length || importNotice ? "关闭" : "取消"}</button><button type="button" className="wb-button wb-primary" disabled={!selectedCount || uploadDisabled || submitting || imageBusy || modelError || concurrencySaving} onClick={() => void startImport()}>{uploadInBrowser ? <LoaderCircle size={15} className="spin" /> : <UploadCloud size={15} />}{uploadInBrowser ? "导入中…" : "开始导入"}</button></footer>
    </WorkbenchDialog>
  </>;
}
