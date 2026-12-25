"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Lightbulb,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Presentation,
  Search,
  Sparkles,
  Trash2,
  X,
  PenTool,
  Check,
  BookOpen,
  RotateCcw,
} from "lucide-react";
import {
  BUILTIN_LESSON_MINDMAPS,
  MINDMAP_KIND_META,
  appendChildNode,
  collectLessonPresenterQuestions,
  computeRevealSequence,
  exampleToPresenterQuestion,
  findNodeById,
  layoutMindmapTree,
  removeNodeFromTree,
  updateNodeInTree,
  type LessonMindmap,
  type MindmapInlineExample,
  type MindmapNode,
  type MindmapNodeKind,
  type MindmapPinnedQuestion,
} from "../lib/lesson-mindmap";
import { inferMathLabModule } from "../lib/math-lab";
import { difficultyLabels, typeLabels } from "../lib/question-labels";
import type { QuestionType } from "../lib/types";
import { useEducationScope } from "./AppShell";
import { MathText } from "./MathText";
import type { PresenterQuestion } from "./ClassroomPresenter";

const ClassroomPresenter = dynamic(
  () => import("./ClassroomPresenter").then((m) => m.ClassroomPresenter),
  { ssr: false },
);

const STORAGE_KEY = "qimo-lesson-mindmaps-v1";

type SavedState = {
  aiLessons: LessonMindmap[];
  overrides: Record<string, LessonMindmap>;
};

function loadSavedState(): SavedState {
  if (typeof window === "undefined") return { aiLessons: [], overrides: {} };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { aiLessons: [], overrides: {} };
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    return {
      aiLessons: Array.isArray(parsed.aiLessons) ? parsed.aiLessons : [],
      overrides: parsed.overrides && typeof parsed.overrides === "object" ? parsed.overrides : {},
    };
  } catch {
    return { aiLessons: [], overrides: {} };
  }
}

function persistSavedState(state: SavedState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota failures
  }
}

type ApiQuestionRow = {
  id: string;
  number?: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer?: string;
  analysis?: string;
  difficulty?: "easy" | "medium" | "hard" | "challenge" | null;
  tags?: string[];
  source?: { documentName?: string };
};

