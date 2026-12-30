/**
 * 试卷与答案解析的配对。
 *
 * 场景：老师手上常常是「原卷.pdf」+「2026年4月温州二模全解析.docx」两个文件。
 * 解析文件没有题框，直接走「识别题目」必然失败；正确做法是把它挂到原卷上，
 * 之后按题号把答案填进题目里。
 */

export type DocumentRole = "paper" | "answer";
export type DocumentNameKind = "pure_answer" | "combined" | "paper";

// 明确标明「无答案 / 无解析 / 学生版 / 空白卷」的文档一律按原卷处理，避免误判。
const EXPLICIT_NO_ANSWER_HINTS = /(无答案|无解析|不含答案|不含解析|不带答案|不带解析|空白卷|学生版|原卷版|纯试题|纯试卷)/i;

// 明确只能是原卷/专题卷的标题（含无答案/学生版，或历史上容易被「解析」「解答」子串误伤的「解析几何」「解答题」）。
const EXPLICIT_PAPER_ONLY_HINTS = /(无答案|无解析|不含答案|不含解析|不带答案|不带解析|空白卷|学生版|原卷版|纯试题|纯试卷|解析几何|解答题)/i;

/** 文件名明确指向纯原卷/专题卷（无答案、学生版、解析几何、解答题），即使曾被误标为解析也应纠回原卷。 */
export function isExplicitPaperOnlyName(name: string): boolean {
  const base = name.replace(/\.[a-z0-9]+$/i, "").trim();
  return Boolean(base) && EXPLICIT_PAPER_ONLY_HINTS.test(base);
}

// 同时包含「试题/试卷 + 答案/解析」的合订版（如「试题及参考解答」「全解析」「含解析」「教师版」）：
// 单独导入时它本身就能出题；同套里已有独立纯原卷时再自动作为解析配对。
const COMBINED_HINTS = /(?:(?:试题|试卷|真题|原卷|题目|竞赛题|模拟题|练习题)\s*(?:及|与|和|含|带|\+|＋)\s*(?:参考答案|参考解答|标准答案|标准解答|官方解答|答案解析|答案详解|解析|详解|解答|答案)|全解析|含解析|带解析|含答案|带答案|答案版|解析版|教师版|详解版|参考答案(?:与|及|和)(?:试题|试卷)|(?:试题|试卷)\s*[(（]\s*(?:含答案|含解析|解析版|答案版|教师版)\s*[)）])/i;

// 老师通常「原卷 + 解析」两份都上传：原卷是纯题目，解析是带答案/解答的。
// 注意：排除「解析几何」（数学学科分支）和「解答题」（题型名），避免把专题卷误标为解析。
const ANSWER_HINTS = /(参考答案|参考解答|参考解|标准答案|标准解答|官方解答|答案解析|答案详解|解析与答案|答案与解析|答案与提示|提示与解答|解答与评分|评分标准|评分细则|答题卡|纯答案|小题解析|全解析|含解析|带解析|含答案|带答案|试题解答|试卷解答|试题参考解答|试题参考答案|解析版|答案版|教师版|详解版|详解|精解|简解|题解|答案|解析(?!几何)|解答(?!题)|\bsolutions?\b|\banswer\s*keys?\b)/i;

/**
 * 三分类文件名语义判定：
 * - `pure_answer`：明确的纯参考解答 / 参考答案 / 评分标准等（如「2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf」）
 * - `combined`：合订版（试题及参考解答 / 全解析 / 含解析 / 教师版），单独上传可出题，有配套纯原卷时作解析
 * - `paper`：纯原卷 / 试题（含明确标明「无答案 / 学生版」以及「解析几何 / 解答题」专题）
 */
export function classifyDocumentName(name: string): DocumentNameKind {
  const base = name.replace(/\.[a-z0-9]+$/i, "").trim();
  if (!base || EXPLICIT_NO_ANSWER_HINTS.test(base)) return "paper";
  if (COMBINED_HINTS.test(base)) return "combined";
  if (ANSWER_HINTS.test(base)) return "pure_answer";
  return "paper";
}

/**
 * 判定文档角色（只看标题）：
 * - 含「参考解答 / 参考答案 / 解析 / 全解析 / 评分标准 / 答题卡 / 题解」等 → 解析（answer）
 * - 不含这些关键词（或明确为「无答案 / 解析几何 / 解答题」）→ 原卷（paper）
 */
