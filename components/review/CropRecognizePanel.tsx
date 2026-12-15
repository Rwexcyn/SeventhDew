"use client";

import { useState } from "react";
import { Crop, LoaderCircle, Check, X, RefreshCw, AlertTriangle } from "lucide-react";
import type { ReviewPage } from "../../lib/types";
import { MathText } from "../MathText";

/**
 * 裁剪区域重新识别面板。
 *
 * 解决「AI 整体识别不准、又不方便改」的问题：
 * 老师在原卷或解析页上框选一块（或多个块，用于跨页题），
 * 这里把框选内容裁成图片，连同多块一起交给模型重新识别。
 *
 * 结果先预览，老师点「采用」才写回题目——误识别不会污染数据。
 */

export type CropRegion = { page: number; docId: string; bbox: { x: number; y: number; width: number; height: number } };

type RecognizeResult = {
  number: string;
  type: string;
  stem: string;
  options: string[];
  answer: string;
  analysis: string;
};

export type CropSourcePage = {
  id: string;
  pageNumber: number;
  imageUrl: string;
  width: number;
  height: number;
  /** 这份页面属于哪份文档（原卷 / 解析），用于切换 */
  documentName?: string;
  documentId?: string;
  /** 是否为主原卷页面（匹配 region.docId === "paper"） */
  isPrimaryPaper?: boolean;
};

const TYPE_LABELS: Record<string, string> = {
  single: "单选题", multiple: "多选题", fill: "填空题", answer: "解答题",
};

function matchesPage(page: CropSourcePage, region: CropRegion) {
  if (page.pageNumber !== region.page) return false;
  if (region.docId === "paper") return !page.documentId || page.documentId === "paper" || page.isPrimaryPaper === true;
  return page.documentId === region.docId;
}

/**
 * 把一张页面上的 bbox 裁成图片，返回 dataURL。
 * 多个 bbox（可能分布在不同页）会按顺序纵向拼接成一张图 —— 这正是跨页题的用法。
 */
async function cropAndStitch(regions: CropRegion[], pages: CropSourcePage[]): Promise<string> {
  const pieces: Array<{ canvas: HTMLCanvasElement }> = [];
  for (const region of regions) {
    // 必须同时匹配 docId：原卷第 1 页和解析第 1 页页码相同，只按页码会裁错图
    const page = pages.find((item) => matchesPage(item, region));
    if (!page) continue;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = page.imageUrl;
    await new Promise<void>((resolve, reject) => {
      if (image.complete && image.naturalWidth) return resolve();
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`第 ${region.page} 页图片加载失败`));
    });
    const sx = (region.bbox.x / 100) * image.naturalWidth;
    const sy = (region.bbox.y / 100) * image.naturalHeight;
    const sw = Math.max(1, (region.bbox.width / 100) * image.naturalWidth);
    const sh = Math.max(1, (region.bbox.height / 100) * image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建画布");
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
    pieces.push({ canvas });
  }
  if (!pieces.length) throw new Error("没有可用的裁剪区域");

  if (pieces.length === 1) return pieces[0].canvas.toDataURL("image/jpeg", 0.92);

  // 多块纵向拼接：跨页题的上半段 + 下半段合成一张，模型就会当成一整道题
  const gap = 12;
  const totalWidth = Math.max(...pieces.map((piece) => piece.canvas.width));
  const totalHeight = pieces.reduce((sum, piece) => sum + piece.canvas.height, 0) + gap * (pieces.length - 1);
  const merged = document.createElement("canvas");
  merged.width = totalWidth;
  merged.height = totalHeight;
  const mctx = merged.getContext("2d");
  if (!mctx) throw new Error("无法创建画布");
  mctx.fillStyle = "#ffffff";
  mctx.fillRect(0, 0, totalWidth, totalHeight);
  let cursor = 0;
  for (const piece of pieces) {
    mctx.drawImage(piece.canvas, 0, cursor);
    cursor += piece.canvas.height + gap;
  }
  return merged.toDataURL("image/jpeg", 0.92);
}

function parseRecognizedOptions(raw: string[]): Array<{ key: string; content: string }> {
  return raw
    .map((item, idx) => {
      const text = String(item ?? "").trim();
      if (!text) return null;
      const match = /^([A-Z])[\s.、．:：)）]+([\s\S]*)$/.exec(text);
      if (match) return { key: match[1], content: match[2].trim() };
      return { key: String.fromCharCode(65 + idx), content: text };
    })
    .filter((item): item is { key: string; content: string } => Boolean(item && item.key));
}

