import "server-only";
import { ensureDatabase } from "../db/bootstrap";
import { createManualQuestion } from "../server/services/question-review";
import { isEducationStage, type EducationStage } from "./education-taxonomy";
import { difficultyLabels, typeLabels } from "./question-labels";
import { getApprovedQuestions } from "./question-repository";
import {
  normalizeDifficulty,
  normalizeQuestionType,
  parseStudioCandidatesJson,
  type StudioDifficulty,
} from "./question-studio";
import { runSandboxedPythonVerify } from "./python-math-verifier";
import { getTagCatalog } from "./tag-catalog";
import { resolveTeachingSkill } from "./teaching-skills";
import { callTextModel } from "./text-model";
import type { QuestionDifficulty, QuestionType, QuestionWithSource } from "./types";
import { withVariationRetry } from "./variation-retry";

export type GapSlotRequest = {
  slotNumber: number;
  type: QuestionType;
  score: number;
  targetDifficulty: QuestionDifficulty;
  targetTag: string;
};

const DIFF_TO_STUDIO: Record<QuestionDifficulty, StudioDifficulty> = {
  easy: "基础",
  medium: "中档",
  hard: "拔高",
  challenge: "压轴",
};

const STUDIO_TO_DB_DIFF: Record<StudioDifficulty, QuestionDifficulty> = {
  基础: "easy",
  中档: "medium",
  拔高: "hard",
  压轴: "challenge",
};

function defaultGradeForStage(stage: EducationStage): string {
  if (stage === "primary") return "六年级";
  if (stage === "middle") return "九年级";
  return "高三";
}

/**
 * 第二阶段（缺口考点 AI 补题）：
 * 按整卷命题大师识别出的缺口题位（题号、题型、分值、目标难度、目标考点），
 * 分批调用命题模型 + Python 沙盒验算生成高质量补缺试题，并自动作为已审核原创题入库，
 * 返回 `{ slotNumber, question }[]` 直接嵌入整卷对应题位。
 */
