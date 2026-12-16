import "server-only";
import { getSqlite, sqliteTransaction } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { callVisionModel, ModelCallError } from "./vision-model";
import { getFile } from "./file-storage";
import { now } from "./server";
import { snapshotTeachingSkill } from "./teaching-skills";
import { staleAiReviewSql } from "./question-ai-review";
import { isWordDocument } from "./word-mime";
import { loadWordParse, wordStorageKeys } from "./word-import";
import { wordPlainTextWithFormulas } from "./word-text";


// 「按套识别」编排：一套 = 1 份原卷 + N 份解析。
// 原卷负责出题（进识别队列），解析负责补答案（按题号对齐到原卷题目）。
// 这里做「解析 → 答案对齐」这一步：把解析文档的页面喂给视觉模型，识别出
// 每题 answer + analysis，再按题号对齐到原卷已识别的题目（含待审核的题）。

type SetDocument = { id: string; name: string; role: string; mimeType?: string | null; pageCount: number; status: string; questionCount: number; answeredCount: number; createdAt: string };
type PaperQuestion = { id: string; number: string; stem: string; type: string };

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
const QUESTION_NUMBER_RE = /^(?:第\s*)?(\d{1,3})\s*(?:题)?\s*[.．、:：)）]|^[(（]\s*(\d{1,3})\s*[)）]/;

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

  // 写法一之补充：`第20题` 后面不带标点、直接跟内容（「第20题 已知函数…」）
  const withDi = /^第\s*(\d{1,3})\s*题/.exec(trimmed);
  if (withDi) {
    const value = Number(withDi[1]);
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

export function splitAnswersByNumber(raw: string): SplitAnswerSegment[] {
  if (!raw.trim()) return [];
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const segments: SplitAnswerSegment[] = [];
  let current: { number: string; lines: string[] } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current) current.lines.push("");
      continue;
    }
    const matchedNumber = parseQuestionNumber(trimmed);
    if (matchedNumber) {
      // 题号与当前题相同 → 这是同一题的后半段（常见于「6. 结论：…」这种跨栏排版、
      // 或一题被分在两页时后半页又印了一次题号），直接并进当前题，不要另起一条。
      // 若不这样处理，一个题号会出现两条记录，后面整体错位。
      if (current && current.number === matchedNumber) {
        current.lines.push(trimmed);
      } else {
        if (current) segments.push({ number: current.number, text: current.lines.join("\n").trim() });
        current = { number: matchedNumber, lines: [trimmed] };
      }
    } else if (current) {
      current.lines.push(trimmed);
    } else {
      // 第一题之前的内容（文件标题、「参考答案」之类）先丢掉，不挂到任何题上
    }
  }
  if (current) segments.push({ number: current.number, text: current.lines.join("\n").trim() });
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

  // 去掉开头的题号和可能的题干/选项：找到第一个「答案」或「解析」标记
  // 1) 带括号标记（【答案】/[解析]/[分析]/【解】等）可出现在行内；
  // 2) 不带括号的裸词（答案：/解析：/分析：/解：）必须出现在行首（或紧跟题号/空白）且带冒号，
  //    避免误把正文里的「辅助分析：」「受力分析：」「解法一：」「求解」当成解析起点截断前文。
  const markers: Array<{ index: number; kind: "answer" | "body"; length: number }> = [];
  const globalRe = /([【\[])\s*(参考答案|答案|解析|详解|分析|解答|解)\s*[】\]]\s*[:：]?|(?<=^|[\n\r\s.．、)）])(参考答案|答案|解析|详解|分析|解答|解)\s*[:：]/g;
  let hit: RegExpExecArray | null;
  while ((hit = globalRe.exec(text)) !== null) {
    const word = hit[2] ?? hit[3];
    const after = text.slice(hit.index + hit[0].length, hit.index + hit[0].length + 2);
    if (after.startsWith("题") || after.startsWith("式") || after.startsWith("得") || after.startsWith("法")) continue;
    markers.push({
      index: hit.index,
      length: hit[0].length,
      kind: word === "答案" || word === "参考答案" ? "answer" : "body",
    });
  }
  if (!markers.length) {
    const cleaned = stripPageFurniture(text).replace(/^(?:第\s*)?\d{1,3}\s*(?:题)?\s*[.．、:：)）]\s*/, "").trim();
    return { answer: "", body: cleaned };
  }

  const firstAnswer = markers.find((marker) => marker.kind === "answer");
  const firstBody = markers.find((marker) => marker.kind === "body");

  let answer = "";
  if (firstAnswer) {
    const end = markers.find((marker) => marker.index > firstAnswer.index);
    answer = text.slice(firstAnswer.index + firstAnswer.length, end ? end.index : text.length).trim();
    answer = stripPageFurniture(answer).replace(/^[。，,；;\s]+/, "").slice(0, 200);
  }

  // 解析正文：从第一个「解析」类标记到段尾
  const body = firstBody
    ? stripPageFurniture(text.slice(firstBody.index + firstBody.length))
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

