/**
 * 生成可编辑的 16:9 宽屏 PowerPoint (.pptx) 课堂讲题课件。
 *
 * 特点：
 * - 纯 Node + fflate 打包标准 OOXML，零额外重量级依赖，单元测试可直接运行；
 * - 支持「晴空淡蓝」与「护眼黑板」两套教室大屏配色；
 * - 若调用方传入 KaTeX 渲染的高清透明 PNG 图文块（见 pptx-render-blocks.ts），
 *   公式零乱码、零换行错位；未传入时自动退化为可读 Unicode 数学文本，保证随时可用；
 * - 每道题的「教学私房批注」与参考答案自动写入 PowerPoint 演讲者备注（Notes），
 *   老师开演讲者视图上课时，自己看备注、学生只看题面。
 */
import { strToU8, zipSync } from "fflate";
import { difficultyLabels, typeLabels } from "./question-labels.ts";
import { stripLeadingQuestionNumber } from "./question-text.js";
import type { QuestionType, QuestionWithSource } from "./types.ts";

export type PptxTheme = "sky" | "chalkboard";

export type PptxImage = {
  data: Uint8Array;
  ext: "png" | "jpg";
  width: number;
  height: number;
};

export type PptxRenderedBlocks = {
  stemImage?: PptxImage;
  analysisImage?: PptxImage;
};

export type PptxGuideSection = {
  title: string;
  items: string[];
};

export type PptxExportInput = {
  title: string;
  subtitle?: string;
  theme?: PptxTheme;
  includeAnalysisSlides?: boolean;
  questions: QuestionWithSource[];
  /** 按 asset.id 索引的题图 / 解析图 */
  images: Map<string, PptxImage>;
  /** 可选：按 question.id 索引的高清 KaTeX 公式渲染图块 */
  renderedBlocks?: Map<string, PptxRenderedBlocks>;
  /** 可选：专题导学框架（核心知识 / 思路拆解 / 易错提醒），有内容时自动生成独立导学页 */
  guideSections?: PptxGuideSection[];
  /** 可选：自定义每题展示标签（如 "例 1" / "变式 1-1"） */
  questionLabels?: Map<string, string>;
};

export type PptxExportResult = {
  bytes: Uint8Array;
  slideCount: number;
};

const SLIDE_W = 12_192_000; // 13.333 in
const SLIDE_H = 6_858_000;  // 7.5 in
const INCH = 914_400;

type Palette = {
  bg: string;
  cardBg: string;
  accent: string;
  accentSoft: string;
  titleText: string;
  bodyText: string;
  mutedText: string;
  border: string;
  answerBg: string;
  answerAccent: string;
};

const PALETTES: Record<PptxTheme, Palette> = {
  sky: {
    bg: "F4F9FF",
    cardBg: "FFFFFF",
    accent: "3B8AD9",
    accentSoft: "E6F2FE",
    titleText: "163A63",
    bodyText: "1F2D3D",
    mutedText: "5C738B",
    border: "CFE3F8",
    answerBg: "EDF8F2",
    answerAccent: "1E7A56",
  },
  chalkboard: {
    bg: "172B24",
    cardBg: "1E362E",
    accent: "6EC1F8",
    accentSoft: "26453A",
    titleText: "F7FAFC",
    bodyText: "EDF4F0",
    mutedText: "A6C2B7",
    border: "315649",
    answerBg: "223E34",
    answerAccent: "F5D26B",
  },
};

