"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  Camera,
  Check,
  CheckCircle2,
  FileText,
  ImagePlus,
  LoaderCircle,
  Presentation,
  RefreshCw,
  Search,
  ShoppingBasket,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
} from "lucide-react";
import { stageLabel } from "../lib/education-taxonomy";
import {
  BUILTIN_HANDWRITING_SAMPLE,
  truncateLatexSafe,
  type HandwritingGradeResult,
} from "../lib/handwriting-grading";
import type {
  HandwritingContextPayload,
  HandwritingReferenceItem,
} from "../lib/handwriting-grading-workflow";
import { triggerCelebration } from "../lib/motion-fx";
import { basketStorageKey, readBasketIds } from "../lib/question-basket";
import { difficultyLabels, typeLabels } from "../lib/question-labels";
import type { QuestionWithSource } from "../lib/types";
import { useEducationScope } from "./AppShell";
import type { PresenterQuestion } from "./ClassroomPresenter";
import { MathText } from "./MathText";

const ClassroomPresenter = dynamic(
  () => import("./ClassroomPresenter").then((m) => m.ClassroomPresenter),
  { ssr: false },
);

const SCORE_PRESETS = [5, 8, 10, 12, 15, 17];

export function HandwritingGrader() {
  const { subject, stage } = useEducationScope();
  const [ctx, setCtx] = useState<HandwritingContextPayload | null>(null);
  const [loadingCtx, setLoadingCtx] = useState(true);

  const [images, setImages] = useState<string[]>([]);
  const [usingBuiltinSample, setUsingBuiltinSample] = useState(false);
  const [maxScore, setMaxScore] = useState<number>(12);
  const [selectedRefId, setSelectedRefId] = useState<string>("");
  const [refQuery, setRefQuery] = useState("");
  const [profileId, setProfileId] = useState("");
  const [teacherHint, setTeacherHint] = useState("");

  const [grading, setGrading] = useState(false);
  const [matchingRemedial, setMatchingRemedial] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [gradeResult, setGradeResult] = useState<HandwritingGradeResult | null>(null);
  const [modelName, setModelName] = useState<string>("");
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [remedialQuestions, setRemedialQuestions] = useState<QuestionWithSource[]>([]);
  const [expandedRemedialIds, setExpandedRemedialIds] = useState<Set<string>>(() => new Set());
  const [studentGroupInput, setStudentGroupInput] = useState("课堂手写订正");
  const [busyAction, setBusyAction] = useState<"" | "handout" | "wrongbook">("");
  const [presenterOpen, setPresenterOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadContext = useCallback(async () => {
    setLoadingCtx(true);
    try {
      const params = new URLSearchParams({ subject, stage });
      const res = await fetch(`/api/handwriting-grade?${params}`, { cache: "no-store" });
      const payload = await res.json().catch(() => null);
      if (res.ok && payload) {
        const typed = payload as HandwritingContextPayload;
        setCtx(typed);
        if (!profileId && typed.defaultProfileId) {
          setProfileId(typed.defaultProfileId);
        }
      }
    } catch {
      // Non-fatal: built-in sample & upload UI still work
    } finally {
      setLoadingCtx(false);
    }
  }, [subject, stage, profileId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadContext(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadContext]);

  const readFilesAsDataUrls = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, 3);
    if (!list.length) {
      setError("请选择 PNG / JPG / WebP 格式的手写解题照片");
      return;
    }
    const readOne = (file: File) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("读取图片失败"));
        reader.readAsDataURL(file);
      });
    try {
      const urls = await Promise.all(list.map(readOne));
      setUsingBuiltinSample(false);
      setImages((prev) => [...prev, ...urls].slice(0, 3));
      setError("");
    } catch {
      setError("读取图片文件失败，请重试");
    }
  }, []);

  // Global clipboard paste support (⌘V / Ctrl+V)
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      const imgFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) imgFiles.push(f);
        }
      }
      if (imgFiles.length > 0) {
        event.preventDefault();
        void readFilesAsDataUrls(imgFiles);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [readFilesAsDataUrls]);

  const selectedRef: HandwritingReferenceItem | null = useMemo(
    () => ctx?.referenceQuestions.find((q) => q.id === selectedRefId) ?? null,
    [ctx?.referenceQuestions, selectedRefId],
  );

  const filteredRefs = useMemo(() => {
    const list = ctx?.referenceQuestions ?? [];
    const q = refQuery.trim().toLowerCase();
    if (!q) return list.slice(0, 20);
    return list
      .filter((item) =>
        item.stem.toLowerCase().includes(q)
        || item.tags.some((t) => t.toLowerCase().includes(q))
        || item.documentName.toLowerCase().includes(q),
      )
      .slice(0, 20);
  }, [ctx?.referenceQuestions, refQuery]);

  const fetchRemedialForTags = useCallback(async (tagsToMatch: string[], refId?: string | null) => {
    setMatchingRemedial(true);
    try {
      const res = await fetch("/api/handwriting-grade/remedial", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subject,
          stage,
          tags: tagsToMatch,
          referenceQuestionId: refId ?? (selectedRefId || null),
          preferredType: selectedRef?.type ?? "answer",
          count: 2,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (res.ok && Array.isArray(payload?.questions)) {
        setRemedialQuestions(payload.questions as QuestionWithSource[]);
      }
    } catch {
      // Keep existing list
    } finally {
      setMatchingRemedial(false);
    }
  }, [subject, stage, selectedRefId, selectedRef]);

  const handleLoadBuiltinSample = async () => {
    setError("");
    setUsingBuiltinSample(true);
    setImages([BUILTIN_HANDWRITING_SAMPLE.svgDataUrl]);
    setMaxScore(BUILTIN_HANDWRITING_SAMPLE.result.totalMaxScore);
    setGradeResult(BUILTIN_HANDWRITING_SAMPLE.result);
    setModelName("内置高仿真阅卷示范（0 Token）");
    const sampleTags = BUILTIN_HANDWRITING_SAMPLE.result.suggestedTags;
    setActiveTags(sampleTags);
    setNotice("✨ 已载入高三导数手写批改样本，并从当前本地题库自动匹配 2 道同考点巩固题！");
    await fetchRemedialForTags(sampleTags, null);
  };

  const handleRunGrading = async () => {
    if (!images.length) {
      setError("请先上传/粘贴学生手写解题照片，或点击「体验内置手写样本」");
      return;
    }
    if (usingBuiltinSample) {
      await handleLoadBuiltinSample();
      return;
    }
    setGrading(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/handwriting-grade", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          images,
          subject,
          stage,
          grade: ctx?.grade,
          maxScore,
          referenceQuestionId: selectedRefId || null,
          teacherHint,
          profileId: profileId || undefined,
          remedialCount: 2,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.gradeResult) {
        throw new Error(payload?.error || `批改请求失败（HTTP ${res.status}）`);
      }
      const result = payload.gradeResult as HandwritingGradeResult;
      setGradeResult(result);
      setActiveTags(result.suggestedTags);
      setRemedialQuestions(Array.isArray(payload.remedialQuestions) ? payload.remedialQuestions : []);
      setModelName(String(payload.modelName ?? "多模态视觉模型"));
      setNotice(`✓ 逐行批改完成！得分 ${result.totalEarnedScore} / ${result.totalMaxScore} 分，已配齐 ${payload.remedialQuestions?.length ?? 0} 道同考点巩固题。`);
      triggerCelebration(undefined, undefined, 22);
    } catch (err) {
      setError(err instanceof Error ? err.message : "手写批改失败");
    } finally {
      setGrading(false);
    }
  };

  const handleAddTagAndRematch = async () => {
    const clean = tagInput.trim();
    if (!clean) return;
    const next = Array.from(new Set([...activeTags, clean])).slice(0, 6);
    setActiveTags(next);
    setTagInput("");
    await fetchRemedialForTags(next);
  };

  const handleRemoveTag = async (tag: string) => {
    const next = activeTags.filter((t) => t !== tag);
    setActiveTags(next);
    await fetchRemedialForTags(next);
  };

  const handleAddRemedialToBasket = () => {
    if (!remedialQuestions.length) return;
    try {
      const key = basketStorageKey("local-demo", subject, stage);
      const existing = readBasketIds(window.localStorage.getItem(key));
      const idsToAdd = [
        ...(selectedRefId ? [selectedRefId] : []),
        ...remedialQuestions.map((q) => q.id),
      ];
      const merged = Array.from(new Set([...existing, ...idsToAdd])).slice(0, 200);
      window.localStorage.setItem(key, JSON.stringify(merged));
      setNotice(`🧺 已将 ${remedialQuestions.length} 道同考点重练题加入选题篮，可前往「组卷」一键排版！`);
      triggerCelebration(undefined, undefined, 18);
    } catch {
      setError("写入选题篮失败");
    }
  };

  const handleExportRemedialDocx = async () => {
    if (!remedialQuestions.length || busyAction) return;
    setBusyAction("handout");
    setError("");
    try {
      const ids = [
        ...(selectedRefId ? [selectedRefId] : []),
        ...remedialQuestions.map((q) => q.id),
      ];
      const kpTitle = activeTags[0] || `${subject}核心考点`;
      const title = `${kpTitle} · 手写错因订正与同型重练单`;
      const summaryLines = gradeResult
        ? [
            `上次手写得分：${gradeResult.totalEarnedScore} / ${gradeResult.totalMaxScore} 分`,
            gradeResult.keyBreakPoint
              ? `关键失分警示（第 ${gradeResult.keyBreakPoint.stepNumber} 步 · ${gradeResult.keyBreakPoint.errorType}）：${gradeResult.keyBreakPoint.detail}`
              : gradeResult.summary,
            `订正建议：${gradeResult.encouragement}`,
          ].join("\n")
        : "";
      const res = await fetch("/api/exports/handout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids,
          title,
          subtitle: `针对性错因拦截 · 共 ${ids.length} 题（先订正错步，再独立限时完成同考点变式）`,
          includeAnswers: false,
          knowledgeSummary: summaryLines,
        }),
      });
      if (!res.ok) {
        const p = await res.json().catch(() => null);
        throw new Error(p?.error || "导出重练单失败");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, "_")}.docx`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("📄 已导出 A4 专属错题重练单 Word（卷首已自动附带本次手写错因警示框）！");
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出重练单失败");
    } finally {
      setBusyAction("");
    }
  };

  const handleSaveToWrongBook = async () => {
    const targetIds = [
      ...(selectedRefId ? [selectedRefId] : []),
      ...remedialQuestions.map((q) => q.id),
    ];
    if (!targetIds.length || busyAction) return;
    setBusyAction("wrongbook");
    setError("");
    try {
      const group = studentGroupInput.trim() || "课堂手写订正";
      const res = await fetch("/api/questions/wrong-mark", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: targetIds, marked: true, group }),
      });
      if (!res.ok) throw new Error("归入错题本失败");
      setNotice(`📌 已归入错题本「${group}」档案（共 ${targetIds.length} 题）！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "归入错题本失败");
    } finally {
      setBusyAction("");
    }
  };

  const presenterQuestions: PresenterQuestion[] = useMemo(() => {
    const list: PresenterQuestion[] = [];
    if (gradeResult) {
      list.push({
        id: selectedRefId || "inline-handwriting-origin",
        number: "原题",
        type: "answer",
        stem: gradeResult.recognizedQuestionStem,
        answer: gradeResult.standardAnswer,
        analysis: gradeResult.steps
          .map(
            (s) =>
              `【步骤 ${s.stepNumber}（${s.earnedScore}/${s.maxScore}分）】${s.diagnosis}${s.correction ? `\n标准写法：${s.correction}` : ""}`,
          )
          .join("\n\n"),
        teacherNote: gradeResult.keyBreakPoint
          ? `学生典型错点（第 ${gradeResult.keyBreakPoint.stepNumber} 步 · ${gradeResult.keyBreakPoint.errorType}）：${gradeResult.keyBreakPoint.detail}`
          : gradeResult.summary,
        tags: activeTags,
        sourceLabel: "手写答卷步骤讲评",
      });
    }
    for (const q of remedialQuestions) {
      list.push({
        id: q.id,
        number: q.number,
        type: q.type,
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        analysis: q.analysis,
        teacherNote: q.teacherNote,
        difficulty: q.difficulty,
        tags: q.tags,
        sourceLabel: q.source.documentName,
        assets: q.assets,
      });
    }
    return list;
  }, [gradeResult, selectedRefId, activeTags, remedialQuestions]);

  const hasModels = (ctx?.profiles.length ?? 0) > 0;
  const scorePercent = gradeResult
    ? Math.round((gradeResult.totalEarnedScore / Math.max(1, gradeResult.totalMaxScore)) * 100)
    : 0;

  return (
    <div className="boost-page qm-hw-page">
      <header className="boost-header">
        <div className="boost-title-group">
          <span className="boost-kicker">
            <Camera size={13} /> AI 手写解题批改与步骤诊断 · {stageLabel(stage)}{subject}
          </span>
          <h1>手写解题批改与错因诊断</h1>
          <p className="boost-subtitle">
            拍照或 <kbd>⌘V</kbd> 粘贴学生手写解答过程，AI 逐行核算步骤分、精准揪出哪一步变形出错或分类讨论漏解，并一键从本地题库配 2 道同考点巩固题重练。
          </p>
        </div>
        <div className="studio-hero-actions">
          <button type="button" className="boost-btn subtle" onClick={() => void handleLoadBuiltinSample()}>
            <Sparkles size={15} /> 体验高三导数手写样本（0 Token）
          </button>
          <Link href="/wrong-book" className="boost-btn subtle">
            <BookMarked size={15} /> 错题本
          </Link>
        </div>
      </header>

      {!loadingCtx && !hasModels && (
        <div className="studio-alert warn" role="status">
          <AlertTriangle size={15} />
          <span>
            当前尚未启用多模态视觉模型，你可先点右上角 <strong>「体验高三导数手写样本」</strong> 零消耗体验完整批改与题库配题闭环，或前往{" "}
            <Link href="/settings/models">模型配置</Link> 启用视觉模型后批改真实答卷照片。
          </span>
        </div>
      )}

      <div className="qm-hw-workspace">
        {/* Left: Photo upload + reference question + score settings */}
        <aside className="studio-panel qm-hw-sidebar">
          <div className="studio-field">
            <div className="studio-field-head">
              <span>📸 学生手写解答照片（1–3 张）</span>
              <small>支持拖拽 / 粘贴截图</small>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) void readFilesAsDataUrls(e.target.files);
                e.target.value = "";
              }}
            />

            <div
              className="qm-hw-dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.length) void readFilesAsDataUrls(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
            >
              <Upload size={22} />
              <strong>点击选择照片，或直接拖拽 / ⌘V 粘贴</strong>
              <span>支持手机拍解答题、平板手写导出图（PNG / JPG / WebP）</span>
            </div>

            {images.length > 0 && (
              <div className="qm-hw-thumbs">
                {images.map((src, idx) => (
                  <div key={idx} className="qm-hw-thumb">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={`手写答卷第 ${idx + 1} 张`} />
                    <button
                      type="button"
                      aria-label={`移除第 ${idx + 1} 张照片`}
                      onClick={() => {
                        setUsingBuiltinSample(false);
                        setImages((prev) => prev.filter((_, i) => i !== idx));
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
                {images.length < 3 && !usingBuiltinSample && (
                  <button
                    type="button"
                    className="qm-hw-thumb-add"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus size={16} />
                    <span>补拍跨页</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="studio-field">
            <div className="studio-field-head">
              <span>本题满分</span>
              <small>按步给分总和将严格对齐满分</small>
            </div>
            <div className="studio-style-grid">
              {SCORE_PRESETS.map((sc) => (
                <button
                  key={sc}
                  type="button"
                  className={`studio-pill${maxScore === sc ? " active" : ""}`}
                  onClick={() => setMaxScore(sc)}
                >
                  {sc} 分
                </button>
              ))}
            </div>
          </div>

          <div className="studio-field">
            <div className="studio-field-head">
              <span>关联题库原题（可选）</span>
              <small>{selectedRef ? "已绑定标准答案" : "不选则从照片识题"}</small>
            </div>
            <div className="studio-search-box">
              <Search size={14} />
              <input
                value={refQuery}
                onChange={(e) => setRefQuery(e.target.value)}
                placeholder="搜题库解答题作为标准参照…"
              />
            </div>
            {selectedRef && (
              <div className="qm-hw-selected-ref">
                <div>
                  <strong>已选：{selectedRef.documentName} · 第 {selectedRef.number} 题</strong>
                  <p><MathText text={truncateLatexSafe(selectedRef.stem, 90)} /></p>
                </div>
                <button type="button" className="boost-pill" onClick={() => setSelectedRefId("")}>解除</button>
              </div>
            )}
            {!selectedRef && filteredRefs.length > 0 && (
              <div className="studio-ref-list" style={{ maxHeight: 150 }}>
                {filteredRefs.slice(0, 8).map((ref) => (
                  <button
                    key={ref.id}
                    type="button"
                    className="studio-ref-item"
                    onClick={() => setSelectedRefId(ref.id)}
                  >
                    <div className="studio-ref-body">
                      <div className="studio-ref-meta">
                        <span>{typeLabels[ref.type] ?? ref.type}</span>
                        {ref.tags[0] && <span>#{ref.tags[0]}</span>}
                        <span>{ref.documentName}</span>
                      </div>
                      <div className="studio-ref-stem"><MathText text={truncateLatexSafe(ref.stem, 80)} /></div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {hasModels && (
            <div className="studio-field">
              <label htmlFor="hw-model-select">多模态阅卷模型</label>
              <select
                id="hw-model-select"
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
              >
                {ctx?.profiles.map((p) => (
                  <option key={p.id} value={p.id}>{p.displayName}</option>
                ))}
              </select>
            </div>
          )}

          <div className="studio-field">
            <label htmlFor="hw-teacher-hint">阅卷尺度补充（可选）</label>
            <input
              id="hw-teacher-hint"
              value={teacherHint}
              onChange={(e) => setTeacherHint(e.target.value)}
              placeholder="如：第(1)问 4 分、第(2)问 8 分；未写定义域扣 1 分…"
            />
          </div>

          <button
            type="button"
            className="boost-btn primary studio-submit"
            disabled={grading || (!usingBuiltinSample && (!hasModels || images.length === 0))}
            onClick={() => void handleRunGrading()}
          >
            {grading ? <LoaderCircle size={16} className="spin" /> : <WandSparkles size={16} />}
            {grading ? "正在识别手写步骤并核算得分…" : "开始逐行批改与诊断"}
          </button>
        </aside>

        {/* Right: Step-by-step diagnosis + 2 remedial bank matches */}
        <section className="qm-hw-results">
          {error && (
            <div className="studio-alert error" role="alert">
              <AlertTriangle size={15} /> {error}
            </div>
          )}
          {notice && (
            <div className="studio-alert ok" role="status">
              <CheckCircle2 size={15} /> {notice}
            </div>
          )}

          {!gradeResult ? (
            <div className="studio-panel studio-empty-hero">
              <div className="studio-empty-icon"><Camera size={26} /></div>
              <h2>上传一张学生手写答卷，体验逐行步骤诊断</h2>
              <p>不仅判对错，更像一线阅卷老师一样按步给分、揪出变形断裂点，并当场配好 2 道同考点巩固题：</p>
              <div className="studio-empty-pillars">
                <div>
                  <CheckCircle2 size={16} />
                  <strong>逐行步骤给分</strong>
                  <span>严格对齐本题满分，区分独立得分点与前错后继</span>
                </div>
                <div>
                  <AlertTriangle size={16} />
                  <strong>揪出漏解与变形错因</strong>
                  <span>精准定位分类讨论漏解、定义域遗漏、移项符号失误</span>
                </div>
                <div>
                  <Sparkles size={16} />
                  <strong>题库秒配 2 道重练题</strong>
                  <span>自动匹配同考点好题，一键导出订正巩固 Word 或投屏</span>
                </div>
              </div>
              <div style={{ marginTop: 14 }}>
                <button type="button" className="boost-btn primary" onClick={() => void handleLoadBuiltinSample()}>
                  <Sparkles size={15} /> 立即预览高三导数手写批改样本
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* 1. Score & Key Breakpoint Summary Card */}
              <article className="studio-panel qm-hw-score-card">
                <div className="qm-hw-score-top">
                  <div className={`qm-hw-score-ring is-${gradeResult.overallVerdict}`}>
                    <strong>{gradeResult.totalEarnedScore}</strong>
                    <span>/ {gradeResult.totalMaxScore} 分</span>
                  </div>
                  <div className="qm-hw-score-copy">
                    <div className="qm-hw-score-badges">
                      <span className="boost-pill">得分率 {scorePercent}%</span>
                      {modelName && <span className="boost-pill">{modelName}</span>}
                    </div>
                    <h2><MathText text={gradeResult.summary} /></h2>
                    <p className="qm-hw-encouragement">💡 订正建议：<MathText text={gradeResult.encouragement} /></p>
                  </div>
                </div>

                {gradeResult.keyBreakPoint && (
                  <div className="qm-hw-breakpoint-callout">
                    <AlertTriangle size={17} />
                    <div>
                      <strong>
                        关键失分断点：第 {gradeResult.keyBreakPoint.stepNumber} 步 · 【{gradeResult.keyBreakPoint.errorType}】
                      </strong>
                      <p><MathText text={gradeResult.keyBreakPoint.detail} /></p>
                    </div>
                  </div>
                )}

                <div className="qm-hw-stem-compare">
                  <div className="qm-hw-box">
                    <span className="qm-hw-box-label">识别原题</span>
                    <div><MathText text={gradeResult.recognizedQuestionStem} /></div>
                  </div>
                  <div className="qm-hw-compare-grid">
                    <div className="qm-hw-box is-student">
                      <span className="qm-hw-box-label">学生最终结论</span>
                      <div><MathText text={gradeResult.studentFinalAnswer} /></div>
                    </div>
                    <div className="qm-hw-box is-standard">
                      <span className="qm-hw-box-label">标准结论</span>
                      <div><MathText text={gradeResult.standardAnswer} /></div>
                    </div>
                  </div>
                </div>
              </article>

              {/* 2. Line-by-line Step Scoring Timeline */}
              <section className="studio-panel qm-hw-steps-panel">
                <header className="qm-hw-section-head">
                  <div>
                    <h3>逐行步骤批改明细（共 {gradeResult.steps.length} 步）</h3>
                    <small>绿标为满分步骤，黄标为部分得分，红标为漏解或变形失误步骤</small>
                  </div>
                </header>

                <div className="qm-hw-step-list">
                  {gradeResult.steps.map((step) => (
                    <div key={step.stepNumber} className={`qm-hw-step-item is-${step.verdict}`}>
                      <div className="qm-hw-step-head">
                        <div className="qm-hw-step-title">
                          <span className="qm-hw-step-num">第 {step.stepNumber} 步</span>
                          {step.errorType && (
                            <span className="qm-hw-error-chip">{step.errorType}</span>
                          )}
                          {step.verdict === "correct" && (
                            <span className="qm-hw-ok-chip"><Check size={12} /> 推导正确</span>
                          )}
                        </div>
                        <span className={`qm-hw-step-score is-${step.verdict}`}>
                          +{step.earnedScore} / {step.maxScore} 分
                        </span>
                      </div>

                      <div className="qm-hw-step-work">
                        <small>手写过程：</small>
                        <div><MathText text={step.studentWork} /></div>
                      </div>

                      <p className="qm-hw-step-diag">
                        <strong>批改诊断：</strong>
                        <MathText text={step.diagnosis} />
                      </p>

                      {step.correction && (
                        <div className="qm-hw-step-fix">
                          <strong>✓ 规范订正写法：</strong>
                          <div><MathText text={step.correction} /></div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              {/* 3. Matched 2 Same-Topic Remedial Practice Questions from Bank */}
              <section className="studio-panel qm-hw-remedial-panel">
                <header className="qm-hw-section-head">
                  <div>
                    <h3>🎯 同考点错题重练（从本地题库自动优选 {remedialQuestions.length} 题）</h3>
                    <small>可微调下方诊断考点标签，实时从本地题库重配巩固好题</small>
                  </div>
                  <button
                    type="button"
                    className="boost-btn subtle sm"
                    disabled={matchingRemedial}
                    onClick={() => void fetchRemedialForTags(activeTags)}
                  >
                    {matchingRemedial ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />} 重新配题
                  </button>
                </header>

                <div className="qm-hw-tag-bar">
                  {activeTags.map((tag) => (
                    <span key={tag} className="studio-pill active">
                      #{tag}
                      <button
                        type="button"
                        aria-label={`移除考点 ${tag}`}
                        onClick={() => void handleRemoveTag(tag)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <div className="qm-hw-tag-add">
                    <input
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleAddTagAndRematch();
                        }
                      }}
                      placeholder="补充考点回车重配…"
                    />
                    <button type="button" onClick={() => void handleAddTagAndRematch()}>重配</button>
                  </div>
                </div>

                {remedialQuestions.length === 0 ? (
                  <div className="studio-empty-mini" style={{ padding: "18px 12px" }}>
                    当前「{stageLabel(stage)} · {subject}」本地题库中暂无同考点已入库题目。可前往{" "}
                    <Link href={`/question-studio?mode=weakness&tag=${encodeURIComponent(activeTags[0] ?? "")}`}>
                      AI 原创命题工坊
                    </Link>{" "}
                    针对该薄弱考点一键命制 2 道新题！
                  </div>
                ) : (
                  <>
                    <div className="qm-hw-remedial-actions">
                      <button type="button" className="boost-btn primary sm" onClick={() => setPresenterOpen(true)}>
                        <Presentation size={14} /> 投屏讲评（错题 + {remedialQuestions.length} 道重练）
                      </button>
                      <button
                        type="button"
                        className="boost-btn subtle sm"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleExportRemedialDocx()}
                      >
                        {busyAction === "handout" ? <LoaderCircle size={14} className="spin" /> : <FileText size={14} />}
                        导出 A4 错题重练单 (.docx)
                      </button>
                      <button type="button" className="boost-btn subtle sm" onClick={handleAddRemedialToBasket}>
                        <ShoppingBasket size={14} /> 加入选题篮
                      </button>
                      <div className="qm-hw-wrong-group-inline">
                        <input
                          value={studentGroupInput}
                          maxLength={30}
                          onChange={(e) => setStudentGroupInput(e.target.value)}
                          placeholder="学生/分层名"
                        />
                        <button
                          type="button"
                          className="boost-btn subtle sm"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleSaveToWrongBook()}
                        >
                          <BookMarked size={13} /> 记入错题本
                        </button>
                      </div>
                    </div>

                    <div className="qm-hw-remedial-grid">
                      {remedialQuestions.map((q, idx) => {
                        const open = expandedRemedialIds.has(q.id);
                        return (
                          <article key={q.id} className="qm-hw-remedial-card">
                            <div className="qm-hw-remedial-meta">
                              <span className="qm-hw-remedial-idx">巩固练 {idx + 1}</span>
                              <span className="boost-pill">{typeLabels[q.type] ?? q.type}</span>
                              {q.difficulty && <span className="boost-pill">{difficultyLabels[q.difficulty]}</span>}
                              {q.tags.slice(0, 3).map((t) => (
                                <span key={t} className="boost-pill">#{t}</span>
                              ))}
                              <small>{q.source.documentName}</small>
                            </div>
                            <div className="qm-hw-remedial-stem">
                              <MathText text={q.stem} />
                            </div>
                            {Boolean(q.options?.length) && (
                              <div className="qm-hw-remedial-opts">
                                {q.options!.map((opt) => (
                                  <div key={opt.key}>
                                    <strong>{opt.key}.</strong> <MathText text={opt.content} />
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="qm-hw-remedial-foot">
                              <button
                                type="button"
                                className="text-button"
                                onClick={() =>
                                  setExpandedRemedialIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(q.id)) next.delete(q.id);
                                    else next.add(q.id);
                                    return next;
                                  })
                                }
                              >
                                {open ? "收起答案解析" : "查看答案与解析"}
                              </button>
                            </div>
                            {open && (
                              <div className="qm-hw-remedial-ans">
                                <p><strong>【答案】</strong><MathText text={q.answer || "略"} /></p>
                                {q.analysis && <p><strong>【解析】</strong><MathText text={q.analysis} /></p>}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </section>
      </div>

      {presenterOpen && presenterQuestions.length > 0 && (
        <ClassroomPresenter
          title="手写答卷错因诊断 & 同考点重练讲评"
          questions={presenterQuestions}
          onClose={() => setPresenterOpen(false)}
        />
      )}
    </div>
  );
}
