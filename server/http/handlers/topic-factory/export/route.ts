import { zipSync } from "fflate";
import sharp from "sharp";
import { renderFigureSvg } from "../../../../../lib/figure-vector";
import { getFile } from "../../../../../lib/file-storage";
import { buildPaperPptx, type PptxTheme } from "../../../../../lib/pptx-export";
import { loadPptxQuestionImages, renderPptxFormulaBlocks } from "../../../../../lib/pptx-render-blocks";
import { getApprovedQuestions } from "../../../../../lib/question-repository";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { requestOwner } from "../../../../../lib/server";
import { buildTopicExportBundleInput, type TopicMotherGroup } from "../../../../../lib/topic-factory";
import type { QuestionWithSource } from "../../../../../lib/types";
import { buildPaperDocx, type WordImage } from "../../../../../lib/word-export";

function safeFilename(value: string) {
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 72);
  return cleaned || "micro-topic";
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

async function loadWordImagesForQuestions(questions: QuestionWithSource[], includeAnswerAssets: boolean) {
  const images = new Map<string, WordImage>();
  const assets = questions.flatMap((q) => q.assets.filter((a) => includeAnswerAssets || a.role !== "answer"));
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
  return images;
}

type ExportPayload = {
  title?: unknown;
  subtitle?: unknown;
  knowledgeSummary?: unknown;
  thinkingSteps?: unknown;
  pitfalls?: unknown;
  motherGroups?: unknown;
  format?: unknown;
  pptxTheme?: unknown;
};

function stringArray(value: unknown, maxItems = 20): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

function parseMotherGroups(raw: unknown): TopicMotherGroup[] {
  if (!Array.isArray(raw)) return [];
  const groups: TopicMotherGroup[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.motherId !== "string" || !rec.motherId.trim()) continue;
    const variationIds = Array.isArray(rec.variationIds)
      ? rec.variationIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0).slice(0, 6)
      : [];
    const tip = typeof rec.tip === "string" ? rec.tip.trim().slice(0, 500) : undefined;
    groups.push({ motherId: rec.motherId.trim(), variationIds, tip });
  }
  return groups;
}

