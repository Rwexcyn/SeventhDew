"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Edit3,
  History,
  ImagePlus,
  Layers,
  LoaderCircle,
  PenTool,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  WandSparkles,
  X,
} from "lucide-react";
import { stageLabel } from "../lib/education-taxonomy";
import { useEducationScope } from "./AppShell";
import { triggerCelebration } from "../lib/motion-fx";
import { basketStorageKey, readBasketIds } from "../lib/question-basket";
import {
  studioDifficultyList,
  studioModeMeta,
  studioStylePresets,
  studioTypeLabels,
  type StudioCandidate,
  type StudioContextPayload,
  type StudioDifficulty,
  type StudioMode,
  type StudioQualityMode,
  type StudioQuestionType,
  type StudioStyle,
} from "../lib/question-studio";
import { MathText } from "./MathText";

type StudioRunRecord = {
  runId: string;
  createdAt: string;
  mode: StudioMode;
  modeLabel: string;
  generatorModel: string;
  reviewerModel: string | null;
  candidates: StudioCandidate[];
};

const HISTORY_STORAGE_KEY = "jianti-question-studio-history:v1";

function loadHistory(): StudioRunRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.slice(0, 15) as StudioRunRecord[] : [];
  } catch {
    return [];
  }
}

function saveHistory(records: StudioRunRecord[]) {
  try {
    // Strip heavy SVG markup from older entries only if needed; keep compact up to 15 runs
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(records.slice(0, 15)));
  } catch {}
}

function normalizeInitialMode(raw: string): StudioMode {
  if (raw === "fusion" || raw === "weakness" || raw === "figure") return raw;
  return "blueprint";
}

function scoreTone(score: number | null): "good" | "mid" | "low" | "neutral" {
  if (score === null) return "neutral";
  if (score >= 80) return "good";
  if (score >= 60) return "mid";
  return "low";
}

