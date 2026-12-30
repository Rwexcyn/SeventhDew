import "server-only";
import { getSqlite, sqliteTransaction } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { callVisionModel } from "./vision-model";
import { getFile } from "./file-storage";
import { now } from "./server";
import { snapshotTeachingSkill } from "./teaching-skills";
import { staleAiReviewSql } from "./question-ai-review";
import { isWordDocument } from "./word-mime";
import { loadWordParse, wordStorageKeys } from "./word-import";
import { wordPlainTextWithFormulas } from "./word-text";
import { classifyDocumentName, examPairScore, hasExamFacetConflict, hasPairedPurePaper, isExplicitPaperOnlyName, pairAnswersToPapers } from "./paper-pairing";
import { pruneResolvedExtractionIssues } from "./question-extraction";
import type { ExtractionIssue } from "./types";


// 「按套识别」编排：一套 = 1 份原卷 + N 份解析。
// 原卷负责出题（进识别队列），解析负责补答案（按题号对齐到原卷题目）。
// 这里做「解析 → 答案对齐」这一步：把解析文档的页面喂给视觉模型，识别出
// 每题 answer + analysis，再按题号对齐到原卷已识别的题目（含待审核的题）。

type SetDocument = { id: string; name: string; role: string; pairedDocumentId?: string | null; mimeType?: string | null; checksum?: string | null; pageCount: number; status: string; questionCount: number; answeredCount: number; createdAt: string };
type PaperQuestion = { id: string; number: string; stem: string; type: string; answer?: string; analysis?: string; extractionIssuesJson?: string | null };

export type SetRecognitionResult = {
  setId: string;
  setName: string;
  paperName: string;
  answerDocCount: number;
  alignedQuestions: number;
  totalQuestions: number;
  removedDuplicateQuestions: number;
  unmatchedNumbers: string[];
  lowConfidenceNumbers: string[];
  errors: string[];
  /** 按题型规整答案后的统计（未跑到规整时不填） */
  normalizedQuestions?: number;
  autoApprovedQuestions?: number;
  needsReviewQuestions?: number;
};

