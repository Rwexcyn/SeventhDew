"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  BookMarked,
  Check,
  ClipboardList,
  Download,
  LoaderCircle,
  Presentation,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import type { QuestionWithSource } from "../lib/types";
import { typeLabels } from "../lib/question-labels";
import { stripLeadingQuestionNumber } from "../lib/question-text.js";
import type { PresenterQuestion } from "./ClassroomPresenter";
import { MathText } from "./MathText";

const ClassroomPresenter = dynamic(
  () => import("./ClassroomPresenter").then((m) => m.ClassroomPresenter),
  { ssr: false },
);

type ReviewQuestion = QuestionWithSource & {
  wrongCount: number;
  totalCount: number;
  wrongNote: string;
};

const PRESET_GROUPS = ["培优拔高", "临界生提分", "基础过关"];

export function PostExamReviewDialog({
  sourceId,
  sourceKind,
  paperTitle,
  onClose,
}: {
  sourceId: string;
  sourceKind: "assembled" | "uploaded";
  paperTitle: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<ReviewQuestion[]>([]);
  const [classSize, setClassSize] = useState(45);
  const [wrongMap, setWrongMap] = useState<Record<string, number>>({});
  const [quickPaste, setQuickPaste] = useState("");
  const [syncGroup, setSyncGroup] = useState("临界生提分");
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<"" | "remedial" | "pptx" | "sync">("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [presenterOpen, setPresenterOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ sourceId, sourceKind });
        const response = await fetch(`/api/paper-wrong-marks?${params}`, { signal: controller.signal, cache: "no-store" });
        const payload = await response.json().catch(() => null) as { questions?: ReviewQuestion[]; error?: string } | null;
        if (!response.ok || !payload?.questions) throw new Error(payload?.error || "试卷题目读取失败");
        setQuestions(payload.questions);
        const initial: Record<string, number> = {};
        let detectedTotal = 0;
        for (const q of payload.questions) {
          if (q.wrongCount > 0) initial[q.id] = q.wrongCount;
          if (q.totalCount > detectedTotal) detectedTotal = q.totalCount;
        }
        setWrongMap(initial);
        if (detectedTotal > 0) setClassSize(detectedTotal);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "试卷题目读取失败");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [sourceId, sourceKind]);

  const markedQuestions = useMemo(
    () => questions
      .filter((q) => (wrongMap[q.id] ?? 0) > 0)
      .sort((a, b) => (wrongMap[b.id] ?? 0) - (wrongMap[a.id] ?? 0)),
    [questions, wrongMap],
  );

  function toggleQuestion(questionId: string) {
    setWrongMap((prev) => {
      const next = { ...prev };
      if ((next[questionId] ?? 0) > 0) delete next[questionId];
      else next[questionId] = Math.max(1, Math.round(classSize * 0.35));
      return next;
    });
  }

  function applyQuickPaste() {
    const nums = quickPaste.match(/\d+/g);
    if (!nums?.length) return;
    const targets = new Set(nums.map((n) => String(Number(n))));
    let hit = 0;
    setWrongMap((prev) => {
      const next = { ...prev };
      questions.forEach((q, idx) => {
        const ord = String(idx + 1);
        const rawNum = String(Number(q.number) || q.number);
        if (targets.has(ord) || targets.has(rawNum)) {
          if (!(next[q.id] > 0)) next[q.id] = Math.max(1, Math.round(classSize * 0.4));
          hit += 1;
        }
      });
      return next;
    });
    setNotice(hit ? `已快速勾选 ${hit} 道高频错题` : "没有匹配到对应题号，请检查输入的数字");
    setQuickPaste("");
  }

  async function saveMarks() {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const items = Object.entries(wrongMap)
        .filter(([, count]) => count > 0)
        .map(([questionId, wrongCount]) => ({ questionId, wrongCount, totalCount: classSize }));
      const response = await fetch("/api/paper-wrong-marks", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceId, sourceKind, items }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error || "保存失败");
      setNotice(`已保存 ${items.length} 道高频错题登记`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function syncToWrongBook() {
    if (!markedQuestions.length || busyAction) return;
    setBusyAction("sync");
    setError("");
    try {
      await saveMarks();
      const response = await fetch("/api/questions/wrong-mark", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: markedQuestions.map((q) => q.id), marked: true, group: syncGroup }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error || "同步错题本失败");
      setNotice(`已将 ${markedQuestions.length} 道高频错题同步到错题本「${syncGroup}」分组`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "同步错题本失败");
    } finally {
      setBusyAction("");
    }
  }

  async function generateRemedialPaper() {
    if (!markedQuestions.length || busyAction) return;
    setBusyAction("remedial");
    setError("");
    try {
      await saveMarks();
      const response = await fetch("/api/wrong-book/remedial", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids: markedQuestions.map((q) => q.id),
          title: `${paperTitle} · 错题二次过关卷`,
          perQuestion: 1,
          includeOriginals: true,
          createPaper: true,
        }),
      });
      const payload = await response.json().catch(() => null) as { paperId?: string; count?: number; matchedCount?: number; error?: string } | null;
      if (!response.ok || !payload?.paperId) throw new Error(payload?.error || "生成二次过关卷失败");
      onClose();
      router.push(`/papers/${encodeURIComponent(payload.paperId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成二次过关卷失败");
    } finally {
      setBusyAction("");
    }
  }

  async function exportWrongPptx() {
    if (!markedQuestions.length || busyAction) return;
    setBusyAction("pptx");
    setError("");
    try {
      const response = await fetch("/api/exports/pptx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids: markedQuestions.map((q) => q.id),
          title: `${paperTitle} · 考后高频错题讲评`,
          subtitle: `按错题人数从高到低排序 · 共 ${markedQuestions.length} 题`,
          theme: "sky",
          includeAnalysisSlides: true,
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "导出讲评 PPT 失败");
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${paperTitle.replace(/[\\/:*?"<>|]/g, "_")}-高频错题讲评.pptx`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`已导出 ${markedQuestions.length} 道高频错题讲评 PPT 课件`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出讲评 PPT 失败");
    } finally {
      setBusyAction("");
    }
  }

  return (
    <div
      className="variation-dialog-backdrop post-exam-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busyAction) onClose();
      }}
    >
      <section className="variation-dialog post-exam-dialog" role="dialog" aria-modal="true" aria-labelledby="post-exam-title">
        <header>
          <span className="bank-edit-icon"><ClipboardList size={18} /></span>
          <div>
            <h2 id="post-exam-title">考后高频错题讲评 · {paperTitle}</h2>
            <p>勾选全班错得多的题目，一键投屏讲评、导 PPT 课件，或 3 分钟智能配齐同型「二次过关卷」</p>
          </div>
          <button type="button" className="bank-edit-close" onClick={onClose} aria-label="关闭"><X size={16} /></button>
        </header>

        <div className="post-exam-toolbar">
          <div className="post-exam-quick-paste">
            <input
              value={quickPaste}
              onChange={(event) => setQuickPaste(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyQuickPaste(); } }}
              placeholder="快速输入高频错题号，如：3, 8, 11, 14, 18"
            />
            <button type="button" className="btn btn-small" onClick={applyQuickPaste} disabled={!quickPaste.trim()}>批量勾选</button>
          </div>
          <label className="post-exam-class-size">
            <span>全班人数</span>
            <input type="number" min={1} max={500} value={classSize} onChange={(event) => setClassSize(Math.max(1, Number(event.target.value) || 45))} />
          </label>
          <button type="button" className="btn btn-small" disabled={saving} onClick={() => void saveMarks()}>
            {saving ? <LoaderCircle size={13} className="spin" /> : <Save size={13} />} 保存登记
          </button>
        </div>

        <div className="post-exam-actions-strip">
          <button type="button" className="btn btn-primary btn-small" disabled={!markedQuestions.length || Boolean(busyAction)} onClick={() => void generateRemedialPaper()}>
            {busyAction === "remedial" ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
            生成二次过关卷 ({markedQuestions.length})
          </button>
          <button type="button" className="btn btn-small" disabled={!markedQuestions.length} onClick={() => setPresenterOpen(true)}>
            <Presentation size={14} /> 投屏讲高频错题
          </button>
          <button type="button" className="btn btn-small" disabled={!markedQuestions.length || Boolean(busyAction)} onClick={() => void exportWrongPptx()}>
            {busyAction === "pptx" ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />} 导出错题 PPT
          </button>
          <div className="post-exam-sync-group">
            <select value={syncGroup} onChange={(event) => setSyncGroup(event.target.value)} aria-label="错题本分组">
              {PRESET_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <button type="button" className="btn btn-small" disabled={!markedQuestions.length || Boolean(busyAction)} onClick={() => void syncToWrongBook()}>
              <BookMarked size={14} /> 同步错题本
            </button>
          </div>
        </div>

        {notice && <p className="post-exam-notice" role="status"><Check size={13} /> {notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="post-exam-list">
          {loading ? (
            <div className="post-exam-loading"><LoaderCircle size={16} className="spin" /> 正在加载试卷题目…</div>
          ) : !questions.length ? (
            <div className="post-exam-empty">这份试卷暂时还没有已识别的题目。</div>
          ) : (
            questions.map((question, idx) => {
              const wrongCount = wrongMap[question.id] ?? 0;
              const checked = wrongCount > 0;
              const rate = classSize > 0 ? Math.min(100, Math.round((wrongCount / classSize) * 100)) : 0;
              return (
                <div key={question.id} className={`post-exam-row${checked ? " is-marked" : ""}`}>
                  <label className="post-exam-check">
                    <input type="checkbox" checked={checked} onChange={() => toggleQuestion(question.id)} />
                    <span className="post-exam-num">第 {idx + 1} 题</span>
                  </label>
                  <div className="post-exam-stem">
                    <div className="post-exam-meta">
                      <span className="pill gray">{typeLabels[question.type]}</span>
                      {question.tags.slice(0, 3).map((tag) => <span key={tag} className="post-exam-tag">#{tag}</span>)}
                    </div>
                    <div className="post-exam-text"><MathText text={stripLeadingQuestionNumber(question.stem, question.number).slice(0, 140)} /></div>
                  </div>
                  <div className="post-exam-counter">
                    <label>
                      <span>错</span>
                      <input
                        type="number"
                        min={0}
                        max={classSize}
                        value={wrongCount}
                        onChange={(event) => {
                          const val = Math.max(0, Number(event.target.value) || 0);
                          setWrongMap((prev) => {
                            const next = { ...prev };
                            if (val > 0) next[question.id] = val;
                            else delete next[question.id];
                            return next;
                          });
                        }}
                      />
                      <span>人</span>
                    </label>
                    {checked && <small className={`post-exam-rate${rate >= 50 ? " high" : ""}`}>错误率 {rate}%</small>}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {presenterOpen && markedQuestions.length > 0 && (
        <ClassroomPresenter
          title={`${paperTitle} · 高频错题讲评`}
          questions={markedQuestions.map<PresenterQuestion>((q) => ({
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
            sourceLabel: `错了 ${wrongMap[q.id] ?? 0} 人（约 ${Math.min(100, Math.round(((wrongMap[q.id] ?? 0) / Math.max(1, classSize)) * 100))}%）`,
            assets: q.assets,
          }))}
          onClose={() => setPresenterOpen(false)}
        />
      )}
    </div>
  );
}
