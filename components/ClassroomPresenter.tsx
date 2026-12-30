"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Crosshair,
  Dices,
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
  Star,
  StickyNote,
  Sun,
  Undo2,
  X,
} from "lucide-react";
import { formatCountdownClock } from "../lib/presenter-toolbox";
import {
  PresenterFloatingTimerBar,
  PresenterFullscreenExamClock,
  PresenterMistakeDrawer,
  PresenterRollCallModal,
  PresenterTimerPopover,
  usePresenterCountdown,
} from "./PresenterToolboxOverlays";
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
import { inferMathLabModule } from "../lib/math-lab";

const MathLabBoard = dynamic(
  () => import("./MathLabBoard").then((m) => m.MathLabBoard),
  { ssr: false }
);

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
  const [noteOpen, setNoteOpen] = useState(false);
  const [mathLabOpen, setMathLabOpen] = useState(false);
  const [palmRejection, setPalmRejection] = useState(false);

  // 课堂互动工具箱状态：倒计时、趣味抽签点名、当堂易错勾选与汇评
  const timer = usePresenterCountdown();
  const [timerMenuOpen, setTimerMenuOpen] = useState(false);
  const [rollCallOpen, setRollCallOpen] = useState(false);
  const [mistakeIds, setMistakeIds] = useState<string[]>([]);
  const [mistakeDrawerOpen, setMistakeDrawerOpen] = useState(false);
  const [mistakeReviewRequested, setMistakeReviewRequested] = useState(false);

  const mistakeReviewMode = mistakeReviewRequested && mistakeIds.length > 0;
  const activeDeck = useMemo(() => {
    if (!mistakeReviewMode) return questions;
    const filtered = questions.filter((q) => mistakeIds.includes(q.id));
    return filtered.length > 0 ? filtered : questions;
  }, [mistakeIds, mistakeReviewMode, questions]);

  const safeIndex = Math.min(index, Math.max(0, activeDeck.length - 1));

  const rootRef = useRef<HTMLDivElement>(null);
  const questionPaneRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const laserCanvasRef = useRef<HTMLCanvasElement>(null);
  const laserDotRef = useRef<HTMLDivElement>(null);
  const laserDrawingRef = useRef(false);
  const laserStrokesRef = useRef<Array<Array<{ x: number; y: number; t: number }>>>([]);
  const laserRafRef = useRef(0);
  const canvasSizeRef = useRef({ width: 1, height: 1 });
  const strokesByIndexRef = useRef<Record<number, InkStroke[]>>({});
  const indexRef = useRef(safeIndex);
  useEffect(() => { indexRef.current = safeIndex; }, [safeIndex]);
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const recordedRef = useRef(false);

  const toggleCurrentMistake = useCallback((targetId?: string) => {
    const qid = targetId ?? activeDeck[indexRef.current]?.id;
    if (!qid) return;
    setMistakeIds((prev) => (prev.includes(qid) ? prev.filter((x) => x !== qid) : [...prev, qid]));
  }, [activeDeck]);

  const current = activeDeck[safeIndex];
  const isCurrentMistake = Boolean(current && mistakeIds.includes(current.id));
  const analysisSteps = useMemo(() => splitAnalysisSteps(current?.analysis), [current?.analysis]);
  const maxRevealStep = 1 + Math.max(1, analysisSteps.length);
  const drawEnabled = toolMode === "draw";
  const laserEnabled = toolMode === "laser";

  // 通知全局背景画布暂停渲染，避免用 subtree MutationObserver 监听整个 document.body
  useEffect(() => {
    document.documentElement.dataset.presenter = "open";
    window.dispatchEvent(new CustomEvent("qimo:presenter-change", { detail: { open: true } }));
    return () => {
      delete document.documentElement.dataset.presenter;
      window.dispatchEvent(new CustomEvent("qimo:presenter-change", { detail: { open: false } }));
    };
  }, []);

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

  const hideLaserDot = useCallback(() => {
    if (laserDotRef.current) laserDotRef.current.style.opacity = "0";
  }, []);

  const moveLaserDot = useCallback((clientX: number, clientY: number) => {
    const wrap = questionPaneRef.current;
    const dot = laserDotRef.current;
    if (!wrap || !dot) return;
    const rect = wrap.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    dot.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
    dot.style.opacity = "1";
    return { x: px, y: py };
  }, []);

  const clearLaser = useCallback(() => {
    laserDrawingRef.current = false;
    laserStrokesRef.current = [];
    hideLaserDot();
    if (laserRafRef.current) {
      window.cancelAnimationFrame(laserRafRef.current);
      laserRafRef.current = 0;
    }
    const lc = laserCanvasRef.current;
    if (lc) {
      const ctx = lc.getContext("2d");
      if (ctx) {
        const { width, height } = canvasSizeRef.current;
        ctx.clearRect(0, 0, width, height);
      }
    }
  }, [hideLaserDot]);

  const startLaserLoop = useCallback(() => {
    if (laserRafRef.current) return;
    const LASER_TTL_MS = 1100;
    const render = (now: number) => {
      const lc = laserCanvasRef.current;
      if (!lc) {
        laserRafRef.current = 0;
        return;
      }
      const ctx = lc.getContext("2d");
      if (!ctx) {
        laserRafRef.current = 0;
        return;
      }
      const { width, height } = canvasSizeRef.current;
      ctx.clearRect(0, 0, width, height);

      const alive: Array<Array<{ x: number; y: number; t: number }>> = [];
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (const stroke of laserStrokesRef.current) {
        const fresh = stroke.filter((pt) => now - pt.t < LASER_TTL_MS);
        if (fresh.length === 0) continue;
        alive.push(fresh);
        if (fresh.length === 1) {
          const pt = fresh[0];
          const a = Math.max(0, 1 - (now - pt.t) / LASER_TTL_MS);
          ctx.fillStyle = `rgba(255, 45, 32, ${(a * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255, 255, 255, ${(a * 0.92).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        for (let i = 1; i < fresh.length; i++) {
          const p0 = fresh[i - 1];
          const p1 = fresh[i];
          const age = now - p1.t;
          const a = Math.max(0, 1 - age / LASER_TTL_MS);
          const ease = a * a;
          // 3-layer neon laser beam: outer glow + vivid crimson + white-hot core
          ctx.strokeStyle = `rgba(255, 45, 32, ${(ease * 0.34).toFixed(3)})`;
          ctx.lineWidth = 7.5 * (0.4 + 0.6 * a);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 59, 48, ${(ease * 0.88).toFixed(3)})`;
          ctx.lineWidth = 3.5 * (0.35 + 0.65 * a);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${(ease * 0.92).toFixed(3)})`;
          ctx.lineWidth = 1.45 * (0.3 + 0.7 * a);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }

      laserStrokesRef.current = alive;
      if (alive.length > 0 || laserDrawingRef.current) {
        laserRafRef.current = window.requestAnimationFrame(render);
      } else {
        laserRafRef.current = 0;
      }
    };
    laserRafRef.current = window.requestAnimationFrame(render);
  }, []);

  useEffect(() => {
    return () => {
      if (laserRafRef.current) window.cancelAnimationFrame(laserRafRef.current);
    };
  }, []);

  const goTo = useCallback((nextIdx: number) => {
    const bounded = Math.min(Math.max(0, nextIdx), Math.max(0, activeDeck.length - 1));
    if (bounded !== indexRef.current) {
      setSlideDir(bounded > indexRef.current ? "next" : "prev");
    }
    indexRef.current = bounded;
    setIndex(bounded);
    setRevealStep(0);
    setNoteOpen(false);
    clearLaser();
    setStrokeCount((strokesByIndexRef.current[bounded] ?? []).length);
    redrawStrokes(bounded);
  }, [activeDeck.length, clearLaser, redrawStrokes]);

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

  // 画布随 questionPane 自适应（顶栏换行或打开侧边动态画板分屏时也精准贴合）
  useEffect(() => {
    const wrap = questionPaneRef.current;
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
      const lc = laserCanvasRef.current;
      if (lc) {
        lc.width = Math.max(1, Math.round(width * dpr));
        lc.height = Math.max(1, Math.round(height * dpr));
        const lctx = lc.getContext("2d");
        if (lctx) lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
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
      const target = event.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (event.key === "Escape") {
        event.preventDefault();
        if (timer.fullscreenClock) { timer.setFullscreenClock(false); return; }
        if (rollCallOpen) { setRollCallOpen(false); return; }
        if (timerMenuOpen) { setTimerMenuOpen(false); return; }
        if (mistakeDrawerOpen) { setMistakeDrawerOpen(false); return; }
        if (mathLabOpen) { setMathLabOpen(false); return; }
        if (noteOpen) { setNoteOpen(false); return; }
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        onClose();
        return;
      }
      if (inEditable) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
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
        clearLaser();
      } else if (event.key.toLowerCase() === "l") {
        event.preventDefault();
        setToolMode((mode) => (mode === "laser" ? "none" : "laser"));
        clearLaser();
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        setMathLabOpen((value) => !value);
      } else if (event.key.toLowerCase() === "z") {
        event.preventDefault();
        undoStroke();
      } else if (event.key.toLowerCase() === "c") {
        event.preventDefault();
        clearCanvas();
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        setNoteOpen((value) => !value);
      } else if (event.key.toLowerCase() === "t") {
        event.preventDefault();
        setTimerMenuOpen((value) => !value);
        setMistakeDrawerOpen(false);
      } else if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        setRollCallOpen((value) => !value);
      } else if (event.key.toLowerCase() === "w") {
        event.preventDefault();
        toggleCurrentMistake();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearCanvas, clearLaser, goTo, index, mathLabOpen, mistakeDrawerOpen, noteOpen, onClose, rollCallOpen, stepReveal, timer, timerMenuOpen, toggleCurrentMistake, toggleFullscreen, undoStroke]);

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

    if (laserEnabled) {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      laserDrawingRef.current = true;
      const pt = moveLaserDot(event.clientX, event.clientY);
      if (pt) {
        laserStrokesRef.current.push([{ x: pt.x, y: pt.y, t: performance.now() }]);
        startLaserLoop();
      }
      return;
    }
    if (!drawEnabled) return;
    const pos = normPos(event);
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
      const wrap = questionPaneRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      moveLaserDot(event.clientX, event.clientY);
      if (laserDrawingRef.current || (event.pointerType === "mouse" && (event.buttons & 1) === 1)) {
        laserDrawingRef.current = true;
        const native = event.nativeEvent;
        const samples = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [native];
        const list = samples.length ? samples : [native];
        let currentTrail = laserStrokesRef.current.at(-1);
        if (!currentTrail) {
          currentTrail = [];
          laserStrokesRef.current.push(currentTrail);
        }
        const now = performance.now();
        for (const s of list) {
          const px = s.clientX - rect.left;
          const py = s.clientY - rect.top;
          const prev = currentTrail.at(-1);
          if (!prev || Math.hypot(px - prev.x, py - prev.y) >= 1.5) {
            currentTrail.push({ x: px, y: py, t: now });
          }
        }
        startLaserLoop();
      }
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
    laserDrawingRef.current = false;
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
          <span className="presenter-counter">
            {mistakeReviewMode ? `易错讲评 ${index + 1} / ${activeDeck.length}` : `第 ${index + 1} / ${activeDeck.length} 题`}
          </span>
          {mistakeReviewMode && (
            <button
              type="button"
              className="presenter-btn active"
              onClick={() => {
                setMistakeReviewRequested(false);
                indexRef.current = 0;
                setIndex(0);
              }}
              title="退出仅讲易错模式，返回完整题组"
            >
              返回全卷 ({questions.length})
            </button>
          )}
          {current.sourceLabel && <small className="presenter-source">{current.sourceLabel}</small>}
        </div>
        <div className="presenter-controls">
          <div className="presenter-group" aria-label="字号调节">
            <button type="button" onClick={() => setFontSize((sz) => Math.max(16, sz - 2))} title="缩小字号 (-)"><Minus size={14} /></button>
            <span>{fontSize}px</span>
            <button type="button" onClick={() => setFontSize((sz) => Math.min(34, sz + 2))} title="放大字号 (+)"><Plus size={14} /></button>
          </div>
          <div className="presenter-group" aria-label="画笔与激光笔">
            <button type="button" className={drawEnabled ? "active" : ""} onClick={() => { setToolMode((m) => (m === "draw" ? "none" : "draw")); clearLaser(); }} title="电子白板圈画 (D)">
              <PenTool size={14} /> <span>{drawEnabled ? "圈画中" : "圈画"}</span>
            </button>
            <button type="button" className={laserEnabled ? "active" : ""} onClick={() => { setToolMode((m) => (m === "laser" ? "none" : "laser")); clearLaser(); }} title="激光指示与渐隐光束 (L)">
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
          <div className="presenter-group" aria-label="课堂互动工具箱">
            <button
              type="button"
              className={timerMenuOpen || timer.active ? "active" : ""}
              onClick={() => {
                setTimerMenuOpen((v) => !v);
                setMistakeDrawerOpen(false);
              }}
              title="全屏考试 / 随堂练倒计时（快捷键 T）"
            >
              <Clock size={14} />
              <span>{timer.active ? formatCountdownClock(timer.remainingSeconds).display : "计时"}</span>
            </button>
            <button
              type="button"
              className={rollCallOpen ? "active" : ""}
              onClick={() => {
                setRollCallOpen((v) => !v);
                setTimerMenuOpen(false);
                setMistakeDrawerOpen(false);
              }}
              title="课堂趣味随机抽签点名（快捷键 R）"
            >
              <Dices size={14} />
              <span>抽签</span>
            </button>
            <button
              type="button"
              className={isCurrentMistake ? "active" : ""}
              onClick={() => toggleCurrentMistake()}
              title="勾选本题为当堂全班易错题（快捷键 W）"
            >
              <Star size={14} fill={isCurrentMistake ? "currentColor" : "none"} />
              <span>{isCurrentMistake ? "已标易错" : "当堂易错"}</span>
            </button>
            {mistakeIds.length > 0 && (
              <button
                type="button"
                className={`qm-pt-mistake-count-btn${mistakeDrawerOpen ? " active" : ""}`}
                onClick={() => {
                  setMistakeDrawerOpen((v) => !v);
                  setTimerMenuOpen(false);
                }}
                title="查看当堂勾选易错题，一键汇入错题本或集中讲评"
              >
                <span>易错 {mistakeIds.length}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            className={`presenter-btn${mathLabOpen ? " active" : ""}`}
            onClick={() => setMathLabOpen((v) => !v)}
            title="动态数学画板（内置迷你 GeoGebra，按 M 切换）"
          >
            <Compass size={14} />
            <span>画板</span>
          </button>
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

      <div className={`presenter-stage-wrap${mathLabOpen ? " with-math-lab" : ""}`}>
        <div ref={questionPaneRef} className="presenter-question-pane">
          <canvas
            ref={canvasRef}
            className={`presenter-canvas${drawEnabled || laserEnabled ? " active" : ""}${laserEnabled ? " is-laser" : ""}`}
            style={{ touchAction: drawEnabled || laserEnabled ? "none" : "auto" }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              if (laserEnabled && !laserDrawingRef.current) hideLaserDot();
            }}
          />

          <canvas
            ref={laserCanvasRef}
            className="presenter-laser-canvas"
            aria-hidden="true"
          />

          <div
            ref={laserDotRef}
            className="presenter-laser-dot"
            aria-hidden="true"
          />

          <PresenterFloatingTimerBar timer={timer} />
          {timerMenuOpen && <PresenterTimerPopover timer={timer} onClose={() => setTimerMenuOpen(false)} />}
          <PresenterMistakeDrawer
            open={mistakeDrawerOpen}
            onClose={() => setMistakeDrawerOpen(false)}
            allQuestions={questions}
            mistakeIds={mistakeIds}
            onToggleMistake={(id) => toggleCurrentMistake(id)}
            mistakeReviewMode={mistakeReviewMode}
            onToggleMistakeReviewMode={(next) => {
              setMistakeReviewRequested(next);
              indexRef.current = 0;
              setIndex(0);
              setRevealStep(0);
            }}
            onJumpToQuestion={(qid) => {
              const targetList = mistakeReviewMode ? activeDeck : questions;
              const found = targetList.findIndex((q) => q.id === qid);
              if (found >= 0) goTo(found);
            }}
          />
          <PresenterFullscreenExamClock timer={timer} />
          <PresenterRollCallModal open={rollCallOpen} onClose={() => setRollCallOpen(false)} />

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
        {mathLabOpen && (() => {
          const inferred = inferMathLabModule(current.stem, current.tags);
          return (
            <aside className="presenter-math-lab-pane" aria-label="动态数学画板">
              <MathLabBoard
                key={current.id}
                compact
                forcedTheme={boardTheme}
                initialModule={inferred.module}
                initialSubPreset={inferred.subPreset}
                questionId={current.id}
                questionLabel={current.number ? `第 ${current.number} 题` : undefined}
                onClose={() => setMathLabOpen(false)}
              />
            </aside>
          );
        })()}
      </div>

      <footer className="presenter-footer">
        <div className="presenter-nav">
          <button type="button" className="presenter-btn" disabled={index <= 0} onClick={() => goTo(index - 1)}>
            <ChevronLeft size={16} /> 上一题
          </button>
          <div className="presenter-dots" role="tablist" aria-label="题目导航">
            {activeDeck.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === index}
                className={`${idx === index ? "active" : ""}${mistakeIds.includes(item.id) ? " is-mistake" : ""}`}
                onClick={() => goTo(idx)}
              >{idx + 1}</button>
            ))}
          </div>
          <button type="button" className="presenter-btn" disabled={index >= activeDeck.length - 1} onClick={() => goTo(index + 1)}>
            下一题 <ChevronRight size={16} />
          </button>
        </div>

        <div className="presenter-reveal-bar">
          <span className="presenter-shortcut-hint">←/→ 切题 · 空格解析 · T 计时 · R 抽签 · W 易错 · D 圈画 · L 激光 · M 画板</span>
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
