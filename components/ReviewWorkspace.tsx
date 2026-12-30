"use client";
import { useUndoDelete } from "./UndoDelete";

import Link from "next/link";
import { useRouter } from "next/navigation";
import "./review/review-workspace.css";
import { ReviewContentField } from "./review/ReviewContentField";
import { ReviewEditorSection } from "./review/ReviewEditorSection";
import { ReviewSetSwitcher } from "./review/ReviewSetSwitcher";
import NextImage from "next/image";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  ImageIcon,
  FileUp,
  Info,
  LoaderCircle,
  Maximize2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { remapAnalysisImages } from "../lib/analysis-images";
import { AnalysisWithImages } from "./AnalysisWithImages";
import { MathText } from "./MathText";
import type { BoundingBox, Question, QuestionType, QuestionWithSource, ReviewDocument, ReviewPage, ReviewSetContext } from "../lib/types";
import { typeLabels } from "../lib/question-labels";
import { stageFromGrade } from "../lib/education-taxonomy";
import { gradeMismatch } from "../lib/grade-from-filename";
import { answerImagesFromFile } from "../lib/client-answer-images";
import type { TagCatalogEntry } from "../lib/tag-catalog";
import { missingPositiveNumbers } from "../lib/document-integrity";
import { isValidQuestionNumber } from "../lib/question-number-source";
import { useReviewProgress } from "./review/useReviewProgress";
import { ReviewPending } from "./review/ReviewPending";
import { DocumentModelLogsButton } from "./review/DocumentModelLogsButton";
import { AiAnalyzePanel } from "./review/AiAnalyzePanel";
import { persistDirtyQuestionDrafts } from "../lib/review-draft-persistence";

const CropRecognizePanel = dynamic(
  () => import("./review/CropRecognizePanel").then((m) => m.CropRecognizePanel),
  { ssr: false },
);
const FigureRedraw = dynamic(
  () => import("./FigureRedraw").then((m) => m.FigureRedraw),
  { ssr: false },
);
const QuestionImageStudio = dynamic(
  () => import("./QuestionImageStudio").then((m) => m.QuestionImageStudio),
  { ssr: false },
);
const QuestionEditDialog = dynamic(
  () => import("./review/QuestionEditDialog").then((m) => m.QuestionEditDialog),
  { ssr: false },
);
import { aiReviewLabel, questionReviewContentKey, reconcileAiReview } from "../lib/question-ai-review";
import { describeWordSummary } from "../lib/word-mime";

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function ReviewKeyboardShortcuts({
  disabled,
  drawMode,
  onExitDraw,
  onMove,
  onApproveAndAdvance,
}: {
  disabled: boolean;
  drawMode: boolean;
  onExitDraw: () => void;
  onMove: (delta: -1 | 1) => void;
  onApproveAndAdvance: () => void;
}) {
  const callbacksRef = useRef({ onExitDraw, onMove, onApproveAndAdvance });
  useEffect(() => {
    callbacksRef.current = { onExitDraw, onMove, onApproveAndAdvance };
  });
  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if (disabled) return;
      const target = event.target as HTMLElement | null;
      const isEditingField = Boolean(target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable));
      if (event.key === "Escape" && drawMode) {
        event.preventDefault();
        callbacksRef.current.onExitDraw();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        callbacksRef.current.onApproveAndAdvance();
        return;
      }
      if (isEditingField || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        callbacksRef.current.onMove(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        callbacksRef.current.onMove(1);
      }
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [disabled, drawMode]);
  return null;
}

const CropPreview = memo(function CropPreview({ bbox, imageUrl }: { bbox: BoundingBox; imageUrl: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<{ url: string; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const draw = (image: HTMLImageElement) => {
      const canvas = canvasRef.current;
      if (!canvas || !image.naturalWidth || !image.naturalHeight || !bbox.width || !bbox.height) return;
      const sourceX = image.naturalWidth * bbox.x / 100;
      const sourceY = image.naturalHeight * bbox.y / 100;
      const sourceWidth = image.naturalWidth * bbox.width / 100;
      const sourceHeight = image.naturalHeight * bbox.height / 100;
      const targetHeight = Math.max(130, Math.round(440 * sourceHeight / sourceWidth));
      if (canvas.width !== 440) canvas.width = 440;
      if (canvas.height !== targetHeight) canvas.height = targetHeight;
      canvas.getContext("2d")?.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
    };
    const cached = imageRef.current;
    if (cached && cached.url === imageUrl && cached.img.complete && cached.img.naturalWidth) {
      draw(cached.img);
      return;
    }
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      imageRef.current = { url: imageUrl, img: image };
      draw(image);
    };
    image.src = imageUrl;
    return () => { cancelled = true; };
  }, [bbox, imageUrl]);
  return <canvas ref={canvasRef} className="crop-preview-canvas" />;
});