function parseJsonContent(content: string) {
  let clean = content.trim();
  if (clean.startsWith("```")) clean = clean.slice(clean.indexOf("\n") + 1);
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  try { return JSON.parse(clean) as Record<string, unknown>; }
  catch { /* 尝试修复转义后再解析 */ }
  try { return JSON.parse(clean.replace(/(?<!\\)\\(?!["\\])/g, "\\\\")) as Record<string, unknown>; }
  catch { /* JSON 截断：用正则兜底提取 matches 数组里的 number/answer/analysis */ }
  // 截断兜底：逐条提取 {"number":"N","answer":"...","analysis":"...","confidence":x}
  const matches: Array<Record<string, unknown>> = [];
  const itemRe = /"number"\s*:\s*"([1-9]\d*)"/g;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(clean)) !== null) {
    const number = m[1];
    const after = clean.slice(m.index);
    const answer = /"answer"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(after);
    const analysis = /"analysis"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(after);
    const confidence = /"confidence"\s*:\s*([0-9.]+)/.exec(after);
    matches.push({
      number,
      answer: answer ? answer[1].replace(/\\"/g, '"').replace(/\\n/g, "\n") : "",
      analysis: analysis ? analysis[1].replace(/\\"/g, '"').replace(/\\n/g, "\n") : "",
      confidence: confidence ? Number(confidence[1]) : 0,
    });
  }
  return { matches } as Record<string, unknown>;
}


/**
 * 顺序对齐用的提示词：不让模型猜题号，只按页面上出现的先后顺序逐题提取。
 *
 * 为什么不用「匹配题号」：让模型把解析内容去匹配原卷题号时，内容相近的题
 * （同一考点、同一题型）很容易张冠李戴，且失败时只说「没匹配上」，
 * 很难判断到底是漏识别还是配错。按顺序取、按顺序配，行为可预测得多。
 */
/**
 * 把转录出来的纯文字按题号切成一道道题。
 *
 * 为什么不用模型切分：让模型边看边切时，它常把连续几十道题并成一条
 * （实测出现过单条 5700 字），一多就整体错位。题号在原文里是硬信息，
 * 用正则切分不会出错，也便于事后核对。
 *
 * 支持的题号写法（行首或段首）：
 *   17.  17． 17、 17:  (17)  第17题  第 17 题  17）
 * 小问标记「（1）」「(1)」「①」不算题号，不会被误切。
 */

/**
 * 判断一行是不是「新的一题」的开头。
 *
 * 难点：`（1）` 既可能是「第一小问」，也可能是「第 1 题」。
 * 经验规则：
 *   - `17.` `17．` `17、` `第17题` 这类写法一定是题号；
 *   - 括号写法 `(17)` 只在**括号里数字明显超出小问常见范围**，或整行几乎没有别的内容时才算题号；
 *   - 小问通常紧跟在解答过程中，`（1）` `（2）` 一律当小问。
 */
function parseQuestionNumber(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // 写法一：17. / 17． / 17、 / 17： / 17) / 第17题 / 第 17 题
  const plain = /^(?:第\s*)?(\d{1,3})\s*(?:题)?\s*[.．、:：)）]/.exec(trimmed);
  if (plain) {
    const value = Number(plain[1]);
    return value >= 1 && value <= 200 ? String(value) : null;
  }

  // 写法一之补充：`第20题` / `【第20题】` / `题目20` / `题20.`
  const withDi = /^(?:[【\[]\s*)?(?:第\s*(\d{1,3})\s*题|题目\s*(\d{1,3})|题\s*(\d{1,3})\s*[.．、:：)）])/.exec(trimmed);
  if (withDi) {
    const value = Number(withDi[1] ?? withDi[2] ?? withDi[3]);
    return value >= 1 && value <= 200 ? String(value) : null;
  }

  // 写法二：(17) —— 只认括号数字 ≥ 5 的（小问极少超过 5 个），
  // 且括号后紧跟内容或整行结束，避免把 `(1) 因为…` 误判成第 1 题。
  const bracketed = /^[(（]\s*(\d{1,3})\s*[)）]/.exec(trimmed);
  if (bracketed) {
    const value = Number(bracketed[1]);
    return value >= 5 && value <= 200 ? String(value) : null;
  }

  return null;
}

export type SplitAnswerSegment = { number: string; text: string };

const SECTION_KIND_PATTERN = "(?:单项选择题|多项选择题|不定项选择题|非选择题|单选题|多选题|选择题|填空题|解答题|计算题|证明题|判断题|简答题|应用题|综合题|实验探究题|实验题|作图题|论述题|材料分析题|辨析题|阅读理解|阅读题|完形填空|短文填空|翻译题|改错题|写作题|作文|现代文阅读|古代诗文阅读|古诗文阅读|语言文字运用|名篇名句默写|客观题|主观题)";
const CHINESE_SECTION_BANNER_RE = new RegExp(`^([一二三四五六七八九十]+)\\s*[、.．]\\s*(${SECTION_KIND_PATTERN})`);
const CHINESE_STRUCTURAL_BANNER_RE = /^([一二三四五六七八九十]+)\s*[、.．]\s*[^，。！？\n]{1,20}(?:共\s*\d+\s*(?:小)?题|每(?:小)?题\s*\d+\s*分)/;
const CHINESE_PROBLEM_RE = /^([一二三四五六七八九十]+)\s*[、.．]\s*(.*)$/;
const SMALL_BRACKET_RE = /^[(（]\s*(\d{1,2})\s*[)）]/;

function chineseNumeralToInt(cn: string): number | null {
  const map: Record<string, number> = {
    一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
    十一: 11, 十二: 12, 十三: 13, 十四: 14, 十五: 15, 十六: 16, 十七: 17, 十八: 18, 十九: 19, 二十: 20,
  };
  return map[cn] ?? null;
}

export function splitAnswersByNumber(raw: string): SplitAnswerSegment[] {
  if (!raw.trim()) return [];
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const segments: SplitAnswerSegment[] = [];
  let current: { number: string; lines: string[] } | null = null;
  // 竞赛/大学数学卷常见排版：「一、填空题」下用 (1)(2)(3)(4)(5) 列独立小题，
  // 随后「二、」「三、」「四、」「五、」「六、」各自为一道独立大题。
  let inIndependentSubItemSection = false;
  let lastSubItemVal = 0;
  let lastSequentialNumber = 0;
  let lastChineseNumeral = 0;
  let sawArabicTopLevel = false;

  const commitCurrent = () => {
    if (current) {
      segments.push({ number: current.number, text: current.lines.join("\n").trim() });
      const parsed = Number(current.number);
      if (Number.isInteger(parsed) && parsed > lastSequentialNumber) lastSequentialNumber = parsed;
      current = null;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current) current.lines.push("");
      continue;
    }

    const sectionBanner = CHINESE_SECTION_BANNER_RE.exec(trimmed);
    if (sectionBanner) {
      const cnVal = chineseNumeralToInt(sectionBanner[1]);
      if (cnVal !== null && cnVal > lastChineseNumeral) lastChineseNumeral = cnVal;
      const sectionKind = sectionBanner[2];
      // 填空题/选择题/判断题节下的 (1)(2)(3) 往往是独立小题；解答题/证明题节下的 (1)(2) 是小问。
      inIndependentSubItemSection = /填空题|选择题|单选题|多选题|单项选择题|多项选择题|不定项选择题|判断题/.test(sectionKind);
      lastSubItemVal = 0;
      continue;
    }

    const structuralBanner = CHINESE_STRUCTURAL_BANNER_RE.exec(trimmed);
    if (structuralBanner) {
      const cnVal = chineseNumeralToInt(structuralBanner[1]);
      if (cnVal !== null && cnVal > lastChineseNumeral) lastChineseNumeral = cnVal;
      inIndependentSubItemSection = /填空|选择|判断/.test(trimmed);
      lastSubItemVal = 0;
      continue;
    }

    // 独立小题节内的 (1)(2)(3)(4)(5) → 顺序编号为顶层题号（要求递增以防正文中穿插的 (1) 误切）
    if (inIndependentSubItemSection) {
      const sub = SMALL_BRACKET_RE.exec(trimmed);
      if (sub) {
        const subVal = Number(sub[1]);
        if (subVal >= 1 && subVal <= 30 && (subVal === lastSubItemVal + 1 || (subVal === 1 && lastSubItemVal === 0))) {
          commitCurrent();
          const nextNum = String(lastSequentialNumber + 1);
          current = { number: nextNum, lines: [trimmed] };
          lastSubItemVal = subVal;
          continue;
        }
      }
    }

    // 中文大题号直接引导独立解答/证明大题（如「二、」「三、」「四、」「五、」「六、」）：
    // 仅在顺序递增时识别为新题，避免把常规阿拉伯编号解答过程中的「一、当a>0时」误切为新题。
    const cnProblem = CHINESE_PROBLEM_RE.exec(trimmed);
    if (cnProblem) {
      const cnVal = chineseNumeralToInt(cnProblem[1]);
      const isExpectedNextCn = cnVal !== null && (
        (lastChineseNumeral > 0 && cnVal === lastChineseNumeral + 1)
        || (lastChineseNumeral === 0 && cnVal === 1 && !sawArabicTopLevel)
      );
      if (isExpectedNextCn && cnVal !== null) {
        inIndependentSubItemSection = false;
        lastSubItemVal = 0;
        lastChineseNumeral = cnVal;
        commitCurrent();
        const nextNum = String(lastSequentialNumber >= cnVal ? lastSequentialNumber + 1 : cnVal);
        current = { number: nextNum, lines: [trimmed] };
        continue;
      }
    }

    const matchedNumber = parseQuestionNumber(trimmed);
    if (matchedNumber) {
      inIndependentSubItemSection = false;
      lastSubItemVal = 0;
      sawArabicTopLevel = true;
      // 题号与当前题相同 → 这是同一题的后半段（常见于「6. 结论：…」这种跨栏排版、
      // 或一题被分在两页时后半页又印了一次题号），直接并进当前题，不要另起一条。
      // 若不这样处理，一个题号会出现两条记录，后面整体错位。
      if (current && current.number === matchedNumber) {
        current.lines.push(trimmed);
      } else {
        commitCurrent();
        current = { number: matchedNumber, lines: [trimmed] };
      }
    } else if (current) {
      current.lines.push(trimmed);
    } else {
      // 第一题之前的内容（文件标题、「参考答案」之类）先丢掉，不挂到任何题上
    }
  }
  commitCurrent();
  return segments.filter((segment) => segment.text.length > 0);
}

/**
 * 从一段解答文字里提取「答案线索」：
 * 「故选 C」「答案：C」「答案：-4」这类明确印出的结论。
 * 只抄原文印着的，不推导。
 */
/**
 * 从「一个题号段落」里只取出解析正文和答案，去掉题干、选项、水印。
 *
 * 原样转录会把整页文字都带进来：题干、A/B/C/D 选项、公众号水印、
 * 甚至下一题的标题。真正要入库的是「【答案】…【解析】…」这一段。
 *
 * 提取优先级：
 *   1. 有【解析】/【详解】/解析：/解：→ 从它开始到段尾
 *   2. 有【答案】但没有解析 → 只取答案那段
 *   3. 都没有 → 整段原样保留（可能是纯文字解析）
 */
export function extractAnswerBody(segmentText: string): { answer: string; body: string } {
  const text = segmentText;

  // 去掉开头的题号和可能的题干/选项：找到真正的「答案」或「解析/证明」标记。
  // 关键防误切规则：
  // 1) 带方括号标记（【答案】/【参考证明】/【解法一】/[解析]等）可出现在行内，语义极明确；
  // 2) 不带括号的裸词（答案：/解析：/证明：/解：）必须位于「行首」或「紧跟开头题号之后」且带冒号，
  //    绝不在题干句中（「…满足…，证明：$u^2+v^2 \le 1$」）被误当成解析起点，
  //    彻底避免把题干结论残片混进解析开头；
  // 3) 若后面存在显式方括号解答标记（如【参考证明】【解法一】【解析】），优先以它为正文起点，
  //    跳过前面题干里残留的裸「证明：」。
  type Marker = { index: number; kind: "answer" | "body"; length: number; bracketed: boolean; preserveTag: boolean };
  const markers: Marker[] = [];
  const bracketRe = /[【\[]\s*(参考答案|标准答案|参考解答|标准解答|参考证明|参考解|答案|解析|详解|分析|解答|证明|解|证|解法[一二三四五1-5]?|证法[一二三四五1-5]?|方法[一二三四五1-5]?|提示|思路)\s*[】\]]\s*[:：]?/g;
  let hit: RegExpExecArray | null;
  while ((hit = bracketRe.exec(text)) !== null) {
    const word = hit[1];
    const isAnswer = word === "答案" || word === "参考答案" || word === "标准答案";
    const preserveTag = /^(?:解法|证法|方法)[一二三四五1-5]/.test(word);
    markers.push({
      index: hit.index,
      length: hit[0].length,
      kind: isAnswer ? "answer" : "body",
      bracketed: true,
      preserveTag,
    });
  }

  // 裸词仅匹配：行首（^ 或 \n 后允许空白），或整段最开头紧跟题号之后（如 `1. 答案：A`、`2. 解：...`）
  const bareRe = /(?:^|[\n\r])[ \t]*(?:(?:(?:第\s*)?\d{1,3}\s*(?:题)?\s*[.．、:：)）]|[(（]\s*\d{1,2}\s*[)）]|[一二三四五六七八九十]+\s*[、.．])[ \t]*)?(参考答案|标准答案|参考解答|标准解答|参考证明|答案|解析|详解|分析|解答|证明|解|证|解法[一二三四五1-5]?|证法[一二三四五1-5]?)\s*[:：]/g;
  while ((hit = bareRe.exec(text)) !== null) {
    const word = hit[1];
    const wordOffset = hit[0].lastIndexOf(word);
    const startIndex = hit.index + wordOffset;
    const endIndex = hit.index + hit[0].length;
    const after = text.slice(endIndex, endIndex + 2);
    if (after.startsWith("题") || after.startsWith("式") || after.startsWith("得") || after.startsWith("法")) continue;
    // 跳过已被方括号标记覆盖的位置
    if (markers.some((m) => startIndex >= m.index && startIndex < m.index + m.length)) continue;
    const isAnswer = word === "答案" || word === "参考答案" || word === "标准答案";
    const preserveTag = /^(?:解法|证法|方法)[一二三四五1-5]/.test(word);
    markers.push({
      index: startIndex,
      length: endIndex - startIndex,
      kind: isAnswer ? "answer" : "body",
      bracketed: false,
      preserveTag,
    });
  }

  markers.sort((left, right) => left.index - right.index);

  if (!markers.length) {
    const cleaned = stripPageFurniture(text)
      .replace(/^(?:第\s*)?\d{1,3}\s*(?:题)?\s*[.．、:：)）]\s*/, "")
      .replace(/^[(（]\s*\d{1,2}\s*[)）]\s*/, "")
      .replace(/^[一二三四五六七八九十]+\s*[、.．]\s*/, "")
      .trim();
    return { answer: "", body: cleaned };
  }

  const firstAnswer = markers.find((marker) => marker.kind === "answer");
  // 若有带括号的正文标记（如【参考证明】【解法一】【解析】），优先选它，防止题干里换行的「证明：结论」抢跑
  const firstBracketedBody = markers.find((marker) => marker.kind === "body" && marker.bracketed);
  const firstBody = firstBracketedBody ?? markers.find((marker) => marker.kind === "body");

  let answer = "";
  if (firstAnswer) {
    const end = markers.find((marker) => marker.index > firstAnswer.index);
    answer = text.slice(firstAnswer.index + firstAnswer.length, end ? end.index : text.length).trim();
    answer = stripPageFurniture(answer).replace(/^[。，,；;\s]+/, "").slice(0, 200);
  }

  // 解析正文：从第一个有效「解析/证明」标记开始到段尾（多解法标记如【解法一】保留标记头）
  const body = firstBody
    ? stripPageFurniture(text.slice(firstBody.preserveTag ? firstBody.index : firstBody.index + firstBody.length))
    : firstAnswer
      ? stripPageFurniture(text.slice(firstAnswer.index + firstAnswer.length))
      : stripPageFurniture(text);

  return { answer, body };
}

/**
 * 清掉解析原文里混进来的页眉页脚噪声。
 * 这类试卷（公众号/群号水印）每页都有：「公众号：XXX」「QQ教师群：123」
 * 「第 x 页 共 y 页」，它们夹在题目中间会干扰阅读，也不该进 reference 字段。
 */
export function stripPageFurniture(text: string): string {
  return text
    .replace(/(微信)?公众号[：:]\s*\S*/g, "")
    .replace(/QQ\s*(教师|学生)?群[：:]\s*\d*/g, "")
    .replace(/第\s*\d+\s*页\s*[，,]?\s*共\s*\d+\s*页/g, "")
    .replace(/[（(]\s*(微信)?公众号[：:]\s*\S*?\s*[)）]/g, "")
    .replace(/视频号\s*\/?\s*B\s*站[：:]\s*\S*/g, "")
    .replace(/扫码领取[^\n]*/g, "")
    // 大题标题行：「四、解答题：本大题共5小题，第15题13分…」不是题目内容
    .replace(/^\s*[一二三四五六七八九十]+\s*[、.]\s*(单选题|多选题|选择题|填空题|解答题|判断题|计算题)[^\n]*$/gm, "")
    // 分值说明行：「本大题共5小题，第15题13分」
    .replace(/^\s*本大题共\s*\d+\s*(小题|题)[^\n]*$/gm, "")
    // 单独一行只剩标点的去掉
    .replace(/^\s*[，。；;、]+\s*$/gm, "")
    // 「（金华陈老师）」这类作者署名，不是题目内容
    .replace(/[（(]\s*[^（()）\n]{1,12}老师\s*[)）]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n")
    .trim();
}

export type AnswerDocExtractionGroup<TItem extends { printedNumber: string; answerHint: string; analysis: string }> = {
  docId: string;
  docName: string;
  items: TItem[];
};

const COMMON_MATH_STOP_TERMS = new Set([
  "因为", "所以", "证明", "可得", "已知", "于是", "存在", "任意", "如果", "那么",
  "其中", "并且", "或者", "对于", "使得", "满足", "可以", "得到", "如下", "题目",
  "参考", "解答", "答案", "解析", "小题", "我们", "容易", "显然", "注意到",
]);

function extractMathRelevanceTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  const normalized = text.replace(/\s+/g, " ");
  // 1. LaTeX 数学命令（忽略格式修饰符）
  for (const match of normalized.matchAll(/\\([a-zA-Z]{2,16})/g)) {
    const cmd = match[1];
    if (!["left", "right", "text", "mathrm", "mathbf", "quad", "qquad", "displaystyle", "cdot", "cdots", "ldots", "frac", "dfrac", "begin", "end"].includes(cmd)) {
      tokens.add(`\\${cmd}`);
    }
  }
  // 2. 两位及以上数字（如 2021、14、13、24）与特征变量表达式（如 y''、f'(x)、x_k、a_n）
  for (const match of normalized.matchAll(/\b\d{2,5}\b/g)) tokens.add(match[0]);
  for (const match of normalized.matchAll(/[a-zA-Z](?:''|'|_\{?[a-zA-Z0-9]+\}?|\([a-zA-Z0-9,]+\))/g)) {
    tokens.add(match[0].toLowerCase());
  }
  // 3. 中文 2-3 字数学特征片段（如 切线、重心、初值、偏导、级数、收敛、行列式、既约分数）
  const cjkRuns = normalized.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i += 1) {
      const bi = run.slice(i, i + 2);
      if (!COMMON_MATH_STOP_TERMS.has(bi)) tokens.add(bi);
    }
  }
  return tokens;
}

function normalizeQuestionNoKey(value: string): string {
  return value.replace(/[^0-9]/g, "").replace(/^0+/, "");
}

/**
 * 计算一份解析文档的提取结果与目标原卷各题的契合度分值。
 * 用于单原卷同时挂了多份互斥解析（如补赛 2A 参考答案 + 2B 参考答案）时自动选出真正匹配的一份。
 */
export function scoreAnswerDocAgainstPaper(
  questions: ReadonlyArray<{ number: string; stem: string; type: string }>,
  items: ReadonlyArray<{ printedNumber: string; answerHint: string; analysis: string }>,
): number {
  if (!questions.length || !items.length) return -100;
  const questionByNo = new Map(questions.map((q) => [normalizeQuestionNoKey(q.number), q]));
  const stemTokensByNo = new Map(questions.map((q) => [normalizeQuestionNoKey(q.number), extractMathRelevanceTokens(q.stem)]));
  const matchedNumbers = new Set<string>();
  let totalScore = 0;

  for (const item of items) {
    const key = normalizeQuestionNoKey(item.printedNumber);
    const target = questionByNo.get(key);
    if (!target) continue;
    matchedNumbers.add(key);

    const stemTokens = stemTokensByNo.get(key) ?? new Set<string>();
    const ansTokens = extractMathRelevanceTokens(`${item.answerHint} ${item.analysis}`);
    let shared = 0;
    for (const token of stemTokens) {
      if (ansTokens.has(token)) shared += 1;
    }
    const overlapRatio = stemTokens.size > 0 ? shared / Math.min(stemTokens.size, 12) : 0;
    totalScore += Math.min(3, shared * 0.45) + overlapRatio * 2;

    // 题型契合度：填空/选择题配短答案明显加分；纯填空题却匹配到无短结论的纯证明段落则扣分
    const hasShortHint = Boolean(item.answerHint.trim()) && item.answerHint.trim().length <= 100;
    const looksLikePureProof = !hasShortHint
      && /^(?:我们来证明|充分性|必要性|证[:：]|【参考证明】|证明[:：])/.test(item.analysis.trim());
    if (target.type === "single" || target.type === "multiple") {
      if (/^[A-H]{1,6}$/i.test(item.answerHint.replace(/[\s,，、]/g, ""))) totalScore += 2.5;
      else if (looksLikePureProof) totalScore -= 2.0;
    } else if (target.type === "fill") {
      if (hasShortHint) totalScore += 2.0;
      else if (looksLikePureProof) totalScore -= 2.0;
    } else if (target.type === "answer" && /证明/.test(target.stem)) {
      if (/证明|证得|故|综上|成立/.test(item.analysis)) totalScore += 0.6;
    }
  }

  const coverage = matchedNumbers.size / questions.length;
  return totalScore + coverage * 1.5;
}

function areAnswerGroupsCompeting<TItem extends { printedNumber: string; answerHint: string; analysis: string }>(
  left: AnswerDocExtractionGroup<TItem>,
  right: AnswerDocExtractionGroup<TItem>,
): boolean {
  if (hasExamFacetConflict(left.docName, right.docName)) return true;
  const leftNums = new Set(left.items.map((item) => normalizeQuestionNoKey(item.printedNumber)).filter(Boolean));
  const rightNums = new Set(right.items.map((item) => normalizeQuestionNoKey(item.printedNumber)).filter(Boolean));
  if (!leftNums.size || !rightNums.size) return false;
  let overlap = 0;
  for (const num of leftNums) if (rightNums.has(num)) overlap += 1;
  const threshold = Math.max(2, Math.ceil(Math.min(leftNums.size, rightNums.size) * 0.5));
  return overlap >= threshold;
}

/**
 * 筛选同一份原卷下可安全合并的解析组：
 * - 互补型（如「小题解析」Q1-14 +「大题解析」Q15-19，题号不冲突且无卷别冲突）全部保留；
 * - 互斥竞争型（如「2A 参考答案」与「2B 参考答案」同覆盖 Q1-6 或存在卷别冲突）仅保留内容契合度最高的一份。
 */
export function selectCompatibleAnswerGroups<TItem extends { printedNumber: string; answerHint: string; analysis: string }>(
  questions: ReadonlyArray<{ number: string; stem: string; type: string }>,
  groups: ReadonlyArray<AnswerDocExtractionGroup<TItem>>,
): { selected: AnswerDocExtractionGroup<TItem>[]; skipped: AnswerDocExtractionGroup<TItem>[] } {
  if (groups.length <= 1) return { selected: [...groups], skipped: [] };
  let hasCompetition = false;
  for (let i = 0; i < groups.length && !hasCompetition; i += 1) {
    for (let j = i + 1; j < groups.length; j += 1) {
      if (areAnswerGroupsCompeting(groups[i], groups[j])) {
        hasCompetition = true;
        break;
      }
    }
  }
  if (!hasCompetition) return { selected: [...groups], skipped: [] };

  const ranked = groups
    .map((group, index) => ({
      group,
      index,
      score: scoreAnswerDocAgainstPaper(questions, group.items),
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index);

  const selected: AnswerDocExtractionGroup<TItem>[] = [];
  const skipped: AnswerDocExtractionGroup<TItem>[] = [];
  for (const candidate of ranked) {
    if (selected.some((chosen) => areAnswerGroupsCompeting(chosen, candidate.group))) {
      skipped.push(candidate.group);
    } else {
      selected.push(candidate.group);
    }
  }
  return { selected, skipped };
}

/**
 * 纯参考答案（如「1．A」「9．ABD」「12．$-\frac{3}{5}$」）没有【答案】/【解析】前缀且长度很短。
 * 识别这类直接给出的简短答案，避免被「正文长度 < 12」规则误丢。
 */
export function extractDirectShortAnswer(segmentText: string): string {
  const cleaned = stripPageFurniture(segmentText)
    .replace(/^(?:第\s*)?\d{1,3}\s*(?:题)?\s*[.．、:：)）]\s*/, "")
    .replace(/^[(（]\s*\d{1,2}\s*[)）]\s*/, "")
    .replace(/^[一二三四五六七八九十]+\s*[、.．]\s*/, "")
    .trim();
  if (!cleaned || cleaned.includes("\n")) return "";
  if (cleaned.length > 160) return "";
  if (/^(?:选择题|单选题|多选题|填空题|解答题|参考答案|答案|评分标准|略|见解析)$/.test(cleaned)) return "";
  // 纯选项字母、含 LaTeX 公式或简洁数值/区间结果
  if (/^[A-H]{1,8}$/i.test(cleaned.replace(/[\s,，、]/g, ""))) return cleaned.replace(/[\s,，、]/g, "").toUpperCase();
  if (/\$[^$]+\$/.test(cleaned) && cleaned.length <= 160) return cleaned;
  if (/^[-+−]?\d[\d./a-zA-Z\s,，;；（）()[\]+\-*/^√πe]*$/.test(cleaned) && cleaned.length <= 60) return cleaned;
  return "";
}

export function answerHintFromText(text: string): string {
  const patterns = [
    /故选\s*[:：]?\s*([A-D]{1,4})/,
    /答案\s*[:：]\s*([^\n]{1,40})/,
    /故答案为\s*[:：]?\s*([^\n]{1,30})/,
  ];
  for (const pattern of patterns) {
    const hit = pattern.exec(text);
    if (hit?.[1]) return hit[1].trim().replace(/[。；;，,]$/, "");
  }
  return "";
}

/**
 * 转录专用提示词：只要「看清字」，不要「切分题目」。
 *
 * 之前的做法是让模型边看边切题、边标题号，结果模型常把几十道题合并成一条
 * （实测出现过单条 5700 字），导致后面全部错位。切分这件事交给代码用正则做，
 * 比模型稳定得多——模型只负责把页面上的字原样转录出来。
 */
const ANSWER_TRANSCRIBE_SYSTEM = [
  "你在把一页「答案解析/参考解答」图片原样转录成文字。只读取图片中明确可见的内容，不要总结、不要改写、不要补充。",
  "按页面上原来的顺序逐行转录：大题标题、题号、题干、答案、解析或证明步骤、公式、结论全都要，一个字都不要漏。",
  "题号必须保留页面上原本的写法（如「17.」「17．」「17、」「第17题」「(17)」「一、填空题」「(1)」「二、」「三、」），不要统一格式、不要补全、不要重新编号。",
  "页面上有「参考答案」「参考解答」「【参考证明】」「解析」「解：」「证明：」「（1）（2）」这些字样时也要原样保留，它们是后面切分题目用的依据。",
  "数学表达式转为用单个 $ 包裹的 LaTeX，例如 $\\frac{3}{4}$、$\\sqrt{3}$、$\\triangle ABC$。",
  "看不清的字用 □ 代替，不要猜测。",
  "只返回严格 JSON，不要任何解释。格式：{\"text\":\"转录出来的全部文字\"}",
].join("\n");

export type RoleReconcileResult = {
  setId: string;
  updatedCount: number;
  paperCount: number;
  answerCount: number;
  pairedCount: number;
  cancelledAnswerJobs: number;
};

/**
 * 无损角色纠偏与套内原卷-解析配对：
 * - 不删除任何题目或文件；
 * - 依据文件名语义（参考解答 / 参考答案 / 合订版配套检测）+ 已有出题密度，
 *   纠正误标为「原卷」的解析文档，并为多场考试混合套（如「07-第七届」「12-第十二届」）建立 1 对 1 配对；
 * - 对 0 题且尚未完成识题的纯解析文档，停止其多余的整卷出题任务，释放队列。
 */
export async function reconcileSetRoles(ownerId: string, setId: string): Promise<RoleReconcileResult> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const set = sqlite.prepare("SELECT id FROM paper_sets WHERE id = ? AND owner_id = ?").get(setId, ownerId) as { id: string } | undefined;
  if (!set) throw new Error("试卷套不存在");

  const docs = sqlite.prepare(
    `SELECT id, name, COALESCE(source_role,'paper') AS role, paired_document_id AS pairedDocumentId,
            status, page_count AS pageCount, created_at AS createdAt,
            (SELECT COUNT(*) FROM questions q WHERE q.document_id = documents.id) AS questionCount,
            (SELECT COUNT(*) FROM questions q WHERE q.document_id = documents.id AND TRIM(COALESCE(q.answer, '')) <> '') AS answeredCount
       FROM documents WHERE paper_set_id = ? AND owner_id = ? AND source_removed_at IS NULL`,
  ).all(setId, ownerId) as SetDocument[];

  if (docs.length < 2) {
    return { setId, updatedCount: 0, paperCount: docs.filter((d) => d.role === "paper").length, answerCount: docs.filter((d) => d.role === "answer").length, pairedCount: 0, cancelledAnswerJobs: 0 };
  }

  const purePaperDocs = docs.filter((doc) => classifyDocumentName(doc.name) === "paper");
  const hasNonPureAnswer = docs.some((doc) => classifyDocumentName(doc.name) !== "pure_answer");
  const papers: SetDocument[] = [];
  const answers: SetDocument[] = [];

  for (const doc of docs) {
    const kind = classifyDocumentName(doc.name);
    if (kind === "pure_answer" && hasNonPureAnswer) {
      answers.push(doc);
    } else if (kind === "combined" && hasPairedPurePaper(doc.name, purePaperDocs, doc.id)) {
      answers.push(doc);
    } else if (doc.role === "answer" && doc.questionCount === 0 && !isExplicitPaperOnlyName(doc.name)) {
      // 保留人工切换或内容识别兜底已标为「解析」的 0 题中性文档，避免批量纠偏覆盖用户/内容判定
      answers.push(doc);
    } else {
      papers.push(doc);
    }
  }
  if (!papers.length && docs.length) {
    papers.push(docs[0]);
    const idx = answers.findIndex((a) => a.id === docs[0].id);
    if (idx >= 0) answers.splice(idx, 1);
  }

  const { pairs } = pairAnswersToPapers(papers, answers);
  const targetPairByAnswer = new Map<string, string>();
  for (const [paperId, matchedAnswers] of pairs) {
    for (const ans of matchedAnswers) targetPairByAnswer.set(ans.id, paperId);
  }

  const timestamp = now();
  let updatedCount = 0;
  let cancelledAnswerJobs = 0;
  sqliteTransaction((transaction) => {
    for (const paper of papers) {
      if (paper.role !== "paper" || paper.pairedDocumentId !== null) {
        transaction.prepare("UPDATE documents SET source_role = 'paper', paired_document_id = NULL, updated_at = ? WHERE id = ? AND owner_id = ?")
          .run(timestamp, paper.id, ownerId);
        updatedCount += 1;
      }
    }
    for (const ans of answers) {
      const targetPaperId = targetPairByAnswer.get(ans.id) ?? null;
      if (ans.role !== "answer" || (ans.pairedDocumentId ?? null) !== targetPaperId) {
        transaction.prepare("UPDATE documents SET source_role = 'answer', paired_document_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
          .run(targetPaperId, timestamp, ans.id, ownerId);
        updatedCount += 1;
      }
      // 尚未出题的纯解析文档若仍卡在队列/暂停态且分页图已备齐（且没有正在运行的 processing worker 租约），
      // 直接收口为 complete（等待对齐），避免重复占用识题队列。
      if (ans.questionCount === 0 && ["extracting", "failed", "awaiting_model"].includes(ans.status)) {
        const activeProcessing = transaction.prepare(
          "SELECT 1 FROM document_jobs WHERE document_id = ? AND status = 'processing' LIMIT 1",
        ).get(ans.id);
        const storedPages = (transaction.prepare("SELECT COUNT(*) AS count FROM pages WHERE document_id = ?").get(ans.id) as { count: number }).count;
        if (!activeProcessing && storedPages > 0 && storedPages === ans.pageCount) {
          const jobUpdate = transaction.prepare(
            "UPDATE document_jobs SET status = 'complete', lease_owner = NULL, lease_expires_at = NULL, next_attempt_at = NULL, last_error = NULL, stream_phase = 'complete', stream_message = '已归类为解析文档，等待按套对齐', finished_at = ?, updated_at = ? WHERE document_id = ? AND status IN ('queued','retry_wait','paused','failed')",
          ).run(timestamp, timestamp, ans.id);
          transaction.prepare("UPDATE documents SET status = 'complete', error = NULL, updated_at = ? WHERE id = ? AND owner_id = ?")
            .run(timestamp, ans.id, ownerId);
          if (jobUpdate.changes > 0) cancelledAnswerJobs += 1;
        }
      }
    }
  });

  return {
    setId,
    updatedCount,
    paperCount: papers.length,
    answerCount: answers.length,
    pairedCount: targetPairByAnswer.size,
    cancelledAnswerJobs,
  };
}

export type BatchRoleReconcileResult = {
  scannedSetCount: number;
  reconciledSetCount: number;
  updatedFileCount: number;
  pairedCount: number;
  cancelledAnswerJobs: number;
  results: RoleReconcileResult[];
};

/**
 * 批量无损角色纠偏：对当前用户的全部（或指定）试卷套依次执行 `reconcileSetRoles`。
 * 不删除任何题目或文件，仅纠正误标的原卷/解析角色、建立多场次 1 对 1 配对并释放多余队列任务。
 */
export async function reconcileAllSetRoles(ownerId: string, setIds?: string[]): Promise<BatchRoleReconcileResult> {
  await ensureDatabase();
  const sqlite = getSqlite();
  const allOwned = sqlite.prepare(
    "SELECT id FROM paper_sets WHERE owner_id = ? ORDER BY created_at ASC",
  ).all(ownerId) as Array<{ id: string }>;

  let targetIds: string[];
  if (setIds !== undefined) {
    const ownedSet = new Set(allOwned.map((row) => row.id));
    targetIds = Array.from(new Set(setIds)).filter((id) => ownedSet.has(id));
  } else {
    targetIds = allOwned.map((row) => row.id);
  }

  const results: RoleReconcileResult[] = [];
  let reconciledSetCount = 0;
  let updatedFileCount = 0;
  let pairedCount = 0;
  let cancelledAnswerJobs = 0;

  for (const id of targetIds) {
    const outcome = await reconcileSetRoles(ownerId, id);
    results.push(outcome);
    if (outcome.updatedCount > 0 || outcome.cancelledAnswerJobs > 0) {
      reconciledSetCount += 1;
    }
    updatedFileCount += outcome.updatedCount;
    pairedCount += outcome.pairedCount;
    cancelledAnswerJobs += outcome.cancelledAnswerJobs;
  }

  return {
    scannedSetCount: targetIds.length,
    reconciledSetCount,
    updatedFileCount,
    pairedCount,
    cancelledAnswerJobs,
    results,
  };
}

/**
 * 给一份文档打「它有多像解析」的分。
 *
 * pages 表只存图片，拿不到原文，所以判断依据是这份文档自己的识别结果：
 *   - 它名下有几道题：解析文档一般不出题（题都在原卷上），原卷一定有题；
 *   - 题目里有多少答案/解析文字：解析文档的答案密度明显更高。
 * 分值越大越像解析；两份文档分值差得开时，就能稳定判断谁是原卷。
 */
export async function recognizeSet(ownerId: string, setId: string, profileId?: string): Promise<SetRecognitionResult> {
  await ensureDatabase();
  const sqlite = getSqlite();

  const set = sqlite.prepare(
    "SELECT id, name, COALESCE(import_mode, 'auto') AS mode FROM paper_sets WHERE id = ? AND owner_id = ?",
  ).get(setId, ownerId) as { id: string; name: string; mode: string } | undefined;
  if (!set) throw new Error("试卷不存在");

  const docs = sqlite.prepare(
    `SELECT id, name, COALESCE(source_role,'paper') AS role, paired_document_id AS pairedDocumentId,
            mime_type AS mimeType, checksum, page_count AS pageCount, status, created_at AS createdAt,
            (SELECT COUNT(*) FROM questions q WHERE q.document_id = documents.id) AS questionCount,
            (SELECT COUNT(*) FROM questions q WHERE q.document_id = documents.id AND TRIM(COALESCE(q.answer, '')) <> '') AS answeredCount
       FROM documents WHERE paper_set_id = ? AND owner_id = ? AND source_removed_at IS NULL`,
  ).all(setId, ownerId) as SetDocument[];

  // ---- 定角色 + 多场次精准配对 ----
  // 支持单原卷套（1 原卷 + N 解析）与多场次文件夹套（如「07-第七届」含 5 份原卷 + 5 份参考解答）：
  //   1. 只有一份文档 → 它就是原卷；
  //   2. 多份文档 → 结合文件名语义（pure_answer / combined / paper）与出题/答案密度区分原卷与解析；
  //   3. 通过 `pairAnswersToPapers` 为每份解析精准绑定到对应的原卷（不再把多场次的解析全部塞进同一份原卷）。
  let papers: SetDocument[] = [];
  let answers: SetDocument[] = [];
  if (docs.length === 1) {
    papers = [docs[0]];
    answers = [];
  } else {
    if (docs.some((doc) => ["uploading", "awaiting_model", "extracting"].includes(doc.status))) {
      throw new Error("套内还有文档在识别，请等全部完成后再按套识别");
    }
    if (docs.some((doc) => doc.status === "failed")) {
      throw new Error("套内有文档识别失败，请先重试后再按套识别");
    }
    const questionDocs = docs.filter((doc) => doc.questionCount > 0);
    if (!questionDocs.length) {
      throw new Error("这套里没有找到有题目的原卷，请检查文件是否都已识别完成");
    }
    const answerRatio = (doc: SetDocument) => doc.answeredCount / Math.max(1, doc.questionCount);
    const purePaperNames = docs.filter((doc) => classifyDocumentName(doc.name) === "paper");
    const hasNonPureAnswer = docs.some((doc) => classifyDocumentName(doc.name) !== "pure_answer");
    const lowAnswerQuestionDocs = questionDocs.filter((doc) => answerRatio(doc) < 0.6 && classifyDocumentName(doc.name) !== "pure_answer");

    const answerIds = new Set<string>();
    for (const doc of docs) {
      const kind = classifyDocumentName(doc.name);
      if (doc.questionCount === 0) {
        answerIds.add(doc.id);
      } else if (kind === "pure_answer" && hasNonPureAnswer) {
        answerIds.add(doc.id);
      } else if (kind === "combined" && hasPairedPurePaper(doc.name, purePaperNames, doc.id)) {
        answerIds.add(doc.id);
      } else if (answerRatio(doc) >= 0.6 && lowAnswerQuestionDocs.some((p) => p.id !== doc.id && (lowAnswerQuestionDocs.length === 1 || examPairScore(doc.name, p.name) >= 0.42))) {
        answerIds.add(doc.id);
      }
    }

    papers = docs.filter((doc) => !answerIds.has(doc.id) && doc.questionCount > 0);
    if (!papers.length) {
      // 兜底：若所有有题文档都带高比例答案（例如原卷自己带答案，无其它纯原卷），选答案占比最低/题数最多者作原卷
      const primary = questionDocs.slice().sort((left, right) =>
        answerRatio(left) - answerRatio(right)
        || right.questionCount - left.questionCount
        || left.createdAt.localeCompare(right.createdAt))[0];
      papers = [primary];
      answerIds.delete(primary.id);
    }
    answers = docs.filter((doc) => answerIds.has(doc.id));

    const { pairs } = pairAnswersToPapers(papers, answers);
    const pairByAnswerId = new Map<string, string>();
    for (const [paperId, matched] of pairs) {
      for (const ans of matched) pairByAnswerId.set(ans.id, paperId);
    }
    for (const doc of docs) {
      const role = answerIds.has(doc.id) ? "answer" : "paper";
      const pairedId = role === "answer" ? (pairByAnswerId.get(doc.id) ?? null) : null;
      doc.role = role;
      doc.pairedDocumentId = pairedId;
      sqlite.prepare("UPDATE documents SET source_role = ?, paired_document_id = ? WHERE id = ? AND owner_id = ?")
        .run(role, pairedId, doc.id, ownerId);
    }
  }
  const primaryPaper = papers[0];
  if (!primaryPaper) throw new Error("这套没有任何可识别的文档");

  const { pairs: pairedGroups, unpaired: unpairedAnswers } = pairAnswersToPapers(papers, answers);

  const result: SetRecognitionResult = {
    setId: set.id,
    setName: set.name,
    paperName: papers.length > 1 ? `${primaryPaper.name} 等 ${papers.length} 份原卷` : primaryPaper.name,
    answerDocCount: answers.length,
    alignedQuestions: 0,
    totalQuestions: 0,
    removedDuplicateQuestions: 0,
    unmatchedNumbers: [],
    lowConfidenceNumbers: [],
    errors: [],
  };

  type AnswerImageRef = { marker: string; key: string; label: string };
  type ExtractedItem = { printedNumber: string; answerHint: string; analysis: string; sourceDoc: string; answerImages?: AnswerImageRef[] };
  let anyPageFailed = false;

  const collectSegments = (rawText: string, sourceDoc: string, imageMap?: Map<string, { key: string; label: string }>) => {
    const segments = splitAnswersByNumber(rawText);
    const added: ExtractedItem[] = [];
    for (const segment of segments) {
      // 整页转录会把题干、选项、水印都带进来，这里只留「【答案】…【解析】…」
      const { answer, body } = extractAnswerBody(segment.text);
      const plainBody = body.replace(/⟦IMG:I\d+⟧/g, "").trim();
      const directShort = !answer ? extractDirectShortAnswer(segment.text) : "";
      if (directShort && plainBody.replace(/\s/g, "").length <= directShort.replace(/\s/g, "").length + 4) {
        added.push({
          printedNumber: segment.number,
          answerHint: directShort,
          analysis: "",
          sourceDoc,
        });
        continue;
      }
      // 正文太短说明这段只剩标题/页眉（该题解析在下一页），但已有明确答案的仍需保留
      if (!answer && plainBody.replace(/\s/g, "").length < 12) continue;
      const answerImages: AnswerImageRef[] = [];
      let finalBody = body;
      if (imageMap && imageMap.size > 0) {
        finalBody = body.replace(/⟦IMG:(I\d+)⟧/g, (_whole, id: string) => {
          const info = imageMap.get(id);
          if (!info) return "";
          const existingIdx = answerImages.findIndex(item => item.key === info.key);
          if (existingIdx >= 0) return `[[image:${existingIdx + 1}]]`;
          answerImages.push({ marker: id, key: info.key, label: info.label });
          return `[[image:${answerImages.length}]]`;
        });
      } else {
        finalBody = body.replace(/⟦IMG:I\d+⟧/g, "").trim();
      }
      added.push({
        printedNumber: segment.number,
        // 优先用【答案】里明确印出来的；没有再从正文里找「故选C」这类线索
        answerHint: answer || answerHintFromText(finalBody),
        analysis: finalBody.replace(/\n{3,}/g, "\n\n").trim(),
        sourceDoc,
        ...(answerImages.length ? { answerImages } : {}),
      });
    }
    return added;
  };

  const normalizeNumber = (value: string) => {
    const digits = value.replace(/[^0-9]/g, "");
    return digits.replace(/^0+/, "");
  };

  for (const paper of papers) {
    const rawPaperAnswers = pairedGroups.get(paper.id) ?? [];
    // 去重同一份原卷下重复上传的相同解析文件（同 checksum 或同名同页数），避免重复转录并把解析拼两遍
    const seenAnswerKey = new Set<string>();
    const paperAnswers = rawPaperAnswers.filter((doc) => {
      const dedupKey = doc.checksum
        ? `sha:${doc.checksum}`
        : `name:${doc.name.trim().toLowerCase()}:${doc.pageCount}`;
      if (seenAnswerKey.has(dedupKey)) return false;
      seenAnswerKey.add(dedupKey);
      return true;
    });
    const questions = sqlite.prepare(
      `SELECT id, number, stem, type, COALESCE(answer, '') AS answer,
              COALESCE(analysis, '') AS analysis, extraction_issues_json AS extractionIssuesJson
         FROM questions WHERE document_id = ? ORDER BY CAST(number AS INTEGER)`,
    ).all(paper.id) as PaperQuestion[];
    result.totalQuestions += questions.length;
    if (!questions.length) {
      if (papers.length === 1) {
        throw new Error("原卷还没有识别出题目，请先识别原卷（或等待识别队列完成）再按套识别");
      }
      continue;
    }
    if (!paperAnswers.length) continue;

    const questionByNumber = new Map(questions.map((question) => [question.number, question]));
    const subject = (sqlite.prepare("SELECT subject, grade FROM documents WHERE id = ?").get(paper.id) as { subject: string | null; grade: string | null }) ?? { subject: "数学", grade: "" };
    const docGroups: AnswerDocExtractionGroup<ExtractedItem>[] = [];

    for (const answerDoc of paperAnswers) {
      // Word 解析文档如果已有本地精确解析结果（含 MathType/OMML 公式、答案表格、配图），优先直接提取，0 耗时且公式无损
      if (answerDoc.mimeType && isWordDocument(answerDoc.mimeType)) {
        const wordParse = await loadWordParse(answerDoc.id).catch(() => null);
        if (wordParse && wordParse.report.layout !== "positioned") {
          const keys = wordStorageKeys(answerDoc.id);
          const imageMap = new Map<string, { key: string; label: string }>();
          for (const asset of wordParse.assets) {
            if (asset.role !== "image") continue;
            const key = asset.key || keys.asset(asset.id, asset.mime);
            imageMap.set(asset.id, { key, label: `解析配图 ${imageMap.size + 1}` });
          }
          const minWordHits = paperAnswers.length > 1 ? 2 : Math.max(2, Math.floor(questions.length * 0.5));
          const wordExtracted = collectSegments(
            wordPlainTextWithFormulas(wordParse, { keepImageMarkers: true }),
            answerDoc.name,
            imageMap,
          );
          if (wordExtracted.length >= minWordHits) {
            docGroups.push({ docId: answerDoc.id, docName: answerDoc.name, items: wordExtracted });
            continue;
          }
        }
      }

      const pages = sqlite.prepare(
        "SELECT page_number AS pageNumber, storage_key AS storageKey FROM pages WHERE document_id = ? ORDER BY page_number",
      ).all(answerDoc.id) as Array<{ pageNumber: number; storageKey: string }>;
      if (!pages.length) { result.errors.push(`${answerDoc.name}：没有已保存的页面`); continue; }

      // 每批 3 页转录，但把整份解析文档所有批次的文字拼在一起后再统一按题号切分，
      // 彻底避免「题干在上一批页底、解析在下一批页顶」导致的跨页断题丢失。
      const BATCH = 3;
      const docBatchTexts: string[] = [];
      for (let start = 0; start < pages.length; start += BATCH) {
        const batch = pages.slice(start, start + BATCH);
        const images = await Promise.all(batch.map(async (page) => {
          const bytes = await getFile(page.storageKey);
          return { page: page.pageNumber, dataUrl: `data:image/jpeg;base64,${bytes.toString("base64")}` };
        }));
        try {
          const teachingSkill = await snapshotTeachingSkill(ownerId, subject.subject || "数学", subject.grade || "", paper.id, `set-align:${setId}:${crypto.randomUUID()}`);
          const call = await callVisionModel({
            ownerId,
            profileId,
            purpose: "answer_import",
            documentId: paper.id,
            system: `${teachingSkill.content}\n${ANSWER_TRANSCRIBE_SYSTEM}`,
            text: `这是解析文件 ${answerDoc.name} 的第 ${start + 1}–${Math.min(start + BATCH, pages.length)} 页（共 ${pages.length} 页）。请把这 ${batch.length} 页上的文字全部原样转录出来。`,
            images,
            jsonMode: true,
            // 转录比切分输出更长，给足额度避免截断
            maxOutputTokens: 16000,
          });
          if (process.env.JIANTI_DEBUG_ALIGN) {
            console.log(`[align-debug] ${answerDoc.name} 第${start + 1}-${Math.min(start + BATCH, pages.length)}页 转录 ${call.content.length} 字`);
          }
          const parsed = parseJsonContent(call.content);
          const rawText = typeof parsed.text === "string"
            ? parsed.text
            : Array.isArray(parsed.items)
              ? (parsed.items as Array<Record<string, unknown>>).map((item) => String(item.analysis ?? item.text ?? "")).join("\n")
              : "";
          if (rawText.trim()) docBatchTexts.push(rawText.trim());
        } catch (error) {
          anyPageFailed = true;
          result.errors.push(`${answerDoc.name} 第 ${start + 1}–${Math.min(start + BATCH, pages.length)} 页：${error instanceof Error ? error.message : "答案识别失败"}`);
        }
      }
      if (docBatchTexts.length) {
        const items = collectSegments(docBatchTexts.join("\n"), answerDoc.name);
        if (items.length) docGroups.push({ docId: answerDoc.id, docName: answerDoc.name, items });
      }
    }

    // 竞争解析防串卷：若同一份单原卷挂了多份互斥卷别的解析（例如 2A 参考答案 + 2B 参考答案），
    // 按题干关键词/公式/题型契合度只采用最匹配的一份，绝不把两套不同试卷的解析拼在一起或互相覆盖！
    const selection = selectCompatibleAnswerGroups(questions, docGroups);
    if (selection.skipped.length) {
      result.errors.push(
        `${papers.length > 1 ? `${paper.name}：` : ""}检测到多份互斥解析，已按内容自动采用最匹配的解析，跳过：${selection.skipped.map((g) => g.docName).join("、")}`,
      );
    }
    const extracted = selection.selected.flatMap((group) => group.items);
    if (!extracted.length) continue;

    const usableItems = extracted.filter((item) => normalizeNumber(item.printedNumber));
    const anchoredHits = usableItems.filter((item) => questionByNumber.has(normalizeNumber(item.printedNumber))).length;
    const useAnchor = usableItems.length >= Math.max(2, Math.floor(extracted.length * 0.6))
      && anchoredHits >= Math.max(2, Math.floor(usableItems.length * 0.7));

    const timestamp = now();
    const appliedIds: Array<{ id: string; number: string; confidence: number }> = [];
    const paperFirstPageId = (sqlite.prepare(
      "SELECT id FROM pages WHERE document_id = ? ORDER BY page_number LIMIT 1",
    ).get(paper.id) as { id: string } | undefined)?.id ?? null;

    const attachAnswerImages = (transaction: ReturnType<typeof getSqlite>, questionId: string, images?: AnswerImageRef[]) => {
      if (!images?.length || !paperFirstPageId) return;
      const existingKeys = new Set(
        (transaction.prepare("SELECT source_key AS sourceKey FROM question_assets WHERE question_id = ? AND role = 'answer'").all(questionId) as Array<{ sourceKey: string | null }>)
          .map(row => row.sourceKey).filter((value): value is string => Boolean(value)),
      );
      let nextPosition = (transaction.prepare("SELECT COALESCE(MAX(position), -1) AS maxPos FROM question_assets WHERE question_id = ?").get(questionId) as { maxPos: number }).maxPos + 1;
      for (const img of images) {
        if (existingKeys.has(img.key)) continue;
        existingKeys.add(img.key);
        transaction.prepare(
          `INSERT INTO question_assets
            (id, question_id, page_id, kind, role, label, source_key, crop_key, bbox_json, position, created_at)
           VALUES (?, ?, ?, 'figure', 'answer', ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(), questionId, paperFirstPageId, img.label, img.key, img.key,
          JSON.stringify({ x: 0, y: 0, width: 1, height: 1 }), nextPosition++, timestamp,
        );
      }
    };

    if (useAnchor) {
      const merged = new Map<string, { answerHint: string; analysis: string; answerImages: AnswerImageRef[] }>();
      for (const item of usableItems) {
        const key = normalizeNumber(item.printedNumber);
        const existing = merged.get(key);
        if (!existing) {
          merged.set(key, { answerHint: item.answerHint, analysis: item.analysis, answerImages: [...(item.answerImages ?? [])] });
        } else {
          const offset = existing.answerImages.length;
          const shiftedAnalysis = offset > 0 && item.answerImages?.length
            ? item.analysis.replace(/\[\[image:(\d+)\]\]/g, (_m, n: string) => `[[image:${Number(n) + offset}]]`)
            : item.analysis;
          merged.set(key, {
            answerHint: existing.answerHint || item.answerHint,
            analysis: [existing.analysis, shiftedAnalysis].filter(Boolean).join("\n"),
            answerImages: [...existing.answerImages, ...(item.answerImages ?? [])],
          });
        }
      }
      const prunedIssuesJsonFor = (target: PaperQuestion, nextAnswer: string, nextAnalysis: string) => {
        let parsedIssues: ExtractionIssue[] = [];
        try { parsedIssues = JSON.parse(target.extractionIssuesJson || "[]") as ExtractionIssue[]; } catch { parsedIssues = []; }
        return JSON.stringify(pruneResolvedExtractionIssues(parsedIssues, {
          answer: nextAnswer || target.answer,
          analysis: nextAnalysis || target.analysis,
        }));
      };
      sqliteTransaction((transaction) => {
        for (const [key, value] of merged) {
          const target = questionByNumber.get(key);
          if (!target) { result.unmatchedNumbers.push(key); continue; }
          const nextIssuesJson = prunedIssuesJsonFor(target, value.answerHint, value.analysis);
          transaction.prepare(
            `UPDATE questions SET answer = CASE WHEN ? <> '' THEN ? ELSE answer END,
               analysis = CASE WHEN ? <> '' THEN ? ELSE analysis END,
               reference_answer = CASE WHEN ? <> '' THEN ? ELSE reference_answer END,
               reference_analysis = CASE WHEN ? <> '' THEN ? ELSE reference_analysis END,
               extraction_issues_json = ?,
               needs_human_review = 1,
               status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'needs_attention' END,
               updated_at = ?, ${staleAiReviewSql()} WHERE id = ?`,
          ).run(
            value.answerHint, value.answerHint, value.analysis, value.analysis,
            value.answerHint, value.answerHint, value.analysis, value.analysis,
            nextIssuesJson, timestamp, target.id,
          );
          attachAnswerImages(transaction, target.id, value.answerImages);
          appliedIds.push({ id: target.id, number: target.number, confidence: 0.95 });
        }
      });
      if (merged.size !== questions.length) {
        const missing = questions.filter((question) => !merged.has(question.number)).length;
        if (missing > 0) result.errors.push(`${papers.length > 1 ? `${paper.name}：` : ""}有 ${missing} 题在解析里没找到对应题号，请人工补全`);
      }
    } else {
      if (extracted.length > questions.length) {
        result.errors.push(`${papers.length > 1 ? `${paper.name}：` : ""}解析里识别到 ${extracted.length} 段，原卷 ${questions.length} 题，超出的部分已忽略；这种文件建议人工核对`);
      } else if (extracted.length < questions.length) {
        result.errors.push(`${papers.length > 1 ? `${paper.name}：` : ""}解析里只识别到 ${extracted.length} 段，原卷 ${questions.length} 题，后 ${questions.length - extracted.length} 题未配上答案`);
      }
      sqliteTransaction((transaction) => {
        extracted.forEach((item, index) => {
          const target = questions[index];
          if (!target) return;
          let parsedIssues: ExtractionIssue[] = [];
          try { parsedIssues = JSON.parse(target.extractionIssuesJson || "[]") as ExtractionIssue[]; } catch { parsedIssues = []; }
          const nextIssuesJson = JSON.stringify(pruneResolvedExtractionIssues(parsedIssues, {
            answer: item.answerHint || target.answer,
            analysis: item.analysis || target.analysis,
          }));
          transaction.prepare(
            `UPDATE questions SET answer = CASE WHEN ? <> '' THEN ? ELSE answer END,
               analysis = CASE WHEN ? <> '' THEN ? ELSE analysis END,
               reference_answer = CASE WHEN ? <> '' THEN ? ELSE reference_answer END,
               reference_analysis = CASE WHEN ? <> '' THEN ? ELSE reference_analysis END,
               extraction_issues_json = ?,
               needs_human_review = 1,
               status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'needs_attention' END,
               updated_at = ?, ${staleAiReviewSql()} WHERE id = ?`,
          ).run(
            item.answerHint, item.answerHint, item.analysis, item.analysis,
            item.answerHint, item.answerHint, item.analysis, item.analysis,
            nextIssuesJson, timestamp, target.id,
          );
          attachAnswerImages(transaction, target.id, item.answerImages);
          appliedIds.push({ id: target.id, number: target.number, confidence: 0.85 });
        });
      });
    }

    for (const applied of appliedIds) {
      if (applied.confidence < 0.82) result.lowConfidenceNumbers.push(applied.number);
    }
    result.alignedQuestions += appliedIds.length;
  }

  if (unpairedAnswers.length) {
    result.errors.push(`有 ${unpairedAnswers.length} 份解析未匹配到明确对应的原卷：${unpairedAnswers.map((d) => d.name).join("、")}`);
  }
  // 没有解析文档时明确提示，但不算失败——题目已经识别入库了
  if (!answers.length) {
    result.errors.push(
      docs.length > 1
        ? "套内没有识别出「解析」文档（各份答案密度接近），题目已入库但没有答案可对齐"
        : "这套只有一份文件且本身就含答案，题目已入库，无需对齐",
    );
  }

  result.unmatchedNumbers = Array.from(new Set(result.unmatchedNumbers)).sort((a, b) => Number(a) - Number(b));
  result.lowConfidenceNumbers = Array.from(new Set(result.lowConfidenceNumbers)).sort((a, b) => Number(a) - Number(b));

  // 对齐完成后保留解析文档，只清理它名下残留的自动识别题目
  const failedDocs = new Set(result.errors.map((error) => error.split(" 第 ")[0]));
  const totalQuestions = result.totalQuestions || 0;
  const coverage = totalQuestions > 0 ? result.alignedQuestions / totalQuestions : 0;
  const alignedSomething = result.alignedQuestions > 0 && coverage >= 0.8 && !anyPageFailed;
  if (result.alignedQuestions > 0 && !alignedSomething) {
    result.errors.push(
      anyPageFailed
        ? `有页面没识别成功，可在审核页裁剪该区域重新识别`
        : `只对齐到 ${result.alignedQuestions}/${totalQuestions} 题（不足 80%），可在审核页裁剪解析重新识别`,
    );
  }
  for (const answerDoc of answers) {
    if (failedDocs.has(answerDoc.name)) continue;
    // 只清题目，不动文档：文档要留在套里供对照和重新裁剪识别；并把状态收口为 complete 避免残留 reviewing
    sqliteTransaction((transaction) => {
      transaction.prepare("DELETE FROM questions WHERE document_id = ?").run(answerDoc.id);
      transaction.prepare("UPDATE documents SET status = 'complete', updated_at = ? WHERE id = ? AND owner_id = ?").run(now(), answerDoc.id, ownerId);
    });
  }
  // 解析文档现在都保留，所以「删除的重复题目」不再按文档数统计，改为按清理掉的题目数
  result.removedDuplicateQuestions = 0;

  // 对齐只保证了「解析原文已落到每题上」。接着按题型把答案规整成老师要的样子
  // （选择题=选项字母、填空题=结果、解答题=过程），解析清楚的高把握题直接入库。
  if (result.alignedQuestions > 0) {
    try {
      const { normalizeSetAnswers } = await import("./answer-normalize");
      const normalized = await normalizeSetAnswers(ownerId, setId, profileId);
      result.normalizedQuestions = normalized.length;
      result.autoApprovedQuestions = normalized.filter((item) => item.confident).length;
      result.needsReviewQuestions = normalized.filter((item) => !item.confident).length;
    } catch {
      // 规整失败不影响对齐结果本身，题目仍可在审核页人工处理
    }
  }

  return result;
}

/** 对当前用户所有套执行「按套识别」的答案对齐 + 清理解析旧题（跳过原卷还没题或没有解析的套）。 */
export async function recognizeAllSets(ownerId: string, profileId?: string) {
  await ensureDatabase();
  const sqlite = getSqlite();
  const sets = sqlite.prepare(
    "SELECT id FROM paper_sets WHERE owner_id = ? ORDER BY created_at ASC",
  ).all(ownerId) as Array<{ id: string }>;
  const results: SetRecognitionResult[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const { id } of sets) {
    try {
      results.push(await recognizeSet(ownerId, id, profileId));
    } catch (error) {
      const message = error instanceof Error ? error.message : "按套识别失败";
      if (/还没有识别出题目|缺少原卷/.test(message)) skipped.push({ id, reason: message });
      else results.push({ setId: id, setName: "", paperName: "", answerDocCount: 0, alignedQuestions: 0, totalQuestions: 0, removedDuplicateQuestions: 0, unmatchedNumbers: [], lowConfidenceNumbers: [], errors: [message] });
    }
  }
  return { results, skipped };
}

/** 同一次导入里可能同时触发多份文档，用集合避免同一套被并发对齐两次。 */
const autoAligningSets = new Set<string>();
/** 对齐进行中又被触发：记下来，跑完再补一轮（触发方可能带来的题更全）。 */
const autoAlignPending = new Set<string>();

/**
 * 某份文档的分页/识题结束后，尝试自动对齐它所在的套。
 * 只有「原卷已出题 + 套内有解析文档」才动手，否则跳过（省模型额度）。
 */
export async function autoAlignSetForDocument(ownerId: string, documentId: string): Promise<SetRecognitionResult | null> {
  await ensureDatabase();
  const row = getSqlite().prepare(
    "SELECT paper_set_id AS setId FROM documents WHERE id = ? AND owner_id = ?",
  ).get(documentId, ownerId) as { setId: string | null } | undefined;
  if (!row?.setId) return null;
  return autoAlignSet(ownerId, row.setId);
}

/** 套内原卷有题、且有未对齐的解析文档时，自动跑一次按套识别。 */
export async function autoAlignSet(ownerId: string, setId: string): Promise<SetRecognitionResult | null> {
  await ensureDatabase();
  // 已经有一轮在跑：别并发重复调模型，但要把「再跑一轮」记下来。
  if (autoAligningSets.has(setId)) {
    autoAlignPending.add(setId);
    return null;
  }
  const sqlite = getSqlite();
  // 任何一「套」都不再要求先有解析角色：等套内所有文档收尾后，按内容判角色并对齐。
  const state = sqlite.prepare(
    `SELECT COUNT(*) AS documentCount,
            COALESCE(SUM(CASE WHEN d.status IN ('uploading','awaiting_model','extracting') THEN 1 ELSE 0 END), 0) AS inFlight,
            COALESCE(SUM(CASE WHEN d.status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
            (SELECT COUNT(*) FROM document_jobs j JOIN documents jd ON jd.id = j.document_id
              WHERE jd.paper_set_id = ? AND jd.owner_id = ? AND jd.source_removed_at IS NULL
                AND j.status IN ('queued','processing','retry_wait','paused')) AS busyJobs,
            (SELECT COUNT(*) FROM questions q JOIN documents qd ON qd.id = q.document_id
              WHERE qd.paper_set_id = ? AND qd.owner_id = ? AND qd.source_removed_at IS NULL) AS questionCount
       FROM documents d
      WHERE d.paper_set_id = ? AND d.owner_id = ? AND d.source_removed_at IS NULL`,
  ).get(setId, ownerId, setId, ownerId, setId, ownerId) as {
    documentCount: number; inFlight: number; failed: number; busyJobs: number; questionCount: number;
  };
  if (state.documentCount < 2 || state.inFlight > 0 || state.failed > 0 || state.busyJobs > 0 || !state.questionCount) return null;
  autoAligningSets.add(setId);
  try {
    return await recognizeSet(ownerId, setId);
  } catch (error) {
    console.error("[autoAlignSet] failed for set", setId, error);
    // 自动对齐失败不影响导入本身，用户仍可在试卷库里手动点「按套识别」。
    return null;
  } finally {
    autoAligningSets.delete(setId);
    // 上一轮可能是拿「半份题目」对上的，收尾时补跑一轮，用完整题目重对一次。
    if (autoAlignPending.delete(setId)) void autoAlignSet(ownerId, setId).catch(() => undefined);
  }
}
