"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  CheckCircle2,
  Download,
  FileArchive,
  FileText,
  Layers,
  LoaderCircle,
  Plus,
  Presentation,
  Search,
  Sparkles,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { stageLabel } from "../lib/education-taxonomy";
import { difficultyLabels, typeLabels } from "../lib/question-labels";
import type { MicroTopicBlueprint, TopicMotherGroup } from "../lib/topic-factory";
import type { QuestionType, QuestionWithSource } from "../lib/types";
import { useEducationScope } from "./AppShell";
import type { PresenterQuestion } from "./ClassroomPresenter";
import { MathText } from "./MathText";

const ClassroomPresenter = dynamic(
  () => import("./ClassroomPresenter").then((m) => m.ClassroomPresenter),
  { ssr: false },
);

type CandidatesPayload = {
  totalInScope: number;
  blueprint: MicroTopicBlueprint | null;
  topics: MicroTopicBlueprint[];
  topicCounts: Array<{ id: string; count: number }>;
  availableTags: string[];
  candidates: QuestionWithSource[];
  suggestedGroups: TopicMotherGroup[];
};

function linesFromText(value: string): string[] {
  return value.split("\n").map((l) => l.trim()).filter(Boolean);
}

export function TopicFactory({ initialTag }: { initialTag?: string }) {
  const { subject, stage } = useEducationScope();
  const [selectedTopicId, setSelectedTopicId] = useState<string>(initialTag ? "" : "deriv-bound-iso");
  const [activeTag, setActiveTag] = useState<string>(initialTag ?? "");
  const [searchQuery, setSearchQuery] = useState("");
  const [data, setData] = useState<CandidatesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Editable handout metadata
  const [title, setTitle] = useState(initialTag ? `${initialTag} · 高考微专题讲义` : "导数压轴：切线放缩与指对同构");
  const [subtitle, setSubtitle] = useState("");
  const [knowledgeText, setKnowledgeText] = useState("");
  const [thinkingText, setThinkingText] = useState("");
  const [pitfallsText, setPitfallsText] = useState("");
  const [motherGroups, setMotherGroups] = useState<TopicMotherGroup[]>([]);
  const [pptxTheme, setPptxTheme] = useState<"sky" | "chalkboard">("sky");
  const [busyExport, setBusyExport] = useState<"" | "bundle-zip" | "student-docx" | "teacher-docx" | "pptx">("");
  const [presenterOpen, setPresenterOpen] = useState(false);

  // Cache every question we have seen so selected mothers/variations remain hydrated across searches
  const [questionCache, setQuestionCache] = useState<Map<string, QuestionWithSource>>(() => new Map());
  const skipTemplateApplyRef = useRef(false);

  const loadCandidates = useCallback(async (opts: {
    topicId: string;
    tag: string;
    q: string;
    applyTemplate: boolean;
  }) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ subject, stage });
      if (opts.topicId) params.set("topicId", opts.topicId);
      if (opts.tag) params.set("tag", opts.tag);
      if (opts.q.trim()) params.set("q", opts.q.trim());
      const res = await fetch(`/api/topic-factory/candidates?${params}`, { cache: "no-store" });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload) throw new Error(payload?.error || `候选题目读取失败（${res.status}）`);
      const parsed = payload as CandidatesPayload;
      setData(parsed);

      setQuestionCache((prev) => {
        const next = new Map(prev);
        for (const q of parsed.candidates) next.set(q.id, q);
        return next;
      });

      if (opts.applyTemplate) {
        if (parsed.blueprint) {
          setTitle(opts.tag && !opts.topicId ? `${opts.tag} · 微专题突破讲义` : parsed.blueprint.title);
          setSubtitle(parsed.blueprint.subtitle);
          setKnowledgeText(parsed.blueprint.knowledgeSummary.join("\n"));
          setThinkingText(parsed.blueprint.thinkingSteps.join("\n"));
          setPitfallsText(parsed.blueprint.pitfalls.join("\n"));
        } else if (opts.tag) {
          setTitle(`${opts.tag} · 高考微专题讲义`);
          setSubtitle("母题精讲 · 变式过关 · 思路与易错提炼");
          setKnowledgeText(`1. 梳理「${opts.tag}」核心定义、公式与二级结论。\n2. 建立题型条件与常用转化通道的对应关系。`);
          setThinkingText("第一步：圈画题干关键条件，识别隐藏几何或代数结构。\n第二步：先定方向再运算，注意特殊值与临界情形。");
          setPitfallsText("易错1：忽略定义域、范围限制或分类讨论的端点情况。\n易错2：计算变形未及时回代检验导致增根或漏解。");
        }
        setMotherGroups(parsed.suggestedGroups);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取候选题目失败");
    } finally {
      setLoading(false);
    }
  }, [subject, stage]);

  useEffect(() => {
    const applyTemplate = !skipTemplateApplyRef.current;
    skipTemplateApplyRef.current = false;
    const timer = window.setTimeout(() => {
      void loadCandidates({ topicId: selectedTopicId, tag: activeTag, q: "", applyTemplate });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCandidates, selectedTopicId, activeTag]);

  const countByTopicId = useMemo(
    () => new Map((data?.topicCounts ?? []).map((item) => [item.id, item.count])),
    [data?.topicCounts],
  );

  const selectedIds = useMemo(() => {
    const set = new Set<string>();
    for (const g of motherGroups) {
      set.add(g.motherId);
      for (const vid of g.variationIds) set.add(vid);
    }
    return set;
  }, [motherGroups]);

  const orderedQuestions = useMemo(() => {
    const list: QuestionWithSource[] = [];
    for (const g of motherGroups) {
      const m = questionCache.get(g.motherId);
      if (m) list.push(m);
      for (const vid of g.variationIds) {
        const v = questionCache.get(vid);
        if (v) list.push(v);
      }
    }
    return list;
  }, [motherGroups, questionCache]);

  const stats = useMemo(() => {
    const motherCount = motherGroups.filter((g) => questionCache.has(g.motherId)).length;
    const totalCount = orderedQuestions.length;
    const variationCount = Math.max(0, totalCount - motherCount);
    const minutes = Math.max(15, orderedQuestions.reduce((sum, q) => sum + (q.type === "answer" ? 8 : 3), 5));
    return { motherCount, variationCount, totalCount, minutes };
  }, [motherGroups, orderedQuestions, questionCache]);

  const addAsMother = (question: QuestionWithSource) => {
    if (selectedIds.has(question.id)) return;
    setQuestionCache((prev) => new Map(prev).set(question.id, question));
    setMotherGroups((prev) => [...prev, { motherId: question.id, variationIds: [] }]);
  };

  const addAsVariation = (motherId: string, question: QuestionWithSource) => {
    if (selectedIds.has(question.id)) return;
    setQuestionCache((prev) => new Map(prev).set(question.id, question));
    setMotherGroups((prev) =>
      prev.map((g) => (g.motherId === motherId ? { ...g, variationIds: [...g.variationIds, question.id] } : g)),
    );
  };

  const removeMother = (motherId: string) => {
    setMotherGroups((prev) => prev.filter((g) => g.motherId !== motherId));
  };

  const removeVariation = (motherId: string, varId: string) => {
    setMotherGroups((prev) =>
      prev.map((g) => (g.motherId === motherId ? { ...g, variationIds: g.variationIds.filter((id) => id !== varId) } : g)),
    );
  };

  const moveMother = (index: number, delta: -1 | 1) => {
    setMotherGroups((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const updateMotherTip = (motherId: string, tip: string) => {
    setMotherGroups((prev) => prev.map((g) => (g.motherId === motherId ? { ...g, tip } : g)));
  };

  const triggerExport = async (format: "bundle-zip" | "student-docx" | "teacher-docx" | "pptx") => {
    const hydratedGroups = motherGroups.filter((g) => questionCache.has(g.motherId));
    if (!hydratedGroups.length || busyExport) return;
    setBusyExport(format);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/topic-factory/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || "高考数学微专题讲义",
          subtitle: subtitle.trim(),
          knowledgeSummary: linesFromText(knowledgeText),
          thinkingSteps: linesFromText(thinkingText),
          pitfalls: linesFromText(pitfallsText),
          motherGroups: hydratedGroups,
          format,
          pptxTheme,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null) as { error?: string } | null;
        throw new Error(errBody?.error || `导出失败（HTTP ${res.status}）`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const ext = format === "bundle-zip" ? "-微专题三件套.zip"
        : format === "student-docx" ? "-学生学案.docx"
          : format === "teacher-docx" ? "-教师讲义.docx"
            : "-课堂课件.pptx";
      a.href = url;
      a.download = `${(title.trim() || "高考数学微专题").replace(/[\\/:*?"<>|]/g, "_")}${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(
        format === "bundle-zip"
          ? "已打包导出三件套（学生学案 Word + 教师讲义 Word + 课堂 PPT）！"
          : "导出成功！已自动开始下载。",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出失败");
    } finally {
      setBusyExport("");
    }
  };

  const presenterQuestions = useMemo<PresenterQuestion[]>(() => {
    const tipByMotherId = new Map<string, string>();
    for (const g of motherGroups) {
      if (g.tip?.trim()) tipByMotherId.set(g.motherId, g.tip.trim());
    }
    return orderedQuestions.map((q) => {
      const tip = tipByMotherId.get(q.id);
      const mergedNote = [
        tip ? `【专题易错提醒】${tip}` : "",
        q.teacherNote?.trim() || "",
      ].filter(Boolean).join("\n");
      return {
        id: q.id,
        number: q.number,
        type: q.type,
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        analysis: q.analysis,
        teacherNote: mergedNote || q.teacherNote,
        difficulty: q.difficulty,
        tags: q.tags,
        sourceLabel: q.source.documentName,
        assets: q.assets,
      };
    });
  }, [orderedQuestions, motherGroups]);

  return (
    <div className="boost-page factory-page">
      <header className="boost-header">
        <div className="boost-title-group">
          <div className="boost-kicker"><WandSparkles size={13} /> 微专题讲义工厂 · {stageLabel(stage)}{subject}</div>
          <h1>高考微专题讲义工厂</h1>
          <p>挑选高频专题或任意考点，自动配对母题与变式、注入思路拆解与易错提醒，一键产出「学生学案 + 教师讲义 Word + 课堂 PPT」三件套。</p>
        </div>
        <div className="factory-export-bar">
          <button
            type="button"
            className="boost-btn primary"
            disabled={!orderedQuestions.length || Boolean(busyExport)}
            onClick={() => void triggerExport("bundle-zip")}
          >
            {busyExport === "bundle-zip" ? <LoaderCircle size={15} className="spin" /> : <FileArchive size={15} />}
            一键打包三件套 (.zip)
          </button>
          <button
            type="button"
            className="boost-btn subtle"
            disabled={!orderedQuestions.length || Boolean(busyExport)}
            onClick={() => void triggerExport("student-docx")}
          >
            {busyExport === "student-docx" ? <LoaderCircle size={14} className="spin" /> : <FileText size={14} />}
            学生学案
          </button>
          <button
            type="button"
            className="boost-btn subtle"
            disabled={!orderedQuestions.length || Boolean(busyExport)}
            onClick={() => void triggerExport("teacher-docx")}
          >
            {busyExport === "teacher-docx" ? <LoaderCircle size={14} className="spin" /> : <BookOpenCheck size={14} />}
            教师讲义
          </button>
          <button
            type="button"
            className="boost-btn subtle"
            disabled={!orderedQuestions.length || Boolean(busyExport)}
            onClick={() => void triggerExport("pptx")}
          >
            {busyExport === "pptx" ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />}
            课堂 PPT
          </button>
          <button
            type="button"
            className="boost-btn accent"
            disabled={!presenterQuestions.length}
            onClick={() => setPresenterOpen(true)}
          >
            <Presentation size={14} /> 课堂投屏
          </button>
        </div>
      </header>

      {notice && <div className="boost-notice-banner" role="status"><CheckCircle2 size={16} /> {notice}</div>}
      {error && <div className="boost-error-banner" role="alert">{error}</div>}

      <section className="factory-presets-section">
        <div className="factory-presets-head">
          <h2><Sparkles size={15} /> 第一步：挑一个高考微专题（或从题库标签自由定制）</h2>
          <div className="factory-pptx-theme">
            <span>PPT 配色：</span>
            <button type="button" className={`boost-pill${pptxTheme === "sky" ? " active" : ""}`} onClick={() => setPptxTheme("sky")}>晴空淡蓝</button>
            <button type="button" className={`boost-pill${pptxTheme === "chalkboard" ? " active" : ""}`} onClick={() => setPptxTheme("chalkboard")}>护眼黑板</button>
          </div>
        </div>
        <div className="factory-preset-grid">
          {(data?.topics ?? []).map((bp) => {
            const count = countByTopicId.get(bp.id) ?? 0;
            const active = selectedTopicId === bp.id && !activeTag;
            return (
              <button
                key={bp.id}
                type="button"
                className={`factory-preset-card${active ? " active" : ""}`}
                onClick={() => { setActiveTag(""); setSelectedTopicId(bp.id); }}
              >
                <div className="factory-preset-top">
                  <span className="factory-cat">{bp.category}</span>
                  <span className={`factory-count${count > 0 ? " has" : ""}`}>{count} 题匹配</span>
                </div>
                <strong>{bp.title}</strong>
                <small>{bp.subtitle}</small>
              </button>
            );
          })}
        </div>

        {(data?.availableTags.length ?? 0) > 0 && (
          <div className="factory-tag-bar">
            <span>按题库知识点直选：</span>
            {data!.availableTags.slice(0, 16).map((t) => (
              <button
                key={t}
                type="button"
                className={`boost-pill${activeTag === t ? " active" : ""}`}
                onClick={() => { setSelectedTopicId(""); setActiveTag(t); }}
              >
                #{t}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="factory-workspace">
        {/* Left: Editorial Blueprint & Candidate Bank */}
        <section className="factory-left">
          <div className="factory-panel">
            <h3>第二步：打磨专题导学框架（自动排入学生学案 & 教师讲义卷首）</h3>
            <div className="factory-form-grid">
              <label className="factory-field">
                <span>微专题标题</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
              </label>
              <label className="factory-field">
                <span>副标题 / 课时说明</span>
                <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={120} placeholder="留空自动按题数与预估课时生成" />
              </label>
              <label className="factory-field">
                <span>核心知识与二级结论（每行一条）</span>
                <textarea rows={3} value={knowledgeText} onChange={(e) => setKnowledgeText(e.target.value)} />
              </label>
              <label className="factory-field">
                <span>解题思路拆解（每行一步）</span>
                <textarea rows={3} value={thinkingText} onChange={(e) => setThinkingText(e.target.value)} />
              </label>
              <label className="factory-field">
                <span>高频易错提醒（每行一条）</span>
                <textarea rows={3} value={pitfallsText} onChange={(e) => setPitfallsText(e.target.value)} />
              </label>
            </div>
          </div>

          <div className="factory-panel">
            <div className="factory-cand-head">
              <h3>题库候选池（共匹配 {data?.candidates.length ?? 0} 题）</h3>
              <div className="factory-cand-search">
                <Search size={13} />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      void loadCandidates({ topicId: selectedTopicId, tag: activeTag, q: searchQuery, applyTemplate: false });
                    }
                  }}
                  placeholder="搜题干/标签，回车检索…"
                />
                <button
                  type="button"
                  className="boost-pill"
                  onClick={() => void loadCandidates({ topicId: selectedTopicId, tag: activeTag, q: searchQuery, applyTemplate: false })}
                >
                  检索
                </button>
              </div>
            </div>

            {loading ? (
              <div className="factory-empty"><LoaderCircle size={18} className="spin" /> 正在检索匹配好题…</div>
            ) : !data?.candidates.length ? (
              <div className="factory-empty">
                <p>当前筛选下暂无已入库题目（该学段共 {data?.totalInScope ?? 0} 题）。</p>
                <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                  <button
                    type="button"
                    className="boost-pill"
                    onClick={() => {
                      setSearchQuery("");
                      if (selectedTopicId || activeTag) {
                        skipTemplateApplyRef.current = true;
                        setSelectedTopicId("");
                        setActiveTag("");
                      } else {
                        void loadCandidates({ topicId: "", tag: "", q: "", applyTemplate: false });
                      }
                    }}
                  >
                    查看当前学段全部题目
                  </button>
                  <Link href="/bank" className="boost-pill">前往题库录题</Link>
                </div>
              </div>
            ) : (
              <div className="factory-cand-list">
                {data.candidates.map((q) => {
                  const alreadyIn = selectedIds.has(q.id);
                  return (
                    <article key={q.id} className={`factory-cand-card${alreadyIn ? " added" : ""}`}>
                      <div className="factory-cand-meta">
                        <span className="pill gray">{typeLabels[q.type as QuestionType] ?? q.type}</span>
                        {q.difficulty && <span className={`pill diff-${q.difficulty}`}>{difficultyLabels[q.difficulty]}</span>}
                        {q.parentQuestionId && <span className="pill var">AI 变式</span>}
                        {q.tags.slice(0, 3).map((t) => <span key={t} className="pill tag">#{t}</span>)}
                      </div>
                      <div className="factory-cand-stem">
                        <MathText text={q.stem.slice(0, 140) + (q.stem.length > 140 ? "…" : "")} />
                      </div>
                      <div className="factory-cand-actions">
                        <small>{q.source.documentName} · 第 {q.number} 题</small>
                        <div className="factory-cand-btns">
                          <button type="button" className="boost-pill" disabled={alreadyIn} onClick={() => addAsMother(q)}>
                            <Plus size={12} /> {alreadyIn ? "已编入" : "设为母题"}
                          </button>
                          {!alreadyIn && motherGroups.length > 0 && (
                            <select
                              aria-label="附加为某道母题的变式"
                              defaultValue=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  addAsVariation(e.target.value, q);
                                  e.target.value = "";
                                }
                              }}
                            >
                              <option value="">+ 挂为变式…</option>
                              {motherGroups.map((g, idx) => (
                                <option key={g.motherId} value={g.motherId}>例 {idx + 1} 的变式</option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right: Assembled Handout Structure */}
        <section className="factory-right">
          <div className="factory-panel sticky-structure">
            <div className="factory-struct-head">
              <div>
                <h3><Layers size={15} /> 第三步：母题 × 变式编排预览</h3>
                <p>母题将排为 <code>【例 N】</code>，挂载变式紧随其后排为 <code>【变式 N-1】</code>。</p>
              </div>
              <div className="factory-struct-stats">
                <span><strong>{stats.motherCount}</strong> 母题</span>
                <span><strong>{stats.variationCount}</strong> 变式</span>
                <span><strong>{stats.minutes}</strong> 分钟</span>
              </div>
            </div>

            {motherGroups.length === 0 ? (
              <div className="factory-empty">
                <p>右侧讲义结构还是空的。在左侧候选池点击「设为母题」或切换一个已收录题目的专题即可自动装配！</p>
              </div>
            ) : (
              <div className="factory-group-list">
                {motherGroups.map((group, idx) => {
                  const mother = questionCache.get(group.motherId);
                  if (!mother) return null;
                  return (
                    <article key={group.motherId} className="factory-mother-card">
                      <header className="factory-mother-head">
                        <div className="factory-mother-badge">【例 {idx + 1}】母题</div>
                        <div className="factory-mother-ops">
                          <button type="button" className="boost-icon-btn small" disabled={idx === 0} onClick={() => moveMother(idx, -1)} aria-label="上移"><ArrowUp size={13} /></button>
                          <button type="button" className="boost-icon-btn small" disabled={idx === motherGroups.length - 1} onClick={() => moveMother(idx, 1)} aria-label="下移"><ArrowDown size={13} /></button>
                          <button type="button" className="boost-icon-btn small danger" onClick={() => removeMother(group.motherId)} aria-label="移除母题"><Trash2 size={13} /></button>
                        </div>
                      </header>
                      <div className="factory-mother-stem">
                        <MathText text={mother.stem.slice(0, 180) + (mother.stem.length > 180 ? "…" : "")} />
                      </div>
                      <label className="factory-tip-input">
                        <span>本题专属易错提醒（将印入教师讲义与 PPT 演讲者备注）：</span>
                        <input
                          value={group.tip ?? ""}
                          onChange={(e) => updateMotherTip(group.motherId, e.target.value)}
                          placeholder="例如：提醒学生先看定义域 x>0，再对参数 a=0 单独验证"
                        />
                      </label>

                      {group.variationIds.length > 0 && (
                        <div className="factory-variation-list">
                          {group.variationIds.map((vid, vIdx) => {
                            const variation = questionCache.get(vid);
                            if (!variation) return null;
                            return (
                              <div key={vid} className="factory-variation-item">
                                <span className="factory-var-badge">变式 {idx + 1}-{vIdx + 1}</span>
                                <div className="factory-var-stem">
                                  <MathText text={variation.stem.slice(0, 110) + (variation.stem.length > 110 ? "…" : "")} />
                                </div>
                                <button type="button" className="boost-icon-btn small danger" onClick={() => removeVariation(group.motherId, vid)} aria-label="移除变式">
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {presenterOpen && presenterQuestions.length > 0 && (
        <ClassroomPresenter
          title={title.trim() || "高考数学微专题讲评"}
          questions={presenterQuestions}
          onClose={() => setPresenterOpen(false)}
        />
      )}
    </div>
  );
}