export function ReviewWorkspace({
  sourceDocument: initialDocument,
  pages,
  initialQuestions,
  initialActiveId,
  answerPages,
  setContext,
}: {
  sourceDocument: ReviewDocument;
  pages: ReviewPage[];
  initialQuestions: QuestionWithSource[];
  initialActiveId?: string;
  /** 同一套里解析文档的页面：供裁剪识别时对照/框选 */
  answerPages?: Array<{
    documentId: string;
    documentName: string;
    pages: Array<{ id: string; pageNumber: number; imageUrl: string; width: number; height: number }>;
  }>;
  /** 同套/同导入文件夹里的全部试卷：支持在审核页内直接切换 */
  setContext?: ReviewSetContext | null;
}) {
  const router = useRouter();
  const requestDelete = useUndoDelete();
  const [switchingPaper, setSwitchingPaper] = useState(false);
  const [questions, setQuestions] = useState(initialQuestions);
  const { sourceDocument, pageStates, setPageStates, job, setJob, recognition, setRecognition, newResultsAvailable, processorAvailable } = useReviewProgress(initialDocument, pages);
  const initialActive = initialQuestions.find((question) => question.id === initialActiveId)
    ?? initialQuestions.find((question) => question.status !== "approved")
    ?? initialQuestions[0];
  const [activeId, setActiveId] = useState(initialActive?.id ?? "");
  const [bigEditOpen, setBigEditOpen] = useState(false);
  const [imageStudioOpen, setImageStudioOpen] = useState(false);
  // 右侧编辑栏宽度：拖动左边缘调整，宽度变化时面板内字体按比例缩放。
  const [editorWidth, setEditorWidth] = useState(560);
  const widthDragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const widthRafRef = useRef<number | null>(null);
  const pendingWidthRef = useRef<number | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const pendingDrawBoxRef = useRef<typeof drawBox>(null);
  const boxDragRafRef = useRef<number | null>(null);
  const pendingBoxRef = useRef<BoundingBox | null>(null);

  function startWidthDrag(event: React.PointerEvent) {
    widthDragRef.current = { startX: event.clientX, startWidth: editorWidth };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }
  function onWidthDrag(event: React.PointerEvent) {
    if (!widthDragRef.current) return;
    const delta = widthDragRef.current.startX - event.clientX;
    pendingWidthRef.current = Math.round(Math.min(window.innerWidth * 0.62, Math.max(380, widthDragRef.current.startWidth + delta)));
    if (widthRafRef.current === null) {
      widthRafRef.current = window.requestAnimationFrame(() => {
        widthRafRef.current = null;
        if (pendingWidthRef.current !== null) setEditorWidth(pendingWidthRef.current);
      });
    }
  }
  function endWidthDrag() {
    widthDragRef.current = null;
    if (widthRafRef.current !== null) {
      window.cancelAnimationFrame(widthRafRef.current);
      widthRafRef.current = null;
    }
    if (pendingWidthRef.current !== null) {
      setEditorWidth(pendingWidthRef.current);
      pendingWidthRef.current = null;
    }
  }
  // 以 560px 为基准，0.82~1.15 之间缩放面板字号。
  const editorScale = Math.min(1.15, Math.max(0.82, editorWidth / 560));
  const ZOOM_MIN = 40;
  const ZOOM_MAX = 220;
  const ZOOM_DEFAULT = 82;
  const [currentPage, setCurrentPage] = useState(initialActive?.page ?? pages[0]?.pageNumber ?? 1);
  const [zoom, setZoom] = useState(ZOOM_DEFAULT);
  const zoomRef = useRef(ZOOM_DEFAULT);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  const pinchTimerRef = useRef<number | null>(null);
  const [saved, setSaved] = useState<false | "draft" | "approved">(false);
  const [saving, setSaving] = useState(false);
  const [editingContent, setEditingContent] = useState<"stem" | "options" | "answer" | "analysis" | null>(null);
  const [correctionsOpen, setCorrectionsOpen] = useState(false);
  const editorScrollRef = useRef<HTMLDivElement>(null);
  const [saveError, setSaveError] = useState("");
  const [bulkAction, setBulkAction] = useState<"approve" | "remove" | null>(null);
  // 只看需要人工确认的题：解析清楚、AI 已自动入库的直接跳过，减少无谓翻阅。
  const [onlyNeedsReview, setOnlyNeedsReview] = useState(false);
  const [bulkNotice, setBulkNotice] = useState("");
  // 已入库题重新审核前必须二次确认：先移出题库，审核后不会自动重新入库。
  const [requeueConfirmOpen, setRequeueConfirmOpen] = useState(false);
  const [aiReviewNotice, setAiReviewNotice] = useState("");
  const [showUnapprovedSummary, setShowUnapprovedSummary] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [addingQuestion, setAddingQuestion] = useState(false);
  const [deletingQuestion, setDeletingQuestion] = useState(false);
  const [boxMode, setBoxMode] = useState<"region" | "asset">("region");
  // 裁剪识别面板是否展开
  const [cropPanelOpen, setCropPanelOpen] = useState(false);
  // 解析页预览：解析文档不再删除，审核时要能翻看原解析图对照
  const [showAnswerPages, setShowAnswerPages] = useState(false);
  // 「画新框给 AI 识别」模式：在页面上按住拖出一个矩形，松手直接送识别。
  // 与「图片修正」的拖动已有框是两套交互，互不干扰。
  const [drawMode, setDrawMode] = useState(false);
  // docId 用来区分「原卷第 1 页」和「解析第 1 页」——它们页码相同但内容不同
  const [drawBox, setDrawBox] = useState<{ page: number; docId: string; bbox: BoundingBox } | null>(null);
  const drawRef = useRef<null | { page: number; docId: string; startX: number; startY: number; rect: DOMRect }>(null);
  // 画完的框（送给裁剪识别；可能有多块，用于跨页）
  const [cropRegions, setCropRegions] = useState<Array<{ page: number; docId: string; bbox: BoundingBox }>>([]);
  const answerStageRef = useRef<HTMLDivElement>(null);
  const [activeAssetId, setActiveAssetId] = useState("");
  const [newTag, setNewTag] = useState("");
  const [tagCatalog, setTagCatalog] = useState<TagCatalogEntry[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [documentMeta, setDocumentMeta] = useState({
    subject: sourceDocument.subject, grade: sourceDocument.grade, year: sourceDocument.year ? String(sourceDocument.year) : "",
    examType: sourceDocument.examType ?? "", region: sourceDocument.region ?? "", textbook: sourceDocument.textbook ?? "", school: sourceDocument.school ?? "",
  });
  const [detailMessage, setDetailMessage] = useState("");
  const [answerImporting, setAnswerImporting] = useState(false);
  const [answerImportMessage, setAnswerImportMessage] = useState("");
  const answerInputRef = useRef<HTMLInputElement>(null);
  const analysisInputRef = useRef<HTMLTextAreaElement>(null);
  const [dirtyQuestionIds, setDirtyQuestionIds] = useState<Set<string>>(() => new Set());
  const sourceStageRef = useRef<HTMLDivElement>(null);

  // 触控板双指捏合缩放（macOS Chromium/Electron 发 ctrlKey+wheel；Safari 发 gesturechange）
  // 锚定鼠标指针位置，只缩放原卷与解析页，不影响左右栏界面。
  useEffect(() => {
    const stages = [sourceStageRef.current, showAnswerPages ? answerStageRef.current : null].filter(
      (el): el is HTMLDivElement => Boolean(el),
    );
    if (!stages.length) return;

    const applyZoomAround = (stage: HTMLDivElement, nextRaw: number, clientX: number, clientY: number) => {
      const prev = zoomRef.current;
      const next = clamp(Math.round(nextRaw * 10) / 10, ZOOM_MIN, ZOOM_MAX);
      if (Math.abs(next - prev) < 0.05) return;
      const rect = stage.getBoundingClientRect();
      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      const contentX = stage.scrollLeft + relX;
      const contentY = stage.scrollTop + relY;
      const ratio = next / prev;

      stage.classList.add("is-pinching");
      if (pinchTimerRef.current !== null) window.clearTimeout(pinchTimerRef.current);
      pinchTimerRef.current = window.setTimeout(() => {
        for (const el of stages) el.classList.remove("is-pinching");
      }, 180);

      zoomRef.current = next;
      setZoom(next);
      window.requestAnimationFrame(() => {
        const prevBehavior = stage.style.scrollBehavior;
        stage.style.scrollBehavior = "auto";
        stage.scrollLeft = Math.max(0, contentX * ratio - relX);
        stage.scrollTop = Math.max(0, contentY * ratio - relY);
        stage.style.scrollBehavior = prevBehavior;
      });
    };

    const cleanups: Array<() => void> = [];
    for (const stage of stages) {
      let gestureBaseZoom = zoomRef.current;
      const onWheel = (event: WheelEvent) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        const delta = clamp(event.deltaY, -24, 24);
        const factor = Math.exp(-delta * 0.012);
        applyZoomAround(stage, zoomRef.current * factor, event.clientX, event.clientY);
      };
      const onGestureStart = (event: Event) => {
        event.preventDefault();
        gestureBaseZoom = zoomRef.current;
      };
      const onGestureChange = (event: Event) => {
        event.preventDefault();
        const ge = event as Event & { scale?: number; clientX?: number; clientY?: number };
        if (typeof ge.scale !== "number" || !Number.isFinite(ge.scale)) return;
        const rect = stage.getBoundingClientRect();
        applyZoomAround(
          stage,
          gestureBaseZoom * ge.scale,
          ge.clientX ?? rect.left + rect.width / 2,
          ge.clientY ?? rect.top + rect.height / 2,
        );
      };
      stage.addEventListener("wheel", onWheel, { passive: false });
      stage.addEventListener("gesturestart", onGestureStart, { passive: false });
      stage.addEventListener("gesturechange", onGestureChange, { passive: false });
      cleanups.push(() => {
        stage.removeEventListener("wheel", onWheel);
        stage.removeEventListener("gesturestart", onGestureStart);
        stage.removeEventListener("gesturechange", onGestureChange);
      });
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
      if (pinchTimerRef.current !== null) {
        window.clearTimeout(pinchTimerRef.current);
        pinchTimerRef.current = null;
      }
    };
  }, [showAnswerPages]);
  const pageRefs = useRef(new Map<number, HTMLDivElement>());
  const scrollUnlockTimerRef = useRef<number | null>(null);
  const scrollSyncRafRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const dragRef = useRef<null | { mode: "move" | "resize"; page: number; x: number; y: number; box: BoundingBox }>(null);
  const reviewBusy = saving || Boolean(bulkAction) || addingQuestion || deletingQuestion || switchingPaper;
  const activeIndex = useMemo(() => {
    const idx = questions.findIndex((question) => question.id === activeId);
    return idx >= 0 ? idx : 0;
  }, [questions, activeId]);
  const active = questions[activeIndex];
  const activeAsset = boxMode === "asset"
    ? active?.assets.find((asset) => asset.id === activeAssetId)
    : undefined;
  const activeRegion = active?.regions.find((region) => region.page === currentPage);
  const editableBox = activeAsset?.bbox ?? activeRegion?.bbox;
  const currentPageInfo: ReviewPage | undefined = pageStates.find((page) => page.pageNumber === currentPage) ?? pageStates.at(0);
  const activeAssetPageInfo = activeAsset
    ? pageStates.find((page) => page.pageNumber === activeAsset.page)
    : undefined;
  const {
    approvedCount,
    unapprovedQuestions,
    needReviewCount,
    answeredUnapprovedCount,
    missingQuestionNumbers,
    invalidQuestionNumbers,
  } = useMemo(() => {
    let approved = 0;
    let needReview = 0;
    let answeredUnapproved = 0;
    const unapproved: QuestionWithSource[] = [];
    const numbers: string[] = [];
    const invalid: string[] = [];
    for (const question of questions) {
      numbers.push(question.number);
      if (!isValidQuestionNumber(question.number)) invalid.push(question.number);
      if (question.status === "approved") {
        approved += 1;
      } else {
        unapproved.push(question);
        if (
          question.answer.trim().length > 0
          && !question.extractionIssues?.length
          && !question.missingImages?.length
        ) {
          answeredUnapproved += 1;
        }
      }
      if (question.status !== "approved" || question.needsHumanReview) {
        needReview += 1;
      }
    }
    return {
      approvedCount: approved,
      unapprovedQuestions: unapproved,
      needReviewCount: needReview,
      answeredUnapprovedCount: answeredUnapproved,
      missingQuestionNumbers: missingPositiveNumbers(numbers),
      invalidQuestionNumbers: invalid,
    };
  }, [questions]);
  const navigableQuestions = useMemo(
    () => (onlyNeedsReview
      ? questions.filter((question) => question.status !== "approved" || question.needsHumanReview)
      : questions),
    [onlyNeedsReview, questions],
  );
  const answerPageTotal = useMemo(
    () => (answerPages ?? []).reduce((sum, doc) => sum + doc.pages.length, 0),
    [answerPages],
  );
  const cropRecognizePages = useMemo(
    () => [
      ...pageStates.map((page) => ({ id: page.id, pageNumber: page.pageNumber, imageUrl: page.imageUrl, width: page.width, height: page.height, documentName: sourceDocument.name, documentId: sourceDocument.id, isPrimaryPaper: true })),
      ...(answerPages ?? []).flatMap((doc) => doc.pages.map((page) => ({ id: page.id, pageNumber: page.pageNumber, imageUrl: page.imageUrl, width: page.width, height: page.height, documentName: doc.documentName, documentId: doc.documentId }))),
    ],
    [pageStates, sourceDocument.name, sourceDocument.id, answerPages],
  );
  useEffect(() => () => {
    if (scrollSyncRafRef.current !== null) window.cancelAnimationFrame(scrollSyncRafRef.current);
    if (scrollUnlockTimerRef.current !== null) window.clearTimeout(scrollUnlockTimerRef.current);
  }, []);
  const questionsByPage = useMemo(() => {
    const map = new Map<number, QuestionWithSource[]>();
    for (const question of questions) {
      const seen = new Set<number>();
      for (const region of question.regions) {
        if (seen.has(region.page)) continue;
        seen.add(region.page);
        const list = map.get(region.page);
        if (list) list.push(question);
        else map.set(region.page, [question]);
      }
    }
    return map;
  }, [questions]);
  const gradeSuggestion = gradeMismatch(sourceDocument.name, documentMeta.grade);
  const progress = questions.length ? Math.round(approvedCount / questions.length * 100) : 0;
  const incompletePages = useMemo(() => pageStates.filter((page) => page.extractionStatus !== "complete"), [pageStates]);
  const failedPages = useMemo(() => pageStates.filter((page) => page.extractionStatus === "failed"), [pageStates]);
  const missingSourcePageCount = Math.max(0, sourceDocument.pageCount - pageStates.length);
  const unexpectedSourcePageCount = Math.max(0, pageStates.length - sourceDocument.pageCount);
  const documentReadyForReview = missingSourcePageCount === 0 && unexpectedSourcePageCount === 0 && incompletePages.length === 0 && missingQuestionNumbers.length === 0 && invalidQuestionNumbers.length === 0;
  const integrityMessage = missingSourcePageCount
    ? `原卷声明 ${sourceDocument.pageCount} 页，但目前只保存了 ${pageStates.length} 页。请重新上传同一 PDF 补齐，现有识别结果会保留。`
    : unexpectedSourcePageCount
      ? `原卷声明 ${sourceDocument.pageCount} 页，但保存了 ${pageStates.length} 页。请重新上传并核对 PDF 页数。`
    : incompletePages.length
      ? `还有 ${incompletePages.length} 页尚未识别完成，暂不能审核入库。`
      : missingQuestionNumbers.length
        ? `题号不连续，缺少第 ${missingQuestionNumbers.join("、")} 题。请补题或重新识别对应页面后再审核。`
        : invalidQuestionNumbers.length
          ? `存在非法题号 ${invalidQuestionNumbers.join("、")}，请改为从 1 开始、不带前导零的阿拉伯数字。`
        : "";

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const page = pageRefs.current.get(initialActive?.page ?? 1);
      const wrapper = page?.closest<HTMLElement>(".exam-page-wrap");
      if (wrapper) sourceStageRef.current?.scrollTo({ top: Math.max(0, wrapper.offsetTop - 8), behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialActive?.page]);

  useEffect(() => {
    const params = new URLSearchParams({ subject: documentMeta.subject || "数学", stage: stageFromGrade(documentMeta.grade) });
    fetch(`/api/tag-catalog?${params}`, { cache: "no-store" }).then(async (response) => {
      const result = await response.json() as { tags?: TagCatalogEntry[] };
      if (response.ok && result.tags) setTagCatalog(result.tags);
    }).catch(() => undefined);
  }, [documentMeta.grade, documentMeta.subject]);


  useEffect(() => {
    function deleteSelectedBox(event: KeyboardEvent) {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (!active || reviewBusy || !correctionsOpen) return;
      if (activeAsset) {
        event.preventDefault();
        const assetId = activeAsset.id;
        setQuestions((items) => items.map((item) => item.id === active.id
          ? { ...item, assets: item.assets.filter((asset) => asset.id !== assetId), analysis: remapAnalysisImages(item.analysis, item.assets, item.assets.filter((asset) => asset.id !== assetId)) }
          : item));
        const remaining = active.assets.filter((asset) => asset.id !== assetId);
        if (remaining.length) setActiveAssetId(remaining[0].id);
        else setBoxMode("region");
        setDirtyQuestionIds((items) => items.has(active.id) ? items : new Set(items).add(active.id));
        setSaved(false);
        return;
      }
      if (activeRegion) {
        event.preventDefault();
        const regions = active.regions.filter((region) => region.page !== currentPage);
        const primary = regions[0];
        setQuestions((items) => items.map((item) => item.id === active.id
          ? { ...item, regions, page: primary?.page ?? item.page, bbox: primary?.bbox ?? item.bbox }
          : item));
        setDirtyQuestionIds((items) => items.has(active.id) ? items : new Set(items).add(active.id));
        setSaved(false);
      }
    }
    window.addEventListener("keydown", deleteSelectedBox);
    return () => window.removeEventListener("keydown", deleteSelectedBox);
  }, [active, activeAsset, activeRegion, currentPage, reviewBusy, correctionsOpen]);

  async function addManualQuestion(pageNumber = currentPage) {
    if (reviewBusy) return;
    setAddingQuestion(true);
    setSaveError("");
    setBulkNotice("");
    try {
      const response = await fetch(`/api/documents/${sourceDocument.id}/questions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ page: pageNumber }),
      });
      const result = await response.json().catch(() => ({})) as { question?: QuestionWithSource; error?: string };
      if (!response.ok || !result.question) {
        setSaveError(result.error ?? "手动补题失败");
        return;
      }
      setQuestions((items) => [...items, result.question!]);
      setActiveId(result.question.id);
      setCurrentPage(result.question.page);
      setActiveAssetId("");
      setBoxMode("region");
      setSaved(false);
      setCorrectionsOpen(false);
      setEditingContent(null);
      setAiReviewNotice("");
      setRequeueConfirmOpen(false);
      // 补题后自动开启自由框选识别模式，直接在左侧原卷拖框就能一键识别
      setCropRegions([]);
      setCropPanelOpen(true);
      setDrawMode(true);
    } finally {
      setAddingQuestion(false);
    }
  }

  async function deleteActiveQuestion() {
    if (!active || reviewBusy) return;
    const target = active;
    if (!await requestDelete(`第 ${target.number} 题${target.status === "approved" ? "（将同时从题库移除）" : ""}`)) return;
    setDeletingQuestion(true);
    setSaveError("");
    setBulkNotice("");
    try {
      const response = await fetch("/api/questions", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: [target.id] }),
      });
      const result = await response.json().catch(() => ({})) as { deleted?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? "删除题目失败");
      const currentIndex = questions.findIndex((item) => item.id === target.id);
      const remaining = questions.filter((item) => item.id !== target.id);
      setQuestions(remaining);
      const next = remaining[Math.min(Math.max(0, currentIndex), remaining.length - 1)];
      setActiveId(next?.id ?? "");
      if (next) setCurrentPage(next.page);
      setDirtyQuestionIds((ids) => {
        if (!ids.has(target.id)) return ids;
        const copy = new Set(ids);
        copy.delete(target.id);
        return copy;
      });
      setCropRegions([]);
      setDrawMode(false);
      setCropPanelOpen(false);
      setSaved(false);
      setBulkNotice(`已删除第 ${target.number} 题`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "删除题目失败");
    } finally {
      setDeletingQuestion(false);
    }
  }

  async function preparePages() {
    setRetrying(true); setSaveError("");
    try {
      const response = await fetch(`/api/documents/${sourceDocument.id}/prepare`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "分页任务提交失败");
      window.location.reload();
    } catch (error) { setSaveError(error instanceof Error ? error.message : "分页任务提交失败"); }
    finally { setRetrying(false); }
  }

  async function retryExtraction() {
    setRetrying(true);
    setSaveError("");
    try {
      const response = await fetch(`/api/documents/${sourceDocument.id}/queue`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ retry: true }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "重新加入识别队列失败");
      setJob({ status: "queued", lastError: null, nextAttemptAt: null });
      setRecognition({
        questionTotal: null,
        completedQuestionNumbers: [],
        completedQuestionCount: 0,
        percent: 0,
        phase: "queued",
        lastEventAt: null,
        message: "等待识别",
      });
      setPageStates((items) => items.map((page) => page.extractionStatus === "complete" ? page : { ...page, extractionStatus: "queued", extractionError: null, nextAttemptAt: null }));
      setRetrying(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "重新识别失败");
      setRetrying(false);
    }
  }

  const recognitionInProgress = ["queued", "processing", "retry_wait", "paused", "failed"].includes(job.status ?? "");
  const recognitionPhaseLabel = recognition.phase === "preparing"
    ? "正在本地准备图像"
    : recognition.phase === "thinking"
    ? "正在识别试卷"
    : recognition.phase === "receiving"
      ? "正在逐题接收并保存"
      : recognition.phase === "finalizing"
        ? "正在校验完整性"
        : recognition.phase === "retry_wait"
          ? "等待自动重试"
          : ["error", "failed"].includes(recognition.phase)
            ? "识别失败"
            : recognition.phase === "paused"
              ? "识别已暂停"
              : "正在准备识别";

  if (!active || !currentPageInfo || recognitionInProgress) {
    return <ReviewPending sourceDocument={sourceDocument} currentPageInfo={currentPageInfo} recognition={recognition} job={job} recognitionPhaseLabel={recognitionPhaseLabel} retrying={retrying} retryExtraction={retryExtraction} addManualQuestion={addManualQuestion} saveError={saveError} processorAvailable={processorAvailable} preparePages={preparePages} setContext={setContext} />;
  }

  const displayReview = reconcileAiReview(active.aiReview, active);
  const canRequeueApproved = active.status === "approved" && (displayReview?.status === "issues" || displayReview?.status === "stale");
  const staleReviewMessage = active.status === "approved"
    ? "这份 AI 结论对应的是修改前的内容；答案或解析改动后需要重新核对。点「移出题库并重新审核」会先把题目移出题库再重新审核（不会改动答案、解析和配图，也不会自动重新入库）。"
    : "这份 AI 结论对应的是修改前的内容；答案或解析改动后需要重新核对，点「重新检查」即可（不会改动答案）。";

  function patchActive(patch: Partial<Question>) {
    if (reviewBusy) return;
    setQuestions((items) => items.map((item) => {
      if (item.id !== active.id) return item;
      const next = { ...item, ...patch, analysis: patch.analysis ?? (patch.assets ? remapAnalysisImages(item.analysis, item.assets, patch.assets) : item.analysis) };
      if (item.aiReview && questionReviewContentKey(item) !== questionReviewContentKey(next)) next.aiReview = { ...item.aiReview, status: "stale" };
      return next;
    }));
    markQuestionDirty(active.id);
    setSaved(false);
  }

  function markQuestionDirty(questionId: string) {
    setDirtyQuestionIds((items) => items.has(questionId) ? items : new Set(items).add(questionId));
  }

  function patchBox(box: BoundingBox) {
    if (activeAsset) {
      patchActive({ assets: active.assets.map((asset) => asset.id === activeAsset.id ? { ...asset, bbox: box } : asset) });
    } else {
      const regions = active.regions.map((region) => region.page === currentPage ? { ...region, bbox: box } : region);
      const primary = regions[0];
      if (primary) patchActive({ regions, page: primary.page, bbox: primary.bbox });
    }
  }

  function addQuestionRegion(pageNumber: number) {
    setCorrectionsOpen(true);
    const targetPage = pageStates.find((page) => page.pageNumber === pageNumber);
    if (!targetPage) return;
    const existing = active.regions.find((region) => region.page === pageNumber);
    if (existing) {
      setCurrentPage(pageNumber);
      setBoxMode("region");
      return;
    }
    const regionPages = active.regions.map((region) => region.page);
    const beforeFirstPage = regionPages.length > 0 && pageNumber < Math.min(...regionPages);
    const bbox: BoundingBox = !regionPages.length
      ? { x: 8, y: 8, width: 84, height: 36 }
      : beforeFirstPage
      ? { x: 8, y: 55, width: 84, height: 38 }
      : { x: 8, y: 6, width: 84, height: 42 };
    const regions = [...active.regions, { page: pageNumber, bbox }].sort((left, right) => left.page - right.page);
    const primary = regions[0];
    patchActive({ regions, page: primary.page, bbox: primary.bbox });
    setCurrentPage(pageNumber);
    setBoxMode("region");
    setSaveError("");
  }

  function addManualAsset(role: "question" | "answer" = "question", page = currentPage) {
    setCorrectionsOpen(true);
    const regionBox = active.regions.find((region) => region.page === page)?.bbox ?? active.bbox;
    const width = Math.max(3, regionBox.width * .5);
    const height = Math.max(3, regionBox.height * .5);
    const asset = {
      id: crypto.randomUUID(),
      kind: "figure" as const,
      role,
      label: `${role === "answer" ? "答案图" : "题图"} ${active.assets.length + 1}`,
      page,
      bbox: {
        x: clamp(regionBox.x + (regionBox.width - width) / 2, 0, 100 - width),
        y: clamp(regionBox.y + (regionBox.height - height) / 2, 0, 100 - height),
        width,
        height,
      },
    };
    patchActive({ assets: [...active.assets, asset] });
    setActiveAssetId(asset.id);
    setBoxMode("asset");
    showPage(page);
  }

  function removeActiveAsset() {
    if (!activeAsset) return;
    const remainingAssets = active.assets.filter((asset) => asset.id !== activeAsset.id);
    patchActive({ assets: active.assets.filter((asset) => asset.id !== activeAsset.id) });
    if (remainingAssets.length) {
      setActiveAssetId(remainingAssets[0].id);
      showPage(remainingAssets[0].page);
    }
    else setBoxMode("region");
  }

  function removeActiveRegion() {
    if (!activeRegion) return;
    const regions = active.regions.filter((region) => region.page !== currentPage);
    const primary = regions[0];
    patchActive({ regions, page: primary?.page ?? active.page, bbox: primary?.bbox ?? active.bbox });
  }

  function showPage(pageNumber: number, behavior: ScrollBehavior = "smooth") {
    setCurrentPage(pageNumber);
    programmaticScrollRef.current = true;
    if (scrollUnlockTimerRef.current !== null) window.clearTimeout(scrollUnlockTimerRef.current);
    window.requestAnimationFrame(() => {
      const page = pageRefs.current.get(pageNumber);
      const stage = sourceStageRef.current;
      const wrapper = page?.closest<HTMLElement>(".exam-page-wrap");
      if (stage && wrapper) stage.scrollTo({ top: Math.max(0, wrapper.offsetTop - 8), behavior });
      scrollUnlockTimerRef.current = window.setTimeout(() => {
        programmaticScrollRef.current = false;
        scrollUnlockTimerRef.current = null;
      }, behavior === "smooth" ? 600 : 0);
    });
  }

  function syncCurrentPageFromScroll() {
    if (programmaticScrollRef.current || scrollSyncRafRef.current !== null) return;
    scrollSyncRafRef.current = window.requestAnimationFrame(() => {
      scrollSyncRafRef.current = null;
      if (programmaticScrollRef.current) return;
      const stage = sourceStageRef.current;
      if (!stage) return;
      const top = stage.getBoundingClientRect().top + 24;
      let nearest = -1;
      let distance = Number.POSITIVE_INFINITY;
      for (const [pageNumber, element] of pageRefs.current) {
        const candidateDistance = Math.abs(element.getBoundingClientRect().top - top);
        if (candidateDistance < distance) {
          distance = candidateDistance;
          nearest = pageNumber;
        }
      }
      if (nearest >= 0) setCurrentPage((prev) => (prev === nearest ? prev : nearest));
    });
  }

  function beginDrag(event: React.PointerEvent, mode: "move" | "resize") {
    if (!editableBox || reviewBusy || !correctionsOpen) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { mode, page: currentPage, x: event.clientX, y: event.clientY, box: { ...editableBox } };
    pageRefs.current.get(currentPage)?.setPointerCapture(event.pointerId);
  }

  /** 开始画框（原卷页）：rect 直接从被点的元素取，避免依赖页码查 ref */
  /** 开始画框（通用）：docId 区分原卷/解析，各自独立坐标 */
  function beginDrawOnPage(event: React.PointerEvent, pageNumber: number, docId: string, element?: HTMLElement) {
    if (!drawMode) return;
    if (event.button !== 0) return;
    const target = element ?? (event.currentTarget as HTMLElement);
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    event.preventDefault();
    event.stopPropagation();
    drawRef.current = { page: pageNumber, docId, startX: event.clientX, startY: event.clientY, rect };
    setDrawBox({ page: pageNumber, docId, bbox: { x: 0, y: 0, width: 0, height: 0 } });
    target.setPointerCapture?.(event.pointerId);
  }

  /** 拖动中：按起始矩形算相对位置（不依赖 ref 查表，滚动时也准），用 rAF 合批防掉帧 */
  function moveDraw(event: React.PointerEvent) {
    const drag = drawRef.current;
    if (!drag) return;
    const { rect } = drag;
    const toX = (clientX: number) => clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
    const toY = (clientY: number) => clamp(((clientY - rect.top) / rect.height) * 100, 0, 100);
    const x1 = toX(drag.startX);
    const y1 = toY(drag.startY);
    const x2 = toX(event.clientX);
    const y2 = toY(event.clientY);
    pendingDrawBoxRef.current = {
      page: drag.page,
      docId: drag.docId,
      bbox: { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) },
    };
    if (drawRafRef.current === null) {
      drawRafRef.current = window.requestAnimationFrame(() => {
        drawRafRef.current = null;
        if (pendingDrawBoxRef.current) setDrawBox(pendingDrawBoxRef.current);
      });
    }
  }

  /** 松手：框太小就丢弃，否则加入待识别列表；若是手动补的新题，同步更新本题原卷范围 */
  function endDraw() {
    if (drawRafRef.current !== null) {
      window.cancelAnimationFrame(drawRafRef.current);
      drawRafRef.current = null;
    }
    const drag = drawRef.current;
    const box = pendingDrawBoxRef.current ?? drawBox;
    pendingDrawBoxRef.current = null;
    drawRef.current = null;
    setDrawBox(null);
    if (!drag || !box) return;
    if (box.bbox.width < 2 || box.bbox.height < 2) return;
    const nextRegions = [...cropRegions, box];
    setCropRegions(nextRegions);
    setCropPanelOpen(true);
    if (active && box.docId === "paper" && (active.stem === "请在此输入题干" || !active.stem.trim())) {
      const paperBoxes = nextRegions.filter((item) => item.docId === "paper").map((item) => ({ page: item.page, bbox: item.bbox }));
      if (paperBoxes.length) {
        patchActive({ page: paperBoxes[0].page, bbox: paperBoxes[0].bbox, regions: paperBoxes });
      }
    }
  }

  function moveDrag(event: React.PointerEvent) {
    const drag = dragRef.current;
    const rect = drag ? pageRefs.current.get(drag.page)?.getBoundingClientRect() : undefined;
    if (!drag || !rect) return;
    const dx = (event.clientX - drag.x) / rect.width * 100;
    const dy = (event.clientY - drag.y) / rect.height * 100;
    pendingBoxRef.current = drag.mode === "move"
      ? {
          ...drag.box,
          x: clamp(drag.box.x + dx, 0, 100 - drag.box.width),
          y: clamp(drag.box.y + dy, 0, 100 - drag.box.height),
        }
      : {
          ...drag.box,
          width: clamp(drag.box.width + dx, 3, 100 - drag.box.x),
          height: clamp(drag.box.height + dy, 3, 100 - drag.box.y),
        };
    if (boxDragRafRef.current === null) {
      boxDragRafRef.current = window.requestAnimationFrame(() => {
        boxDragRafRef.current = null;
        if (pendingBoxRef.current) patchBox(pendingBoxRef.current);
      });
    }
  }

  async function persistQuestionDraft(question: QuestionWithSource, status: Question["status"] = question.status) {
    const draft = {
      ...question,
      status,
      needsHumanReview: status === "approved" ? false : question.needsHumanReview,
    };
    const response = await fetch("/api/questions/" + encodeURIComponent(question.id), {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(draft),
    });
    const result = await response.json().catch(() => ({})) as { error?: string; question?: QuestionWithSource };
    if (!response.ok) throw new Error(`第 ${question.number} 题保存失败：${result.error ?? "请稍后重试"}`);
    return result.question ?? draft;
  }

  function clearPersistedDraftFlags(questionIds: string[]) {
    const persisted = new Set(questionIds);
    setDirtyQuestionIds((items) => new Set(Array.from(items).filter((id) => !persisted.has(id))));
  }

  async function saveQuestion(approve = false, options?: { advanceNext?: boolean }) {
    if (saving || bulkAction) return;
    if (approve && !documentReadyForReview) { setSaveError(integrityMessage); return; }
    setSaving(true);
    setSaved(false);
    setSaveError("");
    setAiReviewNotice("");
    setRequeueConfirmOpen(false);
    const nextStatus = approve ? "approved" : !documentReadyForReview && active.status === "approved" ? "needs_attention" : active.status;
    try {
      const savedQuestion = await persistQuestionDraft(active, nextStatus);
      const updatedList = questions.map((item) => item.id === active.id ? savedQuestion : item);
      setQuestions(updatedList);
      clearPersistedDraftFlags([active.id]);
      setSaved(approve ? "approved" : "draft");
      if (approve && options?.advanceNext) {
        const currentIndex = updatedList.findIndex((item) => item.id === active.id);
        const nextCandidate = updatedList.slice(currentIndex + 1).find((item) => item.status !== "approved")
          ?? updatedList.slice(0, currentIndex).find((item) => item.status !== "approved")
          ?? updatedList[currentIndex + 1];
        if (nextCandidate && nextCandidate.id !== active.id) {
          setImageStudioOpen(false);
          setCorrectionsOpen(false);
          setEditingContent(null);
          setNewTag("");
          editorScrollRef.current?.scrollTo({ top: 0 });
          setActiveId(nextCandidate.id);
          setActiveAssetId("");
          setBoxMode("region");
          showPage(nextCandidate.page);
        }
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function retryAiReview(requeueApproved = false) {
    if (saving || bulkAction) return;
    setSaving(true); setSaveError(""); setAiReviewNotice(""); setRequeueConfirmOpen(false);
    if (requeueApproved) setAiReviewNotice(`正在将第 ${active.number} 题移出题库并重新审核，请稍候…`);
    try {
      const dirty = dirtyQuestionIds.has(active.id);
      const savedQuestion = dirty ? await persistQuestionDraft(active) : active;
      // Saving changed content already launches its own review. Do not pay for a duplicate call.
      // A requeue must still call the endpoint so an approved question is moved out of the bank first.
      if (!requeueApproved && dirty && savedQuestion.aiReview?.token !== active.aiReview?.token
        && savedQuestion.aiReview?.status !== "pending" && savedQuestion.aiReview?.status !== "stale") {
        setQuestions(items => items.map(item => item.id === active.id ? savedQuestion : item));
        clearPersistedDraftFlags([active.id]);
        return;
      }
      const response = await fetch(`/api/questions/${encodeURIComponent(active.id)}/ai-review`, {
        method: "POST",
        ...(requeueApproved ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ requeueApproved: true }) } : {}),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; aiReview?: Question["aiReview"]; needsHumanReview?: boolean; status?: Question["status"] };
      if (!response.ok) throw new Error(result.error ?? (requeueApproved ? "移出题库并重新审核失败" : "自动检查失败"));
      setQuestions(items => items.map(item => item.id === active.id ? { ...savedQuestion, ...result } : item));
      clearPersistedDraftFlags([active.id]);
      if (requeueApproved) {
        setSaved(false);
        setAiReviewNotice(result.status === "approved"
          ? `第 ${active.number} 题已完成重新审核（${aiReviewLabel(result.aiReview)}）。`
          : `已将第 ${active.number} 题移出题库并重新审核（${aiReviewLabel(result.aiReview)}）；题目尚未重新入库，请核对后手动入库。`);
      }
    } catch (error) {
      if (requeueApproved) setAiReviewNotice("");
      setSaveError(error instanceof Error ? error.message : requeueApproved ? "移出题库并重新审核失败" : "自动检查失败");
    }
    finally { setSaving(false); }
  }

  function selectQuestion(question: QuestionWithSource, targetPage = question.page) {
    if (saving || bulkAction) return;
    setImageStudioOpen(false);
    setSaved(false);
    setCorrectionsOpen(false);
    setEditingContent(null);
    setNewTag("");
    editorScrollRef.current?.scrollTo({ top: 0 });
    setActiveId(question.id);
    setActiveAssetId("");
    setBoxMode("region");
    showPage(targetPage);
    setSaveError("");
    setAiReviewNotice("");
    setRequeueConfirmOpen(false);
  }

  function switchPage(direction: -1 | 1) {
    if (reviewBusy) return;
    const index = pageStates.findIndex((page) => page.pageNumber === currentPage);
    const next = pageStates[clamp(index + direction, 0, pageStates.length - 1)];
    if (!next) return;
    showPage(next.pageNumber);
    setActiveAssetId("");
    setBoxMode("region");
    const firstQuestion = questions.find((question) => question.regions.some((region) => region.page === next.pageNumber));
    if (firstQuestion && firstQuestion.id !== active.id) selectQuestion(firstQuestion, next.pageNumber);
  }

  const moveByShortcut = (delta: -1 | 1) => {
    const list = navigableQuestions.length ? navigableQuestions : questions;
    const index = list.findIndex((item) => item.id === active.id);
    const next = index >= 0 ? list[index + delta] : list[0];
    if (next && next.id !== active.id) selectQuestion(next);
  };
  const approveAndAdvanceByShortcut = () => {
    if (!documentReadyForReview) { setSaveError(integrityMessage); return; }
    void saveQuestion(true, { advanceNext: true });
  };

  async function runBulkAction(action: "approve_without_review" | "approve_with_answers" | "remove_all_from_bank") {
    if (reviewBusy) return;
    const isApprove = action === "approve_without_review" || action === "approve_with_answers";
    if (isApprove && !documentReadyForReview) { setSaveError(integrityMessage); return; }
    if (action === "remove_all_from_bank" && !await requestDelete("将本试卷已入库题目移出题库（保留原卷、框选与审核记录）")) return;
    setBulkAction(isApprove ? "approve" : "remove");
    setSaveError("");
    setBulkNotice("");
    setAiReviewNotice("");
    setRequeueConfirmOpen(false);
    try {
      if (dirtyQuestionIds.size) {
        setBulkNotice(`正在先保存 ${dirtyQuestionIds.size} 道已修改题目的框选与内容…`);
        const persistedIds = await persistDirtyQuestionDrafts({
          questions,
          dirtyQuestionIds,
          persist: async (question) => { await persistQuestionDraft(question); },
        });
        clearPersistedDraftFlags(persistedIds);
      }
      const response = await fetch(`/api/documents/${sourceDocument.id}/questions/bulk`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; changed?: number; reviewRequired?: number; approvedIds?: string[] };
      if (!response.ok) throw new Error(result.error ?? `批量操作失败（HTTP ${response.status}）`);
      if (isApprove) {
        const approvedIds = new Set(result.approvedIds ?? []);
        setQuestions((items) => items.map((item) => approvedIds.has(item.id) ? { ...item, status: "approved", needsHumanReview: false } : item));
        setShowUnapprovedSummary(true);
        setBulkNotice(action === "approve_with_answers"
          ? `已将 ${result.changed ?? 0} 道有答案且无异常的题目一键入库${result.reviewRequired ? `；剩余 ${result.reviewRequired} 道仍需人工核查` : ""}`
          : `已入库 ${result.changed ?? 0} 道题目${result.reviewRequired ? `；另有 ${result.reviewRequired} 道需要人工核查` : ""}`);
      } else {
        setQuestions((items) => items.map((item) => item.status === "approved" ? { ...item, status: "pending" } : item));
        setShowUnapprovedSummary(false);
        setBulkNotice(`已将 ${result.changed ?? 0} 道题移出题库，题目和框选仍保留`);
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "批量操作失败");
    } finally {
      setBulkAction(null);
    }
  }

  async function addTag() {
    const tag = newTag.trim();
    if (!tag) return;
    if (!tagCatalog.some((item) => item.name === tag)) {
      const response = await fetch("/api/tag-catalog", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject: documentMeta.subject, stage: stageFromGrade(documentMeta.grade), name: tag }) });
      const result = await response.json().catch(() => ({})) as { tags?: TagCatalogEntry[]; error?: string };
      if (!response.ok) { setSaveError(result.error ?? "标签加入目录失败"); return; }
      if (result.tags) setTagCatalog(result.tags);
    }
    if (!active.tags.includes(tag)) patchActive({ tags: [...active.tags, tag] });
    setNewTag("");
  }

  async function saveDocumentDetails() {
    setDetailMessage("正在保存…");
    const response = await fetch(`/api/documents/${sourceDocument.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...documentMeta, year: documentMeta.year ? Number(documentMeta.year) : null }) });
    const result = await response.json().catch(() => ({})) as { error?: string };
    setDetailMessage(response.ok ? "试卷详情已保存" : result.error ?? "保存失败");
  }

  async function importAnswers(files: FileList | null) {
    if (!files?.length) return;
    setAnswerImporting(true); setAnswerImportMessage("正在准备答案页…");
    try {
      let totalMatches = 0;
      let lastMissing: string[] = [];
      const warningParts: string[] = [];
      for (const file of Array.from(files)) {
        const images = await answerImagesFromFile(file);
        let importId: string | undefined;
        for (let index = 0; index < images.length; index += 4) {
          const batch = images.slice(index, index + 4).map((dataUrl, offset) => ({ page: index + offset + 1, dataUrl }));
          setAnswerImportMessage(`正在匹配 ${file.name}：${Math.min(index + 4, images.length)} / ${images.length} 页…`);
          const response = await fetch(`/api/documents/${sourceDocument.id}/answers`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceName: file.name, images: batch, importId, final: index + 4 >= images.length }) });
          const result = await response.json().catch(() => ({})) as { error?: string; importId?: string; matches?: Array<{ id: string; answer: string; analysis: string }>; missingNumbers?: string[]; unknownNumbers?: string[]; lowConfidenceNumbers?: string[]; unmatchedNotes?: string[] };
          if (!response.ok) throw new Error(result.error ?? "答案匹配失败");
          importId = result.importId;
          totalMatches += result.matches?.length ?? 0;
          lastMissing = result.missingNumbers ?? lastMissing;
          if (result.unknownNumbers?.length) warningParts.push(`未找到题号 ${result.unknownNumbers.join("、")}`);
          if (result.lowConfidenceNumbers?.length) warningParts.push(`题号 ${result.lowConfidenceNumbers.join("、")} 尚未匹配，请核对`);
          if (result.unmatchedNotes?.length) warningParts.push(...result.unmatchedNotes);
          if (result.matches?.length) setQuestions((items) => items.map((question) => {
            const update = result.matches?.find((match) => match.id === question.id);
            return update ? { ...question, answer: update.answer || question.answer, analysis: update.analysis || question.analysis } : question;
          }));
        }
      }
      const missingText = lastMissing.length ? `；仍缺答案：${lastMissing.slice(0, 18).join("、")}${lastMissing.length > 18 ? "…" : ""}` : "；全部已匹配";
      const warningText = warningParts.length ? `；提示：${warningParts.slice(0, 3).join("；")}` : "";
      setAnswerImportMessage(`已匹配 ${totalMatches} 条答案${missingText}${warningText}`);
    } catch (error) { setAnswerImportMessage(error instanceof Error ? error.message : "答案导入失败"); }
    finally { setAnswerImporting(false); if (answerInputRef.current) answerInputRef.current.value = ""; }
  }

  async function switchSiblingPaper(targetDocumentId: string) {
    if (reviewBusy || targetDocumentId === sourceDocument.id) return;
    setSwitchingPaper(true);
    setSaveError("");
    try {
      if (dirtyQuestionIds.size > 0) {
        const persistedIds = await persistDirtyQuestionDrafts({
          questions,
          dirtyQuestionIds,
          persist: async (question) => { await persistQuestionDraft(question); },
        });
        clearPersistedDraftFlags(persistedIds);
      }
      router.push(`/review/${targetDocumentId}`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "切换试卷前保存草稿失败，请先保存后再切换");
      setSwitchingPaper(false);
    }
  }

  return (
    <div className="review-layout review-workspace">
      <ReviewKeyboardShortcuts
        disabled={reviewBusy || bigEditOpen || imageStudioOpen || requeueConfirmOpen}
        drawMode={drawMode}
        onExitDraw={() => { setDrawMode(false); setDrawBox(null); drawRef.current = null; }}
        onMove={moveByShortcut}
        onApproveAndAdvance={approveAndAdvanceByShortcut}
      />
      <header className="review-topbar no-print">
        <div className="review-title">
          <Link href="/" className="icon-btn" aria-label="返回"><ArrowLeft size={18} /></Link>
          <div><strong title={sourceDocument.name}>{sourceDocument.name}</strong><span>已提取 {questions.length} 题 · 当前 {activeIndex + 1} / {questions.length} · 已审核 {approvedCount} 题</span></div>
        </div>
        <div className="review-progress"><span>审核进度</span><div className="progress"><i style={{ width: progress + "%" }} /></div><b>{approvedCount} / {questions.length}</b></div>
        <div className="header-actions">
          <DocumentModelLogsButton documentId={sourceDocument.id} documentName={sourceDocument.name} documentError={sourceDocument.error} />
          <input ref={answerInputRef} hidden type="file" multiple accept="application/pdf,image/*" onChange={(event) => void importAnswers(event.target.files)} />
          {newResultsAvailable && <button className="btn btn-small" type="button" title="加载刚完成的识别结果" onClick={() => window.location.reload()}><RefreshCw size={14} /> 刷新结果</button>}
          {incompletePages.length > 0 && <button className="btn btn-small" type="button" disabled={retrying} onClick={() => void retryExtraction()}><RefreshCw size={14} /> {retrying ? "识别中…" : failedPages.length ? "重试整卷" : "继续整卷识别"}</button>}
          {answeredUnapprovedCount > 0 && <button className="btn btn-small" type="button" title={documentReadyForReview ? `将本卷 ${answeredUnapprovedCount} 道已有答案且无识别异常的待审题一键入库` : integrityMessage} disabled={saving || Boolean(bulkAction) || !documentReadyForReview} onClick={() => void runBulkAction("approve_with_answers")}><Check size={14} /> 有答案题入库 ({answeredUnapprovedCount})</button>}
          <button className="btn btn-small" type="button" title={documentReadyForReview ? "入库已通过检查的题目" : integrityMessage} disabled={saving || Boolean(bulkAction) || !documentReadyForReview} onClick={() => void runBulkAction("approve_without_review")}><Check size={14} /> {bulkAction === "approve" ? "入库中…" : "自动入库"}</button>
          <details className="review-more-menu">
            <summary className="btn btn-small"><MoreHorizontal size={15} /> 更多</summary>
            <div>
              <button type="button" disabled={answerImporting || approvedCount === 0} title={approvedCount === 0 ? "请先审核入库题目" : ""} onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); answerInputRef.current?.click(); }}><FileUp size={14} /><span><strong>{answerImporting ? "答案匹配中…" : "导入答案"}</strong><small>从答案 PDF 或图片匹配已入库题目</small></span></button>
              <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setDetailsOpen((value) => !value); }}><Info size={14} /><span><strong>试卷详情</strong><small>修改学科、年级、年份和来源信息</small></span></button>
              <button className="danger" type="button" disabled={reviewBusy} onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); void runBulkAction("remove_all_from_bank"); }}><Trash2 size={14} /><span><strong>{bulkAction === "remove" ? "正在移出…" : "全部移出题库"}</strong><small>保留识别内容，可稍后重新入库</small></span></button>
            </div>
          </details>
        </div>
      </header>

      <ReviewSetSwitcher
        setContext={setContext}
        currentDocumentId={sourceDocument.id}
        liveCounts={{ total: questions.length, approved: approvedCount }}
        busy={reviewBusy}
        onSwitch={switchSiblingPaper}
      />

      {(detailsOpen || answerImportMessage || bulkNotice) && <div className="review-notice-panel no-print">
        {detailsOpen && <div className="document-detail-editor"><label>学科<input value={documentMeta.subject} onChange={(event) => setDocumentMeta({ ...documentMeta, subject: event.target.value })} /></label><label>年级<input value={documentMeta.grade} onChange={(event) => setDocumentMeta({ ...documentMeta, grade: event.target.value })} />{gradeSuggestion && <button type="button" className="grade-suggest" title={`文件名写的是${gradeSuggestion.expected}，当前标的是${gradeSuggestion.actual}。点一下填入${gradeSuggestion.expected}，再保存详情。`} onClick={() => setDocumentMeta({ ...documentMeta, grade: gradeSuggestion.expected })}>文件名是{gradeSuggestion.expected}</button>}</label><label>年份<input type="number" value={documentMeta.year} onChange={(event) => setDocumentMeta({ ...documentMeta, year: event.target.value })} /></label><label>考试类型<input placeholder="如：中考 / 二模" value={documentMeta.examType} onChange={(event) => setDocumentMeta({ ...documentMeta, examType: event.target.value })} /></label><label>地区<input value={documentMeta.region} onChange={(event) => setDocumentMeta({ ...documentMeta, region: event.target.value })} /></label><label>教材版本<input placeholder="如：人教版 / 北师大版" value={documentMeta.textbook} onChange={(event) => setDocumentMeta({ ...documentMeta, textbook: event.target.value })} /></label><label>学校<input value={documentMeta.school} onChange={(event) => setDocumentMeta({ ...documentMeta, school: event.target.value })} /></label><button type="button" className="btn btn-primary btn-small" onClick={() => void saveDocumentDetails()}>保存详情</button>{detailMessage && <span>{detailMessage}</span>}</div>}
        {answerImportMessage && <p className={/失败|超过|无效/.test(answerImportMessage) ? "form-error" : "form-note"}>{answerImportMessage}</p>}
        {bulkNotice && <p className="form-note">{bulkNotice}</p>}
      </div>}
      {!documentReadyForReview && <div className="review-integrity-alert no-print"><AlertTriangle size={16} /><div><strong>完整性检查未通过，审核已暂停</strong><p>{integrityMessage}</p></div>{missingSourcePageCount > 0 && <Link href="/" className="btn btn-small">重新上传补齐</Link>}</div>}
      {initialDocument.wordImport && <div className="review-word-import no-print" role="note"><Info size={15} /><div><strong>Word 导入</strong><p>{describeWordSummary(initialDocument.wordImport)}</p>{initialDocument.wordImport.warnings.length > 0 && <ul>{initialDocument.wordImport.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}</div></div>}

      <div className="review-body">
        <aside className="question-rail no-print">
          <div className="rail-title"><span>本卷题目</span><b>{questions.length}</b></div>
          {needReviewCount > 0 && needReviewCount < questions.length && (
            <label className="rail-filter">
              <input type="checkbox" checked={onlyNeedsReview} onChange={(event) => setOnlyNeedsReview(event.target.checked)} />
              <span>只看需确认 <b>{needReviewCount}</b></span>
            </label>
          )}
          {showUnapprovedSummary && (
            <div className="unapproved-summary">
              <small>{unapprovedQuestions.length ? `未入库 ${unapprovedQuestions.length} 道，点击题号定位（橙色需复核）` : "本试卷题目已全部入库"}</small>
              {unapprovedQuestions.length > 0 && (
                <div>
                  {unapprovedQuestions.map((question) => (
                    <button
                      type="button"
                      key={question.id}
                      className={question.status === "needs_attention" ? "warning" : ""}
                      title={question.status === "needs_attention" ? `第 ${question.number} 题需要核查` : `第 ${question.number} 题尚未入库`}
                      onClick={() => selectQuestion(question)}
                    >{question.number}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          {navigableQuestions.map((question) => (
            <button type="button" key={question.id} aria-current={question.id === active.id ? "true" : undefined} aria-label={`第 ${question.number} 题 · ${typeLabels[question.type]} · ${question.status === "approved" ? "已入库" : question.needsHumanReview ? "待核查" : "待审核"}`} onClick={() => selectQuestion(question)} className={question.id === active.id ? "active" : ""}>
              <span className="question-number">{question.number}</span>
              <span><strong>{typeLabels[question.type]}</strong></span>
              {question.status === "approved" ? <Check size={14} className="status-ok" /> : question.status === "needs_attention" ? <AlertTriangle size={14} className="status-warn" /> : <i className="status-dot" />}
            </button>
          ))}
          {!questions.length && <p className="hint">本卷未提取到题目</p>}
          <button type="button" className="add-question" disabled={reviewBusy} onClick={() => void addManualQuestion()}>
            {addingQuestion ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}
            {addingQuestion ? "正在补题…" : "手动补一道题"}
          </button>
        </aside>

        <section className="source-panel">
          <div className="source-toolbar no-print">
            <div className="source-location">
              <span>原卷 · {currentPage} / {pageStates.length} 页</span>
              <button type="button" className="source-locate" onClick={() => showPage(active.page)}>定位本题</button>
              <button type="button" className={`source-locate${drawMode ? " active" : ""}`} onClick={() => { const next = !drawMode; setDrawMode(next); if (next) setCropPanelOpen(true); }}>
                <Crop size={13} /> {drawMode ? "退出自由框选" : "自由框选题目"}
              </button>
              {answerPageTotal > 0 && <button type="button" className={`source-locate${showAnswerPages ? " active" : ""}`} onClick={() => setShowAnswerPages((open) => !open)}>{showAnswerPages ? "隐藏解析页" : `查看解析页（${answerPageTotal}）`}</button>}
            </div>
            <div className="source-actions"><div className="zoom-control" aria-label="原卷缩放（支持触控板双指捏合）"><button type="button" aria-label="缩小原卷" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom(clamp(Math.round(zoom) - 10, ZOOM_MIN, ZOOM_MAX))}><ZoomOut size={15} /></button><button type="button" className="zoom-reset" aria-live="polite" title="点击重置为默认大小（支持触控板双指捏合缩放）" onClick={() => setZoom(ZOOM_DEFAULT)}>{Math.round(zoom)}%</button><button type="button" aria-label="放大原卷" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(clamp(Math.round(zoom) + 10, ZOOM_MIN, ZOOM_MAX))}><ZoomIn size={15} /></button></div></div>
          </div>
          {drawMode && (
            <div className="draw-banner no-print" role="status">
              <Crop size={14} />
              <span><b>自由框选第 {active.number} 题：</b>直接在下方原卷（或解析）页面上按住左键拖出矩形框，跨页可连画多块，画完点右侧「识别这块区域」</span>
              <button type="button" onClick={() => setDrawMode(false)}>退出框选</button>
            </div>
          )}
          <div ref={sourceStageRef} className="page-stage page-stage-continuous" style={{ display: "block" }} onScroll={syncCurrentPageFromScroll}>
            {pageStates.map((pageInfo, pageIndex) => {
              const questionsForPage = questionsByPage.get(pageInfo.pageNumber) ?? [];
              const assetsForPage = active.assets.filter((asset) => !asset.generatedKind && asset.page === pageInfo.pageNumber);
              const isCurrentPage = pageInfo.pageNumber === currentPage;
              return (
                <div className="exam-page-wrap" key={pageInfo.id} style={{ position: "relative", display: "flex", justifyContent: zoom > 100 ? "flex-start" : "center", margin: "0 auto 30px", paddingTop: 20 }}>
                  <span className="continuous-page-label">第 {pageInfo.pageNumber} 页</span>
                  <div
                    ref={(element) => { if (element) pageRefs.current.set(pageInfo.pageNumber, element); else pageRefs.current.delete(pageInfo.pageNumber); }}
                    className={`exam-page${isCurrentPage ? " current" : ""}${drawMode ? " drawing" : ""}`}
                    style={{ width: zoom + "%" }}
                    onClick={() => setCurrentPage(pageInfo.pageNumber)}
                    onPointerDown={(event) => beginDrawOnPage(event, pageInfo.pageNumber, "paper")}
                    onPointerMove={(event) => { moveDrag(event); moveDraw(event); }}
                    onPointerUp={() => { dragRef.current = null; endDraw(); }}
                    onPointerCancel={() => { dragRef.current = null; setDrawBox(null); drawRef.current = null; }}
                  >
                    <NextImage src={pageInfo.imageUrl} alt={`原试卷第 ${pageInfo.pageNumber} 页`} width={pageInfo.width} height={pageInfo.height} draggable={false} priority={pageIndex === 0} loading={pageIndex > 1 ? "lazy" : undefined} decoding="async" unoptimized />
                    {/* 正在拖出的框 */}
                    {drawBox?.page === pageInfo.pageNumber && drawBox.docId === "paper" && <div className="draw-box" style={{ left: drawBox.bbox.x + "%", top: drawBox.bbox.y + "%", width: drawBox.bbox.width + "%", height: drawBox.bbox.height + "%" }} />}
                    {/* 已画好、等待识别的框 */}
                    {cropRegions.filter((region) => region.page === pageInfo.pageNumber && region.docId === "paper").map((region, index) => (
                      <div key={`crop-${index}`} className="draw-box saved" style={{ left: region.bbox.x + "%", top: region.bbox.y + "%", width: region.bbox.width + "%", height: region.bbox.height + "%" }}>
                        <span>识别框 {index + 1}</span>
                        <button type="button" aria-label="移除这个识别框" onClick={(event) => { event.stopPropagation(); setCropRegions((regions) => regions.filter((item) => item !== region)); }}>×</button>
                      </div>
                    ))}
                    {questionsForPage.map((question) => {
                      const region = question.regions.find((item) => item.page === pageInfo.pageNumber)!;
                      return <button type="button" key={question.id} className={"question-box " + (question.id === active.id ? "active" : "")} style={{ left: region.bbox.x + "%", top: region.bbox.y + "%", width: region.bbox.width + "%", height: region.bbox.height + "%" }} onClick={(event) => { event.stopPropagation(); selectQuestion(question, pageInfo.pageNumber); }} aria-label={"第 " + question.number + " 题范围"}><span>Q{question.number}{question.regions.length > 1 ? ` · 跨${question.regions.length}页` : ""}</span></button>;
                    })}
                    {correctionsOpen && isCurrentPage && !activeAsset && activeRegion && editableBox && <div className="region-edit-box" style={{ left: editableBox.x + "%", top: editableBox.y + "%", width: editableBox.width + "%", height: editableBox.height + "%" }} onPointerDown={(event) => beginDrag(event, "move")}><span><Crop size={11} /> 拖动题框 · Del 删除</span><button type="button" className="resize-handle" onPointerDown={(event) => beginDrag(event, "resize")} aria-label="缩放题目范围" /></div>}
                    {assetsForPage.filter((asset) => !correctionsOpen || !isCurrentPage || asset.id !== activeAsset?.id).map((asset, index) => <button type="button" key={asset.id} className={`asset-box asset-box-passive role-${asset.role}`} style={{ left: asset.bbox.x + "%", top: asset.bbox.y + "%", width: asset.bbox.width + "%", height: asset.bbox.height + "%" }} onClick={(event) => { event.stopPropagation(); setCurrentPage(pageInfo.pageNumber); setCorrectionsOpen(true); setActiveAssetId(asset.id); setBoxMode("asset"); }} aria-label={`编辑${asset.role === "answer" ? "答案图" : "题图"} ${index + 1}`}><span><ImageIcon size={11} /> {asset.role === "answer" ? "答案图" : "题图"} {index + 1}</span></button>)}
                    {correctionsOpen && isCurrentPage && activeAsset?.page === pageInfo.pageNumber && editableBox && <div className={`asset-box role-${activeAsset.role}`} style={{ left: editableBox.x + "%", top: editableBox.y + "%", width: editableBox.width + "%", height: editableBox.height + "%" }} onPointerDown={(event) => beginDrag(event, "move")}><span><ImageIcon size={11} /> {activeAsset.role === "answer" ? "答案图" : "题图"} · Del 删除</span><button type="button" className="resize-handle" onPointerDown={(event) => beginDrag(event, "resize")} aria-label="缩放裁剪框" /></div>}
                  </div>
                </div>
              );
            })}
          </div>
          {/* 解析页：独立滚动区。以前塞在原卷同一个容器里，页码同步逻辑会互相打断，
              导致滚不动。这里单独一层，原卷和解析各滚各的。 */}
          {showAnswerPages && (
            <div className="answer-stage" ref={answerStageRef}>
              {(answerPages ?? []).map((doc) => (
                <section key={doc.documentId} className="answer-doc">
                  <header className="answer-doc-head">{doc.documentName.replace(/\.[a-z0-9]+$/i, "")} · 共 {doc.pages.length} 页</header>
                  {doc.pages.map((page) => (
                    <div className="answer-page-wrap" key={`answer-${page.id}`}>
                      <span className="answer-page-label">第 {page.pageNumber} 页</span>
                      <div
                        className={`answer-page-canvas${drawMode ? " drawing" : ""}`}
                        data-answer-page={page.pageNumber}
                        data-answer-doc={doc.documentId}
                        style={{ width: zoom + "%", maxWidth: "none" }}
                        onPointerDown={(event) => beginDrawOnPage(event, page.pageNumber, doc.documentId)}
                        onPointerMove={moveDraw}
                        onPointerUp={endDraw}
                        onPointerCancel={() => { setDrawBox(null); drawRef.current = null; }}
                      >
                        <NextImage src={page.imageUrl} alt={`${doc.documentName} 第 ${page.pageNumber} 页`} width={page.width} height={page.height} className="answer-page-image" draggable={false} loading="lazy" unoptimized />
                        {drawBox?.page === page.pageNumber && drawBox.docId === doc.documentId && <div className="draw-box" style={{ left: drawBox.bbox.x + "%", top: drawBox.bbox.y + "%", width: drawBox.bbox.width + "%", height: drawBox.bbox.height + "%" }} />}
                        {cropRegions.filter((region) => region.page === page.pageNumber && region.docId === doc.documentId).map((region, index) => (
                          <div key={`crop-${index}`} className="draw-box saved" style={{ left: region.bbox.x + "%", top: region.bbox.y + "%", width: region.bbox.width + "%", height: region.bbox.height + "%" }}>
                            <span>识别框 {index + 1}</span>
                            <button type="button" aria-label="移除这个识别框" onClick={(event) => { event.stopPropagation(); setCropRegions((regions) => regions.filter((item) => item !== region)); }}>×</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )}
          <div className="page-switch no-print"><button type="button" disabled={currentPage === pageStates[0]?.pageNumber} aria-label="上一页原卷" onClick={() => switchPage(-1)}><ChevronLeft size={15} /></button><span>第 {currentPage} 页 / 共 {pageStates.length} 页</span><button type="button" disabled={currentPage === pageStates.at(-1)?.pageNumber} aria-label="下一页原卷" onClick={() => switchPage(1)}><ChevronRight size={15} /></button></div>
        </section>

        <div
          className="editor-resizer no-print"
          role="separator"
          aria-label="拖动调整右侧面板宽度"
          aria-orientation="vertical"
          onPointerDown={startWidthDrag}
          onPointerMove={onWidthDrag}
          onPointerUp={endWidthDrag}
          onPointerCancel={endWidthDrag}
        ><span /></div>
        <aside
          className="editor-panel no-print"
          aria-label="题目审核面板"
          style={{ width: editorWidth, flex: `0 0 ${editorWidth}px`, ["--editor-scale" as string]: editorScale }}
        >
          <div className="editor-scroll" ref={editorScrollRef}>
          <fieldset className="editor-fields" disabled={saving || Boolean(bulkAction)}>
          <div className="editor-head">
            <div className="editor-title">
              <h2>审核第 {active.number} 题</h2>
              <button
                type="button"
                className="btn-delete-question"
                disabled={reviewBusy}
                title={`删除第 ${active.number} 题`}
                onClick={() => void deleteActiveQuestion()}
              >
                {deletingQuestion ? <LoaderCircle size={12} className="spin" /> : <Trash2 size={12} />}
                <span>{deletingQuestion ? "删除中…" : "删除本题"}</span>
              </button>
            </div>
            <div className="model-assessment" title="请核对题目后入库">
              <span className={active.needsHumanReview ? "needs-review" : "clear"}>{active.needsHumanReview ? <AlertTriangle size={12} /> : <Check size={12} />}{active.status === "approved" ? "已入库" : active.needsHumanReview ? "需人工核查" : "待审核 · 无需核查"}</span>
              <span className={`ai-review-state ${displayReview?.status === "passed" ? "clear" : "needs-review"}`}>{aiReviewLabel(displayReview)}</span>
            </div>
          </div>

          {/* 识别不准时：框选原卷/解析区域，重新交给模型识别 */}
          <div className="crop-panel-trigger">
            <button type="button" className={`btn btn-small${drawMode ? " active" : ""}`} onClick={() => { setCropPanelOpen(true); setDrawMode((on) => !on); }}>
              {drawMode ? "点击结束画框" : "画新框给 AI 识别"}
            </button>
            <button type="button" className={`btn btn-small${cropPanelOpen && !drawMode ? " active" : ""}`} onClick={() => { setCropPanelOpen((open) => !open); setDrawMode(false); }}>
              识别已有框{active.regions?.length ? `（${active.regions.length}）` : ""}
            </button>
          </div>
          {drawMode && <p className="draw-mode-hint">在下面任意一页上按住拖动，画出一个矩形 → 松手即加入待识别。跨页题就分别在第 1、2 页各画一块。</p>}
          {cropRegions.length > 0 && <div className="crop-region-bar">
            <span>已画 <b>{cropRegions.length}</b> 块{cropRegions.length > 1 ? "（会拼成一张图识别）" : ""}</span>
            <button type="button" className="btn btn-small" onClick={() => setCropRegions([])}>清空</button>
          </div>}
          {cropPanelOpen && (
            <CropRecognizePanel
              key={`${active.id}:${active.stem === "请在此输入题干" ? "manual" : "normal"}`}
              questionId={active.id}
              questionNumber={active.number}
              defaultMode={active.stem === "请在此输入题干" || !active.stem.trim() ? "question" : "analysis"}
              regions={cropRegions.length
                ? cropRegions.map((region) => ({ page: region.page, docId: region.docId, bbox: region.bbox }))
                : (active.regions ?? []).map((region) => ({ page: region.page, docId: "paper", bbox: region.bbox }))}
              pages={cropRecognizePages}
              onAdopt={(result) => {
                const paperBoxes = cropRegions.filter((item) => item.docId === "paper").map((item) => ({ page: item.page, bbox: item.bbox }));
                patchActive({
                  ...(result.type ? { type: result.type } : {}),
                  ...(result.stem ? { stem: result.stem } : {}),
                  ...(result.options ? { options: result.options } : {}),
                  ...(result.answer ? { answer: result.answer } : {}),
                  ...(result.analysis ? { analysis: result.analysis } : {}),
                  ...(paperBoxes.length ? { page: paperBoxes[0].page, bbox: paperBoxes[0].bbox, regions: paperBoxes } : {}),
                });
                markQuestionDirty(active.id);
                setCropPanelOpen(false);
                setCropRegions([]);
                setDrawMode(false);
              }}
              onClose={() => { setCropPanelOpen(false); setDrawMode(false); }}
            />
          )}

          {displayReview && displayReview.status !== "passed" && <section className="review-editor-section" aria-label="检查结果">
            <p>{displayReview.status === "issues" ? `请核查本题保存的文字和配图${displayReview.categories?.length ? `：${displayReview.categories.join("、")}` : "，发现可能存在问题"}。` : displayReview.status === "stale" ? staleReviewMessage : displayReview.error ?? aiReviewLabel(displayReview)}</p>
            {active.status !== "approved" && <button type="button" className="btn btn-small" disabled={saving || !documentReadyForReview} onClick={() => void retryAiReview()}>重新检查</button>}
            {canRequeueApproved && (requeueConfirmOpen ? (
              <div role="alert" aria-label="确认移出题库并重新审核">
                <p>确认将第 {active.number} 题移出题库并重新审核？题目会立即移出已入库状态，答案、解析和配图保持不变；重新审核完成后仍需你人工确认才会重新入库。</p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-small" disabled={saving || !documentReadyForReview} onClick={() => void retryAiReview(true)}>确认移出并重新审核</button>
                  <button type="button" className="btn btn-small" disabled={saving} onClick={() => setRequeueConfirmOpen(false)}>取消</button>
                </div>
              </div>
            ) : (
              <button type="button" className="btn btn-small" disabled={saving || !documentReadyForReview} onClick={() => setRequeueConfirmOpen(true)}>移出题库并重新审核</button>
            ))}
          </section>}
          {aiReviewNotice && <p className="form-note" role="status">{aiReviewNotice}</p>}

          <div className="two-fields">
            <label className="edit-field"><span>题号</span><input value={active.number} onChange={(event) => patchActive({ number: event.target.value })} /></label>
            <label className="edit-field"><span>题型</span><select value={active.type} onChange={(event) => {
              const nextType = event.target.value as QuestionType;
              const options = ["single", "multiple"].includes(nextType)
                ? (active.options?.length ? active.options : ["A", "B", "C", "D"].map((key) => ({ key, content: "" })))
                : [];
              patchActive({ type: nextType, options });
            }}>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>

          <section className="review-extraction" aria-label="题目内容">
            <h3><Sparkles size={14} /> 题目内容 <button type="button" className="qedit-open-btn" onClick={() => setBigEditOpen(true)}><Maximize2 size={12} /> 大窗编辑</button></h3>
          <ReviewContentField disabled={reviewBusy} label="题干" editing={editingContent === "stem"} onEdit={() => setEditingContent("stem")} onDone={() => setEditingContent(null)} preview={<MathText text={active.stem || "暂无题干，点击补充"} />}>
            <textarea aria-label="题干 LaTeX" rows={6} value={active.stem} onChange={(event) => patchActive({ stem: event.target.value })} />
          </ReviewContentField>
          {["single", "multiple"].includes(active.type) && <ReviewContentField disabled={reviewBusy} label="选项" editing={editingContent === "options"} onEdit={() => setEditingContent("options")} onDone={() => setEditingContent(null)} preview={<div className="review-option-preview">{(active.options ?? []).map(option => <div key={option.key}><b>{option.key}.</b><MathText text={option.content || "待补充"} /></div>)}</div>}>
            <div className="option-editor">

              {(active.options ?? []).map((option, index) => (
                <label key={option.key}><b>{option.key}</b><input value={option.content} onChange={(event) => patchActive({ options: active.options?.map((item, itemIndex) => itemIndex === index ? { ...item, content: event.target.value } : item) })} /></label>
              ))}
              <button type="button" className="btn btn-small" onClick={() => patchActive({ options: [...(active.options ?? []), { key: String.fromCharCode(65 + (active.options?.length ?? 0)), content: "" }] })}><Plus size={12} /> 添加选项</button>
            </div>
          </ReviewContentField>}
          <ReviewContentField
            disabled={reviewBusy}
            label="答案"
            editing={editingContent === "answer"}
            onEdit={() => setEditingContent("answer")}
            onDone={() => setEditingContent(null)}
            preview={
              active.type === "answer"
              && active.answer.trim().length >= 60
              && active.analysis.trim().length >= 60
              && active.answer.replace(/\s+/g, "") === active.analysis.replace(/\s+/g, "") ? (
                <div className="review-answer-mirror-note">
                  <span>解答题完整过程与下方「解析」一致（共 {active.answer.trim().length} 字），已折叠避免重复排版</span>
                  <small>点击可单独编辑简略答案或评分要点</small>
                </div>
              ) : (
                <MathText text={active.answer || "暂无答案，点击补充"} />
              )
            }
          >
            <textarea aria-label="答案 LaTeX" rows={3} value={active.answer} onChange={(event) => patchActive({ answer: event.target.value })} />
          </ReviewContentField>
          <ReviewContentField disabled={reviewBusy} label="解析" editing={editingContent === "analysis"} onEdit={() => setEditingContent("analysis")} onDone={() => setEditingContent(null)} preview={<AnalysisWithImages text={active.analysis || "暂无解析，点击补充"} assets={active.assets} renderAsset={(asset) => { const page = pages.find(p => p.pageNumber === asset.page); return page ? <CropPreview bbox={asset.bbox} imageUrl={page.imageUrl} /> : null; }} />}>
            <textarea ref={analysisInputRef} aria-label="解析 LaTeX" rows={6} value={active.analysis} onChange={(event) => patchActive({ analysis: event.target.value })} />
          <div className="analysis-image-inserts">{active.assets.filter(a => a.role === "answer").map((asset, index) => <button type="button" className="btn btn-small" key={asset.id} onClick={() => {
            const input = analysisInputRef.current;
            const start = input?.selectionStart ?? active.analysis.length;
            const end = input?.selectionEnd ?? start;
            patchActive({ analysis: active.analysis.slice(0, start) + `\n[[image:${index + 1}]]\n` + active.analysis.slice(end) });
          }}>插入答案图 {index + 1}</button>)}</div>
          </ReviewContentField>
          <AiAnalyzePanel
            key={active.id}
            questionId={active.id}
            draft={{ type: active.type, stem: active.stem, options: active.options ?? [], answer: active.answer, analysis: active.analysis }}
            onAdopt={(patch) => patchActive(patch)}
          />
          <div className="image-studio-entry">
            <button type="button" className="btn btn-small" onClick={() => setImageStudioOpen(true)}><ImageIcon size={13} /> 题目图片（裁剪 / AI 绘图 / 3D）</button>
            <small>{active.assets.length ? `已有 ${active.assets.length} 张图` : "还没有题图"}</small>
          </div>

          </section>
          </fieldset>
          </div>
          <fieldset className="review-editor-tools" disabled={reviewBusy}>
          <section className="review-knowledge-tags" aria-label="知识标签">
          <details className="tag-editor">
            <summary className="review-tags-heading"><span><Tag size={13} /> 知识标签</span><small>{active.tags.length} 个</small><ChevronRight size={13} className="tag-caret" /></summary>
            <div className="tag-list">{active.tags.map((tag) => <button key={tag} type="button" onClick={() => patchActive({ tags: active.tags.filter((item) => item !== tag) })}>{tag}<X size={11} /></button>)}</div>
            <div className="tag-suggestions">{tagCatalog.filter((item) => !active.tags.includes(item.name)).slice(0, 12).map((item) => <button type="button" key={item.name} onClick={() => patchActive({ tags: [...active.tags, item.name] })}>{item.name}{!item.isPreset && <i>自定义</i>}</button>)}</div>
            <div className="tag-input"><input list="controlled-tags" aria-label="添加知识标签" placeholder="选择或输入知识标签" value={newTag} onChange={(event) => setNewTag(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void addTag(); } }} /><datalist id="controlled-tags">{tagCatalog.map((item) => <option key={item.name} value={item.name} />)}</datalist><button type="button" aria-label="添加知识标签" onClick={() => void addTag()}><Plus size={14} /></button></div>
          </details>

          </section>
          {!!active.extractionIssues?.length && <section className="review-editor-section review-issues" aria-label="本题识别异常">
            <div role="alert" className="review-issues-line">
              <strong>第 {active.number} 题识别异常 · 待人工核对</strong>
              <details className="review-issues-detail">
                <summary>查看详情</summary>
                <div className="review-issues-body">
                  {active.extractionIssues.map((issue, index) => <p key={index}>{issue.message}</p>)}
                  {active.extractionIssues.some((issue) => issue.raw) && (
                    <details className="review-issues-raw"><summary>原始返回</summary>{active.extractionIssues.filter((issue) => issue.raw).map((issue, index) => <pre key={index} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 240, overflow: "auto" }}>{issue.raw}</pre>)}</details>
                  )}
                </div>
              </details>
              <button type="button" className="btn btn-small" onClick={() => patchActive({ extractionIssues: [], extractionIssuesResolved: true })}>已修正并核对</button>
            </div>
          </section>}
          <ReviewEditorSection id="review-image-corrections" title="图片修正" hint={active.missingImages?.length ? `${active.missingImages.length} 处待修正` : "手工调整"} open={correctionsOpen} onToggle={setCorrectionsOpen}>

            {!!active.missingImages?.length && <div role="alert">
              <p><strong>第 {active.number} 题仍有 {active.missingImages.length} 处图片需要人工补充或修正</strong></p>
              {active.missingImages.map((issue, index) => <div key={index}>
                <p>{issue.page ? `第 ${issue.page} 页` : "页码待确认"} · {issue.role === "answer" ? "答案图" : "题图"}：{issue.description}。{issue.reason}</p>
                {issue.page && <button type="button" className="btn btn-small" onClick={() => { addManualAsset(issue.role, issue.page!); }}>到第 {issue.page} 页补框</button>}
              </div>)}
              <button type="button" className="btn btn-small" onClick={() => patchActive({ missingImages: [], imageIssuesResolved: true })}>已补齐或确认无需图片（保存后生效）</button>
            </div>}
          <div className="cross-page-regions">
            <div><span>人工题目范围</span><small>{active.regions.length > 1 ? `跨 ${active.regions.length} 页` : active.regions.length ? "单页题目" : "尚未框选"}</small></div>
            <div className="region-chips">
              {active.regions.map((region) => (
                <button key={region.page} type="button" className={region.page === currentPage ? "active" : ""} onClick={() => { showPage(region.page); setBoxMode("region"); }}>第 {region.page} 页</button>
              ))}
              {!activeRegion && <button type="button" className="add-region-chip" onClick={() => addQuestionRegion(currentPage)}><Plus size={11} /> 框选第 {currentPage} 页</button>}
              {active.regions.length > 0 && Math.min(...active.regions.map((region) => region.page)) > (pageStates[0]?.pageNumber ?? 1) && <button type="button" className="add-region-chip" onClick={() => addQuestionRegion(Math.min(...active.regions.map((region) => region.page)) - 1)}><Plus size={11} /> 前一页</button>}
              {active.regions.length > 0 && Math.max(...active.regions.map((region) => region.page)) < (pageStates.at(-1)?.pageNumber ?? 1) && <button type="button" className="add-region-chip" onClick={() => addQuestionRegion(Math.max(...active.regions.map((region) => region.page)) + 1)}><Plus size={11} /> 后一页</button>}
            </div>
          </div>

            <div className="crop-card">
              <div className="box-mode-tabs">
                <button type="button" className={boxMode === "region" ? "active" : ""} onClick={() => setBoxMode("region")}><Crop size={12} /> 题目范围</button>
                {active.assets.filter((asset) => !asset.generatedKind).map((asset, index) => <button type="button" key={asset.id} className={activeAsset?.id === asset.id ? "active" : ""} onClick={() => { setActiveAssetId(asset.id); setBoxMode("asset"); showPage(asset.page); }}><ImageIcon size={12} /> {asset.role === "answer" ? "答案图" : "题图"} {index + 1}</button>)}
                <button type="button" className="add-asset" onClick={() => addManualAsset("question")}><Plus size={12} /> 新增题图</button>
                <button type="button" className="add-asset answer" onClick={() => addManualAsset("answer")}><Plus size={12} /> 新增答案图</button>
                {activeAsset && <button type="button" className="remove-asset" onClick={removeActiveAsset}><X size={12} /> 删除此图</button>}
                {!activeAsset && activeRegion && <button type="button" className="remove-asset" onClick={removeActiveRegion}><X size={12} /> 删除此题框</button>}
              </div>
              {editableBox && <div className="field-label"><span>{activeAsset ? <ImageIcon size={13} /> : <Crop size={13} />} {activeAsset ? `${activeAsset.role === "answer" ? "答案图" : "题图"}裁剪` : `第 ${currentPage} 页题目范围`}</span><b>可拖动调整</b></div>}
              {activeAsset && <>
                {activeAssetPageInfo && <CropPreview bbox={activeAsset.bbox} imageUrl={activeAssetPageInfo.imageUrl} />}
                <label className="asset-label-edit"><span>图片用途</span><select value={activeAsset.role} onChange={(event) => patchActive({ assets: active.assets.map((asset) => asset.id === activeAsset.id ? { ...asset, role: event.target.value as "question" | "answer" } : asset) })}><option value="question">题目图片（会进入试卷）</option><option value="answer">答案图片（仅进入解析卷）</option></select></label>
                <label className="asset-label-edit"><span>图片名称</span><input value={activeAsset.label} onChange={(event) => patchActive({ assets: active.assets.map((asset) => asset.id === activeAsset.id ? { ...asset, label: event.target.value } : asset) })} /></label>
                {activeAsset.kind === "figure" && (
                  <FigureRedraw
                    questionId={active.id}
                    assetId={activeAsset.id}
                    label={activeAsset.label || "题图"}
                    originalPreview={activeAssetPageInfo ? <CropPreview bbox={activeAsset.bbox} imageUrl={activeAssetPageInfo.imageUrl} /> : null}
                  />
                )}
              </>}
              {editableBox && <ReviewEditorSection title="高级裁剪参数" hint="百分比坐标"><div className="bbox-grid">
                {(["x", "y", "width", "height"] as const).map((key) => (
                  <label key={key}><span>{key === "width" ? "宽" : key === "height" ? "高" : key.toUpperCase()}</span><input type="number" min="0" max="100" step=".1" value={editableBox[key].toFixed(1)} onChange={(event) => patchBox({ ...editableBox, [key]: Number(event.target.value) })} /><i>%</i></label>
                ))}
              </div></ReviewEditorSection>}

            </div>

          </ReviewEditorSection>
          </fieldset>
          <footer className="review-editor-footer">
            {saveError && <p className="form-error" role="alert">{saveError}</p>}
            <div className="review-save-state" role="status">{saving ? "正在保存…" : saved === "approved" ? "已保存，审核通过" : saved === "draft" ? "修改已保存" : dirtyQuestionIds.has(active.id) ? "有未保存修改" : active.status === "approved" ? "本题已入库" : "校对后确认入库"}{Boolean(active.missingImages?.length) && <button type="button" onClick={() => { setCorrectionsOpen(true); window.requestAnimationFrame(() => document.getElementById("review-image-corrections")?.scrollIntoView({ block: "nearest" })); }}>待补图 {active.missingImages!.length} 处</button>}</div>
            <div className="review-save-actions">
              <button type="button" className="btn" disabled={saving || Boolean(bulkAction)} onClick={() => void saveQuestion()}>保存修改</button>
              <button type="button" className="btn btn-primary" disabled={saving || Boolean(bulkAction) || !documentReadyForReview} title={documentReadyForReview ? "保存修改并审核入库（⌘Enter / Ctrl+Enter 确认并下一题）" : integrityMessage} onClick={() => void saveQuestion(true)}>{saving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} 确认入库</button>
            </div>
            <div className="review-question-switch">
              <button type="button" disabled={saving || Boolean(bulkAction) || activeIndex <= 0} onClick={() => selectQuestion(questions[activeIndex - 1])}><ChevronLeft size={14} /> 上一题</button>
              <span title="快捷键：← / → 切换题目，⌘Enter / Ctrl+Enter 确认入库并跳下一题">{activeIndex + 1} / {questions.length}</span>
              <button type="button" disabled={saving || Boolean(bulkAction) || activeIndex >= questions.length - 1} onClick={() => selectQuestion(questions[activeIndex + 1])}>下一题 <ChevronRight size={14} /></button>
            </div>
            <p className="review-shortcut-hint">快捷键：← / → 切题 · ⌘Enter 确认并跳下一题</p>
          </footer>
        </aside>
      </div>
      {imageStudioOpen && (
        <QuestionImageStudio
          open={imageStudioOpen}
          onClose={() => setImageStudioOpen(false)}
          question={active}
          pages={pageStates}
          onInsert={(asset) => patchActive({ assets: [...active.assets.filter((item) => item.id !== asset.id), asset] })}
          onDelete={(assetId) => patchActive({ assets: active.assets.filter((item) => item.id !== assetId) })}
          onAdvancedCrop={() => {
            setImageStudioOpen(false);
            setCorrectionsOpen(true);
            window.requestAnimationFrame(() => document.getElementById("review-image-corrections")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
          }}
        />
      )}
      {bigEditOpen && (
        <QuestionEditDialog
          open={bigEditOpen}
          number={active.number}
          initial={{ stem: active.stem, answer: active.answer, analysis: active.analysis }}
          onClose={() => setBigEditOpen(false)}
          onConfirm={(fields) => patchActive({ stem: fields.stem, answer: fields.answer, analysis: fields.analysis })}
        />
      )}
    </div>
  );
}
