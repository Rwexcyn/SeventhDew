"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookMarked, LoaderCircle, Presentation, RefreshCcw, Users } from "lucide-react";
import { useEducationScope } from "./AppShell";
import { typeLabels } from "../lib/question-labels";
import { MathText } from "./MathText";
import { ClassroomPresenter, type PresenterQuestion } from "./ClassroomPresenter";
import styles from "./DuplicateFinder.module.css";

type WrongQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  answer: string;
  analysis: string;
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

type Payload = { mode: "self" | "student"; questions: WrongQuestion[]; stats: WrongBookStats };

export function WrongBook() {
  const { subject, stage } = useEducationScope();
  const [mode, setMode] = useState<"self" | "student">("self");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [presenterOpen, setPresenterOpen] = useState<number | null>(null);

  const load = useCallback(async (nextMode: "self" | "student") => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ mode: nextMode, subject, stage });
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
  }, [subject, stage]);

  useEffect(() => { void load(mode); }, [load, mode]);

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
      await load(mode);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "取消失败");
    } finally {
      setBusyId("");
    }
  };

  return <section className={styles.wrap}>
    <header className={styles.head}>
      <div>
        <h1 className={styles.title}>错题本</h1>
        <p className={styles.subtitle}>
          「我的错题」是在题库里手动标记的题，适合个人刷题；
          「学生错题」由作业批改的逐题得分自动汇总，得分低于满分的题按出错次数排序。
        </p>
      </div>
      <div className={styles.tabs} role="tablist" aria-label="错题来源">
        {([{ key: "self", label: "我的错题" }, { key: "student", label: "学生错题" }] as const).map(item => (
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
    </header>

    <div className={styles.toolbar}>
      <button type="button" className={`${styles.button} ${styles.buttonGhost}`} onClick={() => void load(mode)} disabled={loading}>
        {loading ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />}
        {loading ? "读取中…" : "刷新"}
      </button>
      {data && data.questions.length > 0 && (
        <button type="button" className={`${styles.button} btn-primary`} onClick={() => setPresenterOpen(0)}>
          <Presentation size={15} /> 投屏讲错题 ({data.questions.length})
        </button>
      )}
      <span className={styles.hint}>
        {mode === "self" ? "在题库点书签图标或勾选后「标记为错题」即可收录" : "数据来自「作业批改」里保存的逐题得分"}
      </span>
    </div>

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
      <div className={styles.emptyTitle}>{mode === "self" ? "还没有标记任何错题" : "还没有学生错题数据"}</div>
      <div style={{ marginTop: 6, fontSize: 12 }}>
        {mode === "self"
          ? "去「题库」勾选题目，点批量操作里的「标记为错题」。"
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
              {typeof question.wrongCount === "number" ? <span>错 {question.wrongCount} 次 / 交 {question.attemptCount} 份</span> : null}
              {question.answer?.trim() ? <span>含答案</span> : <span>无答案</span>}
            </div>
          </div>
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
          >{busyId === question.id ? "处理中…" : "取消标记"}</button> : null}
        </div>
      </article>)}
    </div> : null}
    {presenterOpen !== null && data && data.questions.length > 0 && (
      <ClassroomPresenter
        title={mode === "self" ? "我的错题 · 课堂讲评" : "学生错题 · 课堂讲评"}
        initialIndex={presenterOpen}
        questions={data.questions.map<PresenterQuestion>((q) => ({
          id: q.id,
          number: q.number,
          type: q.type,
          stem: q.stem,
          answer: q.answer,
          analysis: q.analysis,
          sourceLabel: q.documentName,
        }))}
        onClose={() => setPresenterOpen(null)}
      />
    )}
  </section>;
}