export function roleFromName(name: string): DocumentRole {
  return classifyDocumentName(name) === "paper" ? "paper" : "answer";
}

/**
 * 从文档标题提取四位年份（如「2026年4月温州二模」→ 2026）。
 * 优先匹配「YYYY年」或「YYYY届」，否则取标题里出现的第一个四位年份。
 * 没有则返回 null。
 */
export function yearFromTitle(name: string): string | null {
  const match = name.match(/(20\d{2})(?:年|届)/) ?? name.match(/(19\d{2}|20\d{2})/);
  return match ? match[1] : null;
}

/** 去掉「答案/解析/全解析/参考解答/试卷/试题」等词，得到用于比对的卷名（归一化 key） */
export function paperTitleKey(name: string): string {
  return name
    .replace(/\.[a-z0-9]+$/i, "")
    // 去掉常见的纯序号前缀（如 01-、07-、2015年01-、2015年02-），避免「01-试题」与「02-参考解答」无法归一
    .replace(/^(?:\d{1,2}\s*[-_—·]\s*)/, "")
    .replace(/(20\d{2}年)\s*(?:0?[12])\s*[-_—·]\s*(?=(?:试题|试卷|参考答案|参考解答|答案|解析))/g, "$1-")
    // 「真题」必须算噪声：文件夹常叫「XX真题」，而里面的文件叫「XX试卷」，
    // 两边若不归一就会裂成两个套（一个只有原卷、一个只有解析）。
    .replace(/(试题(?:及|与|和|含|带)?参考解答|试题(?:及|与|和|含|带)?参考答案|试卷(?:及|与|和|含|带)?参考解答|试卷(?:及|与|和|含|带)?参考答案|参考答案|参考解答|参考解|标准答案|标准解答|官方解答|答案解析|答案详解|解析与答案|答案与解析|答案与提示|提示与解答|解答与评分|答案|全解析|含解析|带解析|含答案|带答案|小题解析|解析版|答案版|教师版|详解版|解析(?!几何)|详解|精解|简解|题解|解答(?!题)|评分标准|评分细则|答题卡|纯答案|试卷|试题|原卷|测试卷|测验卷|真题|模拟卷|模拟测试|竞赛题)/gi, "")
    .replace(/[\s_\-—()（）【】\[\]《》·+,，、]/g, "")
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
    .replace(/(?:(?:试题|试卷|真题)\s*(?:及|与|和)\s*)?(参考答案|参考解答|参考解|标准答案|标准解答|官方解答|答案解析|答案详解|答案与解析|解析与答案|答案与提示|提示与解答|答案|全解析|含解析|带解析|含答案|带答案|小题解析|解析版|答案版|教师版|详解版|解析(?!几何)|详解|精解|简解|题解|解答(?!题)|评分标准|评分细则|答题卡|纯答案)/g, "")
    .replace(/(试卷|试题|原卷|测试卷|测验卷|真题|模拟卷|模拟测试)/g, "")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/[-—_·]{2,}/g, "-")
    .replace(/^[-—_·]+|[-—_·]+$/g, "")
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
  const roleFolder = /^(原卷|试卷|试题|真题|解析|答案|参考答案|参考解答|全解析|答案与解析|解析与答案|解答)$/;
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
  const keyA = paperTitleKey(left);
  const keyB = paperTitleKey(right);
  if (keyA && keyB && keyA === keyB) return 1;
  const a = bigrams(keyA);
  const b = bigrams(keyB);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  return (2 * shared) / (a.size + b.size);
}

export type ExamFacets = {
  round: string | null;
  category: string | null;
  gradeBand: string | null;
  volume: string | null;
  track: string | null;
  year: string | null;
};

/**
 * 提取考试辨识维度，用于多场考试混在同一文件夹（如「07-第七届」同时含初赛/决赛、
 * 数学类/非数学类、一二年级/三四年级、A卷/B卷）时精准 1 对 1 配对原卷与解析。
 */
