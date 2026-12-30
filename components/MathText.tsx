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

type ParsedTextPiece =
  | { kind: "blank" }
  | { kind: "plain"; value: string }
  | { kind: "bare"; parts: Array<{ kind: "math"; value: string; display: boolean } | { kind: "plain"; value: string }> };

type ParsedToken =
  | { type: "math"; display: boolean; parts: Array<{ kind: "blank" } | { kind: "math"; value: string }>; hasBlank: boolean }
  | { type: "text"; pieces: ParsedTextPiece[] };

const MAX_KATEX_CACHE = 4000;
const MAX_TOKEN_CACHE = 2000;
const katexHtmlCache = new Map<string, string | null>();
const parsedTokenCache = new Map<string, ParsedToken[]>();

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

/** Parse and cache the entire token/blank/bare-LaTeX AST once per distinct input string. */
function getParsedTokens(text: string): ParsedToken[] {
  const hit = parsedTokenCache.get(text);
  if (hit) {
    parsedTokenCache.delete(text);
    parsedTokenCache.set(text, hit);
    return hit;
  }
  const rawTokens = scanMathText(repairDisplayText(text));
  const parsed: ParsedToken[] = rawTokens.map((token) => {
    if (token.type === "math") {
      const blanks = splitMathBlanks(token.value);
      const hasBlank = blanks.some((part) => part.type === "blank");
      return {
        type: "math",
        display: token.display,
        hasBlank,
        parts: hasBlank
          ? blanks.map((part) => (part.type === "blank" ? { kind: "blank" as const } : { kind: "math" as const, value: part.value }))
          : [{ kind: "math" as const, value: token.value }],
      };
    }
    const pieces: ParsedTextPiece[] = splitOutsideBlanks(token.value).map((part) => {
      if (part.type === "blank") return { kind: "blank" as const };
      const wrapped = wrapBareLatex(part.value);
      if (wrapped === part.value) return { kind: "plain" as const, value: part.value };
      return {
        kind: "bare" as const,
        parts: scanMathText(wrapped).map((sub) =>
          sub.type === "math"
            ? { kind: "math" as const, value: sub.value, display: sub.display }
            : { kind: "plain" as const, value: unescapeTextLiterals(sub.value) },
        ),
      };
    });
    return { type: "text", pieces };
  });
  lruSet(parsedTokenCache, text, parsed, MAX_TOKEN_CACHE);
  return parsed;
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

function renderTextPieces(pieces: ParsedTextPiece[], keyPrefix: string) {
  return pieces.map((part, index) => {
    if (part.kind === "blank") {
      return <span key={`${keyPrefix}-b${index}`} className="math-blank" role="img" aria-label="填空横线" />;
    }
    if (part.kind === "plain") {
      return <span key={`${keyPrefix}-p${index}`}>{part.value}</span>;
    }
    return (
      <span key={`${keyPrefix}-p${index}`}>
        {part.parts.map((sub, subIndex) =>
          sub.kind === "math"
            ? renderKatex(sub.value, sub.display, `${keyPrefix}-p${index}-m${subIndex}`)
            : <span key={`${keyPrefix}-p${index}-t${subIndex}`}>{sub.value}</span>,
        )}
      </span>
    );
  });
}

function renderParsedMath(token: Extract<ParsedToken, { type: "math" }>, keyPrefix: string) {
  if (!token.hasBlank) return renderKatex(token.parts[0].kind === "math" ? token.parts[0].value : "", token.display, keyPrefix);
  return (
    <span key={keyPrefix} className={token.display ? "math-display" : "math-inline"}>
      {token.parts.map((part, index) =>
        part.kind === "blank"
          ? <span key={`${keyPrefix}-b${index}`} className="math-blank" role="img" aria-label="填空横线" />
          : renderKatex(part.value, token.display, `${keyPrefix}-m${index}`),
      )}
    </span>
  );
}

export const MathText = memo(function MathText({ text, className = "" }: { text: string; className?: string }) {
  const tokens = getParsedTokens(text);
  return (
    <span className={`math-text ${className}`.trim()}>
      {tokens.map((token, index) =>
        token.type === "math"
          ? renderParsedMath(token, `math-${index}`)
          : <span key={`text-${index}`}>{renderTextPieces(token.pieces, `text-${index}`)}</span>,
      )}
    </span>
  );
});
