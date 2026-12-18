import { buildPaperPptx, type PptxTheme } from "../../../../../../lib/pptx-export";
import { loadPptxQuestionImages, renderPptxFormulaBlocks } from "../../../../../../lib/pptx-render-blocks";
import { getPaperData } from "../../../../../../lib/question-repository";
import { requestOwner } from "../../../../../../lib/server";

function safeFilename(value: string) {
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 80);
  return cleaned || "slides";
}

export async function GET(request: Request, context: { params: Promise<{ paperId: string }> }) {
  const { paperId } = await context.params;
  const paper = await getPaperData(paperId, requestOwner(request));
  if (!paper) return Response.json({ error: "试卷不存在" }, { status: 404 });
  if (!paper.questions.length) return Response.json({ error: "试卷里还没有题目" }, { status: 400 });

  const url = new URL(request.url);
  const theme: PptxTheme = url.searchParams.get("theme") === "chalkboard" ? "chalkboard" : "sky";
  const includeAnalysisSlides = url.searchParams.get("answers") !== "0";

  try {
    const images = await loadPptxQuestionImages(paper.questions, includeAnalysisSlides);
    const renderedBlocks = await renderPptxFormulaBlocks(paper.questions, images, { theme, includeAnalysisSlides });
    const result = buildPaperPptx({
      title: paper.title,
      subtitle: paper.subtitle,
      theme,
      includeAnalysisSlides,
      questions: paper.questions,
      images,
      renderedBlocks,
    });
    const filename = `${safeFilename(paper.title)}-${theme === "chalkboard" ? "黑板课件" : "讲题课件"}.pptx`;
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
    console.error("[api] pptx export failed", error);
    return Response.json({ error: "PPTX 课件生成失败，请稍后重试" }, { status: 500 });
  }
}
