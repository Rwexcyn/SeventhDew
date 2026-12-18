import { randomUUID } from "node:crypto";
import { sqliteTransaction } from "../../../../../db";
import { ensureDatabase } from "../../../../../db/bootstrap";
import { defaultHandoutConfig, defaultPaperStyle, type PaperSettings } from "../../../../../lib/paper-templates";
import { getApprovedQuestions } from "../../../../../lib/question-repository";
import { readJsonPayload } from "../../../../../lib/request-payload";
import { now, requestOwner } from "../../../../../lib/server";
import { buildRemedialPlan } from "../../../../../lib/wrong-book";

/**
 * POST /api/wrong-book/remedial
 * 基于高频错题自动匹配题库同型/变式题，并可选一键保存为「错题二次过关卷」直接打开组卷页。
 */
export async function POST(request: Request) {
  await ensureDatabase();
  const parsed = await readJsonPayload<{
    ids?: unknown;
    title?: unknown;
    perQuestion?: unknown;
    includeOriginals?: unknown;
    createPaper?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  const ids = Array.isArray(parsed.value.ids)
    ? parsed.value.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 30)
    : [];
  if (!ids.length) return Response.json({ error: "请先勾选高频错题" }, { status: 400 });

  const ownerId = requestOwner(request);
  const perQuestion = Number(parsed.value.perQuestion) || 1;
  const includeOriginals = parsed.value.includeOriginals !== false;
  const createPaper = Boolean(parsed.value.createPaper);

  try {
    const plan = await buildRemedialPlan(ownerId, ids, { perQuestion, includeOriginals });
    const finalIds = plan.recommendedIds.length ? plan.recommendedIds : ids;
    if (!createPaper) {
      return Response.json({ ...plan, finalIds });
    }

    const questions = await getApprovedQuestions(ownerId, finalIds);
    if (!questions.length) return Response.json({ error: "未能匹配到可用题目" }, { status: 400 });

    const paperId = randomUUID();
    const title = typeof parsed.value.title === "string" && parsed.value.title.trim()
      ? parsed.value.title.trim().slice(0, 120)
      : "错题二次过关卷";
    const matchedCount = Math.max(0, questions.length - (includeOriginals ? ids.length : 0));
    const subtitle = `针对 ${ids.length} 道高频错题${matchedCount > 0 ? ` · 智能配齐 ${matchedCount} 道同型巩固题` : ""}`;
    const timestamp = now();

    const settings: PaperSettings = {
      templateId: "preset-handout",
      subject: questions[0]?.source.subject || "数学",
      stage: "high",
      showAnswers: false,
      layoutMode: "handout",
      handout: {
        ...defaultHandoutConfig,
        knowledgeSummary: "请重点复盘本次考试高频错题的审题切入点与易错细节，独立完成对应巩固题。",
        groupVariations: true,
        includeTeacherNotes: true,
        includeBlueprint: true,
        workingLines: 5,
      },
      answerSpaces: {},
      assetLayouts: {},
      sections: [
        {
          id: "remedial-section",
          title: "一、高频错题回炉与同型过关",
          scoreDetail: `共 ${questions.length} 题`,
          acceptedTypes: ["single", "multiple", "fill", "answer"],
          defaultScore: 5,
          questionIds: questions.map((q) => q.id),
        },
      ],
      notice: "独立完成二次过关，订正后请用红笔写下易错提醒。",
      infoFields: ["班级", "姓名", "日期"],
      compact: false,
      style: { ...defaultPaperStyle, headerStyle: "minimal", headerDivider: "single", noticeStyle: "plain", scoreStyle: "hidden" },
    };

    sqliteTransaction((tx) => {
      tx.prepare(
        `INSERT INTO papers (id, owner_id, title, subtitle, settings_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(paperId, ownerId, title, subtitle, JSON.stringify(settings), timestamp, timestamp);
      const insertItem = tx.prepare("INSERT INTO paper_items (paper_id, question_id, position, score) VALUES (?, ?, ?, ?)");
      questions.forEach((q, idx) => insertItem.run(paperId, q.id, idx, q.type === "answer" ? 12 : 5));
    });

    return Response.json({ paperId, title, count: questions.length, matchedCount, pairs: plan.pairs });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "生成二次过关卷失败" }, { status: 500 });
  }
}
