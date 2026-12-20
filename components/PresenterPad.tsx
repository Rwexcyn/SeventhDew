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
  Moon,
  PenTool,
  StickyNote,
  Sun,
  Undo2,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  createStrokeId,
  drawAllStrokes,
  drawStrokeIncrement,
  shouldKeepPoint,
  type InkPoint,
  type InkStroke,
  type PresenterSessionSnapshot,
  type PresenterSyncEvent,
} from "../lib/presenter-ink";
import { splitAnalysisSteps } from "../lib/presenter-steps";
import { stripLeadingQuestionNumber } from "../lib/question-text.js";
import { difficultyLabels, typeLabels } from "../lib/question-labels";
import type { QuestionDifficulty, QuestionType } from "../lib/types";
import { MathText } from "./MathText";

const PEN_COLORS = [
  { id: "red", label: "红笔", color: "#e53935", width: 3.5 },
  { id: "blue", label: "蓝笔", color: "#1e88e5", width: 3.5 },
  { id: "green", label: "绿笔", color: "#2e7d32", width: 3.5 },
  { id: "amber", label: "荧光黄", color: "rgba(255, 193, 7, 0.45)", width: 14 },
] as const;

export function PresenterPad({ sessionId, token }: { sessionId: string; token: string }) {
  const [snapshot, setSnapshot] = useState<PresenterSessionSnapshot | null>(null);
  const [status, setStatus] = useState<"connecting" | "connected" | "error">("connecting");
  const [errorMessage, setErrorMessage] = useState("");
  const [toolMode, setToolMode] = useState<"draw" | "laser" | "scroll">("draw");
  const [penIndex, setPenIndex] = useState(0);
  const [strokeCount, setStrokeCount] = useState(0);
  const [palmRejection, setPalmRejection] = useState(true);
  const [penDetected, setPenDetected] = useState(false);
  const [noteOpen, setNoteOpen] = useState(true);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasSizeRef = useRef({ width: 1, height: 1 });
  const strokesByIndexRef = useRef<Record<number, InkStroke[]>>({});
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const indexRef = useRef(0);
  const syncQueueRef = useRef<Array<Exclude<PresenterSyncEvent, { type: "snapshot" | "presence" }>>>([]);
  const syncInFlightRef = useRef(false);

  const currentIndex = snapshot?.index ?? 0;
  indexRef.current = currentIndex;
  const current = snapshot?.questions[currentIndex];
  const boardTheme = snapshot?.boardTheme ?? "light";
  const revealStep = snapshot?.revealStep ?? 0;
  const analysisSteps = useMemo(() => splitAnalysisSteps(current?.analysis ?? undefined), [current?.analysis]);
  const maxRevealStep = 1 + Math.max(1, analysisSteps.length);

  const redrawStrokes = useCallback((qIdx = indexRef.current) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawAllStrokes(ctx, strokesByIndexRef.current[qIdx] ?? [], canvasSizeRef.current.width, canvasSizeRef.current.height);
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
    const next = syncQueueRef.current.shift();
    if (!next) return;
    syncInFlightRef.current = true;
    void fetch(`/api/presenter-sessions/${encodeURIComponent(sessionId)}?t=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => undefined).finally(() => {
      syncInFlightRef.current = false;
      if (syncQueueRef.current.length) pumpQueue();
    });
  }, [sessionId, token]);

  const postEvent = useCallback((event: Exclude<PresenterSyncEvent, { type: "snapshot" | "presence" }>) => {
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

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setErrorMessage("缺少配对口令，请重新从 Mac 扫码连接。");
      return;
    }
    const url = `/api/presenter-sessions/${encodeURIComponent(sessionId)}/stream?t=${encodeURIComponent(token)}&role=ipad`;
    const es = new EventSource(url);
    es.onopen = () => setStatus("connected");
    es.onmessage = (message) => {
      let event: PresenterSyncEvent;
      try { event = JSON.parse(message.data) as PresenterSyncEvent; } catch { return; }
      if (event.type === "snapshot") {
        strokesByIndexRef.current = JSON.parse(JSON.stringify(event.state.strokesByIndex ?? {})) as Record<number, InkStroke[]>;
        setSnapshot(event.state);
        indexRef.current = event.state.index;
        setStrokeCount((strokesByIndexRef.current[event.state.index] ?? []).length);
        setStatus("connected");
        window.requestAnimationFrame(() => redrawStrokes(event.state.index));
        return;
      }
      if (event.type === "presence") return;
      if (event.sender === "ipad") return;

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
          const stroke = strokesByIndexRef.current[event.questionIndex]?.find((s) => s.id === event.strokeId);
          if (stroke) {
            const prevLen = stroke.points.length;
            stroke.points.push(...event.points);
            if (event.questionIndex === indexRef.current) drawIncrement(stroke, prevLen);
          }
          break;
        }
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
        case "laser":
          setLaserPos(event.pos);
          break;
        case "navigate":
          setSnapshot((prev) => (prev ? { ...prev, index: event.index, revealStep: event.revealStep ?? 0 } : prev));
          indexRef.current = event.index;
          setStrokeCount((strokesByIndexRef.current[event.index] ?? []).length);
          window.requestAnimationFrame(() => redrawStrokes(event.index));
          break;
        case "reveal":
          setSnapshot((prev) => (prev ? { ...prev, revealStep: event.revealStep } : prev));
          break;
        case "theme":
          setSnapshot((prev) => (prev ? { ...prev, boardTheme: event.boardTheme } : prev));
          break;
      }
    };
    es.onerror = () => {
      setStatus((prev) => (prev === "connected" ? "connecting" : "error"));
      setErrorMessage("与 Mac 大屏的连接已断开，正在重连…（若已关闭投屏，请重新扫码）");
    };
    return () => {
      es.close();
      flushPendingPoints();
    };
  }, [flushPendingPoints, redrawStrokes, sessionId, token]);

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
  }, [redrawStrokes, snapshot]);

  function normPos(event: React.PointerEvent<HTMLCanvasElement>): InkPoint {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(1, rect.height)));
    const p = event.pointerType === "pen" ? Math.min(1, Math.max(0.08, event.pressure || 0.5)) : 0.5;
    return { x, y, p };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === "pen" && !penDetected) {
      setPenDetected(true);
      setPalmRejection(true);
    }
    // 开启防手掌误触时：检测到 Apple Pencil 后忽略手指/手掌，避免写字蹭花画布
    if (palmRejection && penDetected && event.pointerType === "touch") return;
    if (toolMode === "scroll") return;

    const pos = normPos(event);
    if (toolMode === "laser") {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setLaserPos({ x: pos.x, y: pos.y });
      postEvent({ type: "laser", pos: { x: pos.x, y: pos.y }, sender: "ipad" });
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const pen = PEN_COLORS[penIndex] ?? PEN_COLORS[0];
    const stroke: InkStroke = { id: createStrokeId(), color: pen.color, width: pen.width, points: [pos] };
    const qIdx = indexRef.current;
    const list = [...(strokesByIndexRef.current[qIdx] ?? []), stroke];
    strokesByIndexRef.current[qIdx] = list;
    activeStrokeRef.current = stroke;
    setStrokeCount(list.length);
    drawIncrement(stroke, 0);
    postEvent({ type: "stroke_start", questionIndex: qIdx, stroke, sender: "ipad" });
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (palmRejection && penDetected && event.pointerType === "touch") return;
    if (toolMode === "laser") {
      const pos = normPos(event);
      setLaserPos({ x: pos.x, y: pos.y });
      postEvent({ type: "laser", pos: { x: pos.x, y: pos.y }, sender: "ipad" });
      return;
    }
    if (toolMode !== "draw" || !activeStrokeRef.current) return;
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
      postEvent({ type: "stroke_points", questionIndex: indexRef.current, strokeId: stroke.id, points: added, sender: "ipad" });
    }
  }

  function handlePointerUp() {
    if (toolMode === "laser") {
      setLaserPos(null);
      postEvent({ type: "laser", pos: null, sender: "ipad" });
      return;
    }
    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    activeStrokeRef.current = null;
    flushPendingPoints();
    postEvent({ type: "stroke_end", questionIndex: indexRef.current, strokeId: stroke.id, sender: "ipad" });
  }

  const goTo = (nextIdx: number) => {
    if (!snapshot) return;
    const bounded = Math.max(0, Math.min(snapshot.questions.length - 1, nextIdx));
    indexRef.current = bounded;
    setSnapshot({ ...snapshot, index: bounded, revealStep: 0 });
    setStrokeCount((strokesByIndexRef.current[bounded] ?? []).length);
    setLaserPos(null);
    redrawStrokes(bounded);
    postEvent({ type: "navigate", index: bounded, revealStep: 0, sender: "ipad" });
  };

  const stepReveal = () => {
    if (!snapshot) return;
    const next = snapshot.revealStep < maxRevealStep ? snapshot.revealStep + 1 : 0;
    setSnapshot({ ...snapshot, revealStep: next });
    postEvent({ type: "reveal", revealStep: next, sender: "ipad" });
  };

  const undo = () => {
    const qIdx = indexRef.current;
    const list = strokesByIndexRef.current[qIdx];
    if (!list?.length) return;
    list.pop();
    setStrokeCount(list.length);
    redrawStrokes(qIdx);
    postEvent({ type: "undo", questionIndex: qIdx, sender: "ipad" });
  };

  const clear = () => {
    const qIdx = indexRef.current;
    strokesByIndexRef.current[qIdx] = [];
    setStrokeCount(0);
    redrawStrokes(qIdx);
    postEvent({ type: "clear", questionIndex: qIdx, sender: "ipad" });
  };

  const toggleTheme = () => {
    if (!snapshot) return;
    const next = snapshot.boardTheme === "light" ? "dark" : "light";
    setSnapshot({ ...snapshot, boardTheme: next });
    postEvent({ type: "theme", boardTheme: next, sender: "ipad" });
  };

  if (!snapshot || !current) {
    return (
      <div className="ipad-pad-loading">
        <div className="ipad-pad-loading-card">
          {status === "error" ? <WifiOff size={32} /> : <Wifi size={32} />}
          <h1>{status === "error" ? "无法连接到 Mac 大屏" : "正在连接 Mac 课堂投屏…"}</h1>
          <p>{errorMessage || "请保持 iPad 与 Mac 在同一个 Wi-Fi 网络下"}</p>
        </div>
      </div>
    );
  }

  const questionAssets = (current.assets ?? []).filter((a) => a.role !== "answer" && a.url);
  const answerAssets = (current.assets ?? []).filter((a) => a.role === "answer" && a.url);
  const displayStem = current.number ? stripLeadingQuestionNumber(current.stem, current.number) : current.stem;
  const visibleAnalysisCount = Math.max(0, revealStep - 1);
  const hasNote = Boolean(current.teacherNote?.trim());

  return (
    <div className={`ipad-pad-root theme-${boardTheme}`}>
      <header className="ipad-pad-topbar">
        <div className="ipad-pad-title">
          <span className={`ipad-conn-pill ${status}`}>
            {status === "connected" ? <Wifi size={12} /> : <WifiOff size={12} />}
            {status === "connected" ? "已同步大屏" : "重连中"}
          </span>
          <strong>第 {currentIndex + 1} / {snapshot.questions.length} 题</strong>
        </div>

        <div className="ipad-pad-tools">
          <button
            type="button"
            className={toolMode === "draw" ? "active" : ""}
            onClick={() => { setToolMode("draw"); setLaserPos(null); }}
          >
            <PenTool size={15} /> <span>手写</span>
          </button>
          <button
            type="button"
            className={toolMode === "laser" ? "active" : ""}
            onClick={() => setToolMode("laser")}
          >
            <Crosshair size={15} /> <span>激光</span>
          </button>
          {PEN_COLORS.map((pen, idx) => (
            <button
              key={pen.id}
              type="button"
              className={`presenter-pen-dot${penIndex === idx && toolMode === "draw" ? " active" : ""}`}
              aria-label={pen.label}
              onClick={() => { setPenIndex(idx); setToolMode("draw"); }}
            >
              <i style={{ background: pen.color }} />
            </button>
          ))}
          <button
            type="button"
            className={palmRejection ? "active" : ""}
            onClick={() => setPalmRejection((v) => !v)}
            title="防手掌误触（Apple Pencil 专用）"
          >
            <Hand size={14} /> <span>{palmRejection ? "防误触" : "触控"}</span>
          </button>
          <button type="button" disabled={strokeCount === 0} onClick={undo} aria-label="撤销">
            <Undo2 size={15} />
          </button>
          <button type="button" disabled={strokeCount === 0} onClick={clear} aria-label="清空">
            <Eraser size={15} />
          </button>
          <button type="button" className={noteOpen ? "active" : ""} onClick={() => setNoteOpen((v) => !v)}>
            <StickyNote size={15} /> <span>提词</span>
          </button>
          <button type="button" onClick={toggleTheme} aria-label="切换主题">
            {boardTheme === "light" ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>
      </header>

      <div ref={stageWrapRef} className="ipad-pad-stage-wrap">
        <canvas
          ref={canvasRef}
          className={`ipad-pad-canvas${toolMode === "scroll" ? " passive" : ""}`}
          style={{ touchAction: toolMode === "scroll" ? "auto" : "none" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />

        {laserPos && (
          <div
            className="presenter-laser-dot"
            style={{ left: `${laserPos.x * 100}%`, top: `${laserPos.y * 100}%` }}
            aria-hidden="true"
          />
        )}

        <main className="ipad-pad-stage">
        <article className="ipad-pad-card">
          <div className="presenter-meta">
            <span className="presenter-num">例 {currentIndex + 1}</span>
            <span className="presenter-pill">{typeLabels[current.type as QuestionType] ?? current.type}</span>
            {current.difficulty && (
              <span className={`presenter-pill diff-${current.difficulty}`}>
                {difficultyLabels[current.difficulty as QuestionDifficulty] ?? current.difficulty}
              </span>
            )}
          </div>
          <div className="presenter-stem">
            <MathText text={displayStem} />
          </div>
          {questionAssets.length > 0 && (
            <div className="presenter-assets">
              {questionAssets.map((a) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={a.id} src={a.url!} alt={a.label || "题图"} decoding="async" />
              ))}
            </div>
          )}
          {Boolean(current.options?.length) && (
            <div className="presenter-options">
              {current.options!.map((o) => (
                <div key={o.key} className="presenter-option">
                  <b>{o.key}.</b>
                  <span><MathText text={o.content} /></span>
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
              <div className="presenter-analysis-steps">
                {analysisSteps.slice(0, visibleAnalysisCount).map((step, i) => (
                  <div key={i} className="presenter-analysis-step">
                    {analysisSteps.length > 1 && <span className="presenter-step-num">步骤 {i + 1}</span>}
                    <div><MathText text={step} /></div>
                  </div>
                ))}
              </div>
              {revealStep >= maxRevealStep && answerAssets.length > 0 && (
                <div className="presenter-assets">
                  {answerAssets.map((a) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={a.id} src={a.url!} alt={a.label || "解析图"} decoding="async" />
                  ))}
                </div>
              )}
            </section>
          )}
        </article>
        </main>

        {noteOpen && (
          <aside className="ipad-pad-note">
            <header>
              <span><StickyNote size={13} /> 私房提词 · 仅 iPad 可见（大屏已隐藏）</span>
              <button type="button" onClick={() => setNoteOpen(false)}>收起</button>
            </header>
            <p>{hasNote ? current.teacherNote : "本题暂无私房批注。写字时手掌可放心搭在屏幕上，Apple Pencil 自动防误触。"}</p>
          </aside>
        )}
      </div>

      <footer className="ipad-pad-footer">
        <button type="button" disabled={currentIndex <= 0} onClick={() => goTo(currentIndex - 1)}>
          <ChevronLeft size={18} /> 上一题
        </button>
        <button type="button" className="ipad-reveal-btn" onClick={stepReveal}>
          {revealStep < maxRevealStep ? (
            <>
              <Eye size={16} />
              {revealStep === 0 ? "同步亮出答案" : analysisSteps.length > 1 ? `亮出解析 ${visibleAnalysisCount + 1}/${analysisSteps.length}` : "同步亮出解析"}
            </>
          ) : (
            <><EyeOff size={16} /> 隐藏答案解析</>
          )}
        </button>
        <button type="button" disabled={currentIndex >= snapshot.questions.length - 1} onClick={() => goTo(currentIndex + 1)}>
          下一题 <ChevronRight size={18} />
        </button>
      </footer>
    </div>
  );
}