export function LessonMindmapBoard({ initialLessonId }: { initialLessonId?: string | null }) {
  const { subject, stage } = useEducationScope();
  const [savedState, setSavedState] = useState<SavedState>({ aiLessons: [], overrides: {} });
  const [activeLessonId, setActiveLessonId] = useState<string>(
    initialLessonId && BUILTIN_LESSON_MINDMAPS.some((l) => l.id === initialLessonId)
      ? initialLessonId
      : BUILTIN_LESSON_MINDMAPS[0].id,
  );
  const [lessonSearch, setLessonSearch] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>(BUILTIN_LESSON_MINDMAPS[0].root.id);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [presentMode, setPresentMode] = useState(false);
  const [revealStep, setRevealStep] = useState(1);
  const [expandedExamples, setExpandedExamples] = useState<Set<string>>(() => new Set());
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Camera state for pan & zoom
  const [cam, setCam] = useState({ x: 40, y: 240, zoom: 0.92 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<null | { startX: number; startY: number; camX: number; camY: number }>(null);

  // AI generation modal
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiGrade, setAiGrade] = useState("高一");
  const [aiFocus, setAiFocus] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");

  // Node edit / add child / add example forms
  const [editingNode, setEditingNode] = useState(false);
  const [editDraft, setEditDraft] = useState({ label: "", summary: "", formula: "", teachingCue: "" });
  const [addingChild, setAddingChild] = useState(false);
  const [childDraft, setChildDraft] = useState<{ label: string; kind: MindmapNodeKind; summary: string; formula: string }>({
    label: "",
    kind: "method",
    summary: "",
    formula: "",
  });
  const [addingExample, setAddingExample] = useState(false);
  const [exampleDraft, setExampleDraft] = useState({ title: "", stem: "", answer: "", usageTip: "", analysis: "" });

  // Live SQLite bank matches
  const [bankMatches, setBankMatches] = useState<ApiQuestionRow[]>([]);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankNotice, setBankNotice] = useState("");

  // ClassroomPresenter overlay
  const [presenter, setPresenter] = useState<{ title: string; questions: PresenterQuestion[]; initialIndex?: number } | null>(null);

  // Hydrate saved state after mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const loaded = loadSavedState();
      setSavedState(loaded);
      if (initialLessonId) {
        const exists =
          BUILTIN_LESSON_MINDMAPS.some((l) => l.id === initialLessonId) ||
          loaded.aiLessons.some((l) => l.id === initialLessonId);
        if (exists) setActiveLessonId(initialLessonId);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialLessonId]);

  const allLessons = useMemo<LessonMindmap[]>(() => {
    const builtins = BUILTIN_LESSON_MINDMAPS.map((l) => savedState.overrides[l.id] ?? l);
    const aiOnes = savedState.aiLessons.map((l) => savedState.overrides[l.id] ?? l);
    return [...aiOnes, ...builtins];
  }, [savedState]);

  const filteredLessons = useMemo(() => {
    const q = lessonSearch.trim().toLowerCase();
    if (!q) return allLessons;
    return allLessons.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.chapter.toLowerCase().includes(q) ||
        l.grade.toLowerCase().includes(q),
    );
  }, [allLessons, lessonSearch]);

  const activeLesson = useMemo(
    () => allLessons.find((l) => l.id === activeLessonId) ?? allLessons[0],
    [allLessons, activeLessonId],
  );

  const revealSequence = useMemo(
    () => computeRevealSequence(activeLesson.root),
    [activeLesson.root],
  );

  const revealedIdSet = useMemo(() => {
    if (!presentMode) return null;
    const count = Math.min(Math.max(1, revealStep), revealSequence.length);
    return new Set(revealSequence.slice(0, count));
  }, [presentMode, revealStep, revealSequence]);

  const layout = useMemo(
    () => layoutMindmapTree(activeLesson.root, { collapsedIds, revealedIds: revealedIdSet }),
    [activeLesson.root, collapsedIds, revealedIdSet],
  );

  const selectedNode = useMemo(
    () => findNodeById(activeLesson.root, selectedNodeId) ?? activeLesson.root,
    [activeLesson.root, selectedNodeId],
  );

  const fitCamera = useCallback((targetLayout = layout) => {
    const stageEl = stageRef.current;
    if (!stageEl || !targetLayout.nodes.length) return;
    const rect = stageEl.getBoundingClientRect();
    const padX = 56;
    const padY = 56;
    const availW = Math.max(240, rect.width - padX * 2);
    const availH = Math.max(240, rect.height - padY * 2);
    const zoom = Math.max(0.52, Math.min(1.06, Math.min(availW / targetLayout.bounds.width, availH / targetLayout.bounds.height)));
    const centerX = (targetLayout.bounds.minX + targetLayout.bounds.maxX) / 2;
    const centerY = (targetLayout.bounds.minY + targetLayout.bounds.maxY) / 2;
    setCam({
      zoom: Number(zoom.toFixed(3)),
      x: rect.width / 2 - centerX * zoom,
      y: rect.height / 2 - centerY * zoom,
    });
  }, [layout]);

  // Auto-fit when switching lessons
  const fitLessonIdRef = useRef<string>("");
  useEffect(() => {
    if (fitLessonIdRef.current === activeLesson.id) return;
    fitLessonIdRef.current = activeLesson.id;
    const timer = window.setTimeout(() => {
      const full = layoutMindmapTree(activeLesson.root);
      fitCamera(full);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [activeLesson.id, activeLesson.root, fitCamera]);

  // Non-passive wheel zoom on canvas stage
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest(".lm-hud")) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      setCam((prev) => {
        const nextZoom = Math.max(0.45, Math.min(1.85, Number((prev.zoom * factor).toFixed(3))));
        const ratio = nextZoom / prev.zoom;
        return {
          zoom: nextZoom,
          x: px - (px - prev.x) * ratio,
          y: py - (py - prev.y) * ratio,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const stepReveal = useCallback((delta: number) => {
    setRevealStep((prev) => {
      const next = Math.min(revealSequence.length, Math.max(1, prev + delta));
      const newId = revealSequence[next - 1];
      if (newId) setSelectedNodeId(newId);
      return next;
    });
  }, [revealSequence]);

  // Keyboard shortcuts during step-by-step blackboard reveal mode
  useEffect(() => {
    if (!presentMode || presenter) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        stepReveal(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepReveal(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presentMode, presenter, stepReveal]);

  // Save lesson mutation helper
  const updateActiveLesson = useCallback(
    (updater: (lesson: LessonMindmap) => LessonMindmap) => {
      setSavedState((prev) => {
        const current = prev.overrides[activeLesson.id] ?? activeLesson;
        const nextLesson = updater(current);
        const next: SavedState = {
          aiLessons: prev.aiLessons.some((l) => l.id === nextLesson.id)
            ? prev.aiLessons.map((l) => (l.id === nextLesson.id ? nextLesson : l))
            : prev.aiLessons,
          overrides: { ...prev.overrides, [nextLesson.id]: nextLesson },
        };
        persistSavedState(next);
        return next;
      });
    },
    [activeLesson],
  );

  // Fetch matching real questions from local SQLite question bank for the selected node
  useEffect(() => {
    let cancelled = false;
    const tag = selectedNode.searchTag || activeLesson.root.searchTag || "";
    const kw = selectedNode.searchKeywords?.[0] || selectedNode.label;
    if (!tag && !kw) return;

    const timer = window.setTimeout(async () => {
      setBankLoading(true);
      setBankNotice("");
      try {
        // First try exact tag match
        const params = new URLSearchParams({ pageSize: "6", page: "1" });
        if (tag) params.set("tag", tag);
        else params.set("q", kw);
        let res = await fetch(`/api/questions?${params}`, { cache: "no-store" });
        let data = (await res.json().catch(() => null)) as { questions?: ApiQuestionRow[] } | null;
        let rows = Array.isArray(data?.questions) ? data.questions : [];

        // If tag yielded nothing, fall back to keyword search
        if (rows.length === 0 && tag && kw) {
          const fallbackParams = new URLSearchParams({ pageSize: "6", page: "1", q: kw });
          res = await fetch(`/api/questions?${fallbackParams}`, { cache: "no-store" });
          data = (await res.json().catch(() => null)) as { questions?: ApiQuestionRow[] } | null;
          rows = Array.isArray(data?.questions) ? data.questions : [];
        }

        if (!cancelled) {
          // Favor easy/medium questions first for new-lesson teaching
          const rank: Record<string, number> = { easy: 0, medium: 1, hard: 2, challenge: 3 };
          rows.sort((a, b) => (rank[a.difficulty ?? "medium"] ?? 1) - (rank[b.difficulty ?? "medium"] ?? 1));
          setBankMatches(rows.slice(0, 5));
        }
      } catch {
        if (!cancelled) {
          setBankMatches([]);
          setBankNotice("题库暂未响应，可直接查看上方内置示范例题。");
        }
      } finally {
        if (!cancelled) setBankLoading(false);
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedNode.id, selectedNode.searchTag, selectedNode.searchKeywords, selectedNode.label, activeLesson.root.searchTag]);

  const selectLesson = (lesson: LessonMindmap) => {
    setActiveLessonId(lesson.id);
    setSelectedNodeId(lesson.root.id);
    setCollapsedIds(new Set());
    setPresentMode(false);
    setRevealStep(1);
    setEditingNode(false);
    setAddingChild(false);
    setAddingExample(false);
    fitLessonIdRef.current = "";
  };

  const toggleCollapse = (nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const toggleFullscreen = async () => {
    const el = workspaceRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      // Ignore fullscreen denial
    }
  };

  const handleGenerateAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiTopic.trim() || aiBusy) return;
    setAiBusy(true);
    setAiError("");
    try {
      const res = await fetch("/api/lesson-mindmap/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topic: aiTopic.trim(),
          grade: aiGrade,
          focus: aiFocus.trim() || undefined,
          subject,
          stage,
        }),
      });
      const payload = (await res.json().catch(() => null)) as { lesson?: LessonMindmap; error?: string } | null;
      if (!res.ok || !payload?.lesson) {
        throw new Error(payload?.error || `生成失败（${res.status}）`);
      }
      const newLesson = payload.lesson;
      setSavedState((prev) => {
        const next: SavedState = {
          aiLessons: [newLesson, ...prev.aiLessons.filter((l) => l.id !== newLesson.id)],
          overrides: prev.overrides,
        };
        persistSavedState(next);
        return next;
      });
      setAiOpen(false);
      setAiTopic("");
      setAiFocus("");
      selectLesson(newLesson);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 生成失败，请稍后重试。");
    } finally {
      setAiBusy(false);
    }
  };

  const handleDeleteAiLesson = (id: string) => {
    setSavedState((prev) => {
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[id];
      const next: SavedState = {
        aiLessons: prev.aiLessons.filter((l) => l.id !== id),
        overrides: nextOverrides,
      };
      persistSavedState(next);
      return next;
    });
    if (activeLesson.id === id) {
      selectLesson(BUILTIN_LESSON_MINDMAPS[0]);
    }
  };

  const startEditNode = () => {
    setEditDraft({
      label: selectedNode.label,
      summary: selectedNode.summary,
      formula: selectedNode.formula ?? "",
      teachingCue: selectedNode.teachingCue ?? "",
    });
    setEditingNode(true);
    setAddingChild(false);
    setAddingExample(false);
  };

  const saveEditNode = () => {
    if (!editDraft.label.trim()) return;
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: updateNodeInTree(lesson.root, selectedNode.id, (n) => ({
        ...n,
        label: editDraft.label.trim(),
        summary: editDraft.summary.trim() || n.summary,
        formula: editDraft.formula.trim() || undefined,
        teachingCue: editDraft.teachingCue.trim() || undefined,
      })),
    }));
    setEditingNode(false);
  };

  const saveAddChild = () => {
    if (!childDraft.label.trim()) return;
    const newId = `node-${Date.now().toString(36)}`;
    const newChild: MindmapNode = {
      id: newId,
      label: childDraft.label.trim(),
      kind: childDraft.kind,
      summary: childDraft.summary.trim() || "待补充讲解要点",
      formula: childDraft.formula.trim() || undefined,
      examples: [],
      pinnedQuestions: [],
    };
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: appendChildNode(lesson.root, selectedNode.id, newChild),
    }));
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      next.delete(selectedNode.id);
      return next;
    });
    setChildDraft({ label: "", kind: "method", summary: "", formula: "" });
    setAddingChild(false);
    setSelectedNodeId(newId);
  };

  const handleRemoveNode = () => {
    if (selectedNode.id === activeLesson.root.id) return;
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: removeNodeFromTree(lesson.root, selectedNode.id),
    }));
    setSelectedNodeId(activeLesson.root.id);
  };

  const saveAddExample = () => {
    if (!exampleDraft.stem.trim()) return;
    const ex: MindmapInlineExample = {
      id: `ex-${Date.now().toString(36)}`,
      title: exampleDraft.title.trim() || `小例题 ${(selectedNode.examples?.length ?? 0) + 1}`,
      stem: exampleDraft.stem.trim(),
      answer: exampleDraft.answer.trim() || "略",
      usageTip: exampleDraft.usageTip.trim() || "对照本节点定义与核心公式代入求解。",
      analysis: exampleDraft.analysis.trim() || undefined,
    };
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: updateNodeInTree(lesson.root, selectedNode.id, (n) => ({
        ...n,
        examples: [...(n.examples ?? []), ex],
      })),
    }));
    setExampleDraft({ title: "", stem: "", answer: "", usageTip: "", analysis: "" });
    setAddingExample(false);
  };

  const removeExample = (exampleId: string) => {
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: updateNodeInTree(lesson.root, selectedNode.id, (n) => ({
        ...n,
        examples: (n.examples ?? []).filter((e) => e.id !== exampleId),
      })),
    }));
  };

  const pinBankQuestion = (q: ApiQuestionRow) => {
    const pinned: MindmapPinnedQuestion = {
      id: q.id,
      number: q.number,
      type: q.type,
      stem: q.stem,
      options: q.options,
      answer: q.answer,
      analysis: q.analysis,
      difficulty: q.difficulty,
      tags: q.tags,
      sourceLabel: q.source?.documentName ? `${q.source.documentName} · 第 ${q.number ?? ""} 题` : "题库好题",
    };
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: updateNodeInTree(lesson.root, selectedNode.id, (n) => {
        const current = n.pinnedQuestions ?? [];
        if (current.some((item) => item.id === pinned.id)) return n;
        return { ...n, pinnedQuestions: [...current, pinned] };
      }),
    }));
  };

  const unpinBankQuestion = (questionId: string) => {
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: updateNodeInTree(lesson.root, selectedNode.id, (n) => ({
        ...n,
        pinnedQuestions: (n.pinnedQuestions ?? []).filter((item) => item.id !== questionId),
      })),
    }));
  };

  const resetLessonOverride = () => {
    setSavedState((prev) => {
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[activeLesson.id];
      const next = { aiLessons: prev.aiLessons, overrides: nextOverrides };
      persistSavedState(next);
      return next;
    });
  };

  const totalLessonExamples = useMemo(() => collectLessonPresenterQuestions(activeLesson), [activeLesson]);
  const isOverridden = Boolean(savedState.overrides[activeLesson.id]);
  const pinnedIds = useMemo(
    () => new Set((selectedNode.pinnedQuestions ?? []).map((p) => p.id)),
    [selectedNode.pinnedQuestions],
  );
  const labInfo = useMemo(
    () =>
      activeLesson.mathLabModule
        ? { module: activeLesson.mathLabModule, subPreset: activeLesson.mathLabPreset }
        : inferMathLabModule(activeLesson.title, [selectedNode.label, selectedNode.searchTag ?? ""]),
    [activeLesson, selectedNode.label, selectedNode.searchTag],
  );
  const nodeMeta = MINDMAP_KIND_META[selectedNode.kind] ?? MINDMAP_KIND_META.concept;

  return (
    <div className="lm-root" ref={workspaceRef}>
      {/* Top Lesson Picker & Presentation Toolbar */}
      <div className="lm-toolbar">
        <div className="lm-lesson-bar">
          <div className="lm-search-box">
            <Search size={14} />
            <input
              value={lessonSearch}
              onChange={(e) => setLessonSearch(e.target.value)}
              placeholder="搜索新课课题（如 单调性、椭圆、导数）…"
            />
          </div>
          <div className="lm-lesson-pills" role="tablist" aria-label="选择新课导图">
            {filteredLessons.map((lesson) => (
              <button
                key={lesson.id}
                type="button"
                role="tab"
                aria-selected={lesson.id === activeLesson.id}
                className={`lm-lesson-pill${lesson.id === activeLesson.id ? " active" : ""}`}
                onClick={() => selectLesson(lesson)}
              >
                {lesson.source === "ai" && <Sparkles size={11} />}
                <span>{lesson.title}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="lm-actions-bar">
          <button
            type="button"
            className="boost-btn primary small"
            onClick={() => { setAiError(""); setAiOpen(true); }}
          >
            <Sparkles size={14} /> AI 生成新课导图
          </button>
          <button
            type="button"
            className={`boost-btn small${presentMode ? " accent" : " subtle"}`}
            onClick={() => {
              if (presentMode) {
                setPresentMode(false);
              } else {
                setPresentMode(true);
                setRevealStep(1);
                setSelectedNodeId(activeLesson.root.id);
              }
            }}
          >
            <Play size={13} /> {presentMode ? "退出逐层演示" : "逐层演示"}
          </button>
          <button
            type="button"
            className="boost-btn small subtle"
            disabled={!totalLessonExamples.length}
            onClick={() =>
              setPresenter({
                title: `${activeLesson.title} · 新课配套例题`,
                questions: totalLessonExamples,
                initialIndex: 0,
              })
            }
          >
            <Presentation size={14} /> 整课例题投屏 ({totalLessonExamples.length})
          </button>
          <button
            type="button"
            className="boost-icon-btn"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? "退出全屏" : "全屏板书演示"}
            aria-label={isFullscreen ? "退出全屏" : "全屏演示"}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {/* Step-by-step Blackboard Reveal Strip */}
      {presentMode && (
        <div className="lm-reveal-bar">
          <span className="lm-reveal-badge">
            <BookOpen size={13} /> 课堂逐层展开 · 第 <strong>{revealStep}</strong> / {revealSequence.length} 步
          </span>
          <div className="lm-reveal-controls">
            <button type="button" className="boost-btn small subtle" disabled={revealStep <= 1} onClick={() => stepReveal(-1)}>
              <ChevronLeft size={14} /> 上一步
            </button>
            <button type="button" className="boost-btn small primary" disabled={revealStep >= revealSequence.length} onClick={() => stepReveal(1)}>
              下一步 <ChevronRight size={14} />
            </button>
            <button
              type="button"
              className="boost-btn small subtle"
              onClick={() => {
                setRevealStep(revealSequence.length);
                fitCamera(layoutMindmapTree(activeLesson.root));
              }}
            >
              全部展开
            </button>
          </div>
          <small className="lm-reveal-hint">快捷键：空格 / → 下一步，← 上一步</small>
        </div>
      )}

      {/* Main Split Workspace: Mindmap Canvas + Teaching & Example Inspector */}
      <div className="lm-workspace">
        <div
          className="lm-stage"
          ref={stageRef}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement | null)?.closest(".lm-node-card, .lm-hud")) return;
            dragRef.current = { startX: e.clientX, startY: e.clientY, camX: cam.x, camY: cam.y };
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            setCam((prev) => ({
              ...prev,
              x: d.camX + (e.clientX - d.startX),
              y: d.camY + (e.clientY - d.startY),
            }));
          }}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
        >
          <div className="lm-lesson-caption">
            <span>{activeLesson.chapter} · {activeLesson.grade}</span>
            <strong>{activeLesson.title}</strong>
            {activeLesson.source === "ai" && (
              <button type="button" className="lm-delete-lesson-btn" onClick={() => handleDeleteAiLesson(activeLesson.id)} title="删除该 AI 导图">
                <Trash2 size={12} />
              </button>
            )}
          </div>

          <div
            className="lm-world"
            style={{ transform: `translate3d(${cam.x.toFixed(1)}px, ${cam.y.toFixed(1)}px, 0) scale(${cam.zoom})` }}
          >
            {/* Smooth Cubic Bezier Connectors */}
            <svg className="lm-edges-svg" aria-hidden="true">
              {layout.edges.map((edge) => {
                const dx = Math.max(36, (edge.x2 - edge.x1) * 0.52);
                const d = `M ${edge.x1} ${edge.y1} C ${edge.x1 + dx} ${edge.y1}, ${edge.x2 - dx} ${edge.y2}, ${edge.x2} ${edge.y2}`;
                return (
                  <path
                    key={edge.id}
                    d={d}
                    stroke={edge.color}
                    strokeWidth={edge.depth === 1 ? 2.4 : 1.8}
                    strokeOpacity={0.55}
                    fill="none"
                  />
                );
              })}
            </svg>

            {/* Mindmap Node Cards */}
            {layout.nodes.map((item) => {
              const meta = MINDMAP_KIND_META[item.node.kind] ?? MINDMAP_KIND_META.concept;
              const isSelected = item.id === selectedNode.id;
              const qCount = item.exampleCount + item.pinnedCount;
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  className={`lm-node-card kind-${item.node.kind}${item.depth === 0 ? " is-root" : ""}${isSelected ? " is-selected" : ""}`}
                  style={{
                    left: `${item.x}px`,
                    top: `${item.y}px`,
                    width: `${item.width}px`,
                    minHeight: `${item.height}px`,
                    ["--node-accent" as string]: meta.color,
                  }}
                  onClick={() => setSelectedNodeId(item.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedNodeId(item.id);
                    }
                  }}
                >
                  <div className="lm-node-top">
                    <span className="lm-node-kind">
                      <i style={{ background: meta.color }} />
                      {meta.shortLabel}
                    </span>
                    {qCount > 0 && (
                      <span className="lm-node-ex-badge" title={`含 ${qCount} 道配套例题`}>
                        例 {qCount}
                      </span>
                    )}
                  </div>
                  <div className="lm-node-title">
                    <MathText text={item.node.label} />
                  </div>
                  {item.node.formula && (
                    <div className="lm-node-formula">
                      <MathText text={item.node.formula} />
                    </div>
                  )}
                  {item.hasChildren && !presentMode && (
                    <button
                      type="button"
                      className="lm-collapse-dot"
                      aria-label={item.isCollapsed ? `展开 ${item.hiddenChildCount} 个子节点` : "收起子节点"}
                      title={item.isCollapsed ? `展开 ${item.hiddenChildCount} 个子节点` : "收起子节点"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCollapse(item.id);
                      }}
                    >
                      {item.isCollapsed ? `+${item.hiddenChildCount}` : "−"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="lm-hud">
            <button
              type="button"
              aria-label="放大导图"
              onClick={() => setCam((p) => ({ ...p, zoom: Math.min(1.85, Number((p.zoom * 1.15).toFixed(3))) }))}
            >
              <Plus size={14} />
            </button>
            <span>{Math.round(cam.zoom * 100)}%</span>
            <button
              type="button"
              aria-label="缩小导图"
              onClick={() => setCam((p) => ({ ...p, zoom: Math.max(0.45, Number((p.zoom * 0.87).toFixed(3))) }))}
            >
              <Minus size={14} />
            </button>
            <button type="button" aria-label="居中适配" title="居中适配整张导图" onClick={() => fitCamera()}>
              <Maximize2 size={13} />
            </button>
          </div>

          <div className="lm-legend">
            {(["prereq", "concept", "property", "method", "pitfall"] as const).map((k) => (
              <span key={k}>
                <i style={{ background: MINDMAP_KIND_META[k].color }} />
                {MINDMAP_KIND_META[k].label}
              </span>
            ))}
          </div>
        </div>

        {/* Right Teaching & Example Inspector */}
        <aside className="lm-inspector" aria-label="节点讲解与配套例题">
          <div className="lm-inspector-head">
            <div className="lm-inspector-badges">
              <span className="lm-kind-pill" style={{ color: nodeMeta.color, borderColor: nodeMeta.color }}>
                {nodeMeta.label}
              </span>
              {isOverridden && (
                <button type="button" className="lm-reset-link" onClick={resetLessonOverride} title="恢复此课初始内容">
                  <RotateCcw size={12} /> 恢复默认
                </button>
              )}
            </div>
            <div className="lm-inspector-title-row">
              <h2><MathText text={selectedNode.label} /></h2>
              <div className="lm-node-tool-btns">
                <button type="button" onClick={startEditNode} title="编辑节点" aria-label="编辑节点">
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingChild((v) => !v);
                    setEditingNode(false);
                    setAddingExample(false);
                  }}
                  title="添加子节点"
                  aria-label="添加子节点"
                >
                  <Plus size={14} />
                </button>
                {selectedNode.id !== activeLesson.root.id && (
                  <button type="button" className="danger" onClick={handleRemoveNode} title="删除此节点" aria-label="删除此节点">
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
            <p className="lm-node-summary"><MathText text={selectedNode.summary} /></p>
          </div>

          {/* Inline Node Editor */}
          {editingNode && (
            <div className="lm-inline-form">
              <label>
                <span>节点标题</span>
                <input value={editDraft.label} onChange={(e) => setEditDraft((p) => ({ ...p, label: e.target.value }))} />
              </label>
              <label>
                <span>核心讲解</span>
                <textarea rows={2} value={editDraft.summary} onChange={(e) => setEditDraft((p) => ({ ...p, summary: e.target.value }))} />
              </label>
              <label>
                <span>重点公式（可用 $...$）</span>
                <input value={editDraft.formula} onChange={(e) => setEditDraft((p) => ({ ...p, formula: e.target.value }))} placeholder="如：$f'(x)>0$" />
              </label>
              <label>
                <span>课堂引入 / 板书提示</span>
                <input value={editDraft.teachingCue} onChange={(e) => setEditDraft((p) => ({ ...p, teachingCue: e.target.value }))} />
              </label>
              <div className="lm-inline-form-actions">
                <button type="button" className="boost-btn small subtle" onClick={() => setEditingNode(false)}>取消</button>
                <button type="button" className="boost-btn small primary" onClick={saveEditNode}><Check size={13} /> 保存</button>
              </div>
            </div>
          )}

          {/* Add Child Node Form */}
          {addingChild && (
            <div className="lm-inline-form">
              <label>
                <span>子节点名称</span>
                <input value={childDraft.label} onChange={(e) => setChildDraft((p) => ({ ...p, label: e.target.value }))} placeholder="如：常用放缩不等式" />
              </label>
              <label>
                <span>节点类型</span>
                <select value={childDraft.kind} onChange={(e) => setChildDraft((p) => ({ ...p, kind: e.target.value as MindmapNodeKind }))}>
                  <option value="prereq">前置旧知</option>
                  <option value="concept">核心概念</option>
                  <option value="property">性质定理</option>
                  <option value="method">题型方法</option>
                  <option value="pitfall">易错警示</option>
                </select>
              </label>
              <label>
                <span>讲解要点</span>
                <textarea rows={2} value={childDraft.summary} onChange={(e) => setChildDraft((p) => ({ ...p, summary: e.target.value }))} />
              </label>
              <label>
                <span>公式（可选）</span>
                <input value={childDraft.formula} onChange={(e) => setChildDraft((p) => ({ ...p, formula: e.target.value }))} />
              </label>
              <div className="lm-inline-form-actions">
                <button type="button" className="boost-btn small subtle" onClick={() => setAddingChild(false)}>取消</button>
                <button type="button" className="boost-btn small primary" onClick={saveAddChild}><Plus size={13} /> 添加</button>
              </div>
            </div>
          )}

          {/* Formula Box */}
          {selectedNode.formula && (
            <div className="lm-formula-box">
              <span className="lm-formula-label">核心公式 / 结论</span>
              <div className="lm-formula-math"><MathText text={selectedNode.formula} /></div>
            </div>
          )}

          {/* Teaching Cue */}
          {selectedNode.teachingCue && (
            <div className="lm-teaching-cue">
              <Lightbulb size={15} />
              <div>
                <strong>课堂提问 / 板书建议</strong>
                <p><MathText text={selectedNode.teachingCue} /></p>
              </div>
            </div>
          )}

          {/* Curated Demonstration Examples ("怎么用这个知识点") */}
          <div className="lm-section">
            <div className="lm-section-head">
              <h4>示范例题 · 讲清怎么用 ({selectedNode.examples?.length ?? 0})</h4>
              <button
                type="button"
                className="lm-mini-btn"
                onClick={() => {
                  setAddingExample((v) => !v);
                  setEditingNode(false);
                  setAddingChild(false);
                }}
              >
                <Plus size={12} /> 补充一题
              </button>
            </div>

            {addingExample && (
              <div className="lm-inline-form">
                <label>
                  <span>例题标题</span>
                  <input value={exampleDraft.title} onChange={(e) => setExampleDraft((p) => ({ ...p, title: e.target.value }))} placeholder="如：入门代入练手" />
                </label>
                <label>
                  <span>题干（支持 $...$ 公式）</span>
                  <textarea rows={2} value={exampleDraft.stem} onChange={(e) => setExampleDraft((p) => ({ ...p, stem: e.target.value }))} />
                </label>
                <label>
                  <span>知识点怎么用（一句话点拨）</span>
                  <input value={exampleDraft.usageTip} onChange={(e) => setExampleDraft((p) => ({ ...p, usageTip: e.target.value }))} placeholder="告诉学生看到什么条件就套这条性质" />
                </label>
                <label>
                  <span>答案</span>
                  <input value={exampleDraft.answer} onChange={(e) => setExampleDraft((p) => ({ ...p, answer: e.target.value }))} />
                </label>
                <label>
                  <span>解析（可选）</span>
                  <textarea rows={2} value={exampleDraft.analysis} onChange={(e) => setExampleDraft((p) => ({ ...p, analysis: e.target.value }))} />
                </label>
                <div className="lm-inline-form-actions">
                  <button type="button" className="boost-btn small subtle" onClick={() => setAddingExample(false)}>取消</button>
                  <button type="button" className="boost-btn small primary" onClick={saveAddExample}><Check size={13} /> 保存例题</button>
                </div>
              </div>
            )}

            {(!selectedNode.examples || selectedNode.examples.length === 0) ? (
              <p className="lm-empty-note">当前节点暂无内置小例题，可从下方「本机题库配题」一键挂题，或点击「补充一题」自己写。</p>
            ) : (
              <div className="lm-example-list">
                {selectedNode.examples.map((ex, idx) => {
                  const isExp = expandedExamples.has(ex.id);
                  return (
                    <article key={ex.id} className="lm-example-card">
                      <div className="lm-example-head">
                        <span className="lm-example-title">例 {idx + 1} · {ex.title}</span>
                        <div className="lm-example-btns">
                          <button
                            type="button"
                            className="lm-mini-btn accent"
                            onClick={() =>
                              setPresenter({
                                title: `${selectedNode.label} · ${ex.title}`,
                                questions: [exampleToPresenterQuestion(ex, selectedNode.label, `例 ${idx + 1}`)],
                              })
                            }
                          >
                            <Presentation size={11} /> 投屏
                          </button>
                          <button
                            type="button"
                            className="lm-mini-icon"
                            title="移除此例题"
                            aria-label="移除此例题"
                            onClick={() => removeExample(ex.id)}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                      <div className="lm-example-stem"><MathText text={ex.stem} /></div>
                      <div className="lm-usage-tip">
                        <strong>怎么用：</strong><MathText text={ex.usageTip} />
                      </div>
                      <button
                        type="button"
                        className="lm-expand-answer-btn"
                        onClick={() =>
                          setExpandedExamples((prev) => {
                            const next = new Set(prev);
                            if (next.has(ex.id)) next.delete(ex.id);
                            else next.add(ex.id);
                            return next;
                          })
                        }
                      >
                        <Eye size={12} />
                        <span>{isExp ? "收起答案与解析" : "查看答案与解析"}</span>
                        <ChevronDown size={12} className={isExp ? "rotated" : ""} />
                      </button>
                      {isExp && (
                        <div className="lm-example-solution">
                          <div><strong>答案：</strong><MathText text={ex.answer} /></div>
                          {ex.analysis && <div><strong>解析：</strong><MathText text={ex.analysis} /></div>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pinned Real Bank Questions */}
          {Boolean(selectedNode.pinnedQuestions?.length) && (
            <div className="lm-section">
              <div className="lm-section-head">
                <h4>已挂题库例题 ({selectedNode.pinnedQuestions!.length})</h4>
              </div>
              <div className="lm-example-list">
                {selectedNode.pinnedQuestions!.map((pq) => (
                  <article key={pq.id} className="lm-example-card pinned">
                    <div className="lm-example-head">
                      <span className="lm-example-title"><Pin size={11} /> {typeLabels[pq.type as QuestionType] ?? pq.type}</span>
                      <div className="lm-example-btns">
                        <button
                          type="button"
                          className="lm-mini-btn accent"
                          onClick={() => setPresenter({ title: `${selectedNode.label} · 题库例题`, questions: [pq] })}
                        >
                          <Presentation size={11} /> 投屏
                        </button>
                        <button
                          type="button"
                          className="lm-mini-icon"
                          title="从本节点取消挂载"
                          aria-label="取消挂载"
                          onClick={() => unpinBankQuestion(pq.id)}
                        >
                          <PinOff size={12} />
                        </button>
                      </div>
                    </div>
                    <div className="lm-example-stem"><MathText text={pq.stem.slice(0, 140) + (pq.stem.length > 140 ? "…" : "")} /></div>
                    {pq.sourceLabel && <small className="lm-source-note">{pq.sourceLabel}</small>}
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* Live SQLite Bank Recommendations */}
          <div className="lm-section">
            <div className="lm-section-head">
              <h4>题库智能配题（优先入门/中档）</h4>
              {bankLoading && <LoaderCircle size={13} className="spin" />}
            </div>
            {bankNotice && <p className="lm-empty-note">{bankNotice}</p>}
            {!bankLoading && bankMatches.length === 0 && !bankNotice && (
              <p className="lm-empty-note">题库中暂未匹配到相关已入库题目。</p>
            )}
            <div className="lm-bank-list">
              {bankMatches.map((q) => {
                const alreadyPinned = pinnedIds.has(q.id);
                return (
                  <div key={q.id} className="lm-bank-item">
                    <div className="lm-bank-meta">
                      <span>{typeLabels[q.type as QuestionType] ?? q.type}</span>
                      {q.difficulty && <span className={`diff-${q.difficulty}`}>{difficultyLabels[q.difficulty]}</span>}
                    </div>
                    <div className="lm-bank-stem"><MathText text={q.stem.slice(0, 100) + (q.stem.length > 100 ? "…" : "")} /></div>
                    <div className="lm-bank-actions">
                      <button
                        type="button"
                        className={`lm-mini-btn${alreadyPinned ? " pinned" : ""}`}
                        disabled={alreadyPinned}
                        onClick={() => pinBankQuestion(q)}
                      >
                        {alreadyPinned ? <><Check size={11} /> 已挂载</> : <><Pin size={11} /> 挂到本节点</>}
                      </button>
                      <button
                        type="button"
                        className="lm-mini-btn accent"
                        onClick={() =>
                          setPresenter({
                            title: `${selectedNode.label} · 课堂例题`,
                            questions: [{
                              id: q.id,
                              number: q.number,
                              type: q.type,
                              stem: q.stem,
                              options: q.options,
                              answer: q.answer,
                              analysis: q.analysis,
                              difficulty: q.difficulty,
                              tags: q.tags,
                              sourceLabel: q.source?.documentName,
                            }],
                          })
                        }
                      >
                        <Presentation size={11} /> 投屏讲题
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cross-App Links */}
          <div className="lm-quick-links">
            <Link
              href={`/math-lab?module=${encodeURIComponent(labInfo.module)}${labInfo.subPreset ? `&preset=${encodeURIComponent(labInfo.subPreset)}` : ""}`}
              className="boost-btn small subtle"
            >
              <Compass size={14} /> 在动态画板中演示
            </Link>
            <Link
              href={`/question-studio?mode=blueprint&tag=${encodeURIComponent(selectedNode.searchTag || activeLesson.root.searchTag || selectedNode.label)}`}
              className="boost-btn small subtle"
            >
              <PenTool size={14} /> AI 原创一题
            </Link>
          </div>
        </aside>
      </div>

      {/* AI Lesson Mindmap Generation Modal */}
      {aiOpen && (
        <div className="settings-modal-backdrop" onClick={() => !aiBusy && setAiOpen(false)}>
          <div className="settings-modal lm-ai-modal" role="dialog" aria-modal="true" aria-label="AI 生成新课思维导图" onClick={(e) => e.stopPropagation()}>
            <header className="settings-modal-head">
              <span><Sparkles size={15} /> AI 生成新课思维导图</span>
              <button type="button" className="settings-modal-close" aria-label="关闭" onClick={() => !aiBusy && setAiOpen(false)}>×</button>
            </header>
            <form className="lm-ai-form" onSubmit={(e) => void handleGenerateAi(e)}>
              <p className="lm-ai-desc">输入你要上的新课课题，AI 会按「前置旧知 → 核心概念 → 性质定理 → 题型方法 → 易错警示」自动生成导图并配上示范例题与用法点拨。</p>
              <label>
                <span>课题名称 *</span>
                <input
                  required
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder="例如：双曲线及其标准方程、平面向量基本定理、二项式定理"
                  autoFocus
                />
              </label>
              <label>
                <span>适用年级</span>
                <select value={aiGrade} onChange={(e) => setAiGrade(e.target.value)}>
                  <option value="高一">高一</option>
                  <option value="高二">高二</option>
                  <option value="高三">高三</option>
                </select>
              </label>
              <label>
                <span>讲解侧重点（可选）</span>
                <textarea
                  rows={2}
                  value={aiFocus}
                  onChange={(e) => setAiFocus(e.target.value)}
                  placeholder="例如：多用生活例子引入，重点对比椭圆与双曲线的符号差异"
                />
              </label>
              {aiError && <div className="boost-error-banner" role="alert">{aiError}</div>}
              <div className="lm-ai-actions">
                <button type="button" className="boost-btn subtle" disabled={aiBusy} onClick={() => setAiOpen(false)}>取消</button>
                <button type="submit" className="boost-btn primary" disabled={aiBusy || !aiTopic.trim()}>
                  {aiBusy ? <><LoaderCircle size={14} className="spin" /> 正在生成…</> : <><Sparkles size={14} /> 立即生成导图</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Classroom Presenter Overlay */}
      {presenter && (
        <ClassroomPresenter
          title={presenter.title}
          questions={presenter.questions}
          initialIndex={presenter.initialIndex ?? 0}
          onClose={() => setPresenter(null)}
        />
      )}
    </div>
  );
}
