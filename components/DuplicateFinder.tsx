"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Layers, LoaderCircle, RefreshCcw, Trash2 } from "lucide-react";
import { useEducationScope } from "./AppShell";
import { typeLabels } from "../lib/question-labels";
import styles from "./DuplicateFinder.module.css";
import { DuplicateReviewDialog, type ReviewQuestion } from "./DuplicateReviewDialog";

type DuplicateQuestion = {
  id: string;
  number: string;
  type: string;
  stem: string;
  optionsJson?: string | null;
  answer: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  status: string;
  createdAt: string;
};

type DuplicateGroup = {
  key: string;
  kind: "exact" | "near";
  fingerprint: string;
  count: number;
  questions: DuplicateQuestion[];
};

type DuplicateReport = {
  kind: "exact" | "near";
  groups: DuplicateGroup[];
  scanned: number;
  duplicateGroupCount: number;
  duplicateQuestionCount: number;
  removableCount: number;
  backfilled: number;
};

function plain(stem: string, max = 180) {
  const text = (stem || "")
    .replace(/\$\$?/g, "")
    .replace(/\\[a-zA-Z]+/g, " ")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 保留哪一条：优先有答案的，其次最新的。 */
function pickKeeper(questions: DuplicateQuestion[]) {
  return [...questions].sort((a, b) => {
    const answerScore = Number(Boolean(b.answer?.trim())) - Number(Boolean(a.answer?.trim()));
    if (answerScore !== 0) return answerScore;
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  })[0];
}

export function DuplicateFinder() {
  const { subject, stage } = useEducationScope();
  const [kind, setKind] = useState<"exact" | "near">("exact");
  const [report, setReport] = useState<DuplicateReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyGroup, setBusyGroup] = useState("");
  // 点开某组就弹窗逐题对比，而不是直接“保留1删其余”
  const [reviewGroup, setReviewGroup] = useState<DuplicateGroup | null>(null);

  const scan = useCallback(async (nextKind: "exact" | "near") => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ kind: nextKind, subject, stage });
      const response = await fetch(`/api/questions/duplicates?${params}`, { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || `请求失败（${response.status}）`);
      setReport(data as DuplicateReport);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "查重失败");
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [subject, stage]);

  useEffect(() => { void scan(kind); }, [scan, kind]);

  const totals = useMemo(() => {
    if (!report) return null;
    return [
      { value: report.scanned, label: "扫描题目" },
      { value: report.duplicateGroupCount, label: "重复组" },
      { value: report.duplicateQuestionCount, label: "重复题" },
      { value: report.removableCount, label: "可清理副本" },
    ];
  }, [report]);

  const removeExtra = async (group: DuplicateGroup) => {
    const keeper = pickKeeper(group.questions);
    const extras = group.questions.filter(question => question.id !== keeper.id);
    if (!extras.length) return;
    const confirmed = window.confirm(
      `将在该组保留 1 道题（第 ${keeper.number} 题 · ${keeper.documentName}），删除其余 ${extras.length} 道副本。\n\n删除后进入可撤销列表，可随时恢复。确认继续？`,
    );
    if (!confirmed) return;
    setBusyGroup(group.key);
    setError("");
    try {
      const response = await fetch("/api/questions", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: extras.map(question => question.id) }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || `删除失败（${response.status}）`);
      await scan(kind);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败");
    } finally {
      setBusyGroup("");
    }
  };

  return <section className={styles.wrap}>
    <header className={styles.head}>
      <div>
        <h1 className={styles.title}>题库查重</h1>
        <p className={styles.subtitle}>
          扫描已入库题目，找出重复录入的题。精确模式忽略空格、标点、全角半角与 LaTeX 包裹差异；
          近似模式进一步忽略数字，用于发现「同型不同数」的孪生题。
        </p>
      </div>
      <div className={styles.tabs} role="tablist" aria-label="查重模式">
        {([{ key: "exact", label: "精确重复" }, { key: "near", label: "近似重复" }] as const).map(item => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={kind === item.key}
            className={`${styles.tab} ${kind === item.key ? styles.tabActive : ""}`}
            onClick={() => setKind(item.key)}
          >{item.label}</button>
        ))}
      </div>
    </header>

    <div className={styles.toolbar}>
      <button type="button" className={styles.button} onClick={() => void scan(kind)} disabled={loading}>
        {loading ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />}
        {loading ? "扫描中…" : "重新扫描"}
      </button>
      <span className={styles.hint}>
        {kind === "exact" ? "同一道题的不同排版会被识别为重复" : "只改数字的孪生题会被识别为近似"}
        {report?.backfilled ? ` · 本次回填 ${report.backfilled} 条题干指纹` : ""}
      </span>
    </div>

    {error ? <div className={styles.error}>{error}</div> : null}

    {totals ? <div className={styles.stats}>
      {totals.map(item => <div key={item.label} className={styles.stat}>
        <div className={styles.statValue}>{item.value}</div>
        <div className={styles.statLabel}>{item.label}</div>
      </div>)}
    </div> : null}

    {loading && !report ? <div className={styles.skeleton}>正在扫描题库，请稍候…</div> : null}

    {report && !report.groups.length && !loading ? <div className={styles.empty}>
      <Layers size={22} style={{ marginBottom: 8, opacity: .5 }} />
      <div>{kind === "exact" ? "没有发现精确重复的题目" : "没有发现近似重复的题目"}</div>
      <div style={{ marginTop: 6, fontSize: 12 }}>说明题库很干净，或该学段学科下暂无已入库题目。</div>
    </div> : null}

    {reviewGroup ? <DuplicateReviewDialog
      questions={reviewGroup.questions as ReviewQuestion[]}
      kind={reviewGroup.kind}
      onClose={() => setReviewGroup(null)}
      onChanged={() => void scan(kind)}
    /> : null}

    {report && report.groups.length ? <div className={styles.groupList}>
      {report.groups.map(group => {
        const keeper = pickKeeper(group.questions);
        return <article key={group.key} className={styles.group}>
          <div className={styles.groupHead}>
            <span className={styles.badge}>{group.count} 道重复</span>
            <span className={styles.fingerprint}>{kind === "exact" ? `题干与选项一致` : `题干与选项形状一致`}</span>
            <span className={styles.spacer} />
            <button
              type="button"
              className={styles.button}
              onClick={() => setReviewGroup(group)}
            >
              <Layers size={14} /> 逐题审核
            </button>
            <button
              type="button"
              className={`${styles.button} ${styles.buttonDanger}`}
              onClick={() => void removeExtra(group)}
              disabled={busyGroup === group.key}
            >
              {busyGroup === group.key ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />}
              保留 1 道，删其余 {group.count - 1} 道
            </button>
          </div>
          {group.questions.map(question => {
            const isKeeper = question.id === keeper.id;
            return <div key={question.id} className={`${styles.item} ${isKeeper ? styles.keep : ""}`}>
              <span className={`${styles.itemTag} ${isKeeper ? styles.itemTagKeep : ""}`}>{isKeeper ? "保留" : "副本"}</span>
              <div className={styles.itemBody}>
                <div className={styles.itemStem}>{plain(question.stem)}</div>
                <div className={styles.itemMeta}>
                  <span>第 {question.number} 题</span>
                  <span>{typeLabels[question.type as keyof typeof typeLabels] ?? question.type}</span>
                  <a className={styles.itemLink} href={`/bank?documentId=${encodeURIComponent(question.documentId)}`}>{question.documentName}</a>
                  <span>第 {question.pageNumber} 页</span>
                  {question.answer?.trim() ? <span>含答案</span> : <span>无答案</span>}
                </div>
              </div>
            </div>;
          })}
        </article>;
      })}
    </div> : null}
  </section>;
}
