import { memo } from "react";
import katex from "katex";
import {
  KATEX_MACROS,
  prepareLatex,
  repairDisplayText,
  scanMathText,
  splitMathBlanks,
  splitOutsideBlanks,
  unescapeTextLiterals,
  wrapBareLatex,
} from "../lib/math-format";

const MAX_KATEX_CACHE = 4000;
const MAX_TOKEN_CACHE = 2000;
const katexHtmlCache = new Map<string, string | null>();
const tokenCache = new Map<string, ReturnType<typeof scanMathText>>();

function lruSet<K, V>(map: Map<K, V>, key: K, value: V, limit: number) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

/** Cached KaTeX HTML renderer shared by MathText and formula editors. Returns null on invalid LaTeX. */
export function renderKatexToHtml(latex: string, display: boolean): string | null {
  const cacheKey = `${display ? "D" : "I"}:${latex}`;
  if (katexHtmlCache.has(cacheKey)) {
    const cached = katexHtmlCache.get(cacheKey)!;
    katexHtmlCache.delete(cacheKey);
    katexHtmlCache.set(cacheKey, cached);
    return cached;
  }
  let html: string | null;
  try {
    html = katex.renderToString(prepareLatex(latex, display), {
      displayMode: display,
      throwOnError: true,
      strict: false,
      output: "html",
      trust: false,
      macros: KATEX_MACROS,
    });
  } catch {
    html = null;
  }
  lruSet(katexHtmlCache, cacheKey, html, MAX_KATEX_CACHE);
  return html;
}

function getCachedTokens(text: string) {
  if (tokenCache.has(text)) {
    const cached = tokenCache.get(text)!;
    tokenCache.delete(text);
    tokenCache.set(text, cached);
    return cached;
  }
  const tokens = scanMathText(repairDisplayText(text));
  lruSet(tokenCache, text, tokens, MAX_TOKEN_CACHE);
  return tokens;
}

function textWithBareLatex(value: string, keyPrefix: string) {
  const wrapped = wrapBareLatex(value);
  if (wrapped === value) return <span key={keyPrefix}>{value}</span>;
  return (
    <span key={keyPrefix}>
      {scanMathText(wrapped).map((token, index) =>
        token.type === "math"
          ? renderKatex(token.value, token.display, `${keyPrefix}-m${index}`)
          : <span key={`${keyPrefix}-t${index}`}>{unescapeTextLiterals(token.value)}</span>,
      )}
    </span>
  );
}

function renderKatex(latex: string, display: boolean, key: string) {
  const html = renderKatexToHtml(latex, display);
  if (html === null) {
    // A genuinely broken formula should not dump its source into the page.
    // Keep a compact marker with the source available on hover; the residual
    // report lists these questions for page-aware repair.
    return <span key={key} className="math-error" title={latex}>公式待核对</span>;
  }
  return (
    <span
      key={key}
      className={display ? "math-display" : "math-inline"}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function renderText(value: string, keyPrefix: string) {
  return splitOutsideBlanks(value).map((part, index) =>
    part.type === "blank"
      ? <span key={`${keyPrefix}-b${index}`} className="math-blank" role="img" aria-label="填空横线" />
      : textWithBareLatex(part.value, `${keyPrefix}-p${index}`),
  );
}

function renderMath(latex: string, display: boolean, keyPrefix: string) {
  const parts = splitMathBlanks(latex);
  const hasBlank = parts.some((part) => part.type === "blank");
  if (!hasBlank) return renderKatex(latex, display, keyPrefix);
  return (
    <span key={keyPrefix} className={display ? "math-display" : "math-inline"}>
      {parts.map((part, index) =>
        part.type === "blank"
          ? <span key={`${keyPrefix}-b${index}`} className="math-blank" role="img" aria-label="填空横线" />
          : renderKatex(part.value, display, `${keyPrefix}-m${index}`),
      )}
    </span>
  );
}

export const MathText = memo(function MathText({ text, className = "" }: { text: string; className?: string }) {
  const tokens = getCachedTokens(text);
  return (
    <span className={`math-text ${className}`.trim()}>
      {tokens.map((token, index) =>
        token.type === "math"
          ? renderMath(token.value, token.display, `math-${index}`)
          : <span key={`text-${index}`}>{renderText(token.value, `text-${index}`)}</span>,
      )}
    </span>
  );
});