export function extractExamFacets(name: string): ExamFacets {
  const text = name.replace(/\.[a-z0-9]+$/i, "");
  const round = /补赛/.test(text) ? "补赛"
    : /决赛/.test(text) ? "决赛"
      : /初赛/.test(text) ? "初赛"
        : /复赛/.test(text) ? "复赛"
          : /预赛/.test(text) ? "预赛"
            : null;
  const category = /非数学类|非数/.test(text) ? "非数学类"
    : /数学类|数学专业/.test(text) ? "数学类"
      : null;
  const gradeBand = /(?:一[、,，与和及]?二年级|低年级)/.test(text) ? "低年级"
    : /(?:三[、,，与和及]?四年级|高年级)/.test(text) ? "高年级"
      : null;
  // 卷别/类别（2A / 2B / A卷 / B类 / (A) / 甲卷 / Ⅰ卷）：
  // 必须带完整词边界或显式「卷/类/组/括号」，绝不把普通英文词或纸张尺寸（如 A4、by张老师、CMO、Bilibili）误判为卷别。
  const volumeMatch = text.match(
    /(?:(?<![A-Za-z0-9])(2[ABab])(?![A-Za-z0-9])|(?<![A-Za-z0-9])([ABCabc])\s*(?:卷|类|组)|[(（\[【]\s*([ABCabc])\s*[)）\]】]|([甲乙丙])\s*卷|(Ⅰ|Ⅱ|III|II|I)\s*卷)/,
  );
  const volume = volumeMatch
    ? (volumeMatch[1] || volumeMatch[2] || volumeMatch[3] || volumeMatch[4] || volumeMatch[5] || "")
      .toUpperCase()
      .replace("Ⅰ", "I")
      .replace("Ⅱ", "II")
    : null;
  const track = /(?:文科|文数)/.test(text) ? "文科"
    : /(?:理科|理数)/.test(text) ? "理科"
      : null;
  const year = yearFromTitle(text);
  return { round, category, gradeBand, volume, track, year };
}

/**
 * 计算一份解析文档与一份原卷文档的配对得分（0–1）。
 * 同维度冲突（例如「初赛」vs「决赛」、「非数学类」vs「数学类」、「低年级」vs「高年级」、「A卷」vs「B卷」）
 * 会大幅扣分，彻底杜绝多考场文件夹内张冠李戴。
 */
export function examPairScore(answerName: string, paperName: string): number {
  const baseSim = titleSimilarity(answerName, paperName);
  const a = extractExamFacets(answerName);
  const p = extractExamFacets(paperName);

  const hardFacets: Array<keyof ExamFacets> = ["round", "category", "gradeBand", "volume", "track"];
  let matches = 0;
  let conflicts = 0;
  for (const facet of hardFacets) {
    const av = a[facet];
    const pv = p[facet];
    if (!av || !pv) continue;
    if (av === pv) matches += 1;
    else conflicts += 1;
  }
  if (conflicts > 0) return Math.max(0, baseSim * 0.25 - conflicts * 0.2);

  // 年份冲突（在两者都有明确年份且不同时扣分；若一方缺年份如「07-第七届初赛」与「2015年第七届初赛」则不扣）
  let yearAdj = 0;
  if (a.year && p.year) {
    yearAdj = a.year === p.year ? 0.08 : -0.35;
  }

  const facetBonus = Math.min(0.32, matches * 0.11);
  return Math.max(0, Math.min(1, baseSim * 0.72 + facetBonus + yearAdj));
}

/**
 * 检查两份文件名在核心考试维度（初赛/决赛、数学类/非数学类、高低年级、A/B卷、文理科、年份）上是否存在冲突。
 * 只要同一维度在两侧均有明确标记且不同，即视为不同考场/不同卷别。
 */
export function hasExamFacetConflict(leftName: string, rightName: string): boolean {
  const a = extractExamFacets(leftName);
  const b = extractExamFacets(rightName);
  const facets: Array<keyof ExamFacets> = ["round", "category", "gradeBand", "volume", "track", "year"];
  return facets.some((facet) => Boolean(a[facet] && b[facet] && a[facet] !== b[facet]));
}

/**
 * 判断一份合订版（试题及参考解答 / 全解析 / 含解析 / 教师版）在同套内是否已有配套纯原卷：
 * - 核心考试维度或年份冲突时绝不视为配套；
 * - 套内仅 1 份纯原卷且无冲突时，纯后缀名（如「全解析.pdf」「教师版.pdf」）、子串简写（如「高一期末全解析.pdf」）
 *   或高相似度标题均视为该原卷的配套解析；
 * - 多场次套（多份纯原卷）时，要求无维度冲突且标题相似度或配对分足够高。
 */