export function QuestionStudio({
  initialMode = "",
  initialTag = "",
}: {
  initialMode?: string;
  initialTag?: string;
}) {
  const { subject, stage } = useEducationScope();
  const [context, setContext] = useState<StudioContextPayload | null>(null);
  const [loadingCtx, setLoadingCtx] = useState(true);
  const [ctxError, setCtxError] = useState("");

  const [mode, setMode] = useState<StudioMode>(() => normalizeInitialMode(initialMode));
  const [selectedTags, setSelectedTags] = useState<string[]>(() => (initialTag.trim() ? [initialTag.trim()] : []));
  const [customTagInput, setCustomTagInput] = useState("");
  const [questionType, setQuestionType] = useState<StudioQuestionType>("single");
  const [difficulty, setDifficulty] = useState<StudioDifficulty>("中档");
  const [style, setStyle] = useState<StudioStyle>("gaokao");
  const [count, setCount] = useState(2);
  const [qualityMode, setQualityMode] = useState<StudioQualityMode>("strict");
  const [autoFigure, setAutoFigure] = useState(() => initialMode === "figure");
  const [instructions, setInstructions] = useState("");
  const [generatorProfileId, setGeneratorProfileId] = useState("");
  const [reviewerProfileId, setReviewerProfileId] = useState("");

  // Fusion reference selector
  const [refSearch, setRefSearch] = useState("");
  const [selectedRefIds, setSelectedRefIds] = useState<string[]>([]);

  // Active generation & results
  const [generating, setGenerating] = useState(false);
  const [genStageIdx, setGenStageIdx] = useState(0);
  const [genError, setGenError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeRun, setActiveRun] = useState<StudioRunRecord | null>(null);
  const [history, setHistory] = useState<StudioRunRecord[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Per-candidate UI states
  const [expandedDetailId, setExpandedDetailId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{ stem: string; answer: string; analysis: string }>({ stem: "", answer: "", analysis: "" });
  const [busyFigureId, setBusyFigureId] = useState<string | null>(null);
  const [busyAdoptId, setBusyAdoptId] = useState<string | null>(null);
  const [bulkAdopting, setBulkAdopting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => { setHistory(loadHistory()); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const fetchContext = useCallback(async () => {
    setLoadingCtx(true);
    setCtxError("");
    try {
      const params = new URLSearchParams({ subject, stage });
      const res = await fetch(`/api/question-studio/context?${params}`, { cache: "no-store" });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload) throw new Error(payload?.error || `加载失败（${res.status}）`);
      const data = payload as StudioContextPayload;
      setContext(data);
      if (!generatorProfileId && data.defaultProfileId) {
        setGeneratorProfileId(data.defaultProfileId);
        setReviewerProfileId(data.defaultProfileId);
      }
      if (!selectedTags.length && !initialTag && data.tags.length && mode === "blueprint") {
        setSelectedTags([data.tags[0]]);
      }
    } catch (err) {
      setCtxError(err instanceof Error ? err.message : "命题工坊初始化失败");
    } finally {
      setLoadingCtx(false);
    }
  }, [subject, stage, generatorProfileId, selectedTags.length, initialTag, mode]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchContext(); }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, stage]);

  // Animated progress stage indicator while generating
  useEffect(() => {
    if (!generating) return;
    const timer = window.setInterval(() => {
      setGenStageIdx((prev) => Math.min(3, prev + 1));
    }, 5500);
    return () => window.clearInterval(timer);
  }, [generating]);

  const filteredRefs = useMemo(() => {
    const list = context?.referenceQuestions ?? [];
    const q = refSearch.trim().toLowerCase();
    if (!q) return list.slice(0, 24);
    return list.filter((item) =>
      item.stem.toLowerCase().includes(q)
      || item.tags.some((t) => t.toLowerCase().includes(q)),
    ).slice(0, 24);
  }, [context?.referenceQuestions, refSearch]);

  const stageLabelText = useMemo(() => stageLabel(stage), [stage]);
  const gradeLabel = context?.grade ?? (stage === "primary" ? "六年级" : stage === "middle" ? "九年级" : "高三");

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= 4) return prev;
      return [...prev, tag];
    });
  };

  const addCustomTag = () => {
    const t = customTagInput.trim();
    if (!t) return;
    if (!selectedTags.includes(t) && selectedTags.length < 4) {
      setSelectedTags((prev) => [...prev, t]);
    }
    setCustomTagInput("");
  };

  const toggleRefId = (id: string) => {
    setSelectedRefIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const handleModeChange = (next: StudioMode) => {
    setMode(next);
    if (next === "figure") setAutoFigure(true);
    if (next === "weakness" && context?.weakPoints.length && selectedTags.length === 0) {
      setSelectedTags([context.weakPoints[0].tag]);
    }
  };

  const handleGenerate = async () => {
    if (mode === "fusion" && selectedRefIds.length === 0) {
      setGenError("多题融合仿写模式下，请先在右侧搜索框里勾选 1–3 道参考题～");
      return;
    }
    setGenerating(true);
    setGenStageIdx(0);
    setGenError("");
    setNotice("");
    try {
      const res = await fetch("/api/question-studio/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode,
          subject,
          stage,
          grade: gradeLabel,
          tags: selectedTags,
          type: questionType,
          difficulty,
          style,
          count,
          instructions,
          referenceQuestionIds: mode === "fusion" ? selectedRefIds : [],
          qualityMode,
          autoFigure: autoFigure || mode === "figure",
          generatorProfileId: generatorProfileId || undefined,
          reviewerProfileId: reviewerProfileId || undefined,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.candidates) {
        throw new Error(payload?.error || `生成失败（HTTP ${res.status}）`);
      }
      const record = payload as StudioRunRecord;
      setActiveRun(record);
      const nextHistory = [record, ...history.filter((h) => h.runId !== record.runId)].slice(0, 15);
      setHistory(nextHistory);
      saveHistory(nextHistory);
      setNotice(`✨ 成功命制 ${record.candidates.length} 道原创题！`);
      triggerCelebration(undefined, undefined, 24);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "原创命题生成失败");
    } finally {
      setGenerating(false);
    }
  };

  const updateCandidate = (candidateId: string, updater: (c: StudioCandidate) => StudioCandidate) => {
    setActiveRun((prev) => {
      if (!prev) return prev;
      const updated = {
        ...prev,
        candidates: prev.candidates.map((c) => (c.id === candidateId ? updater(c) : c)),
      };
      const nextHistory = history.map((h) => (h.runId === updated.runId ? updated : h));
      setHistory(nextHistory);
      saveHistory(nextHistory);
      return updated;
    });
  };

  const handleGenerateFigure = async (candidate: StudioCandidate) => {
    setBusyFigureId(candidate.id);
    setGenError("");
    try {
      const res = await fetch("/api/question-studio/figure", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stem: candidate.stem,
          type: candidate.type,
          options: candidate.options,
          answer: candidate.answer,
          analysis: candidate.analysis,
          profileId: generatorProfileId || undefined,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error || "矢量图生成失败");
      if (!payload?.figure) {
        setNotice(payload?.message || "该题无需配图或暂无法可靠生成示意图");
        return;
      }
      updateCandidate(candidate.id, (c) => ({
        ...c,
        figureSpec: payload.figure.spec,
        figureSvg: payload.figure.svg,
        figureCaption: payload.figure.caption,
      }));
      setNotice("已生成高清矢量配图！");
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "矢量图生成失败");
    } finally {
      setBusyFigureId(null);
    }
  };

  const addQuestionIdsToBasket = (questionIds: string[]) => {
    try {
      const ownerId = context?.ownerId || "local-demo";
      const key = basketStorageKey(ownerId, subject, stage);
      const current = readBasketIds(window.localStorage.getItem(key));
      const merged = Array.from(new Set([...current, ...questionIds])).slice(0, 200);
      window.localStorage.setItem(key, JSON.stringify(merged));
    } catch {}
  };

  const adoptList = async (items: StudioCandidate[], alsoBasket: boolean) => {
    if (!items.length || !activeRun) return;
    const res = await fetch("/api/question-studio/adopt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        subject,
        grade: gradeLabel,
        candidates: items.map((c) => ({
          id: c.id,
          stem: c.stem,
          type: c.type,
          options: c.options,
          answer: c.answer,
          analysis: c.analysis,
          difficulty: c.difficulty,
          tags: c.tags,
          designNote: c.designNote,
          figureSpec: c.figureSpec,
          figureCaption: c.figureCaption,
          modeLabel: activeRun.modeLabel,
          score: c.verification.score,
          blindMatch: c.verification.blindMatch,
          pythonStatus: c.verification.pythonCheck.status,
        })),
      }),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(payload?.adopted)) {
      throw new Error(payload?.error || "采纳入库失败");
    }
    const map = new Map<string, string>(
      (payload.adopted as Array<{ candidateId: string; questionId: string }>).map((a) => [a.candidateId, a.questionId]),
    );
    const adoptedIds = Array.from(map.values());
    if (alsoBasket && adoptedIds.length) {
      addQuestionIdsToBasket(adoptedIds);
    }
    setActiveRun((prev) => {
      if (!prev) return prev;
      const updated = {
        ...prev,
        candidates: prev.candidates.map((c) => (map.has(c.id) ? { ...c, adoptedQuestionId: map.get(c.id) } : c)),
      };
      const nextHistory = history.map((h) => (h.runId === updated.runId ? updated : h));
      setHistory(nextHistory);
      saveHistory(nextHistory);
      return updated;
    });
    triggerCelebration(undefined, undefined, 28);
    setNotice(alsoBasket
      ? `✓ 已采纳 ${adoptedIds.length} 道原创题入库，并直接加入「选题篮」！`
      : `✓ 已采纳 ${adoptedIds.length} 道原创题入库，可前往题库或讲义工厂查看！`);
  };

  const handleAdoptOne = async (candidate: StudioCandidate, alsoBasket: boolean) => {
    setBusyAdoptId(candidate.id);
    setGenError("");
    try {
      await adoptList([candidate], alsoBasket);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "采纳入库失败");
    } finally {
      setBusyAdoptId(null);
    }
  };

  const handleBulkAdopt = async () => {
    if (!activeRun) return;
    const eligible = activeRun.candidates.filter(
      (c) => !c.adoptedQuestionId && (c.verification.score === null || c.verification.score >= 80),
    );
    if (!eligible.length) {
      setNotice("没有待采纳的 ≥80 分优质原创题");
      return;
    }
    setBulkAdopting(true);
    setGenError("");
    try {
      await adoptList(eligible, false);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "批量采纳失败");
    } finally {
      setBulkAdopting(false);
    }
  };

  const startEdit = (c: StudioCandidate) => {
    setEditingId(c.id);
    setEditDraft({ stem: c.stem, answer: c.answer, analysis: c.analysis });
  };

  const saveEdit = (candidateId: string) => {
    updateCandidate(candidateId, (c) => ({
      ...c,
      stem: editDraft.stem.trim() || c.stem,
      answer: editDraft.answer.trim() || c.answer,
      analysis: editDraft.analysis.trim() || c.analysis,
    }));
    setEditingId(null);
  };

  const genStages = [
    "① 正在构思原创命题与 Python 验算断言…",
    "② 正在剥离答案进行独立盲解核验…",
    "③ 正在运行本地 Python 沙盒验算与质量评分…",
    "④ 正在修订细节并生成高清矢量配图…",
  ];

  const modeIcon = (id: StudioMode) => {
    if (id === "blueprint") return <PenTool size={16} />;
    if (id === "fusion") return <Layers size={16} />;
    if (id === "weakness") return <Target size={16} />;
    return <ImagePlus size={16} />;
  };

  const hasModels = (context?.profiles.length ?? 0) > 0;
  const adoptableCount = activeRun?.candidates.filter(
    (c) => !c.adoptedQuestionId && (c.verification.score === null || c.verification.score >= 80),
  ).length ?? 0;

  return (
    <div className="boost-page studio-page">
      <header className="boost-header">
        <div className="boost-title-group">
          <span className="boost-kicker"><Sparkles size={13} /> AI 原创命题工坊 · {stageLabelText}{subject}</span>
          <h1>原创命题工坊</h1>
          <p className="boost-subtitle">
            从零原创、多题融合仿写、错题靶向补弱、图文一体命题；内置「独立盲解 + Python 沙盒验算 + 四维评分修订」三关防翻车护航。
          </p>
        </div>
        <div className="studio-hero-actions">
          <button
            type="button"
            className="boost-btn subtle"
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <History size={15} /> 历史记录 ({history.length})
          </button>
          <Link href="/bank" className="boost-btn subtle">查看题库</Link>
        </div>
      </header>

      {/* 4 Creation Modes */}
      <div className="studio-mode-grid" role="tablist" aria-label="原创命题模式">
        {studioModeMeta.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={mode === item.id}
            className={`studio-mode-card${mode === item.id ? " active" : ""}`}
            onClick={() => handleModeChange(item.id)}
          >
            <div className="studio-mode-icon">{modeIcon(item.id)}</div>
            <div className="studio-mode-copy">
              <strong>{item.title}</strong>
              <span>{item.subtitle}</span>
            </div>
          </button>
        ))}
      </div>

      {ctxError && (
        <div className="studio-alert error" role="alert">
          <AlertTriangle size={15} /> {ctxError}
        </div>
      )}
      {!loadingCtx && !hasModels && (
        <div className="studio-alert warn" role="status">
          <AlertTriangle size={15} />
          <span>尚未检测到已启用的 AI 模型。请先前往 <Link href="/settings/models">模型配置</Link> 添加并启用模型后再开始原创命题。</span>
        </div>
      )}

      <div className="studio-workspace">
        {/* Left Config Column */}
        <aside className="studio-panel studio-config">
          {mode === "weakness" && (
            <div className="studio-field">
              <div className="studio-field-head">
                <span>🎯 推荐薄弱与低储备考点</span>
                <small>点击即可加入命题蓝图</small>
              </div>
              {loadingCtx ? (
                <div className="studio-empty-mini"><LoaderCircle size={14} className="spin" /> 正在分析错题本与题库储备…</div>
              ) : (
                <div className="studio-weak-list">
                  {(context?.weakPoints ?? []).map((wp) => {
                    const active = selectedTags.includes(wp.tag);
                    return (
                      <button
                        key={wp.tag}
                        type="button"
                        className={`studio-weak-card${active ? " active" : ""}`}
                        onClick={() => toggleTag(wp.tag)}
                      >
                        <div className="studio-weak-top">
                          <strong>#{wp.tag}</strong>
                          {wp.wrongCount > 0 && <span className="studio-badge low">错 {wp.wrongCount}</span>}
                        </div>
                        <small>{wp.reason}</small>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {mode === "fusion" && (
            <div className="studio-field">
              <div className="studio-field-head">
                <span>🧩 挑选参考题（已选 {selectedRefIds.length} / 3）</span>
              </div>
              <div className="studio-search-box">
                <Search size={14} />
                <input
                  value={refSearch}
                  onChange={(e) => setRefSearch(e.target.value)}
                  placeholder="搜索题干或知识点标签…"
                />
              </div>
              <div className="studio-ref-list">
                {loadingCtx ? (
                  <div className="studio-empty-mini"><LoaderCircle size={14} className="spin" /> 加载题库中…</div>
                ) : filteredRefs.length === 0 ? (
                  <div className="studio-empty-mini">暂无匹配题目，可换个关键词</div>
                ) : filteredRefs.map((ref) => {
                  const checked = selectedRefIds.includes(ref.id);
                  return (
                    <button
                      key={ref.id}
                      type="button"
                      className={`studio-ref-item${checked ? " active" : ""}`}
                      onClick={() => toggleRefId(ref.id)}
                    >
                      <span className="studio-ref-check">{checked ? <Check size={12} /> : null}</span>
                      <div className="studio-ref-body">
                        <div className="studio-ref-meta">
                          <span>{studioTypeLabels[ref.type]}</span>
                          <span>{ref.difficulty}</span>
                          {ref.tags[0] && <span>#{ref.tags[0]}</span>}
                        </div>
                        <div className="studio-ref-stem"><MathText text={ref.stem} /></div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="studio-field">
            <div className="studio-field-head">
              <span>知识点标签（最多 4 个）</span>
              <small>已选 {selectedTags.length}</small>
            </div>
            <div className="studio-tag-pool">
              {(context?.tags ?? []).slice(0, 18).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`studio-pill${selectedTags.includes(tag) ? " active" : ""}`}
                  onClick={() => toggleTag(tag)}
                >
                  #{tag}
                </button>
              ))}
            </div>
            <div className="studio-custom-tag">
              <input
                value={customTagInput}
                onChange={(e) => setCustomTagInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomTag(); } }}
                placeholder="输入自定义考点回车添加（如 阿氏圆、同构）"
              />
              <button type="button" onClick={addCustomTag}>添加</button>
            </div>
          </div>

          <div className="studio-row-2">
            <div className="studio-field">
              <label htmlFor="studio-type">题型</label>
              <select id="studio-type" value={questionType} onChange={(e) => setQuestionType(e.target.value as StudioQuestionType)}>
                <option value="single">单选题</option>
                <option value="multiple">多选题</option>
                <option value="fill">填空题</option>
                <option value="answer">解答题</option>
              </select>
            </div>
            <div className="studio-field">
              <label htmlFor="studio-diff">难度梯度</label>
              <select id="studio-diff" value={difficulty} onChange={(e) => setDifficulty(e.target.value as StudioDifficulty)}>
                {studioDifficultyList.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>

          <div className="studio-field">
            <div className="studio-field-head"><span>命题风格</span></div>
            <div className="studio-style-grid">
              {studioStylePresets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`studio-pill${style === item.id ? " active" : ""}`}
                  title={item.desc}
                  onClick={() => setStyle(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="studio-row-2">
            <div className="studio-field">
              <label htmlFor="studio-count">生成题量</label>
              <select id="studio-count" value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} 道题</option>)}
              </select>
            </div>
            <div className="studio-field">
              <label htmlFor="studio-quality">验算强度</label>
              <select id="studio-quality" value={qualityMode} onChange={(e) => setQualityMode(e.target.value as StudioQualityMode)}>
                <option value="strict">三关验算（盲解+Python+打分）</option>
                <option value="fast">快速模式（仅 Python 验算）</option>
              </select>
            </div>
          </div>

          <label className="studio-switch-row">
            <input
              type="checkbox"
              checked={autoFigure || mode === "figure"}
              disabled={mode === "figure"}
              onChange={(e) => setAutoFigure(e.target.checked)}
            />
            <span>自动生成高清矢量配图（几何 / 函数 / 统计图）</span>
          </label>

          {hasModels && (
            <div className="studio-row-2">
              <div className="studio-field">
                <label htmlFor="studio-gen-model">命题模型</label>
                <select id="studio-gen-model" value={generatorProfileId} onChange={(e) => setGeneratorProfileId(e.target.value)}>
                  {context?.profiles.map((p) => (
                    <option key={p.id} value={p.id}>{p.displayName}</option>
                  ))}
                </select>
              </div>
              <div className="studio-field">
                <label htmlFor="studio-rev-model">盲解审校模型</label>
                <select
                  id="studio-rev-model"
                  value={reviewerProfileId}
                  disabled={qualityMode !== "strict"}
                  onChange={(e) => setReviewerProfileId(e.target.value)}
                >
                  {context?.profiles.map((p) => (
                    <option key={p.id} value={p.id}>{p.displayName}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="studio-field">
            <label htmlFor="studio-instructions">教师补充要求（可选）</label>
            <textarea
              id="studio-instructions"
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="例如：第(1)问用常规求导，第(2)问考查指对同构；不要涉及复数…"
            />
          </div>

          <button
            type="button"
            className="boost-btn primary studio-submit"
            disabled={generating || !hasModels}
            onClick={() => void handleGenerate()}
          >
            {generating ? <LoaderCircle size={16} className="spin" /> : <WandSparkles size={16} />}
            {generating ? "正在命制与三关验算…" : `开始原创命题（${count} 题）`}
          </button>

          {generating && (
            <div className="studio-progress-steps" role="status">
              {genStages.slice(0, qualityMode === "strict" ? 4 : 1).map((text, idx) => (
                <div key={text} className={`studio-step${idx === genStageIdx ? " active" : idx < genStageIdx ? " done" : ""}`}>
                  {idx < genStageIdx ? <CheckCircle2 size={13} /> : idx === genStageIdx ? <LoaderCircle size={13} className="spin" /> : <ShieldCheck size={13} />}
                  <span>{text}</span>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Right Result Canvas */}
        <section className="studio-results">
          {genError && (
            <div className="studio-alert error" role="alert">
              <AlertTriangle size={15} /> {genError}
            </div>
          )}
          {notice && (
            <div className="studio-alert ok" role="status">
              <CheckCircle2 size={15} /> {notice}
            </div>
          )}

          {historyOpen && (
            <div className="studio-panel studio-history-drawer">
              <div className="studio-history-head">
                <strong><History size={14} /> 最近生成记录</strong>
                <button type="button" className="studio-icon-btn" onClick={() => setHistoryOpen(false)} aria-label="关闭历史记录"><X size={15} /></button>
              </div>
              {history.length === 0 ? (
                <p className="studio-empty-mini">暂无历史记录，生成后会自动保存在本机浏览器里～</p>
              ) : (
                <div className="studio-history-list">
                  {history.map((rec) => (
                    <div key={rec.runId} className={`studio-history-item${activeRun?.runId === rec.runId ? " active" : ""}`}>
                      <button
                        type="button"
                        className="studio-history-load"
                        onClick={() => { setActiveRun(rec); setHistoryOpen(false); }}
                      >
                        <strong>{rec.modeLabel} · {rec.candidates.length} 题</strong>
                        <small>{new Date(rec.createdAt).toLocaleString("zh-CN")} · {rec.generatorModel}</small>
                      </button>
                      <button
                        type="button"
                        className="studio-icon-btn"
                        aria-label="删除此条记录"
                        onClick={() => {
                          const next = history.filter((h) => h.runId !== rec.runId);
                          setHistory(next);
                          saveHistory(next);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!activeRun ? (
            <div className="studio-panel studio-empty-hero">
              <div className="studio-empty-icon"><Sparkles size={26} /></div>
              <h2>准备好开启原创命题了吗？</h2>
              <p>左侧选好知识点、题型与命题风格，点击「开始原创命题」，系统会自动完成：</p>
              <div className="studio-empty-pillars">
                <div><ShieldCheck size={16} /><strong>独立盲解对答案</strong><span>遮住答案让 AI 重新独立求解，防自圆其说</span></div>
                <div><Cpu size={16} /><strong>Python 沙盒验算</strong><span>隔离执行数值与恒等式断言，拒绝低级算错</span></div>
                <div><ImagePlus size={16} /><strong>自动配矢量题图</strong><span>几何、函数、直方图一键渲染，可直接入库</span></div>
              </div>
            </div>
          ) : (
            <>
              <div className="studio-results-bar">
                <div>
                  <strong>{activeRun.modeLabel} · 共 {activeRun.candidates.length} 道原创题</strong>
                  <small>命题：{activeRun.generatorModel}{activeRun.reviewerModel ? ` · 审校：${activeRun.reviewerModel}` : ""}</small>
                </div>
                <button
                  type="button"
                  className="boost-btn primary"
                  disabled={bulkAdopting || adoptableCount === 0}
                  onClick={() => void handleBulkAdopt()}
                >
                  {bulkAdopting ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}
                  一键采纳优质题 ({adoptableCount})
                </button>
              </div>

              <div className="studio-card-list">
                {activeRun.candidates.map((c, idx) => {
                  const v = c.verification;
                  const tone = scoreTone(v.score);
                  const isEditing = editingId === c.id;
                  const detailOpen = expandedDetailId === c.id;
                  return (
                    <article key={c.id} className="studio-panel studio-candidate">
                      <header className="studio-cand-head">
                        <div className="studio-cand-tags">
                          <span className="studio-num">原创 {idx + 1}</span>
                          <span className="studio-badge neutral">{studioTypeLabels[c.type]}</span>
                          <span className="studio-badge neutral">{c.difficulty}</span>
                          {c.tags.map((t) => <span key={t} className="studio-badge tag">#{t}</span>)}
                        </div>
                        <div className="studio-cand-gates">
                          {v.score !== null && (
                            <span className={`studio-badge ${tone}`}>质量 {v.score} 分</span>
                          )}
                          {v.blindMatch === true && <span className="studio-badge good">盲解一致 ✓</span>}
                          {v.blindMatch === false && <span className="studio-badge low">盲解存疑 ⚠</span>}
                          {v.pythonCheck.status === "passed" && <span className="studio-badge good">Python 验算 ✓</span>}
                          {v.pythonCheck.status === "mismatch" && <span className="studio-badge low">Python 报错 ⚠</span>}
                          {v.revised && <span className="studio-badge tag">已自动修订</span>}
                        </div>
                      </header>

                      {c.designNote && <div className="studio-design-note">立意：{c.designNote}</div>}

                      {isEditing ? (
                        <div className="studio-edit-box">
                          <label>题干（支持 LaTeX）</label>
                          <textarea rows={4} value={editDraft.stem} onChange={(e) => setEditDraft((p) => ({ ...p, stem: e.target.value }))} />
                          <label>参考答案</label>
                          <input value={editDraft.answer} onChange={(e) => setEditDraft((p) => ({ ...p, answer: e.target.value }))} />
                          <label>分步解析</label>
                          <textarea rows={4} value={editDraft.analysis} onChange={(e) => setEditDraft((p) => ({ ...p, analysis: e.target.value }))} />
                          <div className="studio-edit-actions">
                            <button type="button" className="boost-btn subtle" onClick={() => setEditingId(null)}>取消</button>
                            <button type="button" className="boost-btn primary" onClick={() => saveEdit(c.id)}>保存微调</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="studio-stem"><MathText text={c.stem} /></div>
                          {c.figureSvg && (
                            <div className="studio-figure-box">
                              <div className="studio-figure-svg" dangerouslySetInnerHTML={{ __html: c.figureSvg }} />
                              {c.figureCaption && <small>{c.figureCaption}</small>}
                            </div>
                          )}
                          {c.options.length > 0 && (
                            <div className="studio-options">
                              {c.options.map((opt) => (
                                <div key={opt.key} className="studio-option">
                                  <strong>{opt.key}.</strong> <MathText text={opt.content} />
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="studio-solution">
                            <div className="studio-answer"><strong>参考答案：</strong><MathText text={c.answer} /></div>
                            <div className="studio-analysis"><strong>解析：</strong><MathText text={c.analysis} /></div>
                          </div>
                        </>
                      )}

                      {v.issues.length > 0 && (
                        <div className="studio-issues">
                          <strong><AlertTriangle size={13} /> 审校提示</strong>
                          <ul>{v.issues.map((iss, i) => <li key={i}>{iss}</li>)}</ul>
                        </div>
                      )}

                      {detailOpen && (
                        <div className="studio-verify-detail">
                          {v.blindAnswer && (
                            <div><strong>独立盲解答案：</strong><MathText text={v.blindAnswer} />{v.blindReasoning ? `（${v.blindReasoning}）` : ""}</div>
                          )}
                          <div><strong>Python 沙盒验算：</strong>{v.pythonCheck.summary}</div>
                          {v.breakdown && (
                            <div className="studio-breakdown">
                              <span>严谨性 {v.breakdown.rigor}/30</span>
                              <span>一致性 {v.breakdown.consistency}/30</span>
                              <span>区分度 {v.breakdown.discrimination}/20</span>
                              <span>规范性 {v.breakdown.format}/20</span>
                            </div>
                          )}
                          {v.pythonCheck.code && (
                            <pre className="studio-code">{v.pythonCheck.code}</pre>
                          )}
                        </div>
                      )}

                      <footer className="studio-cand-foot">
                        <div className="studio-foot-left">
                          <button type="button" className="boost-btn subtle sm" onClick={() => setExpandedDetailId(detailOpen ? null : c.id)}>
                            {detailOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />} 验算详情
                          </button>
                          <button type="button" className="boost-btn subtle sm" onClick={() => startEdit(c)}>
                            <Edit3 size={13} /> 编辑微调
                          </button>
                          <button
                            type="button"
                            className="boost-btn subtle sm"
                            disabled={busyFigureId === c.id}
                            onClick={() => void handleGenerateFigure(c)}
                          >
                            {busyFigureId === c.id ? <LoaderCircle size={13} className="spin" /> : <ImagePlus size={13} />}
                            {c.figureSvg ? "重画矢量图" : "生成矢量图"}
                          </button>
                        </div>
                        <div className="studio-foot-right">
                          {c.adoptedQuestionId ? (
                            <span className="studio-adopted-tag"><CheckCircle2 size={14} /> 已入库</span>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="boost-btn subtle sm"
                                disabled={busyAdoptId === c.id}
                                onClick={() => void handleAdoptOne(c, true)}
                              >
                                <BookmarkPlus size={13} /> 入库并加选题篮
                              </button>
                              <button
                                type="button"
                                className="boost-btn primary sm"
                                disabled={busyAdoptId === c.id}
                                onClick={() => void handleAdoptOne(c, false)}
                              >
                                {busyAdoptId === c.id ? <LoaderCircle size={13} className="spin" /> : <Check size={13} />}
                                采纳入库
                              </button>
                            </>
                          )}
                        </div>
                      </footer>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
