"use client";

import { useState } from "react";
import { Sparkles, LoaderCircle, Check, AlertTriangle } from "lucide-react";
import { MathText } from "../MathText";

/**
 * AI 偶尔仍会输出 $$...$$ 或落单的 $，直接渲染会露出源码。
 * 这里做一次温和修复：把双美元降级成单美元（本组件不需要块级公式），
 * 再把落单的行内 $ 去掉，宁可少渲染也别让老师看到 $$ 符号。
 */
function normalizeMathText(value: string): string {
  let text = value.replace(/\$\$/g, "$");
  // 统计每行的 $ 个数，奇数个说明这一行有落单的，去掉多余的
  return text.split("\n").map((line) => {
    const count = (line.match(/\$/g) ?? []).length;
    if (count % 2 === 0) return line;
    // 去掉最后一个孤立的 $（最常见情况：公式被截断）
    const parts = line.split("$");
    parts.pop();
    return parts.join("$");
  }).join("\n");
}

type AnalyzeResult = {
  suggestedAnswer: string;
  suggestedAnalysis: string;
  issues: string[];
  confidence: number;
};

type DraftInput = {
  type?: string;
  stem?: string;
  options?: Array<{ key: string; content: string }>;
  answer?: string;
  analysis?: string;
};

export function AiAnalyzePanel({ questionId, draft, onAdopt }: {
  questionId: string;
  draft?: DraftInput;
  onAdopt: (patch: { answer?: string; analysis?: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [message, setMessage] = useState("");

  async function analyze() {
    if (busy) return;
    if (draft && (!draft.stem?.trim() || draft.stem.trim() === "请在此输入题干")) {
      setMessage("题干还是空的，请先框选识别或输入题干后再点分析");
      return;
    }
    setBusy(true);
    setMessage("");
    setResult(null);
    try {
      const response = await fetch(`/api/questions/${questionId}/ai-analyze`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft ? { draft } : {}),
      });
      const data = await response.json().catch(() => ({})) as AnalyzeResult & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "AI 分析失败");
      setResult(data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "AI 分析失败");
    } finally {
      setBusy(false);
    }
  }

  function adopt() {
    if (!result) return;
    const patch: { answer?: string; analysis?: string } = {};
    if (result.suggestedAnswer.trim()) patch.answer = result.suggestedAnswer.trim();
    if (result.suggestedAnalysis.trim()) patch.analysis = result.suggestedAnalysis.trim();
    onAdopt(patch);
    setMessage("已填入，请核对后保存");
  }

  return (
    <section className="ai-analyze-panel">
      <div className="ai-analyze-head">
        <span><Sparkles size={13} /> AI 分析（对比原解析）</span>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyze()}>
          {busy ? <LoaderCircle size={12} className="spin" /> : <Sparkles size={12} />}
          {busy ? "分析中…" : "分析本题"}
        </button>
      </div>
      {message && <p className="form-note">{message}</p>}
      {result && (
        <div className="ai-analyze-result">
          {result.issues.length > 0 && (
            <div className="ai-analyze-issues">
              <strong><AlertTriangle size={12} /> 发现的问题</strong>
              <ul>{result.issues.map((issue, index) => <li key={index}><MathText text={normalizeMathText(issue)} /></li>)}</ul>
            </div>
          )}
          <div className="ai-analyze-suggest">
            <strong>建议答案</strong>
            <div className="ai-analyze-math"><MathText text={normalizeMathText(result.suggestedAnswer) || "（无）"} /></div>
          </div>
          <div className="ai-analyze-suggest">
            <strong>建议解析</strong>
            <div className="ai-analyze-math"><MathText text={normalizeMathText(result.suggestedAnalysis) || "（无）"} /></div>
          </div>
          <div className="ai-analyze-actions">
            <button type="button" className="btn btn-primary btn-small" onClick={adopt}><Check size={12} /> 采纳建议</button>
            {result.confidence > 0 && <span className="ai-analyze-conf">AI 把握度 {Math.round(result.confidence * 100)}%</span>}
          </div>
        </div>
      )}
    </section>
  );
}
