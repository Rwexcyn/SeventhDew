import { buildPaperPptx, type PptxTheme } from "../../../../../lib/pptx-export";
import { loadPptxQuestionImages, renderPptxFormulaBlocks } from "../../../../../lib/pptx-render-blocks";
import { getApprovedQuestions } from "../../../../../lib/question-repository";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";

function safeFilename(value: string) {
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 80);
  return cleaned || "slides";
}

/**
 * POST /api/exports/pptx
 * 直接把题库勾选题目、选题篮或错题本题目一键导出为 16:9 高清讲题 PPTX 课件。
 */
export async function POST(request: Request) {
  const parsed = await readJsonPayload<{
    ids?: unknown;
    title?: unknown;
    subtitle?: unknown;
    theme?: unknown;
    includeAnalysisSlides?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;
  const ids = Array.isArray(parsed.value.ids)
    ? parsed.value.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 60)
    : [];
  if (!ids.length) return Response.json({ error: "请先选择要导出课件的题目" }, { status: 400 });

  const ownerId = requestOwner(request);
  const questions = await getApprovedQuestions(ownerId, ids);
  if (!questions.length) return Response.json({ error: "未找到可导出的题目" }, { status: 404 });

  const title = typeof parsed.value.title === "string" && parsed.value.title.trim() ? parsed.value.title.trim() : "课堂讲题课件";
  const subtitle = typeof parsed.value.subtitle === "string" ? parsed.value.subtitle.trim() : "";
  const theme: PptxTheme = parsed.value.theme === "chalkboard" ? "chalkboard" : "sky";
  const includeAnalysisSlides = parsed.value.includeAnalysisSlides !== false;

  try {
    const images = await loadPptxQuestionImages(questions, includeAnalysisSlides);
    const renderedBlocks = await renderPptxFormulaBlocks(questions, images, { theme, includeAnalysisSlides });
    const result = buildPaperPptx({
      title,
      subtitle,
      theme,
      includeAnalysisSlides,
      questions,
      images,
      renderedBlocks,
    });
    const filename = `${safeFilename(title)}.pptx`;
    return new Response(result.bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "content-length": String(result.bytes.byteLength),
        "content-disposition": `attachment; filename="slides.pptx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[api] custom pptx export failed", error);
    return Response.json({ error: "PPTX 课件生成失败，请稍后重试" }, { status: 500 });
  }
}