export function hasPairedPurePaper(
  combinedName: string,
  purePapers: ReadonlyArray<{ id?: string; name: string }>,
  selfId?: string,
): boolean {
  const candidates = selfId ? purePapers.filter((paper) => paper.id !== selfId) : purePapers;
  if (!candidates.length) return false;
  const combinedKey = paperTitleKey(combinedName);
  const singlePaper = candidates.length === 1;

  return candidates.some((paper) => {
    if (hasExamFacetConflict(combinedName, paper.name)) return false;
    const paperKey = paperTitleKey(paper.name);
    if (singlePaper && !combinedKey) return true;
    if (combinedKey && paperKey) {
      if (combinedKey === paperKey) return true;
      if (singlePaper && combinedKey.length >= 2 && (paperKey.includes(combinedKey) || combinedKey.includes(paperKey))) {
        return true;
      }
    }
    return examPairScore(combinedName, paper.name) >= 0.58 || titleSimilarity(combinedName, paper.name) >= 0.68;
  });
}

/**
 * 为单份解析文档在同套候选原卷中找出最佳配对原卷：
 * - 套内仅 1 份候选原卷且无考试维度冲突时直接绑定（兼容「参考解答.pdf」「全解析.pdf」及短标题补赛答案）；
 * - 套内多份候选原卷时按 `examPairScore` 取最高分且需达到 0.42 门槛。
 */
export function findBestPaperForAnswer<TPaper extends { id: string; name: string }>(
  answerName: string,
  papers: ReadonlyArray<TPaper>,
): TPaper | null {
  if (!papers.length) return null;
  if (papers.length === 1) {
    return hasExamFacetConflict(answerName, papers[0].name) ? null : papers[0];
  }
  const best = papers
    .map((paper) => ({ paper, score: examPairScore(answerName, paper.name) }))
    .sort((left, right) => right.score - left.score)[0];
  return best && best.score >= 0.42 ? best.paper : null;
}

export type PairCandidate = { id: string; name: string; score: number };

/** 从候选原卷里挑出最可能的那几份（按相似度排序，过滤低分） */
export function rankPaperCandidates(answerName: string, papers: Array<{ id: string; name: string }>, limit = 3): PairCandidate[] {
  return papers
    .map((paper) => ({ ...paper, score: examPairScore(answerName, paper.name) }))
    .filter((paper) => paper.score >= 0.45)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
}

/**
 * 为同一套里的多份原卷与多份解析建立精准归属映射：
 * - 单原卷套：所有解析全部归到这份唯一原卷（兼容「原卷 + 小题解析 + 大题解析」）；
 * - 多原卷套（如「07-第七届」含 5 场考试）：每份解析按 `examPairScore` 配给最匹配的那份原卷。
 */
export function pairAnswersToPapers<
  TPaper extends { id: string; name: string; questionCount?: number },
  TAnswer extends { id: string; name: string; pairedDocumentId?: string | null },
>(papers: TPaper[], answers: TAnswer[]): {
  pairs: Map<string, TAnswer[]>;
  unpaired: TAnswer[];
} {
  const pairs = new Map<string, TAnswer[]>(papers.map((paper) => [paper.id, []]));
  const unpaired: TAnswer[] = [];
  if (!papers.length) return { pairs, unpaired: [...answers] };
  if (papers.length === 1) {
    pairs.set(papers[0].id, [...answers]);
    return { pairs, unpaired };
  }
  const paperById = new Map(papers.map((paper) => [paper.id, paper]));
  for (const answer of answers) {
    // 尊重已有明确且仍存在于本套原卷里的绑定（除非存在严重维度冲突）
    if (answer.pairedDocumentId && paperById.has(answer.pairedDocumentId)) {
      const bound = paperById.get(answer.pairedDocumentId)!;
      if (examPairScore(answer.name, bound.name) >= 0.35) {
        pairs.get(bound.id)!.push(answer);
        continue;
      }
    }
    const ranked = papers
      .map((paper) => ({ paper, score: examPairScore(answer.name, paper.name) }))
      .sort((left, right) => (
        right.score - left.score
        || (right.paper.questionCount ?? 0) - (left.paper.questionCount ?? 0)
      ));
    const best = ranked[0];
    if (best && best.score >= 0.42) {
      pairs.get(best.paper.id)!.push(answer);
    } else {
      unpaired.push(answer);
    }
  }
  return { pairs, unpaired };
}

export type SiblingPaperSummaryInput = {
  id: string;
  name: string;
  questionCount?: number;
  status?: string;
};

function stripFileExtension(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, "").replace(/\s+/g, " ").trim();
}

