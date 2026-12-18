import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import katex from "katex";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { renderFigureSvg } from "./figure-vector";
import { getFile } from "./file-storage";
import { repairDisplayText, scanMathText, wrapBareLatex } from "./math-format";
import { chromiumExecutable } from "./pdf-export";
import type { PptxImage, PptxRenderedBlocks, PptxTheme } from "./pptx-export";
import { stripLeadingQuestionNumber } from "./question-text.js";
import type { QuestionWithSource } from "./types";

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMathHtml(source: string) {
  const repaired = repairDisplayText(source || "");
  const out: string[] = [];
  for (const token of scanMathText(repaired)) {
    if (token.type === "math") {
      try {
        out.push(katex.renderToString(token.value, { displayMode: token.display, throwOnError: false, strict: "ignore" }));
      } catch {
        out.push(`<span>${escapeHtml(token.value)}</span>`);
      }
    } else {
      const wrapped = wrapBareLatex(token.value);
      if (wrapped !== token.value) {
        for (const inner of scanMathText(wrapped)) {
          if (inner.type === "math") {
            try {
              out.push(katex.renderToString(inner.value, { displayMode: false, throwOnError: false, strict: "ignore" }));
            } catch {
              out.push(`<span>${escapeHtml(inner.value)}</span>`);
            }
          } else {
            out.push(escapeHtml(inner.value).replace(/\n/g, "<br/>"));
          }
        }
      } else {
        out.push(escapeHtml(token.value).replace(/\n/g, "<br/>"));
      }
    }
  }
  return out.join("");
}

