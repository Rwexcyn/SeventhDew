"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Lightbulb,
  LoaderCircle,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  PenTool,
  Pin,
  PinOff,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  MINDMAP_KIND_META,
  appendChildNode,
  collectLessonPresenterQuestions,
  computeRevealSequence,
  exampleToPresenterQuestion,
  extractBookName,
  findNodeById,
  getBuiltinLessonsForStage,
  groupLessonsByBook,
  removeNodeFromTree,
  updateNodeInTree,
  type LessonMindmap,
  type MindmapInlineExample,
  type MindmapNode,
  type MindmapNodeKind,
  type MindmapPinnedQuestion,
} from "../lib/lesson-mindmap";
import { gradesByStage, stageFromGrade, stageLabel } from "../lib/education-taxonomy";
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
    // Ignore storage quota errors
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

function countLessonExamples(lesson: LessonMindmap): number {
  return collectLessonPresenterQuestions(lesson).length;
}

function chapterShort(chapter: string): string {
  const parts = chapter.split("·").map((s) => s.trim());
  return parts.length > 1 ? parts.slice(1).join(" · ") : chapter;
}

export function LessonMindmapBoard({ initialLessonId }: { initialLessonId?: string | null }) {
  const { subject, stage } = useEducationScope();
  const stageBuiltins = useMemo(() => getBuiltinLessonsForStage(stage), [stage]);
  const stageGrades = gradesByStage[stage] ?? ["高一", "高二", "高三"];
  const initialLesson =
    initialLessonId && stageBuiltins.some((l) => l.id === initialLessonId)
      ? stageBuiltins.find((l) => l.id === initialLessonId)!
      : (stageBuiltins[0] ?? null);

  const [savedState, setSavedState] = useState<SavedState>({ aiLessons: [], overrides: {} });
  const [activeLessonId, setActiveLessonId] = useState<string>(initialLesson?.id ?? "");
  const [selectedNodeId, setSelectedNodeId] = useState<string>(initialLesson?.root.id ?? "");
  const [tocQuery, setTocQuery] = useState("");
  const [tocHidden, setTocHidden] = useState(false);

  // Progressive disclosure state for textbook tree (Book -> Lesson -> Section)
  const [openBooks, setOpenBooks] = useState<Set<string>>(
    () => new Set([...(initialLesson ? [extractBookName(initialLesson)] : []), "AI 定制新课"]),
  );
  const [openLessons, setOpenLessons] = useState<Set<string>>(
    () => new Set(initialLesson ? [initialLesson.id] : []),
  );
  const [openSubNodes, setOpenSubNodes] = useState<Set<string>>(() => new Set());

  // Right reading pane state
  const [expandedExamples, setExpandedExamples] = useState<Set<string>>(() => new Set());
  const [expandedChildCards, setExpandedChildCards] = useState<Set<string>>(() => new Set());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);

  // AI generation modal
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiGrade, setAiGrade] = useState(stageGrades[0] ?? "高一");
  const [aiFocus, setAiFocus] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");

  // Inline editors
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

  // Live SQLite question bank recommendations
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
      const stageAi = loaded.aiLessons.filter((l) => (l.stage ?? stageFromGrade(l.grade)) === stage);
      if (initialLessonId) {
        const match =
          stageAi.find((l) => l.id === initialLessonId) ??
          stageBuiltins.find((l) => l.id === initialLessonId);
        if (match) {
          setActiveLessonId(match.id);
          setSelectedNodeId(match.root.id);
          setOpenBooks((prev) => new Set([...prev, extractBookName(match)]));
          setOpenLessons((prev) => new Set([...prev, match.id]));
          return;
        }
      }
      if (stageBuiltins.length === 0 && stageAi.length > 0) {
        const firstAi = stageAi[0];
        setActiveLessonId(firstAi.id);
        setSelectedNodeId(firstAi.root.id);
        setOpenBooks((prev) => new Set([...prev, extractBookName(firstAi)]));
        setOpenLessons((prev) => new Set([...prev, firstAi.id]));
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialLessonId, stage, stageBuiltins]);

  const allLessons = useMemo<LessonMindmap[]>(() => {
    const builtins = stageBuiltins.map((l) => savedState.overrides[l.id] ?? l);
    const aiOnes = savedState.aiLessons
      .filter((l) => (l.stage ?? stageFromGrade(l.grade)) === stage)
      .map((l) => savedState.overrides[l.id] ?? l);
    return [...aiOnes, ...builtins];
  }, [savedState, stage, stageBuiltins]);

  const filteredLessons = useMemo(() => {
    const q = tocQuery.trim().toLowerCase();
    if (!q) return allLessons;
    return allLessons.filter((l) => {
      if (l.title.toLowerCase().includes(q) || l.chapter.toLowerCase().includes(q) || l.grade.toLowerCase().includes(q)) {
        return true;
      }
      return computeRevealSequence(l.root).some((nid) => {
        const n = findNodeById(l.root, nid);
        return n ? n.label.toLowerCase().includes(q) || n.summary.toLowerCase().includes(q) : false;
      });
    });
  }, [allLessons, tocQuery]);

  const bookGroups = useMemo(() => groupLessonsByBook(filteredLessons), [filteredLessons]);

  const activeLesson = useMemo<LessonMindmap | null>(
    () => allLessons.find((l) => l.id === activeLessonId) ?? allLessons[0] ?? null,
    [allLessons, activeLessonId],
  );

  // Ordered sequence of nodes in the active lesson for book-style Previous / Next flipping
  const pageSequence = useMemo(() => {
    if (!activeLesson) return [];
    const ids = computeRevealSequence(activeLesson.root);
    return ids.map((id) => findNodeById(activeLesson.root, id)).filter((n): n is MindmapNode => Boolean(n));
  }, [activeLesson]);

  const currentPageIndex = Math.max(0, pageSequence.findIndex((n) => n.id === selectedNodeId));
  const selectedNode = activeLesson ? (pageSequence[currentPageIndex] ?? activeLesson.root) : null;
  const prevNode = currentPageIndex > 0 ? pageSequence[currentPageIndex - 1] : null;
  const nextNode = currentPageIndex < pageSequence.length - 1 ? pageSequence[currentPageIndex + 1] : null;
  const isRootView = Boolean(activeLesson && selectedNode && selectedNode.id === activeLesson.root.id);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Keyboard Alt+Left / Alt+Right for flipping sections
  useEffect(() => {
    if (presenter) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.altKey && e.key === "ArrowRight" && nextNode) {
        e.preventDefault();
        setSelectedNodeId(nextNode.id);
      } else if (e.altKey && e.key === "ArrowLeft" && prevNode) {
        e.preventDefault();
        setSelectedNodeId(prevNode.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presenter, nextNode, prevNode]);

  const toggleSetItem = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const openLesson = (lesson: LessonMindmap) => {
    const book = extractBookName(lesson);
    setActiveLessonId(lesson.id);
    setSelectedNodeId(lesson.root.id);
    setOpenBooks((prev) => new Set([...prev, book]));
    setOpenLessons((prev) => {
      const next = new Set(prev);
      next.add(lesson.id);
      return next;
    });
    setEditingNode(false);
    setAddingChild(false);
    setAddingExample(false);
  };

  const selectSection = (lesson: LessonMindmap, nodeId: string) => {
    setActiveLessonId(lesson.id);
    setSelectedNodeId(nodeId);
    setOpenBooks((prev) => new Set([...prev, extractBookName(lesson)]));
    setOpenLessons((prev) => new Set([...prev, lesson.id]));
    setEditingNode(false);
    setAddingChild(false);
    setAddingExample(false);
  };

  const updateActiveLesson = useCallback(
    (updater: (lesson: LessonMindmap) => LessonMindmap) => {
      if (!activeLesson) return;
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

  // Fetch matching real questions from local SQLite bank for the selected section
  const activeRootSearchTag = activeLesson?.root.searchTag ?? "";
  const selectedNodeIdKey = selectedNode?.id ?? "";
  const selectedSearchTag = selectedNode?.searchTag ?? "";
  const selectedFirstKeyword = selectedNode?.searchKeywords?.[0] ?? "";
  const selectedNodeLabel = selectedNode?.label ?? "";

  useEffect(() => {
    let cancelled = false;
    if (!selectedNodeIdKey) {
      const clearTimer = window.setTimeout(() => {
        if (!cancelled) {
          setBankMatches([]);
          setBankNotice("");
          setBankLoading(false);
        }
      }, 0);
      return () => {
        cancelled = true;
        window.clearTimeout(clearTimer);
      };
    }
    const tag = selectedSearchTag || activeRootSearchTag || "";
    const kw = selectedFirstKeyword || selectedNodeLabel;
    if (!tag && !kw) return;

    const timer = window.setTimeout(async () => {
      setBankLoading(true);
      setBankNotice("");
      try {
        const params = new URLSearchParams({ pageSize: "6", page: "1" });
        if (tag) params.set("tag", tag);
        else params.set("q", kw);
        let res = await fetch(`/api/questions?${params}`, { cache: "no-store" });
        let data = (await res.json().catch(() => null)) as { questions?: ApiQuestionRow[] } | null;
        let rows = Array.isArray(data?.questions) ? data.questions : [];

        if (rows.length === 0 && tag && kw) {
          const fbParams = new URLSearchParams({ pageSize: "6", page: "1", q: kw });
          res = await fetch(`/api/questions?${fbParams}`, { cache: "no-store" });
          data = (await res.json().catch(() => null)) as { questions?: ApiQuestionRow[] } | null;
          rows = Array.isArray(data?.questions) ? data.questions : [];
        }

        if (!cancelled) {
          const rank: Record<string, number> = { easy: 0, medium: 1, hard: 2, challenge: 3 };
          rows.sort((a, b) => (rank[a.difficulty ?? "medium"] ?? 1) - (rank[b.difficulty ?? "medium"] ?? 1));
          setBankMatches(rows.slice(0, 6));
        }
      } catch {
        if (!cancelled) {
          setBankMatches([]);
          setBankNotice("题库暂未响应，可先查看上方示范例题。");
        }
      } finally {
        if (!cancelled) setBankLoading(false);
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedNodeIdKey, selectedSearchTag, selectedFirstKeyword, selectedNodeLabel, activeRootSearchTag]);

  const toggleFullscreen = async () => {
    const el = shellRef.current;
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
      if (!res.ok || !payload?.lesson) throw new Error(payload?.error || `生成失败（${res.status}）`);
      const newLesson: LessonMindmap = {
        ...payload.lesson,
        stage: payload.lesson.stage ?? stage,
      };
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
      openLesson(newLesson);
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
    if (activeLesson?.id === id) {
      if (stageBuiltins[0]) openLesson(stageBuiltins[0]);
      else {
        setActiveLessonId("");
        setSelectedNodeId("");
      }
    }
  };

  const startEditNode = () => {
    if (!selectedNode) return;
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
    if (!selectedNode || !editDraft.label.trim()) return;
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
    if (!selectedNode || !childDraft.label.trim()) return;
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
    setOpenSubNodes((prev) => new Set([...prev, selectedNode.id]));
    setChildDraft({ label: "", kind: "method", summary: "", formula: "" });
    setAddingChild(false);
    setSelectedNodeId(newId);
  };

  const handleRemoveNode = () => {
    if (!activeLesson || !selectedNode || selectedNode.id === activeLesson.root.id) return;
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: removeNodeFromTree(lesson.root, selectedNode.id),
    }));
    setSelectedNodeId(activeLesson.root.id);
  };

  const saveAddExample = () => {
    if (!selectedNode || !exampleDraft.stem.trim()) return;
    const ex: MindmapInlineExample = {
      id: `ex-${Date.now().toString(36)}`,
      title: exampleDraft.title.trim() || `小例题 ${(selectedNode.examples?.length ?? 0) + 1}`,
      stem: exampleDraft.stem.trim(),
      answer: exampleDraft.answer.trim() || "略",
      usageTip: exampleDraft.usageTip.trim() || "对照本节定义与核心公式代入求解。",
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
    if (!selectedNode) return;
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: updateNodeInTree(lesson.root, selectedNode.id, (n) => ({
        ...n,
        examples: (n.examples ?? []).filter((e) => e.id !== exampleId),
      })),
    }));
  };

  const pinBankQuestion = (q: ApiQuestionRow) => {
    if (!selectedNode) return;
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
        const cur = n.pinnedQuestions ?? [];
        if (cur.some((item) => item.id === pinned.id)) return n;
        return { ...n, pinnedQuestions: [...cur, pinned] };
      }),
    }));
  };

  const unpinBankQuestion = (questionId: string) => {
    if (!selectedNode) return;
    updateActiveLesson((lesson) => ({
      ...lesson,
      root: updateNodeInTree(lesson.root, selectedNode.id, (n) => ({
        ...n,
        pinnedQuestions: (n.pinnedQuestions ?? []).filter((item) => item.id !== questionId),
      })),
    }));
  };

  const resetLessonOverride = () => {
    if (!activeLesson) return;
    setSavedState((prev) => {
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[activeLesson.id];
      const next = { aiLessons: prev.aiLessons, overrides: nextOverrides };
      persistSavedState(next);
      return next;
    });
  };

  const totalLessonExamples = useMemo(
    () => (activeLesson ? collectLessonPresenterQuestions(activeLesson) : []),
    [activeLesson],
  );
  const isOverridden = Boolean(activeLesson && savedState.overrides[activeLesson.id]);
  const pinnedIds = useMemo(
    () => new Set((selectedNode?.pinnedQuestions ?? []).map((p) => p.id)),
    [selectedNode],
  );
  const labInfo = useMemo(
    () =>
      activeLesson?.mathLabModule
        ? { module: activeLesson.mathLabModule, subPreset: activeLesson.mathLabPreset }
        : inferMathLabModule(activeLesson?.title ?? "", [selectedNode?.label ?? "", selectedNode?.searchTag ?? ""]),
    [activeLesson, selectedNode],
  );
  const nodeMeta = selectedNode
    ? (MINDMAP_KIND_META[selectedNode.kind] ?? MINDMAP_KIND_META.concept)
    : MINDMAP_KIND_META.concept;
  const activeBook = activeLesson ? extractBookName(activeLesson) : `${stageLabel(stage)}${subject}`;
  const isSearching = Boolean(tocQuery.trim());

  // Recursive outline renderer for Level 3+ sections
  const renderOutlineNode = (lesson: LessonMindmap, node: MindmapNode, indexLabel: string, depth: number) => {
    const meta = MINDMAP_KIND_META[node.kind] ?? MINDMAP_KIND_META.concept;
    const isActive = lesson.id === activeLesson?.id && node.id === selectedNode?.id;
    const hasKids = Boolean(node.children?.length);
    const expanded = isSearching || openSubNodes.has(node.id);
    const exCount = (node.examples?.length ?? 0) + (node.pinnedQuestions?.length ?? 0);

    return (
      <div key={node.id} className="lb-tree-node">
        <div className={`lb-toc-section depth-${depth}${isActive ? " active" : ""}`}>
          {hasKids ? (
            <button
              type="button"
              className="lb-chevron-btn"
              aria-label={expanded ? "收起子要点" : "展开子要点"}
              onClick={() => toggleSetItem(setOpenSubNodes, node.id)}
            >
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          ) : (
            <span className="lb-dot-spacer"><i style={{ background: meta.color }} /></span>
          )}
          <button
            type="button"
            className="lb-toc-section-btn"
            onClick={() => selectSection(lesson, node.id)}
          >
            {depth === 0 && <span className="lb-sec-num">{indexLabel}</span>}
            <span className="lb-sec-title"><MathText text={node.label} /></span>
            {exCount > 0 && <span className="lb-sec-count">例{exCount}</span>}
          </button>
        </div>
        {hasKids && expanded && (
          <div className="lb-tree-children">
            {node.children!.map((child, idx) =>
              renderOutlineNode(lesson, child, `${indexLabel}.${idx + 1}`, depth + 1),
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`lb-shell${tocHidden ? " toc-hidden" : ""}`} ref={shellRef}>
      {/* Left Pane: Progressive Book-Style Directory (册别 → 课题 → 小节 → 子要点) */}
      {!tocHidden && (
        <aside className="lb-sidebar" aria-label="教材新课目录">
          <div className="lb-sidebar-head">
            <div className="lb-sidebar-title">
              <BookOpen size={15} />
              <span>新课目录</span>
              <small>{allLessons.length} 节</small>
            </div>
            <button
              type="button"
              className="lb-icon-btn"
              onClick={() => setTocHidden(true)}
              title="收起目录"
              aria-label="收起目录"
            >
              <PanelLeftClose size={15} />
            </button>
          </div>

          <div className="lb-sidebar-tools">
            <label className="lb-toc-search">
              <Search size={14} />
              <input
                value={tocQuery}
                onChange={(e) => setTocQuery(e.target.value)}
                placeholder="搜索册别、课题或知识点…"
              />
              {tocQuery && (
                <button type="button" onClick={() => setTocQuery("")} aria-label="清空搜索">
                  <X size={13} />
                </button>
              )}
            </label>
            <button
              type="button"
              className="boost-btn primary small lb-ai-trigger"
              onClick={() => { setAiError(""); setAiOpen(true); }}
            >
              <Sparkles size={13} /> AI 生成新课
            </button>
          </div>

          <nav className="lb-toc-scroll" aria-label="章节层级树">
            {bookGroups.length === 0 ? (
              <p className="lb-empty-note">没有找到匹配的章节或知识点。</p>
            ) : (
              bookGroups.map((group) => {
                const bookExpanded = isSearching || openBooks.has(group.book);
                return (
                  <div key={group.book} className="lb-book-group">
                    <button
                      type="button"
                      className={`lb-book-row${bookExpanded ? " expanded" : ""}`}
                      aria-expanded={bookExpanded}
                      onClick={() => toggleSetItem(setOpenBooks, group.book)}
                    >
                      <span className="lb-book-left">
                        {bookExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        <strong>{group.book}</strong>
                      </span>
                      <span className="lb-book-count">{group.lessons.length}</span>
                    </button>

                    {bookExpanded && (
                      <div className="lb-book-lessons">
                        {group.lessons.map((lesson) => {
                          const lessonExpanded = isSearching || openLessons.has(lesson.id);
                          const isLessonSelected = lesson.id === activeLesson?.id;
                          const exTotal = countLessonExamples(lesson);
                          return (
                            <div key={lesson.id} className="lb-lesson-group">
                              <div className={`lb-lesson-row${isLessonSelected ? " current" : ""}${isLessonSelected && isRootView ? " active" : ""}`}>
                                <button
                                  type="button"
                                  className="lb-chevron-btn"
                                  aria-label={lessonExpanded ? "收起本节目录" : "展开本节目录"}
                                  onClick={() => toggleSetItem(setOpenLessons, lesson.id)}
                                >
                                  {lessonExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                </button>
                                <button
                                  type="button"
                                  className="lb-lesson-btn"
                                  onClick={() => openLesson(lesson)}
                                >
                                  <span className="lb-lesson-meta">
                                    {lesson.source === "ai" && <Sparkles size={10} />}
                                    {chapterShort(lesson.chapter)} · {lesson.grade}
                                  </span>
                                  <span className="lb-lesson-name">{lesson.title}</span>
                                </button>
                                {exTotal > 0 && <span className="lb-lesson-ex">{exTotal}题</span>}
                                {lesson.source === "ai" && (
                                  <button
                                    type="button"
                                    className="lb-lesson-del"
                                    title="删除此 AI 课题"
                                    aria-label="删除此 AI 课题"
                                    onClick={() => handleDeleteAiLesson(lesson.id)}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>

                              {lessonExpanded && lesson.root.children && lesson.root.children.length > 0 && (
                                <div className="lb-lesson-sections">
                                  {lesson.root.children.map((sec, idx) =>
                                    renderOutlineNode(lesson, sec, String(idx + 1).padStart(2, "0"), 0),
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </nav>
        </aside>
      )}

      {/* Right Pane: Spacious Editorial Book Page */}
      <section className="lb-reader" aria-label="新课讲义正文">
        {!activeLesson || !selectedNode ? (
          <div className="lb-reader-body" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "360px", gap: "12px", textAlign: "center" }}>
            <BookOpen size={32} opacity={0.4} />
            <h2 style={{ margin: 0, fontSize: "20px" }}>当前学段（{stageLabel(stage)}{subject}）暂无内置目录</h2>
            <p className="lb-empty-note" style={{ maxWidth: "420px", margin: 0 }}>
              目前内置完整目录覆盖「高中数学（22 节）」与「初中数学（18 节）」，也可以直接点击下方按钮让 AI 为当前学段生成专属新课讲义。
            </p>
            <button
              type="button"
              className="boost-btn primary small"
              onClick={() => { setAiError(""); setAiOpen(true); }}
            >
              <Sparkles size={14} /> AI 生成{stageLabel(stage)}新课
            </button>
          </div>
        ) : (
        <>
        {/* Top Breadcrumb + Presentation Bar */}
        <header className="lb-reader-topbar">
          <div className="lb-breadcrumb-row">
            {tocHidden && (
              <button
                type="button"
                className="lb-icon-btn"
                onClick={() => setTocHidden(false)}
                title="展开目录"
                aria-label="展开目录"
              >
                <PanelLeftOpen size={15} />
              </button>
            )}
            <nav className="lb-breadcrumb" aria-label="当前章节位置">
              <span>{activeBook}</span>
              <ChevronRight size={13} />
              <button
                type="button"
                className={isRootView ? "current" : ""}
                onClick={() => setSelectedNodeId(activeLesson.root.id)}
              >
                {activeLesson.title}
              </button>
              {!isRootView && (
                <>
                  <ChevronRight size={13} />
                  <strong className="current"><MathText text={selectedNode.label} /></strong>
                </>
              )}
            </nav>
          </div>

          <div className="lb-reader-actions">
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
              title={isFullscreen ? "退出全屏" : "全屏讲课"}
              aria-label={isFullscreen ? "退出全屏" : "全屏讲课"}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>
        </header>

        {/* Scrollable Editorial Body */}
        <div className="lb-reader-body">
          {/* Page Hero */}
          <div className="lb-page-hero">
            <div className="lb-hero-badges">
              <span className="lb-kind-pill" style={{ color: nodeMeta.color, borderColor: nodeMeta.color }}>
                {isRootView ? `${activeLesson.chapter} · ${activeLesson.grade}` : nodeMeta.label}
              </span>
              {isOverridden && (
                <button type="button" className="lb-reset-link" onClick={resetLessonOverride}>
                  <RotateCcw size={12} /> 恢复默认内容
                </button>
              )}
            </div>

            <div className="lb-hero-title-row">
              <h2><MathText text={selectedNode.label} /></h2>
              <div className="lb-node-tool-btns">
                <button type="button" onClick={startEditNode} title="编辑本节内容" aria-label="编辑本节">
                  <Pencil size={13} /> <span>编辑</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingChild((v) => !v);
                    setEditingNode(false);
                    setAddingExample(false);
                  }}
                  title="添加子要点"
                  aria-label="添加子要点"
                >
                  <Plus size={14} /> <span>子要点</span>
                </button>
                {!isRootView && (
                  <button type="button" className="danger" onClick={handleRemoveNode} title="删除本节" aria-label="删除本节">
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>

            <p className="lb-hero-summary"><MathText text={selectedNode.summary} /></p>
          </div>

          {/* Inline Node Editor */}
          {editingNode && (
            <div className="lb-inline-form">
              <label>
                <span>标题</span>
                <input value={editDraft.label} onChange={(e) => setEditDraft((p) => ({ ...p, label: e.target.value }))} />
              </label>
              <label>
                <span>精炼讲解</span>
                <textarea rows={3} value={editDraft.summary} onChange={(e) => setEditDraft((p) => ({ ...p, summary: e.target.value }))} />
              </label>
              <label>
                <span>核心公式（支持 $...$）</span>
                <input value={editDraft.formula} onChange={(e) => setEditDraft((p) => ({ ...p, formula: e.target.value }))} />
              </label>
              <label>
                <span>课堂引入 / 板书提示</span>
                <input value={editDraft.teachingCue} onChange={(e) => setEditDraft((p) => ({ ...p, teachingCue: e.target.value }))} />
              </label>
              <div className="lb-inline-form-actions">
                <button type="button" className="boost-btn small subtle" onClick={() => setEditingNode(false)}>取消</button>
                <button type="button" className="boost-btn small primary" onClick={saveEditNode}><Check size={13} /> 保存修改</button>
              </div>
            </div>
          )}

          {/* Add Child Form */}
          {addingChild && (
            <div className="lb-inline-form">
              <label>
                <span>子要点名称</span>
                <input value={childDraft.label} onChange={(e) => setChildDraft((p) => ({ ...p, label: e.target.value }))} placeholder="如：常用放缩技巧" />
              </label>
              <label>
                <span>类型</span>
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
              <div className="lb-inline-form-actions">
                <button type="button" className="boost-btn small subtle" onClick={() => setAddingChild(false)}>取消</button>
                <button type="button" className="boost-btn small primary" onClick={saveAddChild}><Plus size={13} /> 添加子要点</button>
              </div>
            </div>
          )}

          {/* Formula Hero & Teaching Cue */}
          {(selectedNode.formula || selectedNode.teachingCue) && (
            <div className="lb-callout-grid">
              {selectedNode.formula && (
                <div className="lb-formula-box">
                  <span className="lb-formula-label">核心公式 / 结论</span>
                  <div className="lb-formula-math"><MathText text={selectedNode.formula} /></div>
                </div>
              )}
              {selectedNode.teachingCue && (
                <div className="lb-teaching-cue">
                  <Lightbulb size={16} />
                  <div>
                    <strong>课堂导入 / 板书建议</strong>
                    <p><MathText text={selectedNode.teachingCue} /></p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Root View: Spacious Numbered Chapter Outline Cards */}
          {isRootView && selectedNode.children && selectedNode.children.length > 0 && (
            <div className="lb-block">
              <div className="lb-block-head">
                <h3>本节知识脉络目录</h3>
                <button
                  type="button"
                  className="boost-btn primary small"
                  onClick={() => nextNode && setSelectedNodeId(nextNode.id)}
                >
                  开始第一节讲解 <ArrowRight size={14} />
                </button>
              </div>
              <div className="lb-outline-cards">
                {selectedNode.children.map((sec, idx) => {
                  const meta = MINDMAP_KIND_META[sec.kind] ?? MINDMAP_KIND_META.concept;
                  const exCount = (sec.examples?.length ?? 0) + (sec.pinnedQuestions?.length ?? 0);
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      className="lb-outline-card"
                      style={{ ["--card-accent" as string]: meta.color }}
                      onClick={() => setSelectedNodeId(sec.id)}
                    >
                      <div className="lb-outline-card-top">
                        <span className="lb-outline-index">{String(idx + 1).padStart(2, "0")}</span>
                        <span className="lb-outline-kind" style={{ color: meta.color }}>{meta.label}</span>
                        {exCount > 0 && <span className="lb-outline-badge">例 {exCount}</span>}
                      </div>
                      <strong><MathText text={sec.label} /></strong>
                      <p><MathText text={sec.summary} /></p>
                      {sec.formula && (
                        <div className="lb-outline-formula"><MathText text={sec.formula} /></div>
                      )}
                      <span className="lb-outline-open">展开本节 <ArrowRight size={13} /></span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Non-Root View: Inline Expandable Sub-points Accordion */}
          {!isRootView && selectedNode.children && selectedNode.children.length > 0 && (
            <div className="lb-block">
              <div className="lb-block-head">
                <h3>本节子要点（点击展开）</h3>
              </div>
              <div className="lb-accordion-list">
                {selectedNode.children.map((child, idx) => {
                  const meta = MINDMAP_KIND_META[child.kind] ?? MINDMAP_KIND_META.concept;
                  const isExp = expandedChildCards.has(child.id);
                  const exCount = (child.examples?.length ?? 0) + (child.pinnedQuestions?.length ?? 0);
                  return (
                    <div key={child.id} className="lb-accordion-item">
                      <button
                        type="button"
                        className="lb-accordion-trigger"
                        onClick={() => toggleSetItem(setExpandedChildCards, child.id)}
                      >
                        <span className="lb-accordion-left">
                          <i style={{ background: meta.color }} />
                          <strong>{idx + 1}. <MathText text={child.label} /></strong>
                          {exCount > 0 && <small>例 {exCount}</small>}
                        </span>
                        <span className="lb-accordion-right">
                          <span
                            className="lb-jump-link"
                            role="link"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedNodeId(child.id);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.stopPropagation();
                                setSelectedNodeId(child.id);
                              }
                            }}
                          >
                            精讲此条
                          </span>
                          <ChevronDown size={15} className={isExp ? "rotated" : ""} />
                        </span>
                      </button>
                      {isExp && (
                        <div className="lb-accordion-body">
                          <p><MathText text={child.summary} /></p>
                          {child.formula && <div className="lb-outline-formula"><MathText text={child.formula} /></div>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Demonstration Examples ("讲清知识点怎么用") */}
          {(!isRootView || (selectedNode.examples?.length ?? 0) > 0 || addingExample) && (
            <div className="lb-block">
              <div className="lb-block-head">
                <h3>示范例题 · 讲清怎么用 ({selectedNode.examples?.length ?? 0})</h3>
                <button
                  type="button"
                  className="boost-btn small subtle"
                  onClick={() => {
                    setAddingExample((v) => !v);
                    setEditingNode(false);
                    setAddingChild(false);
                  }}
                >
                  <Plus size={13} /> 补充一道例题
                </button>
              </div>

              {addingExample && (
                <div className="lb-inline-form">
                  <label>
                    <span>例题标题</span>
                    <input value={exampleDraft.title} onChange={(e) => setExampleDraft((p) => ({ ...p, title: e.target.value }))} placeholder="如：入门代入练手" />
                  </label>
                  <label>
                    <span>题干（支持 $...$）</span>
                    <textarea rows={2} value={exampleDraft.stem} onChange={(e) => setExampleDraft((p) => ({ ...p, stem: e.target.value }))} />
                  </label>
                  <label>
                    <span>知识点怎么用（一句话点拨）</span>
                    <input value={exampleDraft.usageTip} onChange={(e) => setExampleDraft((p) => ({ ...p, usageTip: e.target.value }))} />
                  </label>
                  <label>
                    <span>参考答案</span>
                    <input value={exampleDraft.answer} onChange={(e) => setExampleDraft((p) => ({ ...p, answer: e.target.value }))} />
                  </label>
                  <label>
                    <span>分步解析（可选）</span>
                    <textarea rows={2} value={exampleDraft.analysis} onChange={(e) => setExampleDraft((p) => ({ ...p, analysis: e.target.value }))} />
                  </label>
                  <div className="lb-inline-form-actions">
                    <button type="button" className="boost-btn small subtle" onClick={() => setAddingExample(false)}>取消</button>
                    <button type="button" className="boost-btn small primary" onClick={saveAddExample}><Check size={13} /> 保存例题</button>
                  </div>
                </div>
              )}

              {(!selectedNode.examples || selectedNode.examples.length === 0) ? (
                <p className="lb-empty-note">这一节暂时没有内置示范例题，可以从下方「题库智能配题」一键挂题，或点右上角「补充一道例题」。</p>
              ) : (
                <div className="lb-example-list">
                  {selectedNode.examples.map((ex, idx) => {
                    const isExp = expandedExamples.has(ex.id);
                    return (
                      <article key={ex.id} className="lb-example-card">
                        <div className="lb-example-head">
                          <span className="lb-example-title">例 {idx + 1} · {ex.title}</span>
                          <div className="lb-example-btns">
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
                              <Presentation size={12} /> 投屏讲解
                            </button>
                            <button
                              type="button"
                              className="lm-mini-icon"
                              title="移除此例题"
                              aria-label="移除此例题"
                              onClick={() => removeExample(ex.id)}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        </div>
                        <div className="lb-example-stem"><MathText text={ex.stem} /></div>
                        <div className="lb-usage-tip">
                          <strong>怎么用：</strong><MathText text={ex.usageTip} />
                        </div>
                        <button
                          type="button"
                          className="lm-expand-answer-btn"
                          onClick={() => toggleSetItem(setExpandedExamples, ex.id)}
                        >
                          <Eye size={13} />
                          <span>{isExp ? "收起答案与解析" : "查看答案与解析"}</span>
                          <ChevronDown size={13} className={isExp ? "rotated" : ""} />
                        </button>
                        {isExp && (
                          <div className="lb-example-solution">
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
          )}

          {/* Pinned Real Bank Questions */}
          {Boolean(selectedNode.pinnedQuestions?.length) && (
            <div className="lb-block">
              <div className="lb-block-head">
                <h3>已挂到本节的题库例题 ({selectedNode.pinnedQuestions!.length})</h3>
              </div>
              <div className="lb-bank-grid">
                {selectedNode.pinnedQuestions!.map((pq) => (
                  <article key={pq.id} className="lb-bank-card is-pinned">
                    <div className="lb-bank-meta">
                      <span><Pin size={10} /> {typeLabels[pq.type as QuestionType] ?? pq.type}</span>
                      {pq.difficulty && <span>{difficultyLabels[pq.difficulty]}</span>}
                    </div>
                    <div className="lb-bank-stem"><MathText text={pq.stem.slice(0, 160) + (pq.stem.length > 160 ? "…" : "")} /></div>
                    <div className="lb-bank-actions">
                      <button
                        type="button"
                        className="lm-mini-btn accent"
                        onClick={() => setPresenter({ title: `${selectedNode.label} · 题库例题`, questions: [pq] })}
                      >
                        <Presentation size={11} /> 投屏讲解
                      </button>
                      <button
                        type="button"
                        className="lm-mini-btn"
                        onClick={() => unpinBankQuestion(pq.id)}
                      >
                        <PinOff size={11} /> 取消挂载
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* Live SQLite Bank Recommendations */}
          <div className="lb-block">
            <div className="lb-block-head">
              <h3>题库智能配题（优先基础 / 中档入门题）</h3>
              {bankLoading && <LoaderCircle size={14} className="spin" />}
            </div>
            {bankNotice && <p className="lb-empty-note">{bankNotice}</p>}
            {!bankLoading && bankMatches.length === 0 && !bankNotice && (
              <p className="lb-empty-note">暂未在题库中匹配到相关已入库题目。</p>
            )}
            <div className="lb-bank-grid">
              {bankMatches.map((q) => {
                const alreadyPinned = pinnedIds.has(q.id);
                return (
                  <article key={q.id} className="lb-bank-card">
                    <div className="lb-bank-meta">
                      <span>{typeLabels[q.type as QuestionType] ?? q.type}</span>
                      {q.difficulty && <span>{difficultyLabels[q.difficulty]}</span>}
                    </div>
                    <div className="lb-bank-stem"><MathText text={q.stem.slice(0, 120) + (q.stem.length > 120 ? "…" : "")} /></div>
                    <div className="lb-bank-actions">
                      <button
                        type="button"
                        className={`lm-mini-btn${alreadyPinned ? " pinned" : ""}`}
                        disabled={alreadyPinned}
                        onClick={() => pinBankQuestion(q)}
                      >
                        {alreadyPinned ? <><Check size={11} /> 已挂载</> : <><Pin size={11} /> 挂到本节</>}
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
                  </article>
                );
              })}
            </div>
          </div>

          {/* Cross-App Shortcuts */}
          <div className="lb-cross-links">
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
              <PenTool size={14} /> 针对本节 AI 原创一题
            </Link>
          </div>
        </div>

        {/* Book-Flip Pagination Footer */}
        <footer className="lb-pager">
          <button
            type="button"
            className="lb-pager-btn"
            disabled={!prevNode}
            onClick={() => prevNode && setSelectedNodeId(prevNode.id)}
          >
            <ChevronLeft size={15} />
            <span>{prevNode ? `上一节：${prevNode.label}` : "已是本课首页"}</span>
          </button>
          <span className="lb-pager-progress">
            第 <strong>{currentPageIndex + 1}</strong> / {pageSequence.length} 节
          </span>
          <button
            type="button"
            className="lb-pager-btn next"
            disabled={!nextNode}
            onClick={() => nextNode && setSelectedNodeId(nextNode.id)}
          >
            <span>{nextNode ? `下一节：${nextNode.label}` : "已是最后一节"}</span>
            <ChevronRight size={15} />
          </button>
        </footer>
        </>
        )}
      </section>

      {/* AI Lesson Generation Modal */}
      {aiOpen && (
        <div className="settings-modal-backdrop" onClick={() => !aiBusy && setAiOpen(false)}>
          <div className="settings-modal lm-ai-modal" role="dialog" aria-modal="true" aria-label="AI 生成新课目录讲义" onClick={(e) => e.stopPropagation()}>
            <header className="settings-modal-head">
              <span><Sparkles size={15} /> AI 生成新课目录讲义</span>
              <button type="button" className="settings-modal-close" aria-label="关闭" onClick={() => !aiBusy && setAiOpen(false)}>×</button>
            </header>
            <form className="lm-ai-form" onSubmit={(e) => void handleGenerateAi(e)}>
              <p className="lm-ai-desc">输入你要上的新课课题，AI 会自动生成可逐级展开的翻书式章节目录，并配上示范例题与「怎么用」点拨。</p>
              <label>
                <span>课题名称 *</span>
                <input
                  required
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder={
                    stage === "middle"
                      ? "例如：二次函数图像与最值、将军饮马最短路径、垂径定理"
                      : "例如：双曲线及其标准方程、平面向量基本定理、二项式定理"
                  }
                  autoFocus
                />
              </label>
              <label>
                <span>适用年级</span>
                <select value={aiGrade} onChange={(e) => setAiGrade(e.target.value)}>
                  {stageGrades.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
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
                  {aiBusy ? <><LoaderCircle size={14} className="spin" /> 正在生成…</> : <><Sparkles size={14} /> 立即生成新课</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ClassroomPresenter Overlay */}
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
