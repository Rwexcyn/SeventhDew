/**
 * 试卷与答案解析的配对。
 *
 * 场景：老师手上常常是「原卷.pdf」+「2026年4月温州二模全解析.docx」两个文件。
 * 解析文件没有题框，直接走「识别题目」必然失败；正确做法是把它挂到原卷上，
 * 之后按题号把答案填进题目里。
 */

export type DocumentRole = "paper" | "answer";

// 老师通常「原卷 + 解析」两份都上传：原卷是纯题目，解析是带答案的（无论叫
// 「答案」「参考答案」「小题解析」「全解析」还是「解析」）。所以：
// 含答案/解析类关键词 → 解析；不含 → 原卷。标题判不出再由内容兜底。
const ANSWER_HINTS = /(参考答案|答案解析|答案详解|答案|评分标准|答题卡|纯答案|小题解析|全解析|含解析|详解|解析)/;

// 「明确是卷」的标题词：用于判断标题是否「中性」（既无答案词也无卷词）。
// 中性标题才需要看内容兜底。
const PAPER_HINTS = /(试卷|原卷|试题|测验|练习|卷|联考|模拟|一模|二模|三模|模考|统考|调研|月考|周考|单元|测评|评估)/;

/**
 * 判定文档角色（只看标题）：
 * - 含「答案 / 解析 / 全解析 / 参考答案 / 评分标准 / 答题卡」等 → 解析（answer）
 * - 不含这些关键词（纯题目卷）→ 原卷（paper）
 */
export function roleFromName(name: string): DocumentRole {
  return ANSWER_HINTS.test(name) ? "answer" : "paper";
}

/**
 * 标题是否「中性」：既没有答案/解析词，也没有明确的卷词。
 * 中性标题无法靠标题判定，需要看内容兜底。
 */
/**
 * 从文档标题提取四位年份（如「2026年4月温州二模」→ 2026）。
 * 优先匹配「YYYY年」或「YYYY届」，否则取标题里出现的第一个四位年份。
 * 没有则返回 null。
 */
export function yearFromTitle(name: string): string | null {
  const match = name.match(/(20\d{2})(?:年|届)/) ?? name.match(/(19\d{2}|20\d{2})/);
  return match ? match[1] : null;
}

/** 去掉「答案/解析/全解析/试卷/试题」等词，得到用于比对的卷名（归一化 key） */
export function paperTitleKey(name: string): string {
  return name
    .replace(/\.[a-z0-9]+$/i, "")
    // 「真题」必须算噪声：文件夹常叫「XX真题」，而里面的文件叫「XX试卷」，
    // 两边若不归一就会裂成两个套（一个只有原卷、一个只有解析）。
    .replace(/(参考答案|答案解析|答案详解|答案|全解析|含解析|小题解析|解析|详解|解答|评分标准|答题卡|纯答案|试卷|试题|原卷|测试卷|测验卷|真题|模拟卷|模拟测试)/g, "")
    .replace(/[\s_\-—()（）【】\[\]·]/g, "")
    .toLowerCase();
}

/**
 * 从文档标题生成试卷库里「套」的显示名：去掉扩展名，再去掉答案/解析/试卷类后缀词，
 * 得到的干净卷名作为套名（如「2026年6月丽水市高一期末」）。
 */
export function paperSetName(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, "").trim();
  // 不能只去掉「结尾」的后缀：像「…大题汇总试题(三角函数篇)」「…大题汇总解析(三角函数篇)」，
  // 关键词卡在括号前面，只处理结尾会让两份文件得到两个不同的套名，从而裂成两套。
  // 这里改成全局去掉，并清掉因此产生的空括号。
  const cleaned = base
    .replace(/(参考答案|答案解析|答案详解|答案|全解析|含解析|小题解析|解析|详解|解答|评分标准|答题卡|纯答案)/g, "")
    .replace(/(试卷|试题|原卷|测试卷|测验卷|真题|模拟卷|模拟测试)/g, "")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/[-—_·]{2,}/g, "-")
    .trim();
  return cleaned || base;
}

/**
 * 文件夹导入时决定一份文档属于哪套：
 * - 文件在子文件夹里 → 用它的直接父文件夹名（每个子文件夹各一套）；
 * - 文件直接在选中的文件夹里 → 用选中的文件夹名（整个文件夹一套）；
 * - 没有相对路径（单文件选择）→ 回退到按文件名生成套名。
 */
export function folderSetName(relativeParts: string[], fileName: string): string {
  const parts = relativeParts.filter(Boolean);
  // 有些老师会再按角色分一层：「XX二模/原卷/试卷.pdf」「XX二模/解析/答案.pdf」。
  // 这一层不是套，继续往上取到真正的考试文件夹。
  const roleFolder = /^(原卷|试卷|试题|真题|解析|答案|参考答案|全解析|答案与解析|解析与答案)$/;
  if (parts.length > 2) {
    const parent = parts[parts.length - 2];
    if (roleFolder.test(parent) && parts.length >= 3) return parts[parts.length - 3] || parent;
    return parent || parts[0] || paperSetName(fileName);
  }
  if (parts.length === 2) return parts[0] || paperSetName(fileName);
  return paperSetName(fileName);
}

function bigrams(value: string): Set<string> {
  const set = new Set<string>();
  for (let index = 0; index < value.length - 1; index += 1) set.add(value.slice(index, index + 2));
  return set;
}

/** 两个卷名的相似度（0-1），用二元组重叠率，中文标题够用 */
export function titleSimilarity(left: string, right: string): number {
  const a = bigrams(paperTitleKey(left));
  const b = bigrams(paperTitleKey(right));
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  return (2 * shared) / (a.size + b.size);
}

export type PairCandidate = { id: string; name: string; score: number };

/** 从候选原卷里挑出最可能的那几份（按相似度排序，过滤低分） */
export function rankPaperCandidates(answerName: string, papers: Array<{ id: string; name: string }>, limit = 3): PairCandidate[] {
  return papers
    .map((paper) => ({ ...paper, score: titleSimilarity(answerName, paper.name) }))
    .filter((paper) => paper.score >= 0.45)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
}
