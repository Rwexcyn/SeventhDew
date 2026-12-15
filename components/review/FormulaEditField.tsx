"use client";

import { useMemo, useState } from "react";
import katex from "katex";
import { KATEX_MACROS, prepareLatex, repairDisplayText, scanMathText, unescapeTextLiterals } from "../../lib/math-format";
import { Pencil } from "lucide-react";

/** 渲染单个公式；失败时显示紧凑提示。 */
function Katex({ latex, display }: { latex: string; display: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(prepareLatex(latex, display), {
        displayMode: display, throwOnError: true, strict: false, output: "html", trust: false, macros: KATEX_MACROS,
      });
    } catch { return null; }
  }, [latex, display]);
  if (!html) return <span className="math-error" title={latex}>公式待核对</span>;
  return <span className={display ? "math-display" : "math-inline"} dangerouslySetInnerHTML={{ __html: html }} />;
}

type Token = { type: "math" | "text"; value: string; display: boolean };

/** 把带 $$/\[ 或 $/\( 的文本切成 token，重建成带定界符的文本。 */
function splitTokens(value: string): Token[] {
  return scanMathText(repairDisplayText(value)).map((t) => t.type === "math"
    ? { type: "math" as const, value: t.value, display: Boolean(t.display) }
    : { type: "text" as const, value: t.value, display: false });
}

function joinTokens(tokens: Token[]): string {
  return tokens.map((token) => token.type === "text" ? unescapeTextLiterals(token.value) : token.display ? `$$${token.value}$$` : `$${token.value}$`).join("");
}

/**
 * 公式可视化编辑字段：正文按文字显示、公式渲染成数学式子；点公式弹出小框只改该公式的 LaTeX。
 * 长文本里的公式个数可能多，但只改被点中的那一个。
 */
export function FormulaEditField({ label, value, onChange, rows = 6 }: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
}) {
  const tokens = useMemo(() => splitTokens(value), [value]);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [sourceMode, setSourceMode] = useState(false);

  function begin(index: number) {
    setEditing(index);
    setDraft(tokens[index].value);
  }
  function commit() {
    if (editing === null) return;
    const next = tokens.map((token, index) => index === editing ? { ...token, value: draft } : token);
    onChange(joinTokens(next));
    setEditing(null);
  }
  function removeFormula() {
    if (editing === null) return;
    const next = tokens.filter((_, index) => index !== editing);
    onChange(joinTokens(next));
    setEditing(null);
  }

  return (
    <div className="fx-field">
      <div className="fx-head">
        <span>{label}</span>
        <button type="button" className="fx-mode-btn" onClick={() => setSourceMode((v) => !v)}>
          {sourceMode ? "改用可视化" : "源码编辑"}
        </button>
      </div>
      {sourceMode ? (
        <textarea value={value} rows={rows} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <div className="fx-preview" role="textbox" aria-label={label}>
          {tokens.length === 0 && <span className="fx-empty">（空）</span>}
          {tokens.map((token, index) => token.type === "text" ? (
            <span key={index}>{unescapeTextLiterals(token.value)}</span>
          ) : editing === index ? (
            <span key={index} className="fx-editing">
              <input
                autoFocus
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } if (event.key === "Escape") { event.preventDefault(); setEditing(null); } }}
                aria-label="公式 LaTeX"
              />
              <button type="button" className="fx-apply" onClick={commit}>确定</button>
              <button type="button" className="fx-cancel" onClick={() => setEditing(null)}>取消</button>
              <button type="button" className="fx-del" onClick={removeFormula}>删除</button>
            </span>
          ) : (
            <button key={index} type="button" className="fx-formula" title={`点击修改：${token.value}`} onClick={() => begin(index)}>
              <Katex latex={token.value} display={token.display} />
              <Pencil size={10} className="fx-pencil" />
            </button>
          ))}
          {tokens.every((token) => token.type === "text") && <span className="fx-hint">（没有识别到公式；如需插入公式请切“源码编辑”）</span>}
        </div>
      )}
    </div>
  );
}
