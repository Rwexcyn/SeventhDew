"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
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
  Smartphone,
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
  type PresenterSyncEvent,
} from "../lib/presenter-ink";
import { renderQrSvg } from "../lib/qr-svg";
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

type PairSession = {
  sessionId: string;
  token: string;
  lanUrl: string;
  lanIps: string[];
  port: number;
};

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

  // iPad 无线配对状态
  const [pairOpen, setPairOpen] = useState(false);
  const [pairLoading, setPairLoading] = useState(false);
  const [pairError, setPairError] = useState("");
  const [pairSession, setPairSession] = useState<PairSession | null>(null);
  const [selectedIp, setSelectedIp] = useState("");
  const [ipadCount, setIpadCount] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasSizeRef = useRef({ width: 1, height: 1 });
  const strokesByIndexRef = useRef<Record<number, InkStroke[]>>({});
  const indexRef = useRef(index);
  indexRef.current = index;
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const recordedRef = useRef(false);

  // 同步相关 ref（单通道串行合并发送，彻底消除 HTTP 连接堆积与延迟）
  const sessionRef = useRef<PairSession | null>(null);
  sessionRef.current = pairSession;
  const syncQueueRef = useRef<Array<Exclude<PresenterSyncEvent, { type: "snapshot" | "presence" }>>>([]);
  const syncInFlightRef = useRef(false);

  const current = questions[index];
  const analysisSteps = useMemo(() => splitAnalysisSteps(current?.analysis), [current?.analysis]);
  const maxRevealStep = 1 + Math.max(1, analysisSteps.length);
  const drawEnabled = toolMode === "draw";
  const laserEnabled = toolMode === "laser";

  const activeLanUrl = useMemo(() => {
    if (!pairSession) return "";
    const ip = selectedIp || pairSession.lanIps[0] || "127.0.0.1";
    return `http://${ip}:${pairSession.port}/present/${pairSession.sessionId}?t=${encodeURIComponent(pairSession.token)}`;
  }, [pairSession, selectedIp]);

  const qrSvg = useMemo(() => {
    if (!activeLanUrl) return "";
    try { return renderQrSvg(activeLanUrl, 196); } catch { return ""; }
  }, [activeLanUrl]);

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

  const currentStrokes = useCallback((qIdx = indexRef.current) => {
    return strokesByIndexRef.current[qIdx] ?? [];
  }, []);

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

  const pumpQueue = useCallback(() => {
    if (syncInFlightRef.current) return;
    const session = sessionRef.current;
    const next = syncQueueRef.current.shift();
    if (!session || !next) return;
    syncInFlightRef.current = true;
    void fetch(`/api/presenter-sessions/${encodeURIComponent(session.sessionId)}?t=${encodeURIComponent(session.token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => undefined).finally(() => {
      syncInFlightRef.current = false;
      if (syncQueueRef.current.length) pumpQueue();
    });
  }, []);

  const postEvent = useCallback((event: Exclude<PresenterSyncEvent, { type: "snapshot" | "presence" }>) => {
    if (!sessionRef.current) return;
    const queue = syncQueueRef.current;
    if (event.type === "stroke_points") {
      const tail = queue.at(-1);
      if (tail && tail.type === "stroke_points" && tail.questionIndex === event.questionIndex && tail.strokeId === event.strokeId) {
        tail.points.push(...event.points);
        pumpQueue();
        return;
      }
      queue.push({ ...event, points: [...event.points] });
    } else if (event.type === "laser") {
      const existingIdx = queue.findIndex((item) => item.type === "laser");
      if (existingIdx !== -1) queue[existingIdx] = event;
      else queue.push(event);
    } else {
      queue.push(event);
    }
    pumpQueue();
  }, [pumpQueue]);

  const flushPendingPoints = useCallback(() => {
    pumpQueue();
  }, [pumpQueue]);

  const clearCanvas = useCallback((sync = true) => {
    const qIdx = indexRef.current;
    strokesByIndexRef.current[qIdx] = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    redrawStrokes(qIdx);
    if (sync) postEvent({ type: "clear", questionIndex: qIdx, sender: "host" });
  }, [postEvent, redrawStrokes]);

  const undoStroke = useCallback((sync = true) => {
    const qIdx = indexRef.current;
    const list = strokesByIndexRef.current[qIdx];
    if (!list?.length) return;
    list.pop();
    setStrokeCount(list.length);
    redrawStrokes(qIdx);
    if (sync) postEvent({ type: "undo", questionIndex: qIdx, sender: "host" });
  }, [postEvent, redrawStrokes]);

  const goTo = useCallback((nextIdx: number, sync = true, nextReveal = 0) => {
    const bounded = Math.min(Math.max(0, nextIdx), Math.max(0, questions.length - 1));
    indexRef.current = bounded;
    setIndex(bounded);
    setRevealStep(nextReveal);
    setNoteOpen(false);
    setLaserPos(null);
    setStrokeCount((strokesByIndexRef.current[bounded] ?? []).length);
    redrawStrokes(bounded);
    if (sync) postEvent({ type: "navigate", index: bounded, revealStep: nextReveal, sender: "host" });
  }, [postEvent, questions.length, redrawStrokes]);

  const stepReveal = useCallback(() => {
    setRevealStep((step) => {
      const next = step < maxRevealStep ? step + 1 : 0;
      postEvent({ type: "reveal", revealStep: next, sender: "host" });
      return next;
    });
  }, [maxRevealStep, postEvent]);

  const toggleTheme = useCallback(() => {
    setBoardTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      postEvent({ type: "theme", boardTheme: next, sender: "host" });
      return next;
    });
  }, [postEvent]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await rootRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {}
  }, []);

  // 打开 iPad 扫码配对（复用已创建的会话）
  const openIpadPairing = useCallback(async () => {
    setPairOpen((prev) => !prev);
    if (pairSession || pairLoading) return;
    setPairLoading(true);
    setPairError("");
    try {
      const response = await fetch("/api/presenter-sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          questions: questions.map((q) => ({
            id: q.id,
            number: q.number,
            type: q.type,
            stem: q.stem,
            options: q.options,
            answer: q.answer ?? null,
            analysis: q.analysis ?? null,
            teacherNote: q.teacherNote ?? null,
            difficulty: q.difficulty ?? null,
            tags: q.tags,
            sourceLabel: q.sourceLabel,
            assets: q.assets?.map((a) => ({ id: a.id, role: a.role ?? "question", url: a.url ?? null, label: a.label })),
          })),
          index: indexRef.current,
          revealStep,
          boardTheme,
          strokesByIndex: strokesByIndexRef.current,
        }),
      });
      const data = await response.json().catch(() => ({})) as Partial<PairSession> & { error?: string };
      if (!response.ok || !data.sessionId || !data.token || !data.lanUrl) {
        throw new Error(data.error ?? "创建配对二维码失败");
      }
      const created: PairSession = {
        sessionId: data.sessionId,
        token: data.token,
        lanUrl: data.lanUrl,
        lanIps: data.lanIps ?? [],
        port: data.port ?? 3050,
      };
      setPairSession(created);
      setSelectedIp(created.lanIps[0] ?? "");
    } catch (error) {
      setPairError(error instanceof Error ? error.message : "创建配对二维码失败");
    } finally {
      setPairLoading(false);
    }
  }, [boardTheme, pairLoading, pairSession, questions, revealStep, title]);

  // 订阅 SSE 接收来自 iPad 的实时笔迹与遥控指令
  useEffect(() => {
    if (!pairSession) return;
    const url = `/api/presenter-sessions/${encodeURIComponent(pairSession.sessionId)}/stream?t=${encodeURIComponent(pairSession.token)}&role=host`;
    const es = new EventSource(url);
    es.onmessage = (message) => {
      let event: PresenterSyncEvent;
      try { event = JSON.parse(message.data) as PresenterSyncEvent; } catch { return; }
      if (event.type === "presence") {
        setIpadCount(event.ipadCount);
        if (event.ipadCount > 0) setPairOpen(false);
        return;
      }
      if (event.type === "snapshot") {
        setIpadCount(event.state.ipadCount);
        return;
      }
      if (event.sender !== "ipad") return;

      switch (event.type) {
        case "stroke_start": {
          const list = strokesByIndexRef.current[event.questionIndex] ?? [];
          if (!list.some((s) => s.id === event.stroke.id)) {
            list.push(event.stroke);
            strokesByIndexRef.current[event.questionIndex] = list;
          }
          if (event.questionIndex === indexRef.current) {
            setStrokeCount(list.length);
            drawIncrement(event.stroke, 0);
          }
          break;
        }
        case "stroke_points": {
          const list = strokesByIndexRef.current[event.questionIndex];
          const stroke = list?.find((s) => s.id === event.strokeId);
          if (stroke) {
            const prevLen = stroke.points.length;
            stroke.points.push(...event.points);
            if (event.questionIndex === indexRef.current) drawIncrement(stroke, prevLen);
          }
          break;
        }
        case "stroke_end":
          break;
        case "undo": {
          const list = strokesByIndexRef.current[event.questionIndex];
          if (list?.length) list.pop();
          if (event.questionIndex === indexRef.current) {
            setStrokeCount(list?.length ?? 0);
            redrawStrokes(event.questionIndex);
          }
          break;
        }
        case "clear": {
          strokesByIndexRef.current[event.questionIndex] = [];
          if (event.questionIndex === indexRef.current) {
            setStrokeCount(0);
            redrawStrokes(event.questionIndex);
          }
          break;
        }
        case "laser": {
          setLaserPos(event.pos);
          break;
        }
        case "navigate": {
          goTo(event.index, false, event.revealStep ?? 0);
          break;
        }
        case "reveal": {
          setRevealStep(event.revealStep);
          break;
        }
        case "theme": {
          setBoardTheme(event.boardTheme);
          break;
        }
      }
    };
    return () => {
      es.close();
      flushPendingPoints();
    };
  }, [flushPendingPoints, goTo, pairSession, redrawStrokes]);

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
        if (pairOpen) { setPairOpen(false); return; }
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
  }, [clearCanvas, goTo, index, noteOpen, onClose, pairOpen, stepReveal, toggleFullscreen, undoStroke]);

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
      postEvent({ type: "laser", pos: { x: pos.x, y: pos.y }, sender: "host" });
      return;
    }
    if (!drawEnabled) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const pen = PEN_COLORS[penIndex] ?? PEN_COLORS[0];
    const stroke: InkStroke = { id: createStrokeId(), color: pen.color, width: pen.width, points: [pos] };
    const qIdx = indexRef.current;
    const list = [...currentStrokes(qIdx), stroke];
    strokesByIndexRef.current[qIdx] = list;
    activeStrokeRef.current = stroke;
    setStrokeCount(list.length);
    drawIncrement(stroke, 0);
    postEvent({ type: "stroke_start", questionIndex: qIdx, stroke, sender: "host" });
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
    const added: InkPoint[] = [];
    for (const s of list) {
      const pt: InkPoint = {
        x: Math.min(1, Math.max(0, (s.clientX - rect.left) / Math.max(1, rect.width))),
        y: Math.min(1, Math.max(0, (s.clientY - rect.top) / Math.max(1, rect.height))),
        p: s.pointerType === "pen" ? Math.min(1, Math.max(0.08, s.pressure || 0.5)) : 0.5,
      };
      if (shouldKeepPoint(stroke.points.at(-1), pt)) {
        stroke.points.push(pt);
        added.push(pt);
      }
    }
    if (added.length) {
      drawIncrement(stroke, prevLen);
      postEvent({ type: "stroke_points", questionIndex: indexRef.current, strokeId: stroke.id, points: added, sender: "host" });
    }
  }

  function handlePointerUp() {
    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    activeStrokeRef.current = null;
    flushPendingPoints();
    postEvent({ type: "stroke_end", questionIndex: indexRef.current, strokeId: stroke.id, sender: "host" });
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
          <button
            type="button"
            className={`presenter-btn presenter-ipad-btn${ipadCount > 0 ? " connected" : ""}${pairOpen ? " active" : ""}`}
            onClick={() => void openIpadPairing()}
            title="同 Wi-Fi 下 iPad 扫码即可无线手写 + 遥控翻页 + 私密看批注"
          >
            <Smartphone size={14} />
            <span>{ipadCount > 0 ? `iPad 已连接${ipadCount > 1 ? ` (${ipadCount})` : ""}` : "连 iPad 写字"}</span>
          </button>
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
              title={palmRejection ? "防误触已开启（仅 Apple Pencil / 鼠标书写）" : "开启防手掌误触（随航/iPad 推荐）"}
              aria-label="防手掌误触"
            >
              <Hand size={13} />
            </button>
            <button type="button" disabled={strokeCount === 0} onClick={() => undoStroke()} title="撤销上一笔 (Z)"><Undo2 size={14} /></button>
            <button type="button" disabled={strokeCount === 0} onClick={() => clearCanvas()} title="清空批注 (C)"><Eraser size={14} /></button>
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
          <button type="button" className="presenter-btn" onClick={toggleTheme} title="切换白板 / 黑板">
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

      {pairOpen && (
        <div className="presenter-ipad-popover" role="dialog" aria-label="连接 iPad 无线手写">
          <header>
            <strong><Smartphone size={15} /> 连接 iPad 无线手写伴侣</strong>
            <button type="button" onClick={() => setPairOpen(false)} aria-label="关闭二维码"><X size={14} /></button>
          </header>
          {pairLoading && <p className="presenter-ipad-tip">正在生成局域网连接码…</p>}
          {pairError && <p className="form-error">{pairError}</p>}
          {pairSession && (
            <>
              <div className="presenter-qr-box" dangerouslySetInnerHTML={{ __html: qrSvg }} />
              <p className="presenter-ipad-tip">
                确保 iPad 与 Mac 连接<strong>同一个 Wi-Fi</strong>，用 iPad 相机扫码打开即可用 Apple Pencil 实时书写、切题、私密看批注。
              </p>
              {pairSession.lanIps.length > 1 && (
                <label className="presenter-ip-select">
                  <span>切换网卡地址：</span>
                  <select value={selectedIp || pairSession.lanIps[0]} onChange={(e) => setSelectedIp(e.target.value)}>
                    {pairSession.lanIps.map((ip) => <option key={ip} value={ip}>{ip}</option>)}
                  </select>
                </label>
              )}
              <div className="presenter-url-row">
                <input readOnly value={activeLanUrl} aria-label="iPad 连接地址" onFocus={(e) => e.currentTarget.select()} />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(activeLanUrl);
                    setCopiedUrl(true);
                    window.setTimeout(() => setCopiedUrl(false), 1800);
                  }}
                >
                  {copiedUrl ? <><Check size={13} /> 已复制</> : <><Copy size={13} /> 复制</>}
                </button>
              </div>
              <small className={`presenter-ipad-status${ipadCount > 0 ? " online" : ""}`}>
                {ipadCount > 0 ? `已连接 ${ipadCount} 台 iPad · 笔迹实时同步中` : "等待 iPad 扫码加入…"}
              </small>
            </>
          )}
        </div>
      )}

      <div ref={stageWrapRef} className="presenter-stage-wrap">
        <canvas
          ref={canvasRef}
          className={`presenter-canvas${drawEnabled || laserEnabled ? " active" : ""}${laserEnabled ? " is-laser" : ""}`}
          style={{ touchAction: drawEnabled || laserEnabled ? "none" : "auto" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (laserEnabled) {
              setLaserPos(null);
              postEvent({ type: "laser", pos: null, sender: "host" });
            }
          }}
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
            <button type="button" className="presenter-btn" onClick={() => {
              setRevealStep(maxRevealStep);
              postEvent({ type: "reveal", revealStep: maxRevealStep, sender: "host" });
            }}>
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