export async function POST(request: Request) {
  const parsed = await readJsonPayload<ExportPayload>(request);
  if (!parsed.ok) return parsed.response;

  const motherGroups = parseMotherGroups(parsed.value.motherGroups);
  if (!motherGroups.length) {
    return Response.json({ error: "请先在微专题中编排至少一道母题" }, { status: 400 });
  }

  const allIds = Array.from(
    new Set(motherGroups.flatMap((g) => [g.motherId, ...g.variationIds])),
  ).slice(0, 60);

  const ownerId = requestOwner(request);
  const questions = await getApprovedQuestions(ownerId, allIds);
  if (!questions.length) {
    return Response.json({ error: "未找到可导出的已入库题目" }, { status: 404 });
  }
  const questionsById = new Map(questions.map((q) => [q.id, q]));

  const title = typeof parsed.value.title === "string" && parsed.value.title.trim()
    ? parsed.value.title.trim().slice(0, 80)
    : "高考数学微专题讲义";
  const subtitle = typeof parsed.value.subtitle === "string" ? parsed.value.subtitle.trim().slice(0, 120) : "";
  const knowledgeSummary = stringArray(parsed.value.knowledgeSummary);
  const thinkingSteps = stringArray(parsed.value.thinkingSteps);
  const pitfalls = stringArray(parsed.value.pitfalls);
  const format = parsed.value.format === "student-docx" ||
    parsed.value.format === "teacher-docx" ||
    parsed.value.format === "pptx" ||
    parsed.value.format === "bundle-zip"
    ? parsed.value.format
    : "bundle-zip";
  const pptxTheme: PptxTheme = parsed.value.pptxTheme === "chalkboard" ? "chalkboard" : "sky";

  const studentPlan = buildTopicExportBundleInput({
    title,
    subtitle,
    knowledgeSummary,
    thinkingSteps,
    pitfalls,
    motherGroups,
    questionsById,
    includeAnswers: false,
  });

  if (!studentPlan.orderedQuestions.length) {
    return Response.json({ error: "编排中的母题不存在或无权限导出" }, { status: 404 });
  }

  const teacherPlan = buildTopicExportBundleInput({
    title,
    subtitle,
    knowledgeSummary,
    thinkingSteps,
    pitfalls,
    motherGroups,
    questionsById,
    includeAnswers: true,
  });

  const baseName = safeFilename(title);
  const pptxGuideSections = [
    ...(knowledgeSummary.length ? [{ title: "核心知识与二级结论", items: knowledgeSummary }] : []),
    ...(thinkingSteps.length ? [{ title: "解题思路拆解", items: thinkingSteps }] : []),
    ...(pitfalls.length ? [{ title: "高频易错提醒", items: pitfalls }] : []),
  ];
  const pptxQuestionLabels = new Map<string, string>();
  teacherPlan.motherGroups.forEach((group, gIdx) => {
    pptxQuestionLabels.set(group.motherId, `例 ${gIdx + 1}`);
    group.variationIds.forEach((vid, vIdx) => {
      pptxQuestionLabels.set(vid, `变式 ${gIdx + 1}-${vIdx + 1}`);
    });
  });

  try {
    if (format === "student-docx") {
      const images = await loadWordImagesForQuestions(studentPlan.orderedQuestions, false);
      const docx = await buildPaperDocx({
        title: `${studentPlan.title}（学生学案）`,
        subtitle: studentPlan.subtitle,
        questions: studentPlan.orderedQuestions,
        settings: studentPlan.settings,
        includeAnswers: false,
        images,
      });
      const filename = `${baseName}-学生学案.docx`;
      return new Response(docx.bytes as Uint8Array<ArrayBuffer>, {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "content-length": String(docx.bytes.byteLength),
          "content-disposition": `attachment; filename="student-handout.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }

    if (format === "teacher-docx") {
      const images = await loadWordImagesForQuestions(teacherPlan.orderedQuestions, true);
      const docx = await buildPaperDocx({
        title: `${teacherPlan.title}（教师讲义）`,
        subtitle: teacherPlan.subtitle,
        questions: teacherPlan.orderedQuestions,
        settings: teacherPlan.settings,
        includeAnswers: true,
        images,
      });
      const filename = `${baseName}-教师讲义.docx`;
      return new Response(docx.bytes as Uint8Array<ArrayBuffer>, {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "content-length": String(docx.bytes.byteLength),
          "content-disposition": `attachment; filename="teacher-handout.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }

    if (format === "pptx") {
      const images = await loadPptxQuestionImages(teacherPlan.orderedQuestions, true);
      const renderedBlocks = await renderPptxFormulaBlocks(teacherPlan.orderedQuestions, images, {
        theme: pptxTheme,
        includeAnalysisSlides: true,
      });
      const pptx = buildPaperPptx({
        title: teacherPlan.title,
        subtitle: teacherPlan.subtitle,
        theme: pptxTheme,
        includeAnalysisSlides: true,
        questions: teacherPlan.orderedQuestions,
        images,
        renderedBlocks,
        guideSections: pptxGuideSections,
        questionLabels: pptxQuestionLabels,
      });
      const filename = `${baseName}-课堂课件.pptx`;
      return new Response(pptx.bytes as Uint8Array<ArrayBuffer>, {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "content-length": String(pptx.bytes.byteLength),
          "content-disposition": `attachment; filename="topic-slides.pptx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }

    // bundle-zip: 一次打包「学生学案 Word + 教师讲义 Word + 课堂讲评 PPT」三件套！
    const [wordImages, pptxImages] = await Promise.all([
      loadWordImagesForQuestions(teacherPlan.orderedQuestions, true),
      loadPptxQuestionImages(teacherPlan.orderedQuestions, true),
    ]);
    const [studentDocx, teacherDocx, renderedBlocks] = await Promise.all([
      buildPaperDocx({
        title: `${studentPlan.title}（学生学案）`,
        subtitle: studentPlan.subtitle,
        questions: studentPlan.orderedQuestions,
        settings: studentPlan.settings,
        includeAnswers: false,
        images: wordImages,
      }),
      buildPaperDocx({
        title: `${teacherPlan.title}（教师讲义）`,
        subtitle: teacherPlan.subtitle,
        questions: teacherPlan.orderedQuestions,
        settings: teacherPlan.settings,
        includeAnswers: true,
        images: wordImages,
      }),
      renderPptxFormulaBlocks(teacherPlan.orderedQuestions, pptxImages, {
        theme: pptxTheme,
        includeAnalysisSlides: true,
      }),
    ]);
    const pptx = buildPaperPptx({
      title: teacherPlan.title,
      subtitle: teacherPlan.subtitle,
      theme: pptxTheme,
      includeAnalysisSlides: true,
      questions: teacherPlan.orderedQuestions,
      images: pptxImages,
      renderedBlocks,
      guideSections: pptxGuideSections,
      questionLabels: pptxQuestionLabels,
    });

    const zipBytes = zipSync(
      {
        [`01-${baseName}-学生学案.docx`]: studentDocx.bytes,
        [`02-${baseName}-教师讲义(含解析细目表).docx`]: teacherDocx.bytes,
        [`03-${baseName}-课堂讲评课件.pptx`]: pptx.bytes,
      },
      { level: 6 },
    );

    const zipFilename = `${baseName}-微专题三件套.zip`;
    return new Response(zipBytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": "application/zip",
        "content-length": String(zipBytes.byteLength),
        "content-disposition": `attachment; filename="micro-topic-bundle.zip"; filename*=UTF-8''${encodeURIComponent(zipFilename)}`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[api] topic-factory export failed", error);
    return Response.json({ error: "微专题讲义导出失败，请稍后重试" }, { status: 500 });
  }
}
