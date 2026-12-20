"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FigureBoard, type FigureBoardHandle } from "./FigureBoard";
import { Check, Compass, Crop, ImagePlus, LoaderCircle, RotateCcw, SlidersHorizontal, Sparkles, Trash2, X } from "lucide-react";
import type { BoundingBox, QuestionAsset, QuestionWithSource, ReviewPage } from "../lib/types";
import {
  evaluatePolyhedronView,
  findBestPolyhedronView,
  listSpaceSegments,
  renderFigureSvg,
  type FigureSpec,
} from "../lib/figure-vector";

type Props = {
  open: boolean;
  onClose: () => void;
  question: QuestionWithSource;
  pages: ReviewPage[];
  onInsert: (asset: QuestionWithSource["assets"][number]) => void;
  onDelete: (assetId: string) => void;
  onAdvancedCrop?: () => void;
  initialTab?: Tab;
};

type Tab = "reference" | "ai" | "gallery";
type Status = "idle" | "generating" | "saving";

const TABS: Array<{ id: Tab; title: string }> = [
  { id: "reference", title: "1. 裁参考图" },
  { id: "ai", title: "2. AI 生成图形" },
  { id: "gallery", title: "已有题图" },
];

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}

type PageLike = Pick<ReviewPage, "pageNumber">;
type StudioQuestion = Pick<QuestionWithSource, "assets" | "regions" | "page">;

function isUsablePageNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * 原卷题图资产所在页：只认非生成图（generatedKind 为空）的资产。
 * AI 生成的 vector / sculta / crop / jsxgraph 资产页可能是旧页或题目文字页，不能作为参考图初始页。
 */
export function originalAssetPage(asset: Pick<QuestionAsset, "page" | "generatedKind">): number | null {
  return !asset.generatedKind && isUsablePageNumber(asset.page) ? asset.page : null;
}

/**
 * 打开「题目图片」弹窗时的默认参考页：
 * 1. 优先本题已有原卷题图资产所在页（题图优先于答案图），如第16题文字在 page 2、配图资产在 page 3 时定位 page 3；
 * 2. 其次 regions[0].page → question.page → pages[0] → 1；
 * 3. 已生成资产（vector / sculta / crop / jsxgraph）不参与判断。
 * 传入 pages 时只接受真实存在的页码，避免页签页码与画面不一致。
 */
export function resolveInitialPage(question: StudioQuestion, pages: ReadonlyArray<PageLike>): number {
  const availablePages = pages.length ? new Set(pages.map((item) => item.pageNumber)) : null;
  const isAvailable = (value: number | null | undefined): value is number =>
    isUsablePageNumber(value) && (!availablePages || availablePages.has(value));

  const assetPages = question.assets
    .map((asset) => ({ asset, page: originalAssetPage(asset) }))
    .filter((entry): entry is { asset: QuestionAsset; page: number } => isAvailable(entry.page));
  const preferredAsset = assetPages.find((entry) => entry.asset.role === "question") ?? assetPages[0];
  if (preferredAsset) return preferredAsset.page;

  const regionPage = question.regions.map((region) => region.page).find((value) => isAvailable(value));
  if (regionPage !== undefined) return regionPage;

  if (isAvailable(question.page)) return question.page;
  return pages[0]?.pageNumber ?? 1;
}

/**
 * 缩略图 / 翻页切换参考页：换到新页并清空裁剪框，不把上一页的框带到新页；点击当前页时保持原框不动。
 */
export function resolvePageSwitch(currentPage: number, nextPage: number): { pageNumber: number; cropBox: BoundingBox } | null {
  if (!isUsablePageNumber(nextPage) || nextPage === currentPage) return null;
  return { pageNumber: nextPage, cropBox: { x: 0, y: 0, width: 0, height: 0 } };
}

async function ensureDataUrl(url: string) {
  if (!url || url.startsWith("data:")) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error("参考图读取失败");
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("参考图读取失败"));
    reader.readAsDataURL(blob);
  });
}