function commonPrefixLength(values: string[]): number {
  if (values.length < 2) return 0;
  let prefixLen = values[0].length;
  for (let i = 1; i < values.length; i += 1) {
    const current = values[i];
    let matched = 0;
    const limit = Math.min(prefixLen, current.length);
    while (matched < limit && values[0][matched] === current[matched]) matched += 1;
    prefixLen = matched;
    if (prefixLen === 0) break;
  }
  return prefixLen;
}

function commonSuffixLength(values: string[]): number {
  if (values.length < 2) return 0;
  let suffixLen = values[0].length;
  for (let i = 1; i < values.length; i += 1) {
    const current = values[i];
    let matched = 0;
    const limit = Math.min(suffixLen, current.length);
    while (
      matched < limit
      && values[0][values[0].length - 1 - matched] === current[current.length - 1 - matched]
    ) {
      matched += 1;
    }
    suffixLen = matched;
    if (suffixLen === 0) break;
  }
  return suffixLen;
}

function formatVolumeBadge(volume: string): string {
  if (/^[ABC]$/.test(volume)) return `${volume}卷`;
  if (/^[甲乙丙I]+$/.test(volume)) return `${volume}卷`;
  return volume;
}

/**
 * 为同一文件夹/试卷套内的多份原卷生成清晰可读的差异短标签，用于审核页顶部「同套切换栏」。
 *
 * 例：
 * - 第13届数学类A卷 / 数学类B卷 / 非数学类（同为初赛） → `数学类A卷` / `数学类B卷` / `非数学类`
 * - 第12届初赛A/B/非数 + 决赛低/高/非数 → `初赛 · 数学类A卷` / `决赛 · 高年级` / `决赛 · 非数学类`
 * - 若两份文档文件名完全相同（重复导入），自动附加题数或状态消歧（如 `数学类A卷（6题）` / `数学类A卷（待识别）`）。
 */
export function summarizeSiblingPaperNames(
  items: ReadonlyArray<SiblingPaperSummaryInput>,
): Map<string, string> {
  const result = new Map<string, string>();
  if (!items.length) return result;
  const bases = items.map((item) => stripFileExtension(item.name) || item.name);
  if (items.length === 1) {
    result.set(items[0].id, bases[0]);
    return result;
  }

  // 1. 优先尝试按考试辨识维度（年份、初赛/决赛、数学类/非数学类、高低年级、A/B卷、文理科）生成短名，
  //    仅保留在套内真正产生区分的维度，避免每张标签都重复印「初赛」。
  const facetsList = bases.map((base) => extractExamFacets(base));
  const varying = {
    year: new Set(facetsList.map((f) => f.year).filter(Boolean)).size > 1,
    round: new Set(facetsList.map((f) => f.round).filter(Boolean)).size > 1,
    category: new Set(facetsList.map((f) => f.category).filter(Boolean)).size > 1,
    gradeBand: new Set(facetsList.map((f) => f.gradeBand).filter(Boolean)).size > 1,
    volume: new Set(facetsList.map((f) => f.volume).filter(Boolean)).size > 1,
    track: new Set(facetsList.map((f) => f.track).filter(Boolean)).size > 1,
  };

  const buildFacetLabels = (includeYear: boolean) => facetsList.map((f) => {
    const parts: string[] = [];
    if (includeYear && varying.year && f.year) parts.push(`${f.year}年`);
    if (varying.round && f.round) parts.push(f.round);
    const catVol = [
      f.category,
      varying.gradeBand || (f.gradeBand && !f.volume) ? f.gradeBand : null,
      f.volume ? formatVolumeBadge(f.volume) : null,
    ].filter(Boolean).join("");
    if (catVol) parts.push(catVol);
    if (varying.track && f.track) parts.push(f.track);
    return parts.join(" · ");
  });

  const uniqueBasesCount = new Set(bases).size;
  const compactFacetLabels = buildFacetLabels(false);
  const compactDistinct = compactFacetLabels.every((label) => label.length >= 2)
    && new Set(compactFacetLabels).size === uniqueBasesCount;
  const yearFacetLabels = !compactDistinct && varying.year ? buildFacetLabels(true) : null;
  const yearDistinct = Boolean(
    yearFacetLabels
    && yearFacetLabels.every((label) => label.length >= 2)
    && new Set(yearFacetLabels).size === uniqueBasesCount,
  );
  // 只有当所有不同文件名都映射出彼此不同的维度标签时才采用维度短名；
  // 优先省略年份（如同届初赛2020/决赛2021已由赛段区分），仅在多年份同名卷碰撞时才补年份。
  const facetLabels = compactDistinct ? compactFacetLabels : (yearDistinct ? yearFacetLabels! : compactFacetLabels);
  const useFacetLabels = compactDistinct || yearDistinct;

  let rawLabels: string[];
  if (useFacetLabels) {
    rawLabels = facetLabels;
  } else {
    // 2. 通用场景：剥离所有原卷共享的公共前缀与公共后缀，只保留真正不同的核心片段
    const uniqueBases = Array.from(new Set(bases));
    const prefixLen = commonPrefixLength(uniqueBases);
    const suffixLen = commonSuffixLength(uniqueBases);
    rawLabels = bases.map((base) => {
      let start = prefixLen;
      let end = Math.max(start, base.length - suffixLen);
      // 防止切到单词或「非数学」中间：若剥离后过短则适当回退
      let slice = base.slice(start, end).replace(/^[\s\-—_·:：()（）《》【】]+|[\s\-—_·:：()（）《》【】]+$/g, "");
      if (slice.length < 2) {
        start = Math.max(0, start - 2);
        end = Math.min(base.length, end + 2);
        slice = base.slice(start, end).replace(/^[\s\-—_·:：()（）《》【】]+|[\s\-—_·:：()（）《》【】]+$/g, "");
      }
      return slice.length >= 2 ? slice : base;
    });
  }

  // 3. 对仍重名的标签（例如重复导入了同名文件）用题数/状态/序号消歧
  const labelCounts = new Map<string, number>();
  for (const label of rawLabels) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  const seenPerLabel = new Map<string, number>();
  items.forEach((item, index) => {
    const label = rawLabels[index];
    if ((labelCounts.get(label) ?? 0) <= 1) {
      result.set(item.id, label);
      return;
    }
    const qCount = item.questionCount ?? 0;
    const suffix = qCount > 0
      ? `${qCount}题`
      : item.status === "failed"
        ? "异常"
        : item.status === "extracting" || item.status === "uploading"
          ? "待识别"
          : "";
    const candidate = suffix ? `${label} (${suffix})` : label;
    const count = (seenPerLabel.get(candidate) ?? 0) + 1;
    seenPerLabel.set(candidate, count);
    result.set(item.id, count > 1 ? `${candidate} #${count}` : candidate);
  });

  return result;
}

