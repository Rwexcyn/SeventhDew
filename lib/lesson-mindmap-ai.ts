import "server-only";
import { ensureDatabase } from "../db/bootstrap";
import { callTextModel } from "./text-model";
import { isEducationStage } from "./education-taxonomy";
import { parseLessonMindmapJson, type LessonMindmap } from "./lesson-mindmap";

const MINDMAP_SYSTEM_PROMPT = [
  "你是资深中小学数学特级教师兼教学设计专家。请围绕用户给出的新课课题，设计一张适合【上新课板书讲解】的思维导图 JSON。",
  "只输出一个合法 JSON 对象，不要 markdown 代码块之外的解释文字。",
  "JSON 结构：",
  `{
  "title": "课题名称",
  "chapter": "教材册别 · 章节（不确定可写 新课定制）",
  "subtitle": "一句话讲清本节主线（≤32字）",
  "grade": "七年级/八年级/九年级/高一/高二/高三",
  "root": {
    "label": "课题名称",
    "kind": "root",
    "summary": "用学生听得懂的话概括核心思想（≤60字）",
    "formula": "核心总公式，用 $...$ 包裹（可选）",
    "teachingCue": "课堂引入提问或板书建议（≤60字）",
    "searchTag": "对应的题库大标签（如 函数性质/三角函数/立体几何/解析几何/椭圆/导数/数列/统计与概率）",
    "searchKeywords": ["关键词1", "关键词2"],
    "examples": [],
    "children": [
      {
        "label": "分支标题（≤12字）",
        "kind": "prereq|concept|property|method|pitfall",
        "summary": "精炼讲解（≤80字）",
        "formula": "核心公式，用 $...$ 包裹（可选）",
        "teachingCue": "讲解提示（可选）",
        "searchTag": "对应标签",
        "searchKeywords": ["关键词"],
        "examples": [
          {
            "title": "短标题",
            "stem": "贴合新课入门的简洁例题，公式用 $...$ 包裹",
            "answer": "准确简短答案",
            "usageTip": "一句话点拨：这个知识点在这道题里具体怎么用！",
            "analysis": "简明分步解答"
          }
        ],
        "children": []
      }
    ]
  }
}`,
  "要求：",
  "1. 顶层 children 严格按教学逻辑安排 4~5 个分支：前置旧知(prereq) → 核心概念(concept) → 性质定理(property) → 题型方法(method) → 易错警示(pitfall)。",
  "2. 至少 3 个分支配有 1 道高质量且计算绝对正确的入门示范例题（examples），usageTip 必须明确说明“怎么用这个知识点”。",
  "3. 所有数学表达式严格使用合法 LaTeX 并用单个 $...$ 包裹；JSON 字符串内的反斜杠必须双转义（如 \\\\frac、\\\\sin）。",
].join("\n");

export async function generateLessonMindmapWithAi(input: {
  ownerId: string;
  topic: string;
  grade?: string;
  focus?: string;
  subject?: string;
  stage?: string;
  profileId?: string;
}): Promise<{ lesson: LessonMindmap; model?: string }> {
  const topic = input.topic.trim();
  if (!topic) throw new Error("请输入新课课题名称。");
  if (topic.length > 80) throw new Error("课题名称请控制在 80 字以内。");

  await ensureDatabase();
  const grade = input.grade?.trim() || (input.stage === "middle" ? "八年级" : "高一");
  const subject = input.subject?.trim() || "数学";

  const userPrompt = [
    `学段学科：${subject}（${grade}）`,
    `新课课题：${topic}`,
    input.focus?.trim() ? `老师重点要求：${input.focus.trim()}` : "请设计最适合新课 40 分钟讲解的清晰脉络与入门例题。",
    "请直接输出 JSON 对象。",
  ].join("\n");

  const result = await callTextModel({
    ownerId: input.ownerId,
    profileId: input.profileId,
    system: MINDMAP_SYSTEM_PROMPT,
    text: userPrompt,
    purpose: "lesson_mindmap_generate",
    jsonMode: true,
    maxOutputTokens: 4096,
    temperature: 0.4,
    minimumTimeoutMs: 45_000,
  });

  const parsedStage = isEducationStage(input.stage) ? input.stage : undefined;
  const lesson = parseLessonMindmapJson(result.content, topic, grade, parsedStage);
  return { lesson, model: result.profile.displayName || result.profile.model };
}
