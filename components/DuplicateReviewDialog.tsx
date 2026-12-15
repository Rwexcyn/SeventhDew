"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, LoaderCircle, Trash2, X } from "lucide-react";
import { MathText } from "./MathText";
import { typeLabels } from "../lib/question-labels";
import styles from "./DuplicateReviewDialog.module.css";

export type ReviewQuestion = {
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

type Option = { key: string; content: string };

function parseOptions(optionsJson?: string | null): Option[] {
  if (!optionsJson) return [];
  try {
    const parsed = JSON.parse(optionsJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        const value = item as { key?: unknown; content?: unknown };
        return { key: String(value.key ?? "").trim(), content: String(value.content ?? "").trim() };
      })
      .filter((option) => option.key || option.content);
  } catch {
    return [];
  }
}

const TYPE_LABEL: Record<string, string> = {
  single: "单选题",
  multiple: "多选题",
  fill: "填空题",
  answer: "解答题",
};

export function DuplicateReviewDialog({
  questions,
  kind,
  onClose,
  onChanged,
}: {
  questions: ReviewQuestion[];
  kind: "exact" | "near";
  onClose: () => void;
  /** 数据变动后让外层重新扫描 */
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const visible = questions.filter((question) => !removed.includes(question.id));

  async function ignoreGroup() {
    if (busy) return;
    setBusy("ignore");
    setError("");
    try {
      const response = await fetch("/api/questions/duplicates/ignore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: questions.map((question) => question.id), action: "ignore" }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "标记失败");
      onChanged();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "标记失败");
    } finally {
      setBusy("");
    }
  }

  async function removeQuestion(question: ReviewQuestion) {
    if (busy) return;
    const label = `第 ${question.number} 题（${question.documentName} 第 ${question.pageNumber} 页）`;
    if (!window.confirm(`确定删除 ${label}？\n\n删除后这道题会从题库、组卷、错题本等所有位置移除，可在撤销列表恢复。`)) return;
    setBusy(question.id);
    setError("");
    try {
      const response = await fetch("/api/questions", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: [question.id] }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "删除失败");
      setRemoved((prev) => [...prev, question.id]);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label="重复题审核" onClick={(event) => event.stopPropagation()}>
        <header className={styles.head}>
          <div>
            <strong>重复题审核</strong>
            <small>{kind === "exact" ? "精确重复：题干与选项都一致" : "近似重复：题干与选项形状一致（数字可能不同）"} · 共 {visible.length} 道</small>
          </div>
          <button type="button" className={styles.close} aria-label="关闭" onClick={onClose}><X size={16} /></button>
        </header>

        <div className={styles.body}>
          {error && <div className={styles.error} role="alert">{error}</div>}
          {visible.length === 0 && <div className={styles.empty}>这一组已经处理完了。</div>}
          {visible.map((question, index) => {
            const options = parseOptions(question.optionsJson);
            return (
              <article key={question.id} className={styles.card}>
                <div className={styles.cardHead}>
                  <span className={styles.index}>#{index + 1}</span>
                  <span className={styles.type}>{TYPE_LABEL[question.type] ?? typeLabels[question.type as keyof typeof typeLabels] ?? question.type}</span>
                  <span className={styles.source} title={question.documentName}>{question.documentName}</span>
                  <span className={styles.page}>第 {question.pageNumber} 页 · 第 {question.number} 题</span>
                  <button
                    type="button"
                    className={styles.removeBtn}
                    disabled={Boolean(busy) || visible.length <= 1}
                    title={visible.length <= 1 ? "至少要保留一道题" : "从题库删除这道题"}
                    onClick={() => void removeQuestion(question)}
                  >
                    {busy === question.id ? <LoaderCircle size={13} className="spin" /> : <Trash2 size={13} />} 删除
                  </button>
                </div>

                <div className={styles.stem}><MathText text={question.stem} /></div>

                {options.length > 0 && (
                  <div className={styles.options}>
                    {options.map((option) => (
                      <div key={option.key} className={styles.option}>
                        <span className={styles.optionKey}>{option.key}</span>
                        <span className={styles.optionText}><MathText text={option.content} /></span>
                      </div>
                    ))}
                  </div>
                )}

                {question.answer?.trim() && (
                  <div className={styles.answer}>
                    <span className={styles.answerLabel}>答案</span>
                    <span><MathText text={question.answer} /></span>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        <footer className={styles.foot}>
          <button type="button" className={styles.ghost} onClick={onClose}>关闭</button>
          <button type="button" className={styles.ignoreBtn} disabled={Boolean(busy)} onClick={() => void ignoreGroup()}>
            {busy === "ignore" ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}
            这些不是重复题
          </button>
        </footer>
      </div>
    </div>
  );
}
