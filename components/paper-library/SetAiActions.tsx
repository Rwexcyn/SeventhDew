"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, ScanLine, Sparkles } from "lucide-react";

/** 套级动作：用套里的解析文件对齐答案。和试卷库列表放在同一个展开区里。 */
export function RecognizeSetButton({ setId, hasQuestions, missingAnswers, multiFile }: {
  setId: string;
  hasQuestions: boolean;
  missingAnswers: number;
  multiFile: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  // 多文件套都可以按套识别：让系统按内容判原卷/解析并对齐。
  // 单文件套没有可对齐的解析，不显示。
  if (!hasQuestions || !multiFile) return null;

  async function recognize() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/paper-sets/${setId}/recognize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({})) as {
        alignedQuestions?: number;
        totalQuestions?: number;
        unmatchedNumbers?: string[];
        errors?: string[];
        error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? "按套识别失败");
      const errs = result.errors?.length ? `，${result.errors.length} 处失败` : "";
      const unmatched = result.unmatchedNumbers?.length ? `，题号 ${result.unmatchedNumbers.join("、")} 未匹配` : "";
      setMessage(`已对齐 ${result.alignedQuestions ?? 0} 题答案${unmatched}${errs}（待审核）`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "按套识别失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="paper-set-generate">
      <button type="button" className="paper-set-generate-btn paper-set-recognize-btn" disabled={busy} onClick={recognize}>
        {busy ? <LoaderCircle size={13} className="spin" /> : <ScanLine size={13} />}
        {busy ? "识别对齐中…" : missingAnswers > 0 ? `按套识别（${missingAnswers}）` : "按套识别"}
      </button>
      {message && <span className="paper-set-generate-msg">{message}</span>}
    </span>
  );
}

/** 套级动作：给缺解析的题补 AI 解析。 */
export function GenerateAnalysisButton({ setId, count }: { setId: string; count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function generate() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/paper-sets/${setId}/generate-analysis`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({})) as {
        generated?: number;
        failed?: number;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? "生成失败");
      const failed = result.failed ?? 0;
      setMessage(`已生成 ${result.generated ?? 0} 题${failed ? `，${failed} 题失败` : ""}（待审核）`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="paper-set-generate">
      <button type="button" className="paper-set-generate-btn" disabled={busy} onClick={generate}>
        {busy ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
        {busy ? "生成中…" : `生成解析（${count}）`}
      </button>
      {message && <span className="paper-set-generate-msg">{message}</span>}
    </span>
  );
}
