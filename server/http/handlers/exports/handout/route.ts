import sharp from "sharp";
import { renderFigureSvg } from "../../../../../lib/figure-vector";
import { getFile } from "../../../../../lib/file-storage";
import { defaultHandoutConfig, defaultPaperStyle, type PaperSettings } from "../../../../../lib/paper-templates";
import { getApprovedQuestions } from "../../../../../lib/question-repository";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import { buildPaperDocx, type WordImage } from "../../../../../lib/word-export";

function safeFilename(value: string) {
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 80);
  return cleaned || "handout";
}

async function loadWordImage(key: string): Promise<WordImage | null> {
  try {
    const bytes = await getFile(key);
    const meta = await sharp(bytes).metadata();
    if (!meta.width || !meta.height) return null;
    if (meta.format === "jpeg") return { data: bytes, type: "jpg", width: meta.width, height: meta.height };
    if (meta.format === "png") return { data: bytes, type: "png", width: meta.width, height: meta.height };
    return { data: await sharp(bytes).png().toBuffer(), type: "png", width: meta.width, height: meta.height };
  } catch {
    return null;
  }
}

/**
 * POST /api/exports/handout
 * 一键导出 A4 专属错题巩固单 / 专题学案 Word（含原生可编辑公式 + 矢量图 + 解题留白/教师解析）。
 */
export async function POST(request: Request) {
  const parsed = await readJsonPayload<{
    ids?: unknown;
    title?: unknown;
    subtitle?: unknown;
    includeAnswers?: unknown;
    knowledgeSummary?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;
  const ids = Array.isArray(parsed.value.ids)
    ? parsed.value.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 60)
    : [];
  if (!ids.length) return Response.json({ error: "请先选择要导出的题目" }, { status: 400 });

  const questions = await getApprovedQuestions(requestOwner(request), ids);
  if (!questions.length) return Response.json({ error: "未找到可导出的题目" }, { status: 404 });

  const title = typeof parsed.value.title === "string" && parsed.value.title.trim() ? parsed.value.title.trim() : "专属错题巩固单";
  const subtitle = typeof parsed.value.subtitle === "string" ? parsed.value.subtitle.trim() : `共 ${questions.length} 题 · 建议限时完成并红笔订正`;
  const includeAnswers = Boolean(parsed.value.includeAnswers);
  const knowledgeSummary = typeof parsed.value.knowledgeSummary === "string" ? parsed.value.knowledgeSummary.trim() : "";

  const settings: PaperSettings = {
    templateId: "preset-handout",
    subject: questions[0]?.source.subject || "数学",
    stage: "high",
    showAnswers: includeAnswers,
    layoutMode: "handout",
    handout: {
      ...defaultHandoutConfig,
      knowledgeSummary,
      groupVariations: true,
      includeTeacherNotes: includeAnswers,
      includeBlueprint: false,
      workingLines: 5,
    },
    answerSpaces: {},
    assetLayouts: {},
    sections: [
      {
        id: "wrong-handout",
        title: "错题重练与巩固",
        scoreDetail: "请先独立重做，再用红笔批注思路突破口",
        acceptedTypes: ["single", "multiple", "fill", "answer"],
        defaultScore: 0,
        questionIds: questions.map((q) => q.id),
      },
    ],
    notice: "1. 先遮住原解析独立重做；2. 写下卡壳步骤与易错提醒。",
    infoFields: ["班级", "姓名", "日期"],
    compact: false,
    style: {
      ...defaultPaperStyle,
      headerStyle: "minimal",
      headerDivider: "single",
      noticeStyle: "plain",
      questionGap: 6,
      sectionGap: 6,
      scoreStyle: "hidden",
    },
  };

  const images = new Map<string, WordImage>();
  const assets = questions.flatMap((q) => q.assets.filter((a) => !(a.role === "answer" && !includeAnswers)));
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(4, assets.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= assets.length) return;
      const asset = assets[idx];
      if (asset.vector) {
        try {
          const rendered = renderFigureSvg(asset.vector);
          const { data, info } = await sharp(Buffer.from(rendered.svg), { density: 288 }).png().toBuffer({ resolveWithObject: true });
          if (info.width && info.height) {
            images.set(asset.id, { data, type: "png", width: info.width, height: info.height });
            continue;
          }
        } catch {}
      }
      if (!asset.cropKey) continue;
      const img = await loadWordImage(asset.cropKey);
      if (img) images.set(asset.id, img);
    }
  }));

  try {
    const result = await buildPaperDocx({ title, subtitle, questions, settings, includeAnswers, images });
    const filename = `${safeFilename(title)}${includeAnswers ? "-解析版" : ""}.docx`;
    return new Response(result.bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-length": String(result.bytes.byteLength),
        "content-disposition": `attachment; filename="handout.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[api] handout export failed", error);
    return Response.json({ error: "巩固单导出失败，请稍后重试" }, { status: 500 });
  }
}