export async function fillMasterPaperGapsWithAi(
  ownerId: string,
  input: {
    subject?: string;
    stage?: string;
    grade?: string;
    paperTitle?: string;
    profileId?: string;
    gaps: GapSlotRequest[];
  },
): Promise<{
  filled: Array<{
    slotNumber: number;
    question: QuestionWithSource;
    pythonVerified: boolean;
  }>;
}> {
  await ensureDatabase();
  const subject = input.subject?.trim() || "数学";
  const stage: EducationStage = isEducationStage(input.stage) ? input.stage : "high";
  const grade = input.grade?.trim() || defaultGradeForStage(stage);
  const gaps = (input.gaps ?? []).slice(0, 19);
  if (!gaps.length) return { filled: [] };

  const allowedTags = (await getTagCatalog(ownerId, subject, stage)).map((item) => item.name);
  const teachingSkill = await resolveTeachingSkill(ownerId, subject, grade);

  // Batch gaps in chunks of up to 4 questions per LLM call to keep output tokens reliable & fast
  const BATCH_SIZE = 4;
  const createdEntries: Array<{ slotNumber: number; questionId: string; pythonVerified: boolean }> = [];

  for (let offset = 0; offset < gaps.length; offset += BATCH_SIZE) {
    const chunk = gaps.slice(offset, offset + BATCH_SIZE);
    const slotDescriptions = chunk.map((g, idx) =>
      `槽位 ${idx + 1}（全卷第 ${g.slotNumber} 题）：题型=${typeLabels[g.type]}("${g.type}")，分值=${g.score}分，目标难度=${difficultyLabels[g.targetDifficulty]}("${DIFF_TO_STUDIO[g.targetDifficulty]}")，指定核心考点=「${g.targetTag}」`,
    ).join("\n");

    const prompt = [
      `正在组编一套标准试卷《${input.paperTitle?.trim() || `${grade}${subject}标准模拟卷`}》，以下 ${chunk.length} 个题位在本地题库中存在考点或题型缺口，请你按各槽位指定的【题型、目标难度、核心考点】逐一定制原创好题：`,
      slotDescriptions,
      "硬性命题规范：",
      `1. 严格按上述顺序输出 ${chunk.length} 道题，每题条件自足、无歧义、答案唯一准确（不要引用未给出的外部图形）。`,
      "2. 单选题(single)/多选题(multiple)必须提供 4 个选项 A–D；填空题(fill)/解答题(answer)的 options 必须为空数组 []。",
      "3. 数学公式统一采用标准 LaTeX（行内 `$...$`，独立公式 `$$...$$`）。",
      "4. 可数值/代数验证的题目请提供简短纯 Python 验算断言 `verifyCode`（仅用 `math`/`Fraction`/`Decimal`/`statistics`/`itertools`，用 `assert` 校验答案；禁止 `os`/`sys`/`open`/`eval`/`__`）。",
      `5. tags 优先包含该槽位指定考点，并可从目录补充 1 个关联标签：${allowedTags.slice(0, 35).join("、")}`,
      '只返回严格 JSON：{"questions":[{"stem":"","type":"single|multiple|fill|answer","options":[{"key":"A","content":""}],"answer":"","analysis":"","difficulty":"基础|中档|拔高|压轴","tags":[""],"designNote":"","verifyCode":null}]}。',
    ].join("\n");

    const response = await withVariationRetry(() => callTextModel({
      ownerId,
      profileId: input.profileId || undefined,
      purpose: "studio_generation",
      jsonMode: true,
      maxOutputTokens: 6000,
      temperature: 0.32,
      system: `你是资深${grade}${subject}高考/中考整卷命题大师。请严格按照每个缺口题位要求的题型、考点和难度梯度命制严谨、可直接印卷的试题。`,
      text: `${teachingSkill.content}\n${prompt}`,
      minimumTimeoutMs: 180_000,
    }));

    const drafts = parseStudioCandidatesJson(response.content, {
      type: chunk[0].type,
      difficulty: DIFF_TO_STUDIO[chunk[0].targetDifficulty],
      tags: [chunk[0].targetTag],
      allowedTags: undefined,
      maxCount: chunk.length,
    });

    for (let i = 0; i < Math.min(chunk.length, drafts.length); i++) {
      const slot = chunk[i];
      const draft = drafts[i];
      // Force slot's exact type if model drifted (unless options missing on choice)
      const normalizedType = (slot.type === "single" || slot.type === "multiple")
        ? (draft.options.length >= 2 ? slot.type : normalizeQuestionType(draft.type, slot.type))
        : slot.type;
      const pyRes = await runSandboxedPythonVerify(draft.verifyCode);
      const studioDiff = normalizeDifficulty(draft.difficulty, DIFF_TO_STUDIO[slot.targetDifficulty]);
      const dbDifficulty = STUDIO_TO_DB_DIFF[studioDiff] ?? slot.targetDifficulty;
      const mergedTags = Array.from(new Set([slot.targetTag, ...draft.tags])).filter(Boolean).slice(0, 4);

      const noteLines = [
        `整卷智能命题大师 · 缺口考点 AI 补题（全卷第 ${slot.slotNumber} 题 · #${slot.targetTag}${pyRes.status === "passed" ? " · Python 验算通过" : ""}）`,
        draft.designNote ? `命题立意：${draft.designNote}` : "",
      ].filter(Boolean);

      const created = await createManualQuestion(ownerId, {
        subject,
        grade,
        type: normalizedType,
        difficulty: dbDifficulty,
        stem: draft.stem.trim(),
        options: normalizedType === "single" || normalizedType === "multiple" ? draft.options : [],
        answer: draft.answer.trim(),
        analysis: draft.analysis.trim(),
        tags: mergedTags,
        teacherNote: noteLines.join("\n").slice(0, 800),
        sourceLabel: `整卷命题大师 AI 补题 · ${grade}${subject}`,
      });

      const questionId = (created.body as { question?: { id?: string } }).question?.id;
      if (created.status < 400 && questionId) {
        createdEntries.push({
          slotNumber: slot.slotNumber,
          questionId,
          pythonVerified: pyRes.status === "passed",
        });
      }
    }
  }

  if (!createdEntries.length) return { filled: [] };
  const hydrated = await getApprovedQuestions(ownerId, createdEntries.map((e) => e.questionId));
  const byId = new Map(hydrated.map((q) => [q.id, q]));

  return {
    filled: createdEntries
      .map((entry) => {
        const q = byId.get(entry.questionId);
        if (!q) return null;
        return {
          slotNumber: entry.slotNumber,
          question: q,
          pythonVerified: entry.pythonVerified,
        };
      })
      .filter((x): x is { slotNumber: number; question: QuestionWithSource; pythonVerified: boolean } => Boolean(x)),
  };
}
