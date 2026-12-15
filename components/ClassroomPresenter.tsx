"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  PenTool,
  Plus,
  Presentation,
  Sun,
  X,
} from "lucide-react";
import type { QuestionDifficulty, QuestionType } from "../lib/types";
import { difficultyLabels, typeLabels } from "../lib/question-labels";
import { stripLeadingQuestionNumber } from "../lib/question-text.js";
import { MathText } from "./MathText";

export type PresenterQuestion = {
  id: string;
  number?: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer?: string;
  analysis?: string;
  difficulty?: QuestionDifficulty | null;
  tags?: string[];
  sourceLabel?: string;
  assets?: Array<{ id: string; role?: string; url?: string | null; label?: string }>;
};

const PEN_COLORS = [
  { id: "red", label: "红笔", color: "#e53935", width: 3.5 },
  { id: "blue", label: "蓝笔", color: "#1e88e5", width: 3.5 },
  { id: "amber", label: "荧光黄", color: "rgba(255, 193, 7, 0.45)", width: 14 },
] as const;

export function ClassroomPresenter({
  title = "课堂投屏讲题",
  questions,
  initialIndex = 0,
  onClose,
}: {
  title?: string;
  questions: PresenterQuestion[];
  initialIndex?: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, questions.length - 1)));
  const [revealStep, setRevealStep] = useState<0 | 1 | 2>(0); // 0=仅题目, 1=显示答案, 2=显示答案与解析
  const [fontSize, setFontSize] = useState(23);
  const [boardTheme, setBoardTheme] = useState<"light" | "dark">("light");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [drawEnabled, setDrawEnabled] = useState(false);
  const [penIndex, setPenIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const current = questions[index];

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const goTo = useCallback((nextIdx: number) => {
    const bounded = Math.min(Math.max(0, nextIdx), Math.max(0, questions.length - 1));
    setIndex(bounded);
    setRevealStep(0);
    clearCanvas();
  }, [clearCanvas, questions.length]);

  const stepReveal = useCallback(() => {
    setRevealStep((step) => (step < 2 ? ((step + 1) as 0 | 1 | 2) : 0));
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await rootRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {}
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // 画布随窗口自适应
  useEffect(() => {
    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        onClose();
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        goTo(index + 1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goTo(index - 1);
      } else if (event.key === " " || event.key.toLowerCase() === "a") {
        event.preventDefault();
        stepReveal();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setFontSize((sz) => Math.min(34, sz + 2));
      } else if (event.key === "-") {
        event.preventDefault();
        setFontSize((sz) => Math.max(16, sz - 2));
      } else if (event.key.toLowerCase() === "d") {
        event.preventDefault();
        setDrawEnabled((value) => !value);
      } else if (event.key.toLowerCase() === "c") {
        event.preventDefault();
        clearCanvas();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearCanvas, goTo, index, onClose, stepReveal, toggleFullscreen]);

  function pointerPos(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawEnabled) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drawingRef.current = true;
    lastPointRef.current = pointerPos(event);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawEnabled || !drawingRef.current || !lastPointRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;
    const pen = PEN_COLORS[penIndex] ?? PEN_COLORS[0];
    const next = pointerPos(event);
    ctx.strokeStyle = pen.color;
    ctx.lineWidth = pen.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    lastPointRef.current = next;
  }

  function handlePointerUp() {
    drawingRef.current = false;
    lastPointRef.current = null;
  }

  if (!current) return null;

  const questionAssets = (current.assets ?? []).filter((asset) => asset.role !== "answer" && asset.url);
  const answerAssets = (current.assets ?? []).filter((asset) => asset.role === "answer" && asset.url);
  const displayStem = current.number ? stripLeadingQuestionNumber(current.stem, current.number) : current.stem;
  const typeLabel = typeLabels[current.type as QuestionType] ?? current.type;

  return (
    <div ref={rootRef} className={`presenter-overlay theme-${boardTheme}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="presenter-topbar">
        <div className="presenter-brand">
          <Presentation size={18} />
          <strong>{title}</strong>
          <span className="presenter-counter">第 {index + 1} / {questions.length} 题</span>
          {current.sourceLabel && <small className="presenter-source">{current.sourceLabel}</small>}
        </div>
        <div className="presenter-controls">
          <div className="presenter-group" aria-label="字号调节">
            <button type="button" onClick={() => setFontSize((sz) => Math.max(16, sz - 2))} title="缩小字号 (-)"><Minus size={14} /></button>
            <span>{fontSize}px</span>
            <button type="button" onClick={() => setFontSize((sz) => Math.min(34, sz + 2))} title="放大字号 (+)"><Plus size={14} /></button>
          </div>
          <div className="presenter-group" aria-label="画笔批注">
            <button type="button" className={drawEnabled ? "active" : ""} onClick={() => setDrawEnabled((v) => !v)} title="电子白板圈画 (D)">
              <PenTool size={14} /> <span>{drawEnabled ? "圈画中" : "圈画"}</span>
            </button>
            {drawEnabled && PEN_COLORS.map((pen, idx) => (
              <button
                key={pen.id}
                type="button"
                className={`presenter-pen-dot${penIndex === idx ? " active" : ""}`}
                title={pen.label}
                aria-label={pen.label}
                onClick={() => setPenIndex(idx)}
              >
                <i style={{ background: pen.color }} />
              </button>
            ))}
            <button type="button" onClick={clearCanvas} title="清空批注 (C)"><Eraser size={14} /></button>
          </div>
          <button type="button" className="presenter-btn" onClick={() => setBoardTheme((t) => (t === "light" ? "dark" : "light"))} title="切换白板 / 黑板">
            {boardTheme === "light" ? <Moon size={14} /> : <Sun size={14} />}
            <span>{boardTheme === "light" ? "黑板" : "白板"}</span>
          </button>
          <button type="button" className="presenter-btn" onClick={() => void toggleFullscreen()} title="全屏 (F)">
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button type="button" className="presenter-btn presenter-exit" onClick={onClose} title="退出投屏 (Esc)">
            <X size={15} /> <span>退出</span>
          </button>
        </div>
      </header>

      <div className="presenter-stage">
        <canvas
          ref={canvasRef}
          className={`presenter-canvas${drawEnabled ? " active" : ""}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />

        <article className="presenter-card" style={{ fontSize: `${fontSize}px` }}>
          <div className="presenter-meta">
            <span className="presenter-num">例 {index + 1}</span>
            <span className="presenter-pill">{typeLabel}</span>
            {current.difficulty && <span className={`presenter-pill diff-${current.difficulty}`}>{difficultyLabels[current.difficulty]}</span>}
            {current.tags?.slice(0, 4).map((tag) => <span key={tag} className="presenter-tag">#{tag}</span>)}
          </div>

          <div className="presenter-stem">
            <MathText text={displayStem} />
          </div>

          {questionAssets.length > 0 && (
            <div className="presenter-assets">
              {questionAssets.map((asset) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={asset.id} src={asset.url!} alt={asset.label || "题图"} />
              ))}
            </div>
          )}

          {Boolean(current.options?.length) && (
            <div className="presenter-options">
              {current.options!.map((option) => (
                <div key={option.key} className="presenter-option">
                  <b>{option.key}.</b>
                  <span><MathText text={option.content} /></span>
                </div>
              ))}
            </div>
          )}

          {revealStep >= 1 && (
            <section className="presenter-reveal presenter-answer">
              <header>参考答案</header>
              <div>{current.answer?.trim() ? <MathText text={current.answer} /> : <em>本题暂未录入答案</em>}</div>
            </section>
          )}

          {revealStep >= 2 && (
            <section className="presenter-reveal presenter-analysis">
              <header>详解与思路</header>
              <div>{current.analysis?.trim() ? <MathText text={current.analysis} /> : <em>本题暂未录入解析</em>}</div>
              {answerAssets.length > 0 && (
                <div className="presenter-assets">
                  {answerAssets.map((asset) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={asset.id} src={asset.url!} alt={asset.label || "解析图"} />
                  ))}
                </div>
              )}
            </section>
          )}
        </article>
      </div>

      <footer className="presenter-footer">
        <div className="presenter-nav">
          <button type="button" className="presenter-btn" disabled={index <= 0} onClick={() => goTo(index - 1)}>
            <ChevronLeft size={16} /> 上一题
          </button>
          <div className="presenter-dots" role="tablist" aria-label="题目导航">
            {questions.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === index}
                className={idx === index ? "active" : ""}
                onClick={() => goTo(idx)}
              >{idx + 1}</button>
            ))}
          </div>
          <button type="button" className="presenter-btn" disabled={index >= questions.length - 1} onClick={() => goTo(index + 1)}>
            下一题 <ChevronRight size={16} />
          </button>
        </div>

        <div className="presenter-reveal-bar">
          <span className="presenter-shortcut-hint">← / → 切题 · 空格分步显示答案解析 · D 圈画 · F 全屏</span>
          <button type="button" className="presenter-btn presenter-primary" onClick={stepReveal}>
            {revealStep === 0 ? <><Eye size={15} /> 显示答案</> : revealStep === 1 ? <><Eye size={15} /> 显示解析</> : <><EyeOff size={15} /> 隐藏答案解析</>}
          </button>
        </div>
      </footer>
    </div>
  );
}