function xmlEscape(input: string) {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

/** 纯文本兜底时把常见 LaTeX 数学符号转为易读 Unicode，避免满屏反斜杠。 */
export function readableMathFallback(raw: string) {
  return (raw || "")
    .replace(/\$\$/g, "")
    .replace(/\$/g, "")
    .replace(/\\dfrac|\\tfrac|\\frac/g, "\\frac")
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]+)\}/g, "√($1)")
    .replace(/\\left|\\right|\\,|\\;|\\quad|\\qquad/g, " ")
    .replace(/\\cdot/g, "·")
    .replace(/\\times/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\pm/g, "±")
    .replace(/\\le|\\leq/g, "≤")
    .replace(/\\ge|\\geq/g, "≥")
    .replace(/\\ne|\\neq/g, "≠")
    .replace(/\\approx/g, "≈")
    .replace(/\\infty/g, "∞")
    .replace(/\\pi/g, "π")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\gamma/g, "γ")
    .replace(/\\theta/g, "θ")
    .replace(/\\omega/g, "ω")
    .replace(/\\varphi|\\phi/g, "φ")
    .replace(/\\lambda/g, "λ")
    .replace(/\\mu/g, "μ")
    .replace(/\\sigma/g, "σ")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\Omega/g, "Ω")
    .replace(/\\in/g, "∈")
    .replace(/\\subset/g, "⊂")
    .replace(/\\cup/g, "∪")
    .replace(/\\cap/g, "∩")
    .replace(/\\perp/g, "⊥")
    .replace(/\\parallel/g, "∥")
    .replace(/\\angle/g, "∠")
    .replace(/\\triangle/g, "△")
    .replace(/\\rightarrow|\\to/g, "→")
    .replace(/\\Rightarrow/g, "⇒")
    .replace(/\\text\{([^{}]*)\}/g, "$1")
    .replace(/\\mathrm\{([^{}]*)\}/g, "$1")
    .replace(/\\mathbf\{([^{}]*)\}/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function fitRect(imgW: number, imgH: number, boxX: number, boxY: number, boxW: number, boxH: number) {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const scale = Math.min(boxW / safeW, boxH / safeH);
  const w = Math.max(1, Math.round(safeW * scale));
  const h = Math.max(1, Math.round(safeH * scale));
  const x = boxX + Math.round((boxW - w) / 2);
  const y = boxY + Math.round((boxH - h) / 2);
  return { x, y, w, h };
}

function rectShapeXml(id: number, name: string, x: number, y: number, w: number, h: number, fillHex: string, borderHex?: string, round = false) {
  const geom = round ? "roundRect" : "rect";
  const ln = borderHex
    ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln>`
    : `<a:ln><a:noFill/></a:ln>`;
  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="${xmlEscape(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>
      <a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>
      <a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>
      ${ln}
    </p:spPr>
    <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
  </p:sp>`;
}

function textBoxXml(
  id: number,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  paragraphs: Array<{ text: string; sizePt: number; color: string; bold?: boolean; align?: "l" | "ctr" | "r" }>,
) {
  const pXml = paragraphs.map((p) => {
    const lines = p.text.split("\n");
    return lines.map((line) => `<a:p>
      <a:pPr algn="${p.align ?? "l"}"><a:spcAft><a:spcPts val="600"/></a:spcAft></a:pPr>
      <a:r>
        <a:rPr lang="zh-CN" sz="${Math.round(p.sizePt * 100)}" b="${p.bold ? "1" : "0"}" dirty="0">
          <a:solidFill><a:srgbClr val="${p.color}"/></a:solidFill>
          <a:latin typeface="Microsoft YaHei"/>
          <a:ea typeface="PingFang SC"/>
        </a:rPr>
        <a:t>${xmlEscape(line)}</a:t>
      </a:r>
    </a:p>`).join("");
  }).join("");

  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="${xmlEscape(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      <a:noFill/>
    </p:spPr>
    <p:txBody>
      <a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720"/>
      <a:lstStyle/>
      ${pXml || "<a:p/>"}
    </p:txBody>
  </p:sp>`;
}

function pictureXml(id: number, name: string, relId: string, x: number, y: number, w: number, h: number) {
  return `<p:pic>
    <p:nvPicPr>
      <p:cNvPr id="${id}" name="${xmlEscape(name)}"/>
      <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>
      <p:nvPr/>
    </p:nvPicPr>
    <p:blipFill>
      <a:blip r:embed="${relId}"/>
      <a:stretch><a:fillRect/></a:stretch>
    </p:blipFill>
    <p:spPr>
      <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
    </p:spPr>
  </p:pic>`;
}

function wrapSlideXml(bgHex: string, shapesXml: string) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      ${shapesXml}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;
}

function notesSlideXml(notesText: string) {
  const safe = notesText.trim() || " ";
  const paras = safe.split("\n").map((line) => `<a:p><a:r><a:rPr lang="zh-CN" sz="1200"/><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr/>
        <p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:notes>`;
}

type SlideDraft = {
  shapes: string[];
  rels: Array<{ id: string; type: string; target: string }>;
  notes?: string;
};

export function buildPaperPptx(input: PptxExportInput): PptxExportResult {
  const theme: PptxTheme = input.theme === "chalkboard" ? "chalkboard" : "sky";
  const pal = PALETTES[theme];
  const includeAnalysis = input.includeAnalysisSlides !== false;
  const files: Record<string, Uint8Array> = {};
  const slides: SlideDraft[] = [];
  let mediaCounter = 0;

  const addMedia = (img: PptxImage) => {
    mediaCounter += 1;
    const filename = `image${mediaCounter}.${img.ext}`;
    files[`ppt/media/${filename}`] = img.data;
    return `../media/${filename}`;
  };

  // Slide 1: 封面
  const allTags = Array.from(new Set(input.questions.flatMap((q) => q.tags))).slice(0, 8);
  const coverShapes: string[] = [
    rectShapeXml(2, "AccentTop", 0, 0, SLIDE_W, Math.round(0.22 * INCH), pal.accent),
    rectShapeXml(3, "CoverCard", Math.round(0.9 * INCH), Math.round(1.15 * INCH), SLIDE_W - Math.round(1.8 * INCH), Math.round(5.15 * INCH), pal.cardBg, pal.border, true),
    rectShapeXml(4, "BadgeBg", Math.round(1.4 * INCH), Math.round(1.7 * INCH), Math.round(2.5 * INCH), Math.round(0.48 * INCH), pal.accentSoft, undefined, true),
    textBoxXml(5, "BadgeText", Math.round(1.4 * INCH), Math.round(1.74 * INCH), Math.round(2.5 * INCH), Math.round(0.42 * INCH), [
      { text: "课堂讲题课件 · 柒墨", sizePt: 14, color: pal.accent, bold: true, align: "ctr" },
    ]),
    textBoxXml(6, "CoverTitle", Math.round(1.4 * INCH), Math.round(2.45 * INCH), SLIDE_W - Math.round(2.8 * INCH), Math.round(1.4 * INCH), [
      { text: input.title || "高中数学课堂讲评", sizePt: 34, color: pal.titleText, bold: true },
    ]),
    textBoxXml(7, "CoverSub", Math.round(1.4 * INCH), Math.round(3.95 * INCH), SLIDE_W - Math.round(2.8 * INCH), Math.round(0.9 * INCH), [
      { text: [input.subtitle?.trim(), `精选 ${input.questions.length} 道例题${includeAnalysis ? "（每题附独立解析页）" : ""}`].filter(Boolean).join("  ·  "), sizePt: 17, color: pal.mutedText },
    ]),
    textBoxXml(8, "CoverTags", Math.round(1.4 * INCH), Math.round(5.05 * INCH), SLIDE_W - Math.round(2.8 * INCH), Math.round(0.8 * INCH), [
      { text: allTags.length ? `核心知识点：${allTags.map((t) => `#${t}`).join("   ")}` : "可直接用于教室大屏讲解与电子白板圈画", sizePt: 14, color: pal.accent },
    ]),
  ];
  slides.push({ shapes: coverShapes, rels: [], notes: `课件：${input.title}\n共 ${input.questions.length} 题` });

  // 可选 Slide 2: 微专题导学页（核心知识 · 思路拆解 · 高频易错提醒）
  const activeGuideSections = (input.guideSections ?? [])
    .map((sec) => ({ title: sec.title.trim(), items: sec.items.map((i) => i.trim()).filter(Boolean) }))
    .filter((sec) => sec.title && sec.items.length > 0)
    .slice(0, 3);
  if (activeGuideSections.length > 0) {
    const shapes: string[] = [];
    let shapeId = 2;
    shapes.push(rectShapeXml(shapeId++, "GuideHeader", 0, 0, SLIDE_W, Math.round(0.9 * INCH), pal.cardBg, pal.border));
    shapes.push(rectShapeXml(shapeId++, "GuidePill", Math.round(0.55 * INCH), Math.round(0.18 * INCH), Math.round(2.1 * INCH), Math.round(0.52 * INCH), pal.accent, undefined, true));
    shapes.push(textBoxXml(shapeId++, "GuidePillText", Math.round(0.55 * INCH), Math.round(0.22 * INCH), Math.round(2.1 * INCH), Math.round(0.45 * INCH), [
      { text: "专题导学框架", sizePt: 17, color: "FFFFFF", bold: true, align: "ctr" },
    ]));
    shapes.push(textBoxXml(shapeId++, "GuideTitle", Math.round(2.85 * INCH), Math.round(0.24 * INCH), Math.round(8.8 * INCH), Math.round(0.45 * INCH), [
      { text: input.title || "高考数学微专题", sizePt: 16, color: pal.titleText, bold: true },
    ]));

    const colCount = activeGuideSections.length;
    const gap = Math.round(0.28 * INCH);
    const marginX = Math.round(0.55 * INCH);
    const totalW = SLIDE_W - marginX * 2 - gap * (colCount - 1);
    const colW = Math.round(totalW / colCount);
    const cardY = Math.round(1.18 * INCH);
    const cardH = Math.round(5.72 * INCH);

    activeGuideSections.forEach((sec, sIdx) => {
      const cx = marginX + sIdx * (colW + gap);
      const isPitfall = /易错|陷阱|警示/.test(sec.title);
      const headBg = isPitfall ? pal.answerAccent : pal.accentSoft;
      const headColor = isPitfall ? (theme === "chalkboard" ? "172B24" : "FFFFFF") : pal.accent;
      shapes.push(rectShapeXml(shapeId++, `GuideCard${sIdx}`, cx, cardY, colW, cardH, pal.cardBg, pal.border, true));
      shapes.push(rectShapeXml(shapeId++, `GuideSecHead${sIdx}`, cx + Math.round(0.18 * INCH), cardY + Math.round(0.2 * INCH), colW - Math.round(0.36 * INCH), Math.round(0.5 * INCH), headBg, undefined, true));
      shapes.push(textBoxXml(shapeId++, `GuideSecTitle${sIdx}`, cx + Math.round(0.24 * INCH), cardY + Math.round(0.24 * INCH), colW - Math.round(0.48 * INCH), Math.round(0.42 * INCH), [
        { text: sec.title, sizePt: 15, color: headColor, bold: true },
      ]));
      const bodyParas = sec.items.slice(0, 6).map((item) => ({
        text: readableMathFallback(item),
        sizePt: colCount >= 3 ? 13.5 : 15.5,
        color: pal.bodyText,
      }));
      shapes.push(textBoxXml(shapeId++, `GuideSecBody${sIdx}`, cx + Math.round(0.2 * INCH), cardY + Math.round(0.84 * INCH), colW - Math.round(0.4 * INCH), cardH - Math.round(1.04 * INCH), bodyParas));
    });

    const guideNotes = activeGuideSections.map((s) => `【${s.title}】\n${s.items.join("\n")}`).join("\n\n");
    slides.push({ shapes, rels: [], notes: guideNotes });
  }

  // 逐题生成题目页 + 解析页
  input.questions.forEach((question, qIndex) => {
    const num = qIndex + 1;
    const badgeLabel = input.questionLabels?.get(question.id)?.trim() || `例 ${num}`;
    const typeLabel = typeLabels[question.type as QuestionType] ?? question.type;
    const diffLabel = question.difficulty ? difficultyLabels[question.difficulty] : "";
    const metaLine = [typeLabel, diffLabel, ...question.tags.slice(0, 3).map((t) => `#${t}`)].filter(Boolean).join("   ·   ");
    const rendered = input.renderedBlocks?.get(question.id);
    const qAsset = question.assets.find((a) => a.role === "question" && input.images.has(a.id));
    const qImg = qAsset ? input.images.get(qAsset.id) : undefined;
    const aAsset = question.assets.find((a) => a.role === "answer" && input.images.has(a.id));
    const aImg = aAsset ? input.images.get(aAsset.id) : undefined;

    const noteLines = [
      `【${badgeLabel}】${metaLine}`,
      question.teacherNote?.trim() ? `【教学私房批注】${question.teacherNote.trim()}` : "",
      question.answer?.trim() ? `【参考答案】${readableMathFallback(question.answer)}` : "",
    ].filter(Boolean).join("\n\n");

    // 1) 题目页
    {
      const shapes: string[] = [];
      const rels: SlideDraft["rels"] = [];
      let shapeId = 2;
      const pillW = badgeLabel.length > 4 ? Math.round(1.85 * INCH) : Math.round(1.35 * INCH);
      const pillBg = badgeLabel.startsWith("变式") ? pal.answerAccent : pal.accent;
      const pillTextColor = badgeLabel.startsWith("变式") && theme === "chalkboard" ? "172B24" : "FFFFFF";
      shapes.push(rectShapeXml(shapeId++, "HeaderBar", 0, 0, SLIDE_W, Math.round(0.9 * INCH), pal.cardBg, pal.border));
      shapes.push(rectShapeXml(shapeId++, "NumPill", Math.round(0.55 * INCH), Math.round(0.18 * INCH), pillW, Math.round(0.52 * INCH), pillBg, undefined, true));
      shapes.push(textBoxXml(shapeId++, "NumText", Math.round(0.55 * INCH), Math.round(0.22 * INCH), pillW, Math.round(0.45 * INCH), [
        { text: badgeLabel, sizePt: 17, color: pillTextColor, bold: true, align: "ctr" },
      ]));
      shapes.push(textBoxXml(shapeId++, "MetaText", Math.round(0.75 * INCH) + pillW, Math.round(0.24 * INCH), Math.round(7.8 * INCH), Math.round(0.45 * INCH), [
        { text: metaLine, sizePt: 15, color: pal.mutedText, bold: true },
      ]));
      shapes.push(textBoxXml(shapeId++, "CounterText", SLIDE_W - Math.round(2.1 * INCH), Math.round(0.24 * INCH), Math.round(1.55 * INCH), Math.round(0.45 * INCH), [
        { text: `${num} / ${input.questions.length}`, sizePt: 14, color: pal.mutedText, align: "r" },
      ]));

      const contentX = Math.round(0.6 * INCH);
      const contentY = Math.round(1.18 * INCH);
      const contentH = Math.round(5.72 * INCH);
      const contentW = qImg ? Math.round(7.8 * INCH) : SLIDE_W - Math.round(1.2 * INCH);

      shapes.push(rectShapeXml(shapeId++, "ContentCard", contentX, contentY, contentW, contentH, pal.cardBg, pal.border, true));

      if (rendered?.stemImage) {
        const target = addMedia(rendered.stemImage);
        const relId = `rIdImg${rels.length + 1}`;
        rels.push({ id: relId, type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", target });
        const box = fitRect(
          rendered.stemImage.width,
          rendered.stemImage.height,
          contentX + Math.round(0.25 * INCH),
          contentY + Math.round(0.22 * INCH),
          contentW - Math.round(0.5 * INCH),
          contentH - Math.round(0.44 * INCH),
        );
        // 顶对齐而不是上下居中，题目从上方自然展开更舒服
        shapes.push(pictureXml(shapeId++, "StemFormulaImage", relId, contentX + Math.round(0.25 * INCH), contentY + Math.round(0.22 * INCH), box.w, box.h));
      } else {
        const cleanStem = readableMathFallback(stripLeadingQuestionNumber(question.stem, question.number));
        const paras: Array<{ text: string; sizePt: number; color: string; bold?: boolean }> = [
          { text: cleanStem, sizePt: cleanStem.length > 220 ? 17 : 20, color: pal.bodyText },
        ];
        if (question.options?.length) {
          for (const opt of question.options) {
            paras.push({ text: `${opt.key}. ${readableMathFallback(opt.content)}`, sizePt: 18, color: pal.bodyText });
          }
        }
        shapes.push(textBoxXml(shapeId++, "StemText", contentX + Math.round(0.28 * INCH), contentY + Math.round(0.24 * INCH), contentW - Math.round(0.56 * INCH), contentH - Math.round(0.48 * INCH), paras));
      }

      if (qImg) {
        const figX = contentX + contentW + Math.round(0.32 * INCH);
        const figW = SLIDE_W - figX - Math.round(0.6 * INCH);
        shapes.push(rectShapeXml(shapeId++, "FigureCard", figX, contentY, figW, contentH, pal.cardBg, pal.border, true));
        const target = addMedia(qImg);
        const relId = `rIdImg${rels.length + 1}`;
        rels.push({ id: relId, type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", target });
        const box = fitRect(qImg.width, qImg.height, figX + Math.round(0.2 * INCH), contentY + Math.round(0.3 * INCH), figW - Math.round(0.4 * INCH), contentH - Math.round(0.6 * INCH));
        shapes.push(pictureXml(shapeId++, "QuestionFigure", relId, box.x, box.y, box.w, box.h));
      }

      slides.push({ shapes, rels, notes: noteLines });
    }

    // 2) 解析页
    if (includeAnalysis) {
      const shapes: string[] = [];
      const rels: SlideDraft["rels"] = [];
      let shapeId = 2;
      const ansPillW = badgeLabel.length > 4 ? Math.round(2.45 * INCH) : Math.round(1.95 * INCH);
      shapes.push(rectShapeXml(shapeId++, "HeaderBar", 0, 0, SLIDE_W, Math.round(0.85 * INCH), pal.cardBg, pal.border));
      shapes.push(rectShapeXml(shapeId++, "AnsPill", Math.round(0.55 * INCH), Math.round(0.16 * INCH), ansPillW, Math.round(0.5 * INCH), pal.answerAccent, undefined, true));
      shapes.push(textBoxXml(shapeId++, "AnsBadge", Math.round(0.55 * INCH), Math.round(0.2 * INCH), ansPillW, Math.round(0.44 * INCH), [
        { text: `${badgeLabel} · 解析`, sizePt: 16, color: theme === "chalkboard" ? "172B24" : "FFFFFF", bold: true, align: "ctr" },
      ]));
      shapes.push(textBoxXml(shapeId++, "MetaText", Math.round(0.75 * INCH) + ansPillW, Math.round(0.22 * INCH), Math.round(7.5 * INCH), Math.round(0.44 * INCH), [
        { text: metaLine, sizePt: 14, color: pal.mutedText },
      ]));

      const boxX = Math.round(0.6 * INCH);
      const boxY = Math.round(1.12 * INCH);
      const boxH = Math.round(5.8 * INCH);
      const boxW = aImg ? Math.round(8.1 * INCH) : SLIDE_W - Math.round(1.2 * INCH);

      shapes.push(rectShapeXml(shapeId++, "AnalysisCard", boxX, boxY, boxW, boxH, pal.cardBg, pal.border, true));

      if (rendered?.analysisImage) {
        const target = addMedia(rendered.analysisImage);
        const relId = `rIdImg${rels.length + 1}`;
        rels.push({ id: relId, type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", target });
        const fit = fitRect(
          rendered.analysisImage.width,
          rendered.analysisImage.height,
          boxX + Math.round(0.25 * INCH),
          boxY + Math.round(0.22 * INCH),
          boxW - Math.round(0.5 * INCH),
          boxH - Math.round(0.44 * INCH),
        );
        shapes.push(pictureXml(shapeId++, "AnalysisFormulaImage", relId, boxX + Math.round(0.25 * INCH), boxY + Math.round(0.22 * INCH), fit.w, fit.h));
      } else {
        const answerText = readableMathFallback(question.answer || "未录入");
        const analysisText = readableMathFallback(question.analysis || "未录入解析");
        shapes.push(textBoxXml(shapeId++, "AnalysisText", boxX + Math.round(0.28 * INCH), boxY + Math.round(0.22 * INCH), boxW - Math.round(0.56 * INCH), boxH - Math.round(0.44 * INCH), [
          { text: `【参考答案】 ${answerText}`, sizePt: 18, color: pal.answerAccent, bold: true },
          { text: `【详解与思路】\n${analysisText}`, sizePt: analysisText.length > 320 ? 14 : 16, color: pal.bodyText },
        ]));
      }

      if (aImg) {
        const figX = boxX + boxW + Math.round(0.3 * INCH);
        const figW = SLIDE_W - figX - Math.round(0.6 * INCH);
        shapes.push(rectShapeXml(shapeId++, "AnsFigureCard", figX, boxY, figW, boxH, pal.cardBg, pal.border, true));
        const target = addMedia(aImg);
        const relId = `rIdImg${rels.length + 1}`;
        rels.push({ id: relId, type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", target });
        const fit = fitRect(aImg.width, aImg.height, figX + Math.round(0.2 * INCH), boxY + Math.round(0.3 * INCH), figW - Math.round(0.4 * INCH), boxH - Math.round(0.6 * INCH));
        shapes.push(pictureXml(shapeId++, "AnswerFigure", relId, fit.x, fit.y, fit.w, fit.h));
      }

      slides.push({ shapes, rels, notes: noteLines });
    }
  });

  // 写出幻灯片、备注与最小合法 OOXML 包结构
  const sldIdEntries: string[] = [];
  const presRelsEntries: string[] = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`,
  ];
  const contentOverrides: string[] = [
    `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>`,
    `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>`,
    `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>`,
    `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>`,
  ];

  slides.forEach((slide, idx) => {
    const n = idx + 1;
    const presRelId = `rId${n + 1}`;
    sldIdEntries.push(`<p:sldId id="${256 + n}" r:id="${presRelId}"/>`);
    presRelsEntries.push(`<Relationship Id="${presRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/>`);
    contentOverrides.push(`<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);

    files[`ppt/slides/slide${n}.xml`] = strToU8(wrapSlideXml(pal.bg, slide.shapes.join("\n")));
    const slideRels: string[] = [
      `<Relationship Id="rIdLayout" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
      ...slide.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`),
    ];
    if (slide.notes?.trim()) {
      slideRels.push(`<Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`);
      files[`ppt/notesSlides/notesSlide${n}.xml`] = strToU8(notesSlideXml(slide.notes));
      files[`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${n}.xml"/>
</Relationships>`);
      contentOverrides.push(`<Override PartName="/ppt/notesSlides/notesSlide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`);
    }
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slideRels.join("\n  ")}
</Relationships>`);
  });

  files["[Content_Types].xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  ${contentOverrides.join("\n  ")}
</Types>`);

  files["_rels/.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`);

  files["ppt/presentation.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${sldIdEntries.join("")}</p:sldIdLst>
  <p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`);

  files["ppt/_rels/presentation.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${presRelsEntries.join("\n  ")}
</Relationships>`);

  files["ppt/slideMasters/slideMaster1.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`);

  files["ppt/slideMasters/_rels/slideMaster1.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`);

  files["ppt/slideLayouts/slideLayout1.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>`);

  files["ppt/slideLayouts/_rels/slideLayout1.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`);

  files["ppt/theme/theme1.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="SeventhDew">
  <a:themeElements>
    <a:clrScheme name="SkyBlue">
      <a:dk1><a:srgbClr val="1F2D3D"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="163A63"/></a:dk2><a:lt2><a:srgbClr val="F4F9FF"/></a:lt2>
      <a:accent1><a:srgbClr val="3B8AD9"/></a:accent1><a:accent2><a:srgbClr val="2E7D6F"/></a:accent2>
      <a:accent3><a:srgbClr val="E6A23C"/></a:accent3><a:accent4><a:srgbClr val="6EC1F8"/></a:accent4>
      <a:accent5><a:srgbClr val="7A6FF0"/></a:accent5><a:accent6><a:srgbClr val="E56B6F"/></a:accent6>
      <a:hlink><a:srgbClr val="2B7DE9"/></a:hlink><a:folHlink><a:srgbClr val="5C738B"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Jianti"><a:majorFont><a:latin typeface="Microsoft YaHei"/><a:ea typeface="PingFang SC"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Microsoft YaHei"/><a:ea typeface="PingFang SC"/><a:cs typeface=""/></a:minorFont></a:fontScheme>
    <a:fmtScheme name="Jianti"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>`);

  const bytes = zipSync(files, { level: 6 });
  return { bytes, slideCount: slides.length };
}