/**
 * 纯参考答案（如「1．A」「9．ABD」「12．$-\frac{3}{5}$」）没有【答案】/【解析】前缀且长度很短。
 * 识别这类直接给出的简短答案，避免被「正文长度 < 12」规则误丢。
 */
export function extractDirectShortAnswer(segmentText: string): string {
  const cleaned = stripPageFurniture(segmentText)
    .replace(/^(?:第\s*)?\d{1,3}\s*(?:题)?\s*[.．、:：)）]\s*/, "")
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
  "你在把一页「答案解析」图片原样转录成文字。只读取图片中明确可见的内容，不要总结、不要改写、不要补充。",
  "按页面上原来的顺序逐行转录：题号、题干、答案、解析步骤、公式、结论全都要，一个字都不要漏。",
  "题号必须保留页面上原本的写法（如「17.」「17．」「17、」「第17题」「(17)」），不要统一格式、不要补全、不要重新编号。",
  "页面上有「参考答案」「解析」「解：」「（1）（2）」这些字样时也要原样保留，它们是后面切分题目用的依据。",
  "数学表达式转为用单个 $ 包裹的 LaTeX，例如 $\\frac{3}{4}$、$\\sqrt{3}$、$\\triangle ABC$。",
  "看不清的字用 □ 代替，不要猜测。",
  "只返回严格 JSON，不要任何解释。格式：{\"text\":\"转录出来的全部文字\"}",
].join("\n");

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
    `SELECT id, name, COALESCE(source_role,'paper') AS role, mime_type AS mimeType, page_count AS pageCount, status, created_at AS createdAt,
            (SELECT COUNT(*) FROM questions q WHERE q.document_id = documents.id) AS questionCount,
            (SELECT COUNT(*) FROM questions q WHERE q.document_id = documents.id AND TRIM(COALESCE(q.answer, '')) <> '') AS answeredCount
       FROM documents WHERE paper_set_id = ? AND owner_id = ? AND source_removed_at IS NULL`,
  ).all(setId, ownerId) as SetDocument[];

  // ---- 定角色 ----
  // 老师导入时已经把这批文件归到同一个套里，说明「它们是一套」。
  // 所以这里优先相信这个分组，而不是导入时按文件名猜出来的 source_role：
  // 猜错时会变成「两套各自的角色都不完整」，怎么都对不上。
  //
  // 判定顺序：
  // 套内角色判定：不再依赖文件名。
  //
  // 规则（按优先级）：
  //   1. 只有一份文档 → 它就是原卷，题目和答案都在里面，不需要对齐；
  //   2. 多份 → 每份都按「答案密度」打分，得分最高的是解析（它负责提供答案），
  //      其余都是原卷；各自识别出的题目都保留入库；
  //   3. 分数分不出高下（比如两份都是纯试卷）→ 都当原卷，各自入库，
  //      但此时没有答案可对齐，会提示「没有可对齐的解析」。
  //
  // 关键改动：**没有解析文档不再报错**。以前一旦套里只有原卷就直接 throw，
  // 导致「只想识别一份试卷」也用不了。现在缺解析只是「对不上答案」，题目照常入库。
  let paper: SetDocument | undefined;
  let answers: SetDocument[] = [];
  if (docs.length === 1) {
    paper = docs[0];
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
    // 先选原卷：有题、且「答案占比最低」的那份。
    // 不能只看答案密度——原卷自己也可能带答案（18/19），否则会被误判成解析。
    paper = questionDocs.slice().sort((left, right) =>
      answerRatio(left) - answerRatio(right)
      || right.questionCount - left.questionCount
      || left.createdAt.localeCompare(right.createdAt))[0];
    // 解析文档：0 题（纯答案/纯解析），或大部分题都有答案的文档。
    answers = docs.filter((doc) => doc.id !== paper!.id && (doc.questionCount === 0 || answerRatio(doc) >= 0.6));
    for (const doc of docs) {
      const role = answers.some((answer) => answer.id === doc.id) ? "answer" : "paper";
      doc.role = role;
      sqlite.prepare("UPDATE documents SET source_role = ? WHERE id = ? AND owner_id = ?").run(role, doc.id, ownerId);
    }
  }
  if (!paper) throw new Error("这套没有任何可识别的文档");
  // 没有解析文档不是错误：题目照常入库，只是没有答案可对齐。
  // 这种情况在下方对齐环节记录提示即可。

  const result: SetRecognitionResult = {
    setId: set.id,
    setName: set.name,
    paperName: paper.name,
    answerDocCount: answers.length,
    alignedQuestions: 0,
    totalQuestions: 0,
    removedDuplicateQuestions: 0,
    unmatchedNumbers: [],
    lowConfidenceNumbers: [],
    errors: [],
  };

  // 原卷的题目（全部，含待审核；「对齐到全部题」）
  const questions = sqlite.prepare(
    "SELECT id, number, stem, type FROM questions WHERE document_id = ? ORDER BY CAST(number AS INTEGER)",
  ).all(paper.id) as PaperQuestion[];
  result.totalQuestions = questions.length;
  if (!questions.length) {
    throw new Error("原卷还没有识别出题目，请先识别原卷（或等待识别队列完成）再按套识别");
  }
  const questionByNumber = new Map(questions.map((question) => [question.number, question]));

  // ---- 解析对齐：按顺序提取，再按顺序配给原卷题目 ----
  // 不再让模型去「匹配题号」。解析文件里的题本来就和原卷一一对应、顺序一致，
  // 直接按出现顺序取下来、按顺序填进题目，比让模型猜题号稳得多。
  const subject = (sqlite.prepare("SELECT subject, grade FROM documents WHERE id = ?").get(paper.id) as { subject: string | null; grade: string | null }) ?? { subject: "数学", grade: "" };

  type AnswerImageRef = { marker: string; key: string; label: string };
  type ExtractedItem = { printedNumber: string; answerHint: string; analysis: string; sourceDoc: string; answerImages?: AnswerImageRef[] };
  const extracted: ExtractedItem[] = [];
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

  for (const answerDoc of answers) {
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
        const minWordHits = answers.length > 1 ? 2 : Math.max(2, Math.floor(questions.length * 0.5));
        const wordExtracted = collectSegments(
          wordPlainTextWithFormulas(wordParse, { keepImageMarkers: true }),
          answerDoc.name,
          imageMap,
        );
        if (wordExtracted.length >= minWordHits) {
          extracted.push(...wordExtracted);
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
        // 兼容：模型可能直接给 text 字符串，也可能给 items 数组（旧格式）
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
      extracted.push(...collectSegments(docBatchTexts.join("\n"), answerDoc.name));
    }
  }

  // ---- 把提取到的段落配给题目 ----
  // 策略：优先用「段落自己印出的题号」当锚点；同题号的多段合并成一条。
  // 只有题号完全不可用时，才退回按出现顺序一一对应。
  //
  // 为什么不用纯顺序：模型切分段落时难免把一道题的小问拆成两条，
  // 一旦多出一条，后面全部错位（第 4 题只有 40 字、第 7 题只有 28 字就是这么来的）。
  // 题号是原文印着的硬信息，比顺序可靠得多。
  const normalizeNumber = (value: string) => {
    const digits = value.replace(/[^0-9]/g, "");
    return digits.replace(/^0+/, "");
  };
  const usableItems = extracted.filter((item) => normalizeNumber(item.printedNumber));

  // 题号锚点是否可信：大部分段落都带题号，且这些题号确实能对上原卷题目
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
    // 按题号归并：同一题号的多段按出现顺序拼接（小问拆开的会重新连起来）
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
        // 答案取第一个非空的，解析片段按顺序接上
        merged.set(key, {
          answerHint: existing.answerHint || item.answerHint,
          analysis: [existing.analysis, shiftedAnalysis].filter(Boolean).join("\n"),
          answerImages: [...existing.answerImages, ...(item.answerImages ?? [])],
        });
      }
    }
    sqliteTransaction((transaction) => {
      for (const [key, value] of merged) {
        const target = questionByNumber.get(key);
        if (!target) { result.unmatchedNumbers.push(key); continue; }
        transaction.prepare(
          `UPDATE questions SET answer = CASE WHEN ? <> '' THEN ? ELSE answer END,
             analysis = CASE WHEN ? <> '' THEN ? ELSE analysis END,
             reference_answer = CASE WHEN ? <> '' THEN ? ELSE reference_answer END,
             reference_analysis = CASE WHEN ? <> '' THEN ? ELSE reference_analysis END,
             needs_human_review = 1,
             status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'needs_attention' END,
             updated_at = ?, ${staleAiReviewSql()} WHERE id = ?`,
        ).run(
          value.answerHint, value.answerHint, value.analysis, value.analysis,
          value.answerHint, value.answerHint, value.analysis, value.analysis,
          timestamp, target.id,
        );
        attachAnswerImages(transaction, target.id, value.answerImages);
        appliedIds.push({ id: target.id, number: target.number, confidence: 0.95 });
      }
    });
    if (merged.size !== questions.length) {
      const missing = questions.filter((question) => !merged.has(question.number)).length;
      if (missing > 0) result.errors.push(`有 ${missing} 题在解析里没找到对应题号，请人工补全`);
    }
  } else {
    // 题号不可用（解析是纯文字或编号混乱）→ 按出现顺序一一对应
    if (extracted.length > questions.length) {
      result.errors.push(`解析里识别到 ${extracted.length} 段，原卷 ${questions.length} 题，超出的部分已忽略；这种文件建议人工核对`);
    } else if (extracted.length < questions.length) {
      result.errors.push(`解析里只识别到 ${extracted.length} 段，原卷 ${questions.length} 题，后 ${questions.length - extracted.length} 题未配上答案`);
    }
    sqliteTransaction((transaction) => {
      extracted.forEach((item, index) => {
        const target = questions[index];
        if (!target) return;
        transaction.prepare(
          `UPDATE questions SET answer = CASE WHEN ? <> '' THEN ? ELSE answer END,
             analysis = CASE WHEN ? <> '' THEN ? ELSE analysis END,
             reference_answer = CASE WHEN ? <> '' THEN ? ELSE reference_answer END,
             reference_analysis = CASE WHEN ? <> '' THEN ? ELSE reference_analysis END,
             needs_human_review = 1,
             status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'needs_attention' END,
             updated_at = ?, ${staleAiReviewSql()} WHERE id = ?`,
        ).run(
          item.answerHint, item.answerHint, item.analysis, item.analysis,
          item.answerHint, item.answerHint, item.analysis, item.analysis,
          timestamp, target.id,
        );
        attachAnswerImages(transaction, target.id, item.answerImages);
        appliedIds.push({ id: target.id, number: target.number, confidence: 0.85 });
      });
    });
  }

  for (const applied of appliedIds) {
    if (applied.confidence < 0.82) result.lowConfidenceNumbers.push(applied.number);
  }
  result.alignedQuestions = appliedIds.length;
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

  // 对齐完成后**保留**解析文档。
  //
  // 以前这里会软删除解析文档，理由是「答案已抄进题目，留着累赘」。但实际用下来
  // 老师需要在审核页对照原始解析页核对，也需要在上面裁剪区域重新识别，
  // 删掉就彻底失去参照。所以现在一律保留，只清理它名下残留的自动识别题目
  // （解析文档不该有独立题目，题都在原卷上；有也是误识别出来的）。
  const failedDocs = new Set(result.errors.map((error) => error.split(" 第 ")[0]));
  const liveTotalQuestions = (sqlite.prepare("SELECT COUNT(*) AS n FROM questions WHERE document_id = ?").get(paper.id) as { n: number }).n;
  const totalQuestions = liveTotalQuestions || result.totalQuestions || 0;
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