async function cropImage(url: string, box: BoundingBox) {
  const image = new Image();
  image.src = url;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("原图加载失败"));
  });
  const left = Math.round(image.naturalWidth * box.x / 100);
  const top = Math.round(image.naturalHeight * box.y / 100);
  const width = Math.max(1, Math.round(image.naturalWidth * box.width / 100));
  const height = Math.max(1, Math.round(image.naturalHeight * box.height / 100));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(image, left, top, width, height, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

export function QuestionImageStudio({ open, onClose, question, pages, onInsert, onDelete, onAdvancedCrop, initialTab }: Props) {
  const hasPages = pages.length > 0;
  const defaultTab: Tab = initialTab ?? (hasPages ? "reference" : "ai");
  const [tab, setTab] = useState<Tab>(defaultTab);
  const [pageNumber, setPageNumber] = useState(() => resolveInitialPage(question, pages));
  const [cropBox, setCropBox] = useState<BoundingBox>({ x: 0, y: 0, width: 0, height: 0 });
  const [referenceUrl, setReferenceUrl] = useState("");
  const [referenceLabel, setReferenceLabel] = useState("");
  const [description, setDescription] = useState("");
  const [drawing, setDrawing] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [spec, setSpec] = useState<FigureSpec | null>(null);
  const [svg, setSvg] = useState("");
  const [caption, setCaption] = useState("");
  const [model, setModel] = useState("");
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<FigureBoardHandle>(null);
  const lastGeneratedRef = useRef("");
  const thumbsRef = useRef<HTMLDivElement>(null);
  const activeThumbRef = useRef<HTMLButtonElement>(null);

  const sourceAssets = useMemo(() => question.assets.filter((asset) => !asset.generatedKind && asset.url), [question.assets]);
  const page = pages.find((item) => item.pageNumber === pageNumber) ?? pages[0];
  const activePageNumber = page?.pageNumber ?? pageNumber;
  const isPlanar = Boolean(spec && ["triangle", "axes", "conic"].includes(spec.template));
  const is3dEditable = Boolean(spec && ["polyhedron", "cuboid", "pyramid"].includes(spec.template));

  const liveSvg = useMemo(() => {
    if (!spec || isPlanar) return svg;
    try {
      return renderFigureSvg({ ...spec, caption: caption || undefined }).svg;
    } catch {
      return svg;
    }
  }, [spec, isPlanar, caption, svg]);

  const viewMetrics = useMemo(() => {
    if (!spec || spec.template !== "polyhedron") return null;
    return evaluatePolyhedronView(spec);
  }, [spec]);

  const segmentItems = useMemo(() => {
    if (!spec) return [];
    if (spec.template !== "polyhedron" && !(spec.template === "cuboid" && (spec.spaceSegments?.length ?? 0) > 0)) return [];
    return listSpaceSegments(spec);
  }, [spec]);

  useEffect(() => {
    if (!open) return;
    setError(""); setNotice(""); setSpec(null); setSvg(""); setCaption(""); setModel(""); setDescription("");
    // 优先定位到本题已有原卷题图资产所在页（Word 导入时题目文字页与配图页常常不同），其次才用 regions[0].page / question.page / 第一页。
    setPageNumber(resolveInitialPage(question, pages));
    // 不预填系统框：Word 导入的题目坐标常常不准，预填反而会框到别的题。
    // 让老师直接在原卷上拖一个框。
    setCropBox({ x: 0, y: 0, width: 0, height: 0 });
    // 不从旧的题图自动取参考：旧题图可能裁错题（实际遇到过）。
    // 默认展示原卷整页，让老师自己框题目和配图；无原卷页（如从题库直接插图）时直接进入 AI 生成页。
    setReferenceUrl("");
    setReferenceLabel("");
    setTab(initialTab ?? (pages.length > 0 ? "reference" : "ai"));
  }, [open, question.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 切页后把当前页缩略图滚进可视区（窄屏横向滚动）；缩略图条在正常文档流中，不覆盖裁剪画布。
  useEffect(() => {
    if (!open || tab !== "reference") return;
    const container = thumbsRef.current, active = activeThumbRef.current;
    if (!container || !active) return;
    const containerRect = container.getBoundingClientRect(), activeRect = active.getBoundingClientRect();
    if (activeRect.left < containerRect.left) container.scrollLeft -= containerRect.left - activeRect.left + 8;
    else if (activeRect.right > containerRect.right) container.scrollLeft += activeRect.right - containerRect.right + 8;
  }, [open, tab, activePageNumber, pages.length]);

  if (!open) return null;

  const pageIndex = pages.findIndex((item) => item.pageNumber === activePageNumber);
  const busy = status !== "idle";

  function goToPage(nextPageNumber: number) {
    const next = resolvePageSwitch(activePageNumber, nextPageNumber);
    if (!next) return;
    setPageNumber(next.pageNumber);
    setCropBox(next.cropBox);
    setDrawing(false);
    startRef.current = null;
    setError("");
  }

  function pointOf(event: React.PointerEvent) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clampPercent((event.clientX - rect.left) / rect.width * 100), y: clampPercent((event.clientY - rect.top) / rect.height * 100) };
  }

  function startDraw(event: React.PointerEvent) {
    if (!stageRef.current) return;
    const point = pointOf(event);
    startRef.current = point;
    setDrawing(true);
    setCropBox({ x: point.x, y: point.y, width: 0, height: 0 });
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  function moveDraw(event: React.PointerEvent) {
    if (!drawing || !startRef.current) return;
    const start = startRef.current, point = pointOf(event);
    setCropBox({ x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) });
  }

  function endDraw() {
    setDrawing(false);
    startRef.current = null;
    setCropBox((box) => box.width < 2 || box.height < 2 ? { x: 0, y: 0, width: 0, height: 0 } : box);
  }

  async function useCrop() {
    if (!page) return;
    if (cropBox.width < 2 || cropBox.height < 2) { setError("先在原卷上拖一个框，框住题目和它的配图"); return; }
    setError("");
    try {
      const data = await cropImage(page.imageUrl, cropBox);
      setReferenceUrl(data);
      setReferenceLabel(`第 ${activePageNumber} 页框选区域`);
      setTab("ai");
      await generate(data);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "裁剪失败"); }
  }

  async function changeTab(next: Tab) {
    if (next !== "ai") { setTab(next); return; }
    // 进入第二步时自动裁当前框 + 自动生成；老师不用再找按钮。
    let source = referenceUrl;
    if (!source && page && cropBox.width >= 2 && cropBox.height >= 2) {
      source = await cropImage(page.imageUrl, cropBox);
      setReferenceUrl(source);
      setReferenceLabel(`第 ${activePageNumber} 页框选区域`);
    }
    setTab("ai");
    if (source && source !== lastGeneratedRef.current && !busy) void generate(source);
  }

  async function useAsset(url: string, label: string) {
    setReferenceUrl(url); setReferenceLabel(label); setTab("ai"); if (!spec && !busy) void generate(url);
  }

  function editVectorAsset(asset: QuestionAsset) {
    if (!asset.vector) return;
    setError("");
    setSpec(asset.vector);
    setCaption(asset.label || asset.vector.caption || "");
    setModel("已有矢量图（可直接微调）");
    setSvg("");
    setNotice("已载入已有立体矢量图，可拖动视角滑块、自动避让或点击棱线切换虚实");
    setTab("ai");
  }

  function update3dView(patch: { viewYaw?: number; viewPitch?: number; viewRoll?: number; viewFlipX?: boolean; showHidden?: boolean }) {
    setSpec((current) => {
      if (!current) return current;
      const nextYaw = patch.viewYaw !== undefined ? (Math.abs(patch.viewYaw) > 0 ? patch.viewYaw : undefined) : current.viewYaw;
      const nextPitch = patch.viewPitch !== undefined ? (Math.abs(patch.viewPitch) > 0 ? patch.viewPitch : undefined) : current.viewPitch;
      const nextRoll = patch.viewRoll !== undefined ? (Math.abs(patch.viewRoll) > 0 ? patch.viewRoll : undefined) : current.viewRoll;
      const nextFlipX = patch.viewFlipX !== undefined ? (patch.viewFlipX ? true : undefined) : current.viewFlipX;
      const nextShowHidden = patch.showHidden !== undefined ? patch.showHidden : current.showHidden;
      return { ...current, viewYaw: nextYaw, viewPitch: nextPitch, viewRoll: nextRoll, viewFlipX: nextFlipX, showHidden: nextShowHidden };
    });
  }

  function autoOptimizeView() {
    if (!spec || spec.template !== "polyhedron") return;
    const best = findBestPolyhedronView(spec);
    if (!best.improved && best.viewYaw === (spec.viewYaw ?? 0) && best.viewPitch === (spec.viewPitch ?? 0)) {
      setNotice("当前视角已较为清晰，无需调整");
      return;
    }
    update3dView({ viewYaw: best.viewYaw, viewPitch: best.viewPitch });
    setNotice(`已自动避让重叠：水平旋转 ${best.viewYaw}° / 俯仰 ${best.viewPitch}°`);
  }

  function cycleSegmentStyle(segmentIndex: number) {
    setSpec((current) => {
      if (!current?.spaceSegments?.[segmentIndex]) return current;
      const nextSegments = current.spaceSegments.map((segment, index) => {
        if (index !== segmentIndex) return segment;
        if (current.template === "polyhedron") {
          // 实线 → 虚线（隐藏棱）→ 辅助线 → 实线
          if (!segment.hidden && !segment.auxiliary) return { ...segment, hidden: true, auxiliary: false };
          if (segment.hidden && !segment.auxiliary) return { ...segment, hidden: true, auxiliary: true };
          return { ...segment, hidden: false, auxiliary: false };
        }
        return { ...segment, hidden: !segment.hidden };
      });
      return { ...current, spaceSegments: nextSegments };
    });
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { const url = String(reader.result ?? ""); setReferenceUrl(url); setReferenceLabel(file.name); setTab("ai"); if (!spec && !busy) void generate(url); };
    reader.readAsDataURL(file);
  }

  async function saveReference(role: "question" | "answer") {
    if (busy) return;
    setStatus("saving"); setError(""); setNotice("");
    try {
      const source = referenceUrl || (page && cropBox.width >= 2 && cropBox.height >= 2 ? await cropImage(page.imageUrl, cropBox) : "");
      if (!source) throw new Error("先在原卷上拖一个框，框住题目和它的配图");
      const image = await ensureDataUrl(source);
      const response = await fetch(`/api/questions/${question.id}/labeled-figure`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "saveReference", image, role, label: role === "answer" ? "原卷答案裁剪图" : "原卷裁剪图" }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; asset?: QuestionWithSource["assets"][number] };
      if (!response.ok || !result.asset) throw new Error(result.error ?? "插入失败");
      onInsert(result.asset);
      setNotice(role === "answer" ? "已插入原卷答案裁剪图，保存题目后生效" : "已插入原卷裁剪图，保存题目后生效");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "插入失败"); }
    finally { setStatus("idle"); }
  }

  async function generate(referenceOverride?: string) {
    if (busy) return;
    const source = referenceOverride ?? referenceUrl;
    setStatus("generating"); setError(""); setNotice(""); setSvg("");
    try {
      const referenceImage = source ? await ensureDataUrl(source) : undefined;
      const response = await fetch(`/api/questions/${question.id}/labeled-figure`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          description: description.trim() || undefined,
          referenceImage,
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; spec?: FigureSpec; svg?: string; caption?: string; model?: string };
      if (!response.ok) throw new Error(result.error ?? "AI 生成失败");
      if (!result.spec || !result.svg) throw new Error("AI 没有返回图形");
      setSpec(result.spec); setSvg(result.svg); setCaption(result.caption ?? result.spec.caption ?? ""); setModel(result.model ?? "");
      if (source) lastGeneratedRef.current = source;
      setNotice(referenceImage ? "AI 已读题干和参考图，请核对字母/辅助线后再插入" : "AI 已根据题干与描述生成图形，核对后点击「插入题目图」即可");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "AI 生成失败"); }
    finally { setStatus("idle"); }
  }

  async function save(role: "question" | "answer") {
    if (busy || !spec) return;
    setStatus("saving"); setError(""); setNotice("");
    try {
      // 平面几何：直接用 JSXGraph 画布截图入库，保留真实渲染结果。
      if (["triangle", "axes", "conic"].includes(spec.template)) {
        const svg = boardRef.current?.getSvg();
        if (svg) {
          const base64 = btoa(unescape(encodeURIComponent(svg)));
          const response = await fetch(`/api/questions/${question.id}/labeled-figure`, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "saveReference", image: `data:image/svg+xml;base64,${base64}`, role, label: caption || "JSXGraph 平面图", generatedKind: "jsxgraph" }),
          });
          const result = await response.json().catch(() => ({})) as { error?: string; asset?: QuestionWithSource["assets"][number] };
          if (!response.ok || !result.asset) throw new Error(result.error ?? "插入失败");
          onInsert(result.asset);
          setNotice(role === "answer" ? "已插入答案图，保存题目后生效" : "已插入题目图，保存题目后生效");
          return;
        }
      }
      const response = await fetch(`/api/questions/${question.id}/labeled-figure`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "save", spec: { ...spec, caption: caption || undefined }, role, caption }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; asset?: QuestionWithSource["assets"][number] };
      if (!response.ok || !result.asset) throw new Error(result.error ?? "插入失败");
      onInsert(result.asset);
      setNotice(role === "answer" ? "已插入答案图，保存题目后生效" : "已插入题目图，保存题目后生效");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "插入失败"); }
    finally { setStatus("idle"); }
  }

  const preview = liveSvg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(liveSvg)}` : "";

  return <div className="image-studio-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="image-studio-modal" role="dialog" aria-modal="true" aria-label="题目图片">
      <header className="image-studio-head">
        <div><h2>题目图片</h2><p>{hasPages ? "裁参考图或直接文字描述 → AI 生成带字母的图形 → 插入题目" : "AI 读题或按你的文字描述生成带字母的插图 → 一键插入题目"}</p></div>
        <button type="button" className="image-studio-close" aria-label="关闭题目图片" onClick={onClose}><X size={18} /></button>
      </header>
      <nav className="image-studio-tabs" aria-label="题目图片功能">
        {TABS.filter((item) => hasPages || item.id !== "reference").map((item) => <button key={item.id} type="button" className={tab === item.id ? "active" : ""} onClick={() => void changeTab(item.id)}>{!hasPages && item.id === "ai" ? "AI 描述生成插图" : item.title}{item.id === "gallery" && <small>{question.assets.length}</small>}</button>)}
      </nav>
      <div className="image-studio-body">
        {tab === "reference" && <div className="image-studio-reference">
          <div className="image-studio-page-bar">
            <span>从原卷裁参考图</span>
            {pages.length > 1 && <div><button type="button" disabled={pageIndex <= 0} onClick={() => { const next = pages[pageIndex - 1]; if (next) goToPage(next.pageNumber); }}>上一页</button><b>第 {activePageNumber} 页 / {pages.length}</b><button type="button" disabled={pageIndex < 0 || pageIndex >= pages.length - 1} onClick={() => { const next = pages[pageIndex + 1]; if (next) goToPage(next.pageNumber); }}>下一页</button></div>}
          </div>
          {pages.length > 0 && <div className="image-studio-page-thumbs" ref={thumbsRef} role="group" aria-label="原卷页码缩略图">
            {pages.map((item) => <button key={item.pageNumber} type="button" ref={item.pageNumber === activePageNumber ? activeThumbRef : undefined} className={item.pageNumber === activePageNumber ? "active" : ""} aria-current={item.pageNumber === activePageNumber ? "page" : undefined} aria-label={`切换到第 ${item.pageNumber} 页`} onClick={() => goToPage(item.pageNumber)}>
              <img src={item.imageUrl} alt={`第 ${item.pageNumber} 页缩略图`} loading="lazy" decoding="async" draggable={false} />
              <span>第 {item.pageNumber} 页</span>
            </button>)}
          </div>}
          {page ? <div className="image-crop-stage" ref={stageRef} onPointerDown={startDraw} onPointerMove={moveDraw} onPointerUp={endDraw} onPointerCancel={endDraw}>
            <img src={page.imageUrl} alt={`原卷第 ${activePageNumber} 页`} decoding="async" draggable={false} />
            {cropBox.width > 0 && cropBox.height > 0 && <div className="image-crop-box" style={{ left: `${cropBox.x}%`, top: `${cropBox.y}%`, width: `${cropBox.width}%`, height: `${cropBox.height}%` }} />}
          </div> : <p className="form-error">原卷页面还没加载好</p>}
          <div className="image-studio-actions">
            <label className="btn btn-small image-upload"><ImagePlus size={13} /> 上传图片<input type="file" accept="image/*" onChange={(event) => void upload(event.target.files?.[0])} /></label>
            <small>在图上拖一个框，框住题目和它的配图；框好后点底部按钮。</small>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="figure-notice" role="status">{notice}</p>}
          {sourceAssets.length > 0 && <div className="image-studio-assets"><span>或直接用这道题已有的题图：</span><div>{sourceAssets.map((asset) => <button key={asset.id} type="button" onClick={() => void useAsset(asset.url ?? "", asset.label)}><img src={asset.url ?? ""} alt={asset.label} loading="lazy" decoding="async" /><small>{asset.label}</small></button>)}</div></div>}
        </div>}

        {tab === "ai" && <div className="image-studio-ai">
          <div className="image-studio-reference-preview">
            <span>参考图（选填）</span>
            {referenceUrl ? <img src={referenceUrl} alt="参考图" decoding="async" /> : <div className="figure-preview-empty">无参考图（可直接按题干/描述生成）</div>}
            <small>{referenceLabel || (hasPages ? "也可回上一步裁原卷图作参考" : "不传图也能直接按描述画")}</small>
            <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
              <label className="btn btn-small image-upload"><ImagePlus size={12} /> {referenceUrl ? "换参考图" : "上传参考图"}<input type="file" accept="image/*" onChange={(event) => void upload(event.target.files?.[0])} /></label>
              {referenceUrl && <button type="button" className="btn btn-small" onClick={() => { setReferenceUrl(""); setReferenceLabel(""); }}>清除</button>}
            </div>
          </div>
          <div className="image-studio-ai-main">
            <label className="figure-description-field">
              <span>补充描述你想要的图（选填 · 无原图也能直接生成）</span>
              <textarea
                rows={2}
                value={description}
                disabled={busy}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="例如：画一个焦点在 y 轴的椭圆，标出焦点 F₁、F₂ 和第一象限点 P，连虚线 PF₁、PF₂；留空则由 AI 直接读题干画图"
              />
            </label>
            <div className="figure-toolbar">
              <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => void generate()}>{status === "generating" ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}{status === "generating" ? "AI 生成中…" : (referenceUrl ? "AI 读图生成图形" : "AI 按题干/描述画图")}</button>
              {spec && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void save("question")}><Check size={13} />插入题目图</button>}
              {spec && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void save("answer")}>插入答案图</button>}
            </div>
            <p className="figure-hint">AI 会结合题干、你的补充描述{referenceUrl ? "与左侧参考图" : ""}自动选择平面/立体工具绘制；生成后可核对微调再插入。</p>
            {model && <p className="figure-meta">模型：{model}</p>}
            {spec && <p className="figure-meta">AI 判断：{spec.template === "chart" ? "概率与统计图（矢量标注图）" : ["triangle", "axes", "conic"].includes(spec.template) ? "平面几何（平面标注图）" : "立体几何（3D 标注图）"} · 已自动选择对应工具</p>}
            {error && <p className="form-error" role="alert">{error}</p>}
            {notice && <p className="figure-notice" role="status">{notice}</p>}
            <div className="image-studio-ai-preview">
              {spec && isPlanar
                ? <div className="figure-jsxgraph-preview"><FigureBoard ref={boardRef} spec={spec} onChange={() => undefined} height={320} interactive showHint={false} /></div>
                : preview ? <img src={preview} alt="AI 生成图形" /> : <div className="figure-preview-empty"><ImagePlus size={24} /><small>输入描述或直接点「AI 按题干/描述画图」</small></div>}
            </div>
            {spec && is3dEditable && <section className="figure-3d-controls" aria-label="立体视角与棱线微调">
              <div className="figure-3d-head">
                <div className="figure-3d-title">
                  <SlidersHorizontal size={13} />
                  <strong>视角与棱线微调</strong>
                  {viewMetrics && (
                    <span className={`figure-view-badge ${viewMetrics.overlaps.length ? "warn" : "ok"}`} title={viewMetrics.overlaps.join("；") || `最小点棱距 ${viewMetrics.minPointEdgeGap}px`}>
                      {viewMetrics.overlaps.length ? `重叠提示：${viewMetrics.overlaps[0]}` : "视角清晰"}
                    </span>
                  )}
                </div>
                <div className="figure-3d-actions">
                  {spec.template === "polyhedron" && (
                    <button type="button" className="btn btn-small" disabled={busy} onClick={autoOptimizeView}><Compass size={12} /> 自动避让视角</button>
                  )}
                  {((spec.viewYaw ?? 0) !== 0 || (spec.viewPitch ?? 0) !== 0 || (spec.viewRoll ?? 0) !== 0 || Boolean(spec.viewFlipX)) && (
                    <button type="button" className="btn btn-small" disabled={busy} onClick={() => update3dView({ viewYaw: 0, viewPitch: 0, viewRoll: 0, viewFlipX: false })}><RotateCcw size={12} /> 重置视角</button>
                  )}
                </div>
              </div>
              <div className="figure-3d-sliders">
                <label>
                  <span>水平旋转 <b>{spec.viewYaw ?? 0}°</b></span>
                  <input type="range" aria-label="水平旋转角度" min={-180} max={180} step={5} value={spec.viewYaw ?? 0} disabled={busy} onChange={(event) => update3dView({ viewYaw: Number(event.target.value) })} />
                </label>
                <label>
                  <span>俯仰角度 <b>{spec.viewPitch ?? 0}°</b></span>
                  <input type="range" aria-label="俯仰角度" min={-35} max={45} step={3} value={spec.viewPitch ?? 0} disabled={busy} onChange={(event) => update3dView({ viewPitch: Number(event.target.value) })} />
                </label>
                <label>
                  <span>画面旋转 <b>{spec.viewRoll ?? 0}°</b></span>
                  <input type="range" aria-label="画面旋转角度" min={-180} max={180} step={5} value={spec.viewRoll ?? 0} disabled={busy} onChange={(event) => update3dView({ viewRoll: Number(event.target.value) })} />
                </label>
              </div>
              <div className="figure-3d-visibility">
                <label className="figure-3d-checkbox">
                  <input type="checkbox" checked={spec.showHidden !== false} disabled={busy} onChange={(event) => update3dView({ showHidden: event.target.checked })} />
                  <span>显示被遮挡虚线</span>
                </label>
                <label className="figure-3d-checkbox">
                  <input type="checkbox" checked={Boolean(spec.viewFlipX)} disabled={busy} onChange={(event) => update3dView({ viewFlipX: event.target.checked })} />
                  <span>左右镜像</span>
                </label>
                <div className="figure-3d-quick-rot">
                  <button type="button" className="btn btn-small" disabled={busy} onClick={() => {
                    const next = (((spec.viewRoll ?? 0) - 90 + 540) % 360) - 180;
                    update3dView({ viewRoll: next });
                  }}>↺ 左转90°</button>
                  <button type="button" className="btn btn-small" disabled={busy} onClick={() => {
                    const next = (((spec.viewRoll ?? 0) + 90 + 540) % 360) - 180;
                    update3dView({ viewRoll: next });
                  }}>↻ 右转90°</button>
                </div>
                {segmentItems.length > 0 && <small>{spec.template === "polyhedron" ? "点击下方棱名切换：实线 → 虚线 → 辅助" : "点击下方线段切换实/虚线"}</small>}
              </div>
              {segmentItems.length > 0 && <div className="figure-edge-chips" role="group" aria-label="棱线虚实切换">
                {segmentItems.map((item) => {
                  const styleKind = item.auxiliary ? "aux" : item.hidden ? "dashed" : "solid";
                  const styleLabel = item.auxiliary ? "辅" : item.hidden ? "虚" : "实";
                  return (
                    <button
                      key={`${item.index}-${item.label}`}
                      type="button"
                      className={`figure-edge-chip ${styleKind}`}
                      disabled={busy}
                      title={`${item.label}：当前为${item.auxiliary ? "辅助虚线" : item.hidden ? "隐藏虚线" : "可见实线"}，点击切换`}
                      onClick={() => cycleSegmentStyle(item.index)}
                    >
                      <i aria-hidden="true" />
                      <span>{item.label}</span>
                      <em>{styleLabel}</em>
                    </button>
                  );
                })}
              </div>}
            </section>}
            {spec && <label className="figure-caption-field"><span>图注 / 图片名称</span><input value={caption} disabled={busy} onChange={(event) => setCaption(event.target.value)} /></label>}
          </div>
        </div>}

        {tab === "gallery" && <div className="image-studio-gallery">
          {question.assets.length ? <div className="image-studio-gallery-grid">{question.assets.map((asset) => <div key={asset.id} className="image-studio-gallery-item">
            <img src={asset.url ?? ""} alt={asset.label} />
            <b>{asset.label}</b>
            <small>{asset.generatedKind === "vector" ? "AI 矢量图" : asset.generatedKind === "jsxgraph" ? "JSXGraph 平面图" : asset.generatedKind === "sculta" ? "旧版 3D 实体" : asset.generatedKind === "crop" ? "原卷裁剪图" : asset.role === "answer" ? "答案图" : "题图"}</small>
            <div>
              {asset.vector && <button type="button" className="image-studio-edit-vector" onClick={() => editVectorAsset(asset)}>微调视角</button>}
              <button type="button" onClick={() => void useAsset(asset.url ?? "", asset.label)}>设为参考图</button>
              <button type="button" onClick={() => onDelete(asset.id)}><Trash2 size={11} /> 删除</button>
            </div>
          </div>)}</div> : <div className="paper-library-empty"><ImagePlus size={26} /><h2>还没有题图</h2><p>先裁参考图，让 AI 生成一张。</p></div>}
        </div>}
      </div>
      <footer className="image-studio-foot">
        {onAdvancedCrop ? <button type="button" className="btn btn-small" onClick={onAdvancedCrop}>高级框选（原卷页面）</button> : <span />}
        {tab === "reference" && <div className="image-studio-foot-actions">
          <button type="button" className="btn" disabled={cropBox.width < 2 || cropBox.height < 2} onClick={() => void useCrop()}><Crop size={13} /> 用这块作参考图</button>
          <button type="button" className="btn" disabled={busy || (cropBox.width < 2 && !referenceUrl)} onClick={() => void saveReference("question")}>{status === "saving" ? <LoaderCircle size={13} className="spin" /> : <Check size={13} />} 直接插入原图</button>
          <button type="button" className="btn btn-small" disabled={busy || (cropBox.width < 2 && !referenceUrl)} onClick={() => void saveReference("answer")}>插入答案图</button>
        </div>}
        <button type="button" className="btn btn-primary" onClick={onClose}>完成</button>
      </footer>
    </div>
  </div>;
}
