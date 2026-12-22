import { requestEducationScope } from "../../../../../lib/education-scope";
import { getApprovedQuestions } from "../../../../../lib/question-repository";
import { requestOwner } from "../../../../../lib/server";
import {
  autoGroupMothersAndVariations,
  findMicroTopicBlueprint,
  GAOKAO_MICRO_TOPICS,
  matchQuestionsForTopic,
} from "../../../../../lib/topic-factory";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const topicId = url.searchParams.get("topicId") ?? "";
    const tag = url.searchParams.get("tag") ?? "";
    const query = url.searchParams.get("q") ?? "";
    const scope = requestEducationScope(request);
    const ownerId = requestOwner(request);

    const allQuestions = await getApprovedQuestions(ownerId, undefined, scope);
    const blueprint = findMicroTopicBlueprint(topicId || tag);
    const matched = matchQuestionsForTopic(allQuestions, {
      blueprint: topicId ? blueprint : null,
      tag,
      query,
    }).slice(0, 120);

    const suggestedGroups = autoGroupMothersAndVariations(matched, {
      maxMothers: 4,
      autoPairSimilar: true,
    });

    // Compute live match counts for each Gaokao preset card
    const topicCounts = GAOKAO_MICRO_TOPICS.map((bp) => ({
      id: bp.id,
      count: matchQuestionsForTopic(allQuestions, { blueprint: bp }).length,
    }));

    const availableTags = Array.from(
      new Set(allQuestions.flatMap((q) => q.tags).filter((t) => !/^(课程标准|地区|教材)·/.test(t))),
    ).sort((a, b) => a.localeCompare(b, "zh-CN"));

    return Response.json(
      {
        totalInScope: allQuestions.length,
        blueprint,
        topics: GAOKAO_MICRO_TOPICS,
        topicCounts,
        availableTags,
        candidates: matched,
        suggestedGroups,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "微专题候选题目读取失败" },
      { status: 500 },
    );
  }
}
