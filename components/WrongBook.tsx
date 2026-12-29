"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookMarked, Camera, Download, FileText, LoaderCircle, Plus, Presentation, RefreshCcw, Sparkles, Tag, Users } from "lucide-react";
import { useEducationScope } from "./AppShell";
import { typeLabels } from "../lib/question-labels";
import type { QuestionDifficulty } from "../lib/types";
import { MathText } from "./MathText";
import type { PresenterQuestion } from "./ClassroomPresenter";
import styles from "./DuplicateFinder.module.css";

const ClassroomPresenter = dynamic(
  () => import("./ClassroomPresenter").then((m) => m.ClassroomPresenter),
  { ssr: false },
);

type WrongQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  options?: Array<{ key: string; content: string }>;
  answer: string;
  analysis: string;
  teacherNote?: string;
  difficulty?: QuestionDifficulty | null;
  tags?: string[];
  wrongGroup: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  markedWrong: number;
  wrongCount?: number;
  attemptCount?: number;
};

type WrongBookStats = {
  selfMarked: number;
  studentWrong: number;
  affectedStudents: number;
  gradedSubmissions: number;
};

type GroupStat = { name: string; count: number };

type Payload = {
  mode: "self" | "student";
  questions: WrongQuestion[];
  stats: WrongBookStats;
  groups?: GroupStat[];
  presetGroups?: string[];
};

const DEFAULT_PRESETS = ["培优拔高", "临界生提分", "基础过关"];