export type RoleClassificationCandidate = {
  id: string;
  name: string;
  role: DocumentRole;
  questionCount?: number;
};

/**
 * 依据文件名三分类逻辑预测一套内每份文档应属角色（原卷 vs 解析），
 * 同时尊重已经由内容兜底或人工切换为「解析」的 0 题中性文档（除非文件名明确属于纯原卷/专题卷）。
 * 返回当前标注与预测角色不一致的文档数量，供工作台提示与一键批量纠偏复用。
 */
export function countSuspectedRoleMismatches(files: ReadonlyArray<RoleClassificationCandidate>): number {
  if (files.length < 2) return 0;
  const purePaperDocs = files.filter((doc) => classifyDocumentName(doc.name) === "paper");
  const hasNonPureAnswer = files.some((doc) => classifyDocumentName(doc.name) !== "pure_answer");
  const predictedAnswerIds = new Set<string>();
  let predictedPaperCount = 0;

  for (const doc of files) {
    const kind = classifyDocumentName(doc.name);
    if (kind === "pure_answer" && hasNonPureAnswer) {
      predictedAnswerIds.add(doc.id);
    } else if (kind === "combined" && hasPairedPurePaper(doc.name, purePaperDocs, doc.id)) {
      predictedAnswerIds.add(doc.id);
    } else if (doc.role === "answer" && (doc.questionCount ?? 0) === 0 && !isExplicitPaperOnlyName(doc.name)) {
      predictedAnswerIds.add(doc.id);
    } else {
      predictedPaperCount += 1;
    }
  }
  if (predictedPaperCount === 0 && files.length > 0) {
    predictedAnswerIds.delete(files[0].id);
  }

  let mismatches = 0;
  for (const doc of files) {
    const expected: DocumentRole = predictedAnswerIds.has(doc.id) ? "answer" : "paper";
    if (doc.role !== expected) mismatches += 1;
  }
  return mismatches;
}