let cachedKatexCss: string | null = null;
function loadKatexCss() {
  if (cachedKatexCss !== null) return cachedKatexCss;
  try {
    const cssPath = path.join(process.cwd(), "node_modules/katex/dist/katex.min.css");
    const raw = readFileSync(cssPath, "utf8");
    const fontsDir = path.join(process.cwd(), "node_modules/katex/dist/fonts");
    // 将字体路径改成 file:// 以便 setContent 本地加载 KaTeX 数学字体
    cachedKatexCss = raw.replace(/url\(fonts\//g, `url(file://${fontsDir}/`);
  } catch {
    cachedKatexCss = "";
  }
  return cachedKatexCss;
}

/** 加载题图与矢量图（优先 288 DPI 矢量 PNG） */
export async function loadPptxQuestionImages(questions: QuestionWithSource[], includeAnswers: boolean) {
  const images = new Map<string, PptxImage>();
  for (const question of questions) {
    for (const asset of question.assets) {
      if (asset.role === "answer" && !includeAnswers) continue;
      if (asset.vector) {
        try {
          const rendered = renderFigureSvg(asset.vector);
          const png = await sharp(Buffer.from(rendered.svg), { density: 288 }).png().toBuffer();
          const meta = await sharp(png).metadata();
          if (meta.width && meta.height) {
            images.set(asset.id, { data: new Uint8Array(png), ext: "png", width: meta.width, height: meta.height });
            continue;
          }
        } catch {}
      }
      if (!asset.cropKey) continue;
      try {
        const bytes = await getFile(asset.cropKey);
        const meta = await sharp(bytes).metadata();
        if (!meta.width || !meta.height) continue;
        if (meta.format === "jpeg") images.set(asset.id, { data: new Uint8Array(bytes), ext: "jpg", width: meta.width, height: meta.height });
        else if (meta.format === "png") images.set(asset.id, { data: new Uint8Array(bytes), ext: "png", width: meta.width, height: meta.height });
        else {
          const png = await sharp(bytes).png().toBuffer();
          images.set(asset.id, { data: new Uint8Array(png), ext: "png", width: meta.width, height: meta.height });
        }
      } catch {}
    }
  }
  return images;
}

/**
 * 用单次无头 Chromium 页面把整份课件的题干/选项与答案/解析批量渲染为 2x 透明高清 KaTeX PNG。
 * 若本机未找到浏览器或超时，自动返回空 Map，由 buildPaperPptx 无缝退化为可编辑 Unicode 文本。
 */
export async function renderPptxFormulaBlocks(
  questions: QuestionWithSource[],
  images: Map<string, PptxImage>,
  options: { theme: PptxTheme; includeAnalysisSlides: boolean },
): Promise<Map<string, PptxRenderedBlocks>> {
  const result = new Map<string, PptxRenderedBlocks>();
  if (!questions.length) return result;
  let execPath: string;
  try {
    execPath = chromiumExecutable();
  } catch {
    return result;
  }

  const isDark = options.theme === "chalkboard";
  const textColor = isDark ? "#EDF4F0" : "#1F2D3D";
  const ansColor = isDark ? "#F5D26B" : "#1E7A56";
  const optBg = isDark ? "rgba(255,255,255,0.06)" : "#F4F9FF";
  const optBorder = isDark ? "rgba(255,255,255,0.12)" : "#D8E8FA";

  const blocksHtml = questions.map((q) => {
    const hasQImg = q.assets.some((a) => a.role === "question" && images.has(a.id));
    const hasAImg = q.assets.some((a) => a.role === "answer" && images.has(a.id));
    const stemW = hasQImg ? 700 : 1080;
    const ansW = hasAImg ? 730 : 1080;
    const cleanStem = stripLeadingQuestionNumber(q.stem, q.number);
    const stemFont = cleanStem.length > 260 ? 22 : 25;
    const optionsHtml = q.options?.length
      ? `<div class="opts">${q.options.map((o) => `<div class="opt"><b>${escapeHtml(o.key)}.</b><span>${renderMathHtml(o.content)}</span></div>`).join("")}</div>`
      : "";
    const stemBlock = `<div class="block" data-qid="${escapeHtml(q.id)}" data-part="stem" style="width:${stemW}px;font-size:${stemFont}px">
      <div class="stem">${renderMathHtml(cleanStem)}</div>
      ${optionsHtml}
    </div>`;
    const ansLen = (q.analysis || "").length;
    const ansFont = ansLen > 420 ? 18 : ansLen > 240 ? 20 : 22;
    const analysisBlock = options.includeAnalysisSlides
      ? `<div class="block" data-qid="${escapeHtml(q.id)}" data-part="analysis" style="width:${ansW}px;font-size:${ansFont}px">
          <div class="ans-row"><span class="ans-label">参考答案</span><span>${renderMathHtml(q.answer || "未录入")}</span></div>
          <div class="ana-body"><div class="ana-label">详解与思路</div><div>${renderMathHtml(q.analysis || "本题暂未录入解析")}</div></div>
        </div>`
      : "";
    return stemBlock + analysisBlock;
  }).join("\n");

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/>
<style>${loadKatexCss()}
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: transparent; color: ${textColor}; font-family: "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif; line-height: 1.65; }
  .block { padding: 8px 4px; margin-bottom: 24px; word-break: break-word; }
  .opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 18px; margin-top: 16px; }
  .opt { display: flex; gap: 8px; padding: 8px 12px; border-radius: 10px; background: ${optBg}; border: 1px solid ${optBorder}; font-size: 0.9em; }
  .opt b { color: ${isDark ? "#6EC1F8" : "#2B7DE9"}; flex-shrink: 0; }
  .ans-row { display: flex; align-items: baseline; gap: 12px; margin-bottom: 14px; padding-bottom: 10px; border-bottom: 1px dashed ${optBorder}; }
  .ans-label { color: ${ansColor}; font-weight: 700; flex-shrink: 0; }
  .ana-label { color: ${isDark ? "#6EC1F8" : "#2B7DE9"}; font-weight: 700; margin-bottom: 6px; font-size: 0.92em; }
  .katex { font-size: 1.04em; }
</style></head><body>${blocksHtml}</body></html>`;

  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ executablePath: execPath, headless: true, timeout: 25_000 });
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(async () => { await document.fonts.ready; });

    const locators = page.locator(".block");
    const count = await locators.count();
    for (let i = 0; i < count; i += 1) {
      const el = locators.nth(i);
      const qid = await el.getAttribute("data-qid");
      const part = await el.getAttribute("data-part");
      if (!qid || !part) continue;
      const box = await el.boundingBox();
      if (!box || box.width < 2 || box.height < 2) continue;
      const png = await el.screenshot({ type: "png", omitBackground: true });
      const entry = result.get(qid) ?? {};
      const img: PptxImage = {
        data: new Uint8Array(png),
        ext: "png",
        width: Math.round(box.width * 2),
        height: Math.round(box.height * 2),
      };
      if (part === "stem") entry.stemImage = img;
      else if (part === "analysis") entry.analysisImage = img;
      result.set(qid, entry);
    }
  } catch (error) {
    console.warn("[pptx] KaTeX formula rasterization skipped, using text fallback:", error);
  } finally {
    await browser?.close().catch(() => undefined);
  }
  return result;
}