export function WrongBook({ initialTag }: { initialTag?: string } = {}) {
  const router = useRouter();
  const { subject, stage } = useEducationScope();
  const [mode, setMode] = useState<"self" | "student">("self");
  const [activeGroup, setActiveGroup] = useState("");
  const [activeTag, setActiveTag] = useState(initialTag?.trim() ?? "");
  const [customGroupInput, setCustomGroupInput] = useState("");
  const [customGroups, setCustomGroups] = useState<string[]>([]);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [busyExport, setBusyExport] = useState<"" | "handout-student" | "handout-teacher" | "pptx" | "remedial">("");
  const [presenterOpen, setPresenterOpen] = useState<number | null>(null);

  const load = useCallback(async (nextMode: "self" | "student", group = activeGroup, tag = activeTag) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ mode: nextMode, subject, stage });
      if (nextMode === "self" && group) params.set("group", group);
      if (tag) params.set("tag", tag);
      const response = await fetch(`/api/wrong-book?${params}`, { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || `请求失败（${response.status}）`);
      setData(payload as Payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "错题本读取失败");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [activeGroup, activeTag, subject, stage]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(mode, activeGroup, activeTag); }, 0);
    return () => window.clearTimeout(timer);
  }, [load, mode, activeGroup, activeTag]);

  const allGroupNames = useMemo(() => {
    const serverNames = (data?.groups ?? []).map((g) => g.name);
    return Array.from(new Set([...DEFAULT_PRESETS, ...serverNames, ...customGroups]));
  }, [customGroups, data?.groups]);

  const groupCountMap = useMemo(() => new Map((data?.groups ?? []).map((g) => [g.name, g.count])), [data?.groups]);

  const stats = useMemo(() => {
    if (!data) return [];
    return [
      { value: data.stats.selfMarked, label: "我的标记" },
      { value: data.stats.studentWrong, label: "学生错题" },
      { value: data.stats.affectedStudents, label: "涉及学生" },
      { value: data.stats.gradedSubmissions, label: "已批改答卷" },
    ];
  }, [data]);

  const unmark = async (question: WrongQuestion) => {
    setBusyId(question.id);
    setError("");
    try {
      const response = await fetch("/api/questions/wrong-mark", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: [question.id], marked: false }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || `取消失败（${response.status}）`);
      await load(mode, activeGroup);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "取消失败");
    } finally {
      setBusyId("");
    }
  };

  const assignGroup = async (question: WrongQuestion, nextGroup: string) => {
    setBusyId(question.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/questions/wrong-mark", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: [question.id], marked: true, group: nextGroup }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "分组设置失败");
      setNotice(nextGroup ? `已归入「${nextGroup}」错题档案` : "已设为未分组");
      await load(mode, activeGroup);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "分组设置失败");
    } finally {
      setBusyId("");
    }
  };

  const addCustomGroup = () => {
    const clean = customGroupInput.trim().slice(0, 30);
    if (!clean) return;
    if (!customGroups.includes(clean)) setCustomGroups((prev) => [...prev, clean]);
    setCustomGroupInput("");
    setNotice(`已添加分组「${clean}」，可在下方错题右侧下拉直接归入`);
  };

  const exportHandout = async (includeAnswers: boolean) => {
    if (!data?.questions.length || busyExport) return;
    setBusyExport(includeAnswers ? "handout-teacher" : "handout-student");
    setError("");
    setNotice("");
    try {
      const groupTitle = activeGroup && activeGroup !== "__ungrouped__" ? activeGroup : mode === "student" ? "班级高频错题" : "精选错题";
      const title = `${groupTitle} · A4 专属巩固单`;
      const response = await fetch("/api/exports/handout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids: data.questions.map((q) => q.id),
          title,
          subtitle: `共 ${data.questions.length} 题 · 先独立重做，再用红笔批注易错点`,
          includeAnswers,
          knowledgeSummary: activeGroup && activeGroup !== "__ungrouped__" ? `本巩固单面向「${activeGroup}」定制，请逐题落实关键步骤与同类题通法。` : "",
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || "导出巩固单失败");
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, "_")}${includeAnswers ? "-教师解析版" : ""}.docx`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`已导出 ${data.questions.length} 题的 A4 专属巩固单 Word`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "导出巩固单失败");
    } finally {
      setBusyExport("");
    }
  };

  const exportWrongPptx = async () => {
    if (!data?.questions.length || busyExport) return;
    setBusyExport("pptx");
    setError("");
    setNotice("");
    try {
      const groupTitle = activeGroup && activeGroup !== "__ungrouped__" ? activeGroup : mode === "student" ? "班级高频错题" : "精选错题";
      const title = `${groupTitle} · 讲评课件`;
      const response = await fetch("/api/exports/pptx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids: data.questions.map((q) => q.id),
          title,
          subtitle: `共 ${data.questions.length} 道错题 · 附独立解析页与演讲者备注`,
          theme: "sky",
          includeAnalysisSlides: true,
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || "导出 PPT 失败");
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, "_")}.pptx`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`已导出 ${data.questions.length} 道错题的 PPT 讲评课件`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "导出 PPT 失败");
    } finally {
      setBusyExport("");
    }
  };

  const buildRemedial = async () => {
    if (!data?.questions.length || busyExport) return;
    setBusyExport("remedial");
    setError("");
    try {
      const groupTitle = activeGroup && activeGroup !== "__ungrouped__" ? activeGroup : mode === "student" ? "班级高频错题" : "错题";
      const response = await fetch("/api/wrong-book/remedial", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids: data.questions.slice(0, 20).map((q) => q.id),
          title: `${groupTitle} · 二次过关巩固卷`,
          perQuestion: 1,
          includeOriginals: true,
          createPaper: true,
        }),
      });
      const payload = await response.json().catch(() => null) as { paperId?: string; error?: string } | null;
      if (!response.ok || !payload?.paperId) throw new Error(payload?.error || "生成过关卷失败");
      router.push(`/papers/${encodeURIComponent(payload.paperId)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "生成过关卷失败");
    } finally {
      setBusyExport("");
    }
  };

  return <section className={styles.wrap}>
    <header className={styles.head}>
      <div>
        <h1 className={styles.title}>错题本 · 分层与专属过关单</h1>
        <p className={styles.subtitle}>
          支持按「培优拔高 / 临界生提分 / 基础过关」或学生个人姓名建档，一键导出 A4 专属巩固单、PPT 讲评课件或自动配齐同型过关卷。
        </p>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Link href="/handwriting-grade" className="boost-btn subtle sm">
          <Camera size={13} /> 手写步骤批改
        </Link>
        <Link href="/question-studio?mode=weakness" className="boost-btn primary sm">
          <Sparkles size={13} /> AI 原创巩固题
        </Link>
        <div className={styles.tabs} role="tablist" aria-label="错题来源">
        {([{ key: "self", label: "分层 / 个人错题" }, { key: "student", label: "批改自动汇总" }] as const).map(item => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={mode === item.key}
            className={`${styles.tab} ${mode === item.key ? styles.tabActive : ""}`}
            onClick={() => setMode(item.key)}
          >{item.label}</button>
        ))}
        </div>
      </div>
    </header>

    {mode === "self" && (
      <div className="wrong-group-bar" aria-label="错题分层与学生分组">
        <div className="wrong-group-pills">
          <button type="button" className={`wrong-group-pill${activeGroup === "" ? " active" : ""}`} onClick={() => setActiveGroup("")}>
            全部 ({data?.stats.selfMarked ?? 0})
          </button>
          {allGroupNames.map((name) => (
            <button
              key={name}
              type="button"
              className={`wrong-group-pill${activeGroup === name ? " active" : ""}`}
              onClick={() => setActiveGroup(activeGroup === name ? "" : name)}
            >
              <Tag size={12} /> {name}{groupCountMap.get(name) ? ` (${groupCountMap.get(name)})` : ""}
            </button>
          ))}
          <button
            type="button"
            className={`wrong-group-pill${activeGroup === "__ungrouped__" ? " active" : ""}`}
            onClick={() => setActiveGroup(activeGroup === "__ungrouped__" ? "" : "__ungrouped__")}
          >未分组</button>
        </div>
        <div className="wrong-group-add">
          <input
            value={customGroupInput}
            maxLength={30}
            onChange={(event) => setCustomGroupInput(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomGroup(); } }}
            placeholder="新建学生 / 分层名（如：高三2班-张三）"
          />
          <button type="button" className="btn btn-small" disabled={!customGroupInput.trim()} onClick={addCustomGroup}>
            <Plus size={13} /> 添加分组
          </button>
        </div>
      </div>
    )}

    {activeTag && (
      <div className="wrong-tag-filter-banner" role="status">
        <span><Sparkles size={14} /> 已按知识星图考点筛选：<strong>#{activeTag}</strong></span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Link href="/knowledge-map" className="boost-pill">返回知识星图</Link>
          <button type="button" className="boost-pill" onClick={() => setActiveTag("")}>清除考点筛选</button>
        </div>
      </div>
    )}

    <div className={styles.toolbar}>
      <button type="button" className={`${styles.button} ${styles.buttonGhost}`} onClick={() => void load(mode, activeGroup)} disabled={loading}>
        {loading ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />}
        {loading ? "读取中…" : "刷新"}
      </button>
      {data && data.questions.length > 0 && (
        <>
          <button type="button" className={`${styles.button} btn-primary`} onClick={() => setPresenterOpen(0)}>
            <Presentation size={15} /> 投屏讲错题 ({data.questions.length})
          </button>
          <button type="button" className={`${styles.button} ${styles.buttonGhost}`} disabled={Boolean(busyExport)} onClick={() => void exportHandout(false)}>
            {busyExport === "handout-student" ? <LoaderCircle size={15} className="spin" /> : <FileText size={15} />} A4 专属巩固单
          </button>
          <button type="button" className={`${styles.button} ${styles.buttonGhost}`} disabled={Boolean(busyExport)} onClick={() => void exportHandout(true)}>
            {busyExport === "handout-teacher" ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />} 巩固单(解析版)
          </button>
          <button type="button" className={`${styles.button} ${styles.buttonGhost}`} disabled={Boolean(busyExport)} onClick={() => void exportWrongPptx()}>
            {busyExport === "pptx" ? <LoaderCircle size={15} className="spin" /> : <Presentation size={15} />} 导出 PPT
          </button>
          <button type="button" className={`${styles.button} ${styles.buttonGhost}`} disabled={Boolean(busyExport)} onClick={() => void buildRemedial()}>
            {busyExport === "remedial" ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />} 生成同型过关卷
          </button>
        </>
      )}
    </div>

    {notice ? <div className="wrong-book-notice" role="status">{notice}</div> : null}
    {error ? <div className={styles.error}>{error}</div> : null}

    {stats.length ? <div className={styles.stats}>
      {stats.map(item => <div key={item.label} className={styles.stat}>
        <div className={styles.statValue}>{item.value}</div>
        <div className={styles.statLabel}>{item.label}</div>
      </div>)}
    </div> : null}

    {loading && !data ? <div className={styles.skeleton}>正在读取错题…</div> : null}

    {data && !data.questions.length && !loading ? <div className={styles.empty}>
      <span className={styles.emptyIcon}>{mode === "self" ? <BookMarked size={26} /> : <Users size={26} />}</span>
      <div className={styles.emptyTitle}>
        {activeGroup && mode === "self" ? `「${activeGroup === "__ungrouped__" ? "未分组" : activeGroup}」下还没有错题` : mode === "self" ? "还没有标记任何错题" : "还没有学生错题数据"}
      </div>
      <div style={{ marginTop: 6, fontSize: 12 }}>
        {mode === "self"
          ? "去「题库」点书签图标，或在「试卷库 → 考后讲评」一键同步高频错题进来。"
          : "先到「作业批改」给某份作业逐题打分，得分低于满分的题会自动出现在这里。"}
      </div>
      {mode === "self" ? <Link href="/bank" className={`${styles.button} ${styles.emptyCta}`}>前往题库选题</Link> : null}
    </div> : null}

    {data && data.questions.length ? <div className={styles.groupList}>
      {data.questions.map((question, idx) => <article key={question.id} className={styles.group}>
        <div className={styles.item}>
          <span className={`${styles.itemTag} ${styles.itemTagKeep}`}>第 {question.number} 题</span>
          <div className={styles.itemBody}>
            <div className={styles.itemStem}><MathText text={question.stem} /></div>
            <div className={styles.itemMeta}>
              <span>{typeLabels[question.type as keyof typeof typeLabels] ?? question.type}</span>
              <a className={styles.itemLink} href={`/bank?documentId=${encodeURIComponent(question.documentId)}`}>{question.documentName}</a>
              <span>第 {question.pageNumber} 页</span>
              {question.wrongGroup ? <span className="wrong-item-group-badge">{question.wrongGroup}</span> : null}
              {typeof question.wrongCount === "number" ? <span>错 {question.wrongCount} 次 / 交 {question.attemptCount} 份</span> : null}
              {question.answer?.trim() ? <span>含答案</span> : <span>无答案</span>}
            </div>
          </div>
          {mode === "self" && (
            <select
              className="wrong-item-group-select"
              aria-label={`第 ${question.number} 题所属分层或学生`}
              value={question.wrongGroup}
              disabled={busyId === question.id}
              onChange={(event) => void assignGroup(question, event.target.value)}
            >
              <option value="">未分组</option>
              {allGroupNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
          <button
            type="button"
            className={`${styles.button} ${styles.buttonGhost}`}
            onClick={() => setPresenterOpen(idx)}
          ><Presentation size={14} /> 讲评</button>
          {mode === "self" ? <button
            type="button"
            className={`${styles.button} ${styles.buttonGhost}`}
            onClick={() => void unmark(question)}
            disabled={busyId === question.id}
          >{busyId === question.id ? "处理中…" : "移出"}</button> : null}
        </div>
      </article>)}
    </div> : null}
    {presenterOpen !== null && data && data.questions.length > 0 && (
      <ClassroomPresenter
        title={activeGroup && activeGroup !== "__ungrouped__" ? `${activeGroup} · 错题讲评` : mode === "self" ? "错题本 · 课堂讲评" : "学生错题 · 课堂讲评"}
        initialIndex={presenterOpen}
        questions={data.questions.map<PresenterQuestion>((q) => ({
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
          sourceLabel: q.documentName,
        }))}
        onClose={() => setPresenterOpen(null)}
      />
    )}
  </section>;
}
