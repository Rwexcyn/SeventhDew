"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  Hand,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  PenTool,
  Plus,
  Presentation,
  StickyNote,
  Sun,
  Undo2,
  X,
} from "lucide-react";
import type { QuestionDifficulty, QuestionType } from "../lib/types";
import { difficultyLabels, typeLabels } from "../lib/question-labels";
import { stripLeadingQuestionNumber } from "../lib/question-text.js";
import { splitAnalysisSteps } from "../lib/presenter-steps";
import {
  createStrokeId,
  drawAllStrokes,
  drawStrokeIncrement,
  shouldKeepPoint,
  type InkPoint,
  type InkStroke,
} from "../lib/presenter-ink";
import { MathText } from "./MathText";

export type PresenterQuestion = {
  id: string;
  number?: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer?: string;
  analysis?: string;
  teacherNote?: string;
  difficulty?: QuestionDifficulty | null;
  tags?: string[];
  sourceLabel?: string;
  assets?: Array<{ id: string; role?: string; url?: string | null; label?: string }>;
};

const PEN_COLORS = [
  { id: "red", label: "红笔", color: "#e53935", width: 3.5 },
  { id: "blue", label: "蓝笔", color: "#1e88e5", width: 3.5 },
  { id: "green", label: "绿笔", color: "#2e7d32", width: 3.5 },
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
  const [slideDir, setSlideDir] = useState<"next" | "prev" | null>(null);
  // 0=仅题目, 1=显示答案, 2..maxRevealStep=逐步亮出解析步骤
  const [revealStep, setRevealStep] = useState(0);
  const [fontSize, setFontSize] = useState(23);
  const [boardTheme, setBoardTheme] = useState<"light" | "dark">("light");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolMode, setToolMode] = useState<"none" | "draw" | "laser">("none");
  const [penIndex, setPenIndex] = useState(0);
  const [strokeCount, setStrokeCount] = useState(0);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [palmRejection, setPalmRejection] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasSizeRef = useRef({ width: 1, height: 1 });
  const strokesByIndexRef = useRef<Record<number, InkStroke[]>>({});
  const indexRef = useRef(index);
  indexRef.current = index;
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const recordedRef = useRef(false);

  const current = questions[index];
  const analysisSteps = useMemo(() => splitAnalysisSteps(current?.analysis), [current?.analysis]);
  const maxRevealStep = 1 + Math.max(1, analysisSteps.length);
  const drawEnabled = toolMode === "draw";
  const laserEnabled = toolMode === "laser";

  // 打开课堂投屏时自动记录一次讲评履历（服务端 20 分钟内自动去重）
  useEffect(() => {
    if (recordedRef.current || !questions.length) return;
    recordedRef.current = true;
    void fetch("/api/questions/present", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: questions.map((item) => item.id), title }),
    }).catch(() => undefined);
  }, [questions, title]);

  const redrawStrokes = useCallback((qIdx = indexRef.current) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { width, height } = canvasSizeRef.current;
    drawAllStrokes(ctx, strokesByIndexRef.current[qIdx] ?? [], width, height);
  }, []);

  const drawIncrement = useCallback((stroke: InkStroke, prevCount: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (stroke.color.startsWith("rgba(")) {
      redrawStrokes(indexRef.current);
      return;
    }
    const { width, height } = canvasSizeRef.current;
    drawStrokeIncrement(ctx, stroke, prevCount, width, height);
  }, [redrawStrokes]);

  const clearCanvas = useCallback(() => {
    const qIdx = indexRef.current;
    strokesByIndexRef.current[qIdx] = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    redrawStrokes(qIdx);
  }, [redrawStrokes]);

  const undoStroke = useCallback(() => {
    const qIdx = indexRef.current;
    const list = strokesByIndexRef.current[qIdx];
    if (!list?.length) return;
    list.pop();
    setStrokeCount(list.length);
    redrawStrokes(qIdx);
  }, [redrawStrokes]);

  const goTo = useCallback((nextIdx: number) => {
    const bounded = Math.min(Math.max(0, nextIdx), Math.max(0, questions.length - 1));
    if (bounded !== indexRef.current) {
      setSlideDir(bounded > indexRef.current ? "next" : "prev");
    }
    indexRef.current = bounded;
    setIndex(bounded);
    setRevealStep(0);
    setNoteOpen(false);
    setLaserPos(null);
    setStrokeCount((strokesByIndexRef.current[bounded] ?? []).length);
    redrawStrokes(bounded);
  }, [questions.length, redrawStrokes]);

  const stepReveal = useCallback(() => {
    setRevealStep((step) => (step < maxRevealStep ? step + 1 : 0));
  }, [maxRevealStep]);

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

  // 画布随 stageWrap 自适应（顶栏换行/收起时也精准贴合，绝不盖住按钮）
  useEffect(() => {
    const wrap = stageWrapRef.current;
    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas || !wrap) return;
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      canvasSizeRef.current = { width, height };
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawStrokes(indexRef.current);
    };
    resize();
    const ro = wrap && typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (wrap && ro) ro.observe(wrap);
    window.addEventListener("resize", resize);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [redrawStrokes]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (noteOpen) { setNoteOpen(false); return; }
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
        setToolMode((mode) => (mode === "draw" ? "none" : "draw"));
        setLaserPos(null);
      } else if (event.key.toLowerCase() === "l") {
        event.preventDefault();
        setToolMode((mode) => (mode === "laser" ? "none" : "laser"));
        setLaserPos(null);
      } else if (event.key.toLowerCase() === "z") {
        event.preventDefault();
        undoStroke();
      } else if (event.key.toLowerCase() === "c") {
        event.preventDefault();
        clearCanvas();
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        setNoteOpen((value) => !value);
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearCanvas, goTo, index, noteOpen, onClose, stepReveal, toggleFullscreen, undoStroke]);

  function normPos(event: React.PointerEvent<HTMLCanvasElement>): InkPoint {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(1, rect.height)));
    const p = event.pointerType === "pen" ? Math.min(1, Math.max(0.08, event.pressure || 0.5)) : 0.5;
    return { x, y, p };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === "pen" && !palmRejection) {
      setPalmRejection(true);
    }
    if (palmRejection && event.pointerType === "touch") return;

    const pos = normPos(event);
    if (laserEnabled) {
      setLaserPos({ x: pos.x, y: pos.y });
      return;
    }
    if (!drawEnabled) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const pen = PEN_COLORS[penIndex] ?? PEN_COLORS[0];
    const stroke: InkStroke = { id: createStrokeId(), color: pen.color, width: pen.width, points: [pos] };
    const qIdx = indexRef.current;
    const list = [...(strokesByIndexRef.current[qIdx] ?? []), stroke];
    strokesByIndexRef.current[qIdx] = list;
    activeStrokeRef.current = stroke;
    setStrokeCount(list.length);
    drawIncrement(stroke, 0);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (palmRejection && event.pointerType === "touch") return;
    if (laserEnabled) {
      const pos = normPos(event);
      setLaserPos({ x: pos.x, y: pos.y });
      return;
    }
    if (!drawEnabled || !activeStrokeRef.current) return;
    const stroke = activeStrokeRef.current;
    const rect = event.currentTarget.getBoundingClientRect();
    const native = event.nativeEvent;
    const samples = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [native];
    const list = samples.length ? samples : [native];
    const prevLen = stroke.points.length;
    let added = false;
    for (const s of list) {
      const pt: InkPoint = {
        x: Math.min(1, Math.max(0, (s.clientX - rect.left) / Math.max(1, rect.width))),
        y: Math.min(1, Math.max(0, (s.clientY - rect.top) / Math.max(1, rect.height))),
        p: s.pointerType === "pen" ? Math.min(1, Math.max(0.08, s.pressure || 0.5)) : 0.5,
      };
      if (shouldKeepPoint(stroke.points.at(-1), pt)) {
        stroke.points.push(pt);
        added = true;
      }
    }
    if (added) drawIncrement(stroke, prevLen);
  }

  function handlePointerUp() {
    activeStrokeRef.current = null;
  }

  if (!current) return null;

  const questionAssets = (current.assets ?? []).filter((asset) => asset.role !== "answer" && asset.url);
  const answerAssets = (current.assets ?? []).filter((asset) => asset.role === "answer" && asset.url);
  const displayStem = current.number ? stripLeadingQuestionNumber(current.stem, current.number) : current.stem;
  const typeLabel = typeLabels[current.type as QuestionType] ?? current.type;
  const visibleAnalysisCount = Math.max(0, revealStep - 1);
  const hasNote = Boolean(current.teacherNote?.trim());

  const revealButtonLabel = revealStep === 0
    ? "显示答案"
    : revealStep < maxRevealStep
      ? analysisSteps.length > 1
        ? `亮出第 ${visibleAnalysisCount + 1}/${analysisSteps.length} 步解析`
        : "显示解析"
      : "隐藏答案解析";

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
          <div className="presenter-group" aria-label="画笔与激光笔">
            <button type="button" className={drawEnabled ? "active" : ""} onClick={() => { setToolMode((m) => (m === "draw" ? "none" : "draw")); setLaserPos(null); }} title="电子白板圈画 (D)">
              <PenTool size={14} /> <span>{drawEnabled ? "圈画中" : "圈画"}</span>
            </button>
            <button type="button" className={laserEnabled ? "active" : ""} onClick={() => { setToolMode((m) => (m === "laser" ? "none" : "laser")); setLaserPos(null); }} title="激光指示点 (L)">
              <Crosshair size={14} /> <span>{laserEnabled ? "激光中" : "激光"}</span>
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
            <button
              type="button"
              className={palmRejection ? "active" : ""}
              onClick={() => setPalmRejection((v) => !v)}
              title={palmRejection ? "防误触已开启（仅 Apple Pencil / 鼠标书写）" : "开启防手掌误触（随航使用推荐）"}
              aria-label="防手掌误触"
            >
              <Hand size={13} />
            </button>
            <button type="button" disabled={strokeCount === 0} onClick={undoStroke} title="撤销上一笔 (Z)"><Undo2 size={14} /></button>
            <button type="button" disabled={strokeCount === 0} onClick={clearCanvas} title="清空批注 (C)"><Eraser size={14} /></button>
          </div>
          <button
            type="button"
            className={`presenter-btn presenter-note-btn${noteOpen ? " active" : ""}${hasNote ? " has-note" : ""}`}
            onClick={() => setNoteOpen((v) => !v)}
            title="查看老师私房批注（默认隐藏，按 N 切换）"
          >
            <StickyNote size={14} />
            <span>批注</span>
            {hasNote && <i className="presenter-note-dot" aria-hidden="true" />}
          </button>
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

      <div ref={stageWrapRef} className="presenter-stage-wrap">
        <canvas
          ref={canvasRef}
          className={`presenter-canvas${drawEnabled || laserEnabled ? " active" : ""}${laserEnabled ? " is-laser" : ""}`}
          style={{ touchAction: drawEnabled || laserEnabled ? "none" : "auto" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => { if (laserEnabled) setLaserPos(null); }}
        />

        {laserPos && (
          <div
            className="presenter-laser-dot"
            style={{ left: `${laserPos.x * 100}%`, top: `${laserPos.y * 100}%` }}
            aria-hidden="true"
          />
        )}

        {noteOpen && (
          <aside className="presenter-note-drawer" aria-label="老师私房批注">
            <header>
              <span><StickyNote size={14} /> 老师私房批注</span>
              <button type="button" onClick={() => setNoteOpen(false)} aria-label="收起批注"><X size={14} /></button>
            </header>
            <div>
              {hasNote ? <p>{current.teacherNote}</p> : <em>本题暂未写教学私房批注，可在题库卡片点「批注」图标随时记录。</em>}
            </div>
          </aside>
        )}

        <div className="presenter-stage">
          <article key={current.id} className={`presenter-card${slideDir ? ` slide-${slideDir}` : ""}`} style={{ fontSize: `${fontSize}px` }}>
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
                  <img key={asset.id} src={asset.url!} alt={asset.label || "题图"} decoding="async" />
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
                <header>
                  <span>详解与思路</span>
                  {analysisSteps.length > 1 && (
                    <small className="presenter-step-badge">已亮出 {Math.min(visibleAnalysisCount, analysisSteps.length)} / {analysisSteps.length} 步</small>
                  )}
                </header>
                <div className="presenter-analysis-steps">
                  {analysisSteps.length > 0 ? (
                    analysisSteps.slice(0, visibleAnalysisCount).map((step, stepIdx) => (
                      <div key={stepIdx} className="presenter-analysis-step">
                        {analysisSteps.length > 1 && <span className="presenter-step-num">步骤 {stepIdx + 1}</span>}
                        <div><MathText text={step} /></div>
                      </div>
                    ))
                  ) : (
                    <em>本题暂未录入解析</em>
                  )}
                </div>
                {revealStep >= maxRevealStep && answerAssets.length > 0 && (
                  <div className="presenter-assets">
                    {answerAssets.map((asset) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={asset.id} src={asset.url!} alt={asset.label || "解析图"} decoding="async" />
                    ))}
                  </div>
                )}
              </section>
            )}
          </article>
        </div>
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
          <span className="presenter-shortcut-hint">←/→ 切题 · 空格分步解析 · D 圈画 · L 激光 · Z 撤销 · N 批注 · F 全屏</span>
          {revealStep < maxRevealStep && analysisSteps.length > 1 && (
            <button type="button" className="presenter-btn" onClick={() => setRevealStep(maxRevealStep)}>
              全部展开
            </button>
          )}
          <button type="button" className="presenter-btn presenter-primary" onClick={stepReveal}>
            {revealStep < maxRevealStep ? <><Eye size={15} /> {revealButtonLabel}</> : <><EyeOff size={15} /> {revealButtonLabel}</>}
          </button>
        </div>
      </footer>
    </div>
  );
}