export function CropRecognizePanel({
  questionId,
  questionNumber,
  regions,
  pages,
  defaultMode = "analysis",
  onAdopt,
  onClose,
}: {
  questionId: string;
  questionNumber: string;
  /** 当前题目已有的框选区域（可能就是跨页的多块） */
  regions: CropRegion[];
  /** 可选页面：原卷页 + 解析页 */
  pages: CropSourcePage[];
  /** 默认识别模式：补新题默认认题干+选项+解析，改解析默认只认解析 */
  defaultMode?: "question" | "analysis";
  onAdopt: (result: {
    type?: "single" | "multiple" | "fill" | "answer";
    stem?: string;
    options?: Array<{ key: string; content: string }>;
    answer: string;
    analysis: string;
  }) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"question" | "analysis">(defaultMode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<RecognizeResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");

  const usableRegions = regions.filter((region) => pages.some((page) => matchesPage(page, region)));

  async function recognize() {
    setBusy(true); setMessage(""); setResult(null);
    try {
      if (!usableRegions.length) throw new Error("还没有框选区域，请先在页面上拖出要识别的位置");
      const dataUrl = await cropAndStitch(usableRegions, pages);
      setPreviewUrl(dataUrl);
      const response = await fetch(`/api/questions/${questionId}/recognize-crop`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ images: [{ dataUrl }], mode }),
      });
      const payload = await response.json() as RecognizeResult & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "识别失败");
      setResult(payload);
      if (!payload.answer && !payload.analysis && !payload.stem) {
        setMessage("这块区域里没认出内容，换一块再试试。");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "识别失败");
    } finally {
      setBusy(false);
    }
  }

  function adopt() {
    if (!result) return;
    const validType = ["single", "multiple", "fill", "answer"].includes(result.type)
      ? (result.type as "single" | "multiple" | "fill" | "answer")
      : undefined;
    const parsedOptions = mode === "question" && Array.isArray(result.options) && result.options.length
      ? parseRecognizedOptions(result.options)
      : undefined;
    onAdopt({
      type: mode === "question" ? validType : undefined,
      stem: mode === "question" ? result.stem : undefined,
      options: parsedOptions,
      answer: result.answer,
      analysis: result.analysis,
    });
    onClose();
  }

  return (
    <section className="crop-panel" aria-label="裁剪识别">
      <header className="crop-panel-head">
        <span><Crop size={13} /> 裁剪识别 · 第 {questionNumber} 题</span>
        <button type="button" className="crop-panel-close" aria-label="关闭" onClick={onClose}><X size={13} /></button>
      </header>

      <p className="crop-panel-hint">
        已经框选 <b>{usableRegions.length}</b> 块
        {usableRegions.length > 1 && `（第 ${usableRegions.map((region) => region.page).join("、")} 页，会拼成一张图识别）`}
        。在左侧原卷或解析页上按住鼠标拖动，可自由框选任意区域。
      </p>

      <div className="crop-panel-modes" role="group" aria-label="识别范围">
        <button type="button" className={mode === "question" ? "on" : ""} onClick={() => setMode("question")}>认题干+选项+解析</button>
        <button type="button" className={mode === "analysis" ? "on" : ""} onClick={() => setMode("analysis")}>只认解析</button>
      </div>

      <button type="button" className="btn btn-primary btn-small crop-run" disabled={busy} onClick={() => void recognize()}>
        {busy ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
        {busy ? "识别中…" : result ? "重新识别" : "识别这块区域"}
      </button>

      {message && <p className="crop-panel-error"><AlertTriangle size={12} /> {message}</p>}

      {previewUrl && <img className="crop-preview-shot" src={previewUrl} alt="框选区域预览" />}

      {result && (
        <div className="crop-result">
          <div className="crop-result-row"><b>题型</b><span>{TYPE_LABELS[result.type] ?? result.type}{result.number && ` · 题号 ${result.number}`}</span></div>
          {result.stem && <div className="crop-result-block"><b>题干</b><div><MathText text={result.stem} /></div></div>}
          {result.options.length > 0 && <div className="crop-result-block"><b>选项</b><div>{result.options.map((option, index) => <div key={index}><MathText text={option} /></div>)}</div></div>}
          <div className="crop-result-block"><b>答案</b><div>{result.answer ? <MathText text={result.answer} /> : <em>未识别到答案</em>}</div></div>
          <div className="crop-result-block"><b>解析</b><div>{result.analysis ? <MathText text={result.analysis} /> : <em>未识别到解析</em>}</div></div>
          <div className="crop-result-actions">
            <button type="button" className="btn btn-primary btn-small" onClick={adopt}><Check size={12} /> 采用</button>
            <button type="button" className="btn btn-small" onClick={() => setResult(null)}>丢弃</button>
          </div>
        </div>
      )}
    </section>
  );
}
