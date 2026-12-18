/**
 * AI 带字母的矢量图：读题干/解析 + 老师补充描述，输出 FigureSpec。
 *
 * 数学图（正方体/棱锥/圆锥曲线等）的字母、点、辅助线、截面。
 */
import "server-only";
import sharp from "sharp";
import { getSqlite } from "../db";
import { ensureDatabase } from "../db/bootstrap";
import { putFile } from "./file-storage";
import { callTextModel } from "./text-model";
import {
  evaluatePolyhedronView,
  figureTemplateCatalog,
  findBestPolyhedronView,
  normalizeFigureSpec,
  renderFigureSvg,
  type FigureSpec,
} from "./figure-vector";
import {
  buildPolyhedronRetryText,
  buildTrapezoidPyramidPreset,
  buildWedgePreset,
  detectPolyhedronPreset,
  inspectPolyhedronSpec,
  looksLikeComplexPyramid,
  looksLikeGeneralPolyhedron,
} from "./polyhedron-preset";
import type { BoundingBox, QuestionAsset } from "./types";

export class FigureAiError extends Error {}

type QuestionRow = {
  id: string; number: string; type: string; stem: string; optionsJson: string | null;
  answer: string; analysis: string; documentId: string; subject: string | null; grade: string | null;
};

export type LabeledFigure = {
  spec: FigureSpec;
  svg: string;
  caption: string;
  model?: string;
};

function loadQuestion(ownerId: string, questionId: string): QuestionRow | undefined {
  return getSqlite().prepare(
    `SELECT q.id, q.number, q.type, q.stem, q.options_json AS optionsJson, q.answer, q.analysis,
            q.document_id AS documentId, d.subject, d.grade
       FROM questions q JOIN documents d ON d.id = q.document_id
      WHERE q.id = ? AND d.owner_id = ?`,
  ).get(questionId, ownerId) as QuestionRow | undefined;
}

function optionsText(json: string | null) {
  try {
    const options = JSON.parse(json ?? "[]") as Array<{ key?: unknown; content?: unknown }>;
    if (!Array.isArray(options)) return "";
    return options.map((option) => `${String(option.key ?? "")}. ${String(option.content ?? "")}`).join("\n");
  } catch { return ""; }
}

// 多面体示例直接复用兜底预设的坐标/棱，保证 prompt 示例与确定性兜底完全一致。
const POLYHEDRON_EXAMPLE = JSON.stringify(buildWedgePreset(3 * Math.sqrt(3)).spec);
// 第22题示例同样复用预设（直角梯形底 + 额外点 E/M 的四棱锥，h=2 示意，原图没有 F）。
const PYRAMID_EXAMPLE = JSON.stringify(buildTrapezoidPyramidPreset(2).spec);

const SYSTEM = [
  "你是高中数学试卷的图形标注助手。根据题干、选项、答案和解析，判断题目需要什么示意图，并输出可渲染的 FigureSpec JSON。",
  "只输出一个 JSON 对象，不要 markdown、不要解释。",
  "",
  "第一步必须先判断题型：",
  "- 概率与统计图形（频率分布直方图、正态分布密度曲线、散点图/线性回归、条形图、折线图、韦恩图/集合事件图）：必须用 template=\"chart\" + 对应 variant（histogram/normal/scatter/bar/line/venn），数据写在 chart 字段里，绝不要拒绝或返回 unsupported！",
  "  · 画频率分布直方图（variant=\"histogram\"）时，若纵轴有未知字母（如 a、2a、m），必须按「各组矩形面积和=1（Σheight×组距=1）」或原图柱高比例算出具体正数填进 chart.heights，同时在 chart.yLabels 对应位置保留字母（如 \"a\"），完整还原原卷刻度与横纵轴名称。",
  "- 平面几何与函数图象（三角形、圆、直线、坐标系、正弦/余弦/指对数/多项式函数图象、圆锥曲线）：template 用 triangle / axes / conic，不要用 spacePoints。",
  "  · 若题目有函数图象（如 f(x)=sin(ωx+φ)、f(x)=ax^3+bx、y=e^x、y=ln x）或平面圆/直线，必须用 template=\"axes\"，并填写 curves、points、segments！",
  "  · 特别注意：当函数含未知符号参数（如 ω、φ、a、b、k 等）时，绝对不能留空 curves 或直接输出未赋值的字母；必须结合原图形态选取一组具体合理的数值（例如 f(x)=sin(ωx+φ) 选 expr:\"sin(1.5*x + 0.5)\"，并把图中标出的点 A、B、C 算到曲线与坐标轴对应的真实坐标上，再连出线段 AC 等），在 caption 里注明「示意，请按题目核对」。",
  "- 标准立体图形：正方体/长方体用 cuboid；圆柱/圆锥/圆台/球/棱台用 solid。",
  "- 简单标准棱锥才用 pyramid：必须同时满足「没有 E/F/M/H 等额外点、没有 CE/PM/BD/EF 等额外线段或辅助线、底面是正方形或正多边形、顶点在底面中心正上方」。",
  "- 多面体 / 楔形 / 棱柱 / 带额外点或非标准底的棱锥（底面是平行四边形、直角梯形、矩形、菱形等非正多边形，或顶点不在底面中心正上，或有额外点/辅助线）：必须用 template=\"polyhedron\"，spacePoints 放全部顶点，spaceSegments 放全部棱和辅助线。不要用 pyramid / cuboid / solid 硬套；把多面体硬画成四棱锥 P-ABCD、或把带 E/M/CE 的棱锥画成纯标准 pyramid 都是严重错误。",
  "不要问用户选平面还是立体，直接按题目判断并选模板。",
  "",
  "模板清单：",
  figureTemplateCatalog(),
  "",
  "正方体/长方体（cuboid）的坐标约定（只适用于标准长方体/正方体，不要套到多面体上）：",
  "- 底面 ABCD：A=(0,0,0), B=(w,0,0), C=(w,d,0), D=(0,d,0)。",
  "- 顶面 A₁B₁C₁D₁：A₁=(0,0,h), B₁=(w,0,h), C₁=(w,d,h), D₁=(0,d,h)。",
  "- template 用 cuboid，params 写 {w,d,h}，labels 按 [A,B,C,D,A₁,B₁,C₁,D₁] 顺序；题目字母不同就按题目改。",
  "- 题目里的额外点（P、Q、F、H 等）放到 spacePoints，坐标用同一套 0..w / 0..d / 0..h 的数值，例如 BC 中点 P=(w, d/2, 0)，C₁D₁ 中点 Q=(w/2, d, h)。",
  "- 题目里的辅助线放到 spaceSegments，from/to 都是 [x,y,z] 三元组；虚线用 hidden:true。",
  "- 截面放到 spacePolygons，points 是按顺序的 [x,y,z] 三元组；不确定截面形状就省略，不要乱编。",
  "- cuboid 不要重复把 8 个顶点放进 spacePoints；只放 P/Q/F 这类额外点。",
  "",
  "通用多面体/复杂棱锥（polyhedron）的格式与坐标约定（重点，非标准多面体与带额外点的棱锥必看）：",
  "- template 写 \"polyhedron\"，params 留 {}，showHidden 不写或写 true；labels 可写顶点顺序（实际字母以 spacePoints 的 label 为准）。",
  "- spacePoints：放全部顶点（底面顶点和上面所有点都要放），每项 {\"id\":\"A\",\"x\":0,\"y\":0,\"z\":0,\"label\":\"A\"}；不要只放 P/Q 这类额外点。",
  "- spaceSegments：放全部棱和辅助线，每项 {\"from\":[x,y,z],\"to\":[x,y,z],\"hidden\":false}；端点坐标必须与 spacePoints 里某个顶点的坐标一致；from/to 也可直接写顶点 id（如 \"from\":\"A\",\"to\":\"B\"）。",
  "- 可见棱 hidden:false 画实线；被遮挡的棱（当前视角下看不见的棱）hidden:true 画虚线。",
  "- 辅助线（题干/原图提到要画的连线，如 MD、高、垂线、中线）必须单独放进 spaceSegments，写成 {\"from\":[...],\"to\":[...],\"hidden\":true,\"auxiliary\":true}；漏画辅助线、或把辅助线画成实线，都不合格。题干/原图里的普通连线（如 CE、PM、BD）按「可见实线」或「被遮挡虚线」放进 spaceSegments 即可（看当前视角是否被挡住），不要漏。",
  "- 坐标约定：x 向右、y 斜向纸面后方（画面上偏左上）、z 向上；底面所有点在 z=0 平面；所有顶点与线段用同一套坐标。",
  "- 截面要画时放 spacePolygons；不需要就别写。不要用 points/segments 这两个平面字段。",
  "- 不要用 cuboid/pyramid 的 params 代替：只要图形不是标准长方体/标准棱锥，就用 polyhedron 的「顶点 + 棱」描述。",
  "",
  "多面体 ABCDPQ 题型示例（仅说明 polyhedron 的写法和本题型结构，其他题目按实际字母/坐标/高度替换，不要只认这一道题）：",
  "- 结构：底面 ABCD 是平行四边形，上面只有一条顶边 PQ；P 在 M（BC 中点）正上方、Q 在 B 正上方（PQ∥BC），不是 P 在底面中心上方的四棱锥 P-ABCD。",
  "- 参考坐标：A=(0,0,0), B=(1,0,0), D=(2,2√3,0), C=(3,2√3,0), M=(2,√3,0), Q=(1,0,h), P=(2,√3,h)；本题 h=3√3≈5.196，其他题目按实际高度取值。",
  "- 棱：QA,QB,QP,PC,AB,BC,CD 可见（hidden:false）；被遮挡棱 AD,PD 用 hidden:true；辅助线 MD 用 hidden:true 且 auxiliary:true。",
  "- 示例 JSON（可作格式模板，按题目替换字母/坐标/高度）：",
  POLYHEDRON_EXAMPLE,
  "",
  "四棱锥 P-ABCD 带额外点（第22题）题型示例（仅说明 polyhedron 的写法与本题型结构，其他题目按实际字母/坐标替换）：",
  "- 结构：底面 ABCD 是直角梯形（∠ABC=∠BCD=90°, AB=2, BC=CD=1），P 在 BD 中点 M 正上方（PM 是高），E 为 PB 中点；原图有 CE、PM、BD、PD、AD、DC；原图没有 F，不要画解析里为证明临时构造的 F/EF/H/O 等点。",
  "- 视角：下面示例坐标已整体绕 z 轴旋转 -45°（xy 旋转、z 不变），投影后 A 左、B 下、C 右、D 中、P 上、E 在 PB、M 在 BD，C 在 PB 右侧、CE 与 PB 明显分开；请直接照用这套旋转后的坐标，不要改回 AB 沿 x 轴的水平摆放（未旋转时 C 几乎落在 PB 线上，CE 与 PB 重叠，看不出 CE）。",
  "- 可见棱：AB,BC,PA,PB,PC,CE（hidden:false）；隐藏线：AD,DC,PD,BD,PM（hidden:true，不需要 auxiliary）；不要 EF、CF、AF 等解析辅助线，也不要画 F 点。",
  "- 示例 JSON（可作格式模板，h=2 为示意比例）：",
  PYRAMID_EXAMPLE,
  "",
  "其他要求：",
  "1. 图形以题目文字和原图为准；题目没给出的点/线不要加。题干/原图里出现的点、棱、辅助线（如 MD、CE、PM、BD）必须画全；解析里为证明临时构造、题干/原图没有的点/线（如取 AB 中点 F 连 EF、CF，或解析里临时取的中点连线）不要画进图里。",
  "2. 如果题目完全不需要示意图（如纯文字计算题），或确实无法可靠确定图形，才输出 {\"unsupported\":true,\"reason\":\"简短原因\"}；频率分布直方图、正态分布图、散点图、条形图、折线图、韦恩图均已有 chart 模板，禁止以概率统计为由拒绝。",
  "3. 老师补充描述优先于你的猜测；描述里要求“只画某物/不画某物”必须遵守。",
  "4. caption 写一句图注（不超过 30 字）；如果尺寸/点是示意，写「示意，请按题目核对」。",
].join("\n");

function parseJson(content: string) {
  let clean = content.trim();
  if (clean.startsWith("```")) clean = clean.slice(clean.indexOf("\n") + 1);
  if (clean.endsWith("```")) clean = clean.slice(0, -3).trim();
  try { return JSON.parse(clean) as Record<string, unknown>; }
  catch {
    const start = clean.indexOf("{"), end = clean.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(clean.slice(start, end + 1)) as Record<string, unknown>;
    throw new FigureAiError("模型没有返回有效的 FigureSpec JSON");
  }
}

function questionPrompt(question: QuestionRow, description: string, referenceImage?: string) {
  return [
    `题号：${question.number}`,
    `题型：${question.type}`,
    `题干：${question.stem}`,
    optionsText(question.optionsJson) ? `选项：\n${optionsText(question.optionsJson)}` : "",
    `答案：${question.answer || "暂无"}`,
    `解析：${question.analysis || "暂无"}`,
    referenceImage ? "题目原图已随消息提供（可能包含题图）。请以题干文字为准，用原图核对图形形状、字母位置和辅助线。\n" : "",
    description.trim() ? `老师补充描述（优先遵守）：\n${description.trim()}` : "",
  ].filter(Boolean).join("\n");
}

// 兼容 provider 的 JSON 包装：{"type":"json_object","content":{...}}，
// content 有时是对象，有时是再次转义的 JSON 字符串。
function unwrapJsonObject(parsed: Record<string, unknown>): Record<string, unknown> {
  if (parsed.type !== "json_object") return parsed;
  if (typeof parsed.content === "string") return parseJson(parsed.content);
  if (parsed.content && typeof parsed.content === "object" && !Array.isArray(parsed.content)) {
    return parsed.content as Record<string, unknown>;
  }
  return parsed;
}

type FigureOutcome = { spec: FigureSpec; parsed: Record<string, unknown>; model: string };

export async function generateLabeledFigure(ownerId: string, questionId: string, description = "", profileId?: string, referenceImage?: string): Promise<LabeledFigure> {
  await ensureDatabase();
  const question = loadQuestion(ownerId, questionId);
  if (!question) throw new FigureAiError("题目不存在");

  // 多面体/复杂棱锥稳定性：题干命中确定性预设（如「多面体 ABCDPQ」「带额外点的直角梯形底四棱锥 P-ABCD」）时，
  // 模型首轮画成 pyramid/cuboid、漏点漏线或画了多余点/线，就带纠正提示重试一次；
  // 仍不合格（或模型调用失败）则用确定性预设兜底，保证图形稳定正确。
  const preset = detectPolyhedronPreset({ stem: question.stem, analysis: question.analysis, description });
  const generalPolyhedron = preset === null && (looksLikeGeneralPolyhedron(question.stem) || looksLikeComplexPyramid(question.stem));
  const combinedText = `${question.stem}\n${description}`;
  const looksLikeStatChart = !preset && !generalPolyhedron && /(?:直方图|频率分布|频率\/组距|正态分布|散点图|回归直线|条形图|柱状图|折线图|韦恩图|Venn)/i.test(combinedText);
  const looksLikeFunctionGraph = !preset && !generalPolyhedron && !looksLikeStatChart && /(?:sin|cos|tan|ln|log|e\^|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\)|图象|图像|曲线|抛物线|双曲线|椭圆|函数)/i.test(combinedText);
  const polyhedronRetry = preset !== null || generalPolyhedron;
  const totalAttempts = polyhedronRetry || looksLikeFunctionGraph || looksLikeStatChart ? 2 : 1;
  const baseText = questionPrompt(question, description, referenceImage);

  let correction = "";
  let accepted: FigureOutcome | null = null;
  let fallbackCandidate: FigureOutcome | null = null;
  let lastError: unknown = null;

  const callModel = (text: string) => callTextModel({
    ownerId,
    profileId,
    purpose: "figure_ai",
    jsonMode: true,
    maxOutputTokens: 3000,
    temperature: 0.2,
    timeoutMs: 120000,
    system: SYSTEM,
    images: referenceImage ? [{ page: 1, dataUrl: referenceImage }] : undefined,
    text,
    documentId: question.documentId,
  });

  for (let attempt = 0; attempt < totalAttempts && !accepted; attempt += 1) {
    const lastAttempt = attempt === totalAttempts - 1;
    const text = correction ? `${baseText}\n\n${correction}` : baseText;

    let response: Awaited<ReturnType<typeof callTextModel>>;
    try {
      response = await callModel(text);
    } catch (error) {
      lastError = error;
      if (lastAttempt) break;
      correction = buildPolyhedronRetryText(preset, ["上一轮模型调用失败，请重新按本题多面体结构输出完整 FigureSpec JSON"], { general: generalPolyhedron });
      continue;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = unwrapJsonObject(parseJson(response.content));
    } catch (error) {
      lastError = error;
      if (!polyhedronRetry) throw new FigureAiError(error instanceof Error ? error.message : "模型返回格式错误");
      if (lastAttempt) break;
      correction = buildPolyhedronRetryText(preset, [`上一轮返回不是有效 JSON（${error instanceof Error ? error.message : "格式错误"}），必须只输出完整 FigureSpec JSON`], { general: generalPolyhedron });
      continue;
    }

    if (parsed.unsupported === true) {
      const reason = String(parsed.reason ?? "模型判断为纯文字/非图形题");
      lastError = new FigureAiError(`这题不适合自动画图：${reason}`);
      if (!polyhedronRetry && !looksLikeStatChart) throw lastError;
      if (lastAttempt) break;
      correction = looksLikeStatChart
        ? `上一轮误判为不支持的图形（${reason}）；系统已内置 template="chart" 概率统计图模板（支持 histogram 频率分布直方图、normal 正态分布、scatter 散点回归、bar/line、venn 韦恩图），请务必按原图与题干输出完整的 chart FigureSpec JSON！`
        : buildPolyhedronRetryText(preset, [`上一轮误判为不支持的图形（${reason}）；本题需要多面体示意图`], { general: generalPolyhedron });
      continue;
    }

    const spec = normalizeFigureSpec(parsed);
    if (!spec) {
      lastError = new FigureAiError("模型没有返回支持的图形模板");
      if (!polyhedronRetry) throw lastError;
      if (lastAttempt) break;
      correction = buildPolyhedronRetryText(preset, ["上一轮没有返回受支持的 FigureSpec 模板"], { general: generalPolyhedron });
      continue;
    }

    const candidate: FigureOutcome = {
      spec: { ...spec, caption: spec.caption || (typeof parsed.caption === "string" ? parsed.caption : undefined) },
      parsed,
      model: response.profile.displayName,
    };

    if (preset) {
      const verdict = inspectPolyhedronSpec(spec, preset);
      if (verdict.ok) { accepted = candidate; break; }
      lastError = new FigureAiError(`多面体输出不合格：${verdict.issues.join("；")}`);
      if (lastAttempt) break;
      correction = buildPolyhedronRetryText(preset, verdict.issues);
      continue;
    }

    if (generalPolyhedron && spec.template !== "polyhedron") {
      if (!fallbackCandidate) fallbackCandidate = candidate;
      if (!lastAttempt) {
        correction = buildPolyhedronRetryText(null, [`上一轮用了 template="${spec.template}"，但题干是多面体/带额外点的非标准棱锥，必须用 template="polyhedron"`], { general: true });
        continue;
      }
      accepted = candidate;
      break;
    }

    // 函数图象题防止只返回空坐标轴（curves 为空）：自动带纠正提示重试一次
    if (looksLikeFunctionGraph && spec.template === "axes" && (!spec.curves || spec.curves.length === 0)) {
      if (!fallbackCandidate) fallbackCandidate = candidate;
      if (!lastAttempt) {
        correction = "上一轮只返回了空坐标系（curves 为空），画面里没有函数曲线！请务必在 curves 中写出可计算的具体数值表达式（如 {\"kind\":\"function\",\"expr\":\"sin(1.5*x + 0.5)\",\"xMin\":-2.5,\"xMax\":2.5}），若题干有未知参数 ω/φ/a/k 请按原图形状选定具体合理数值，并在 points/segments 中标出图上的点与连线。";
        continue;
      }
      accepted = candidate;
      break;
    }

    accepted = candidate;
  }

  let outcome: FigureOutcome;
  if (accepted) {
    outcome = accepted;
  } else if (preset) {
    // 两次模型输出都不合格或调用失败：走确定性预设（坐标/棱/辅助线与目标图一致）。
    outcome = { spec: preset.spec, parsed: { caption: preset.spec.caption }, model: "确定性多面体模板" };
  } else if (fallbackCandidate) {
    outcome = fallbackCandidate;
  } else if (lastError !== null) {
    throw lastError;
  } else {
    throw new FigureAiError("模型没有返回支持的图形模板");
  }

  const caption = outcome.spec.caption || (typeof outcome.parsed.caption === "string" ? outcome.parsed.caption : "");
  let finalSpec: FigureSpec = { ...outcome.spec, caption: caption || undefined };
  // 非预设的新立体题：若默认视角出现点压棱或棱重叠，自动旋转寻找无重叠的最佳视角。
  if (!preset && finalSpec.template === "polyhedron" && finalSpec.viewYaw === undefined && finalSpec.viewPitch === undefined) {
    const viewCheck = evaluatePolyhedronView(finalSpec);
    if (viewCheck.overlaps.length > 0) {
      const best = findBestPolyhedronView(finalSpec);
      if (best.improved) {
        finalSpec = {
          ...finalSpec,
          viewYaw: best.viewYaw || undefined,
          viewPitch: best.viewPitch || undefined,
        };
      }
    }
  }
  const rendered = renderFigureSvg(finalSpec);
  return {
    spec: finalSpec,
    svg: rendered.svg,
    caption,
    model: outcome.model,
  };
}

function fileUrl(key: string) {
  return "/api/files/" + key.split("/").map(encodeURIComponent).join("/");
}

export async function saveReferenceImage(ownerId: string, questionId: string, input: {
  image: string; role?: "question" | "answer"; label?: string; generatedKind?: "crop" | "jsxgraph";
}): Promise<QuestionAsset> {
  await ensureDatabase();
  const question = loadQuestion(ownerId, questionId);
  if (!question) throw new FigureAiError("题目不存在");
  const match = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,(.+)$/i.exec(input.image);
  if (!match) throw new FigureAiError("参考图格式无效");
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length > 12 * 1024 * 1024) throw new FigureAiError("参考图太大（最多 12MB）");
  let png: Buffer;
  try { png = await sharp(bytes).png().toBuffer(); }
  catch { throw new FigureAiError("参考图无法解析"); }
  const role = input.role === "answer" ? "answer" : "question";
  const sqlite = getSqlite();
  const page = sqlite.prepare("SELECT page_number AS page FROM pages WHERE document_id = ? ORDER BY page_number LIMIT 1")
    .get(question.documentId) as { page: number } | undefined;
  const id = crypto.randomUUID();
  const key = `documents/${question.documentId}/references/${questionId}/${id}.png`;
  await putFile(key, png);
  const position = (sqlite.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS next FROM question_assets WHERE question_id = ?")
    .get(questionId) as { next: number }).next;
  const timestamp = new Date().toISOString();
  const generatedKind = input.generatedKind === "jsxgraph" ? "jsxgraph" : "crop";
  const label = (input.label ?? "").trim() || (role === "answer" ? "原卷答案裁剪图" : generatedKind === "jsxgraph" ? "JSXGraph 平面图" : "原卷裁剪图");
  const bbox: BoundingBox = { x: 0, y: 0, width: 100, height: 100 };
  sqlite.prepare(
    `INSERT INTO question_assets
      (id, question_id, page_id, kind, role, label, source_key, crop_key, bbox_json, position, created_at, generated_kind)
     VALUES (?, ?, NULL, 'figure', ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, questionId, role, label, key, key, JSON.stringify(bbox), position, timestamp, generatedKind);
  return {
    id, kind: "figure", role, page: page?.page ?? 1, bbox, label,
    sourceKey: key, cropKey: key, url: fileUrl(key), generatedKind,
  };
}

export async function deleteLabeledFigureAsset(ownerId: string, questionId: string, assetId: string): Promise<boolean> {
  await ensureDatabase();
  const question = loadQuestion(ownerId, questionId);
  if (!question) throw new FigureAiError("题目不存在");
  const result = getSqlite().prepare("DELETE FROM question_assets WHERE id = ? AND question_id = ?").run(assetId, questionId);
  return result.changes > 0;
}

export async function saveLabeledFigure(ownerId: string, questionId: string, input: {
  spec: unknown; role?: "question" | "answer"; caption?: string;
}): Promise<QuestionAsset> {
  await ensureDatabase();
  const question = loadQuestion(ownerId, questionId);
  if (!question) throw new FigureAiError("题目不存在");
  const spec = normalizeFigureSpec(input.spec);
  if (!spec) throw new FigureAiError("图形参数无效");
  const rendered = renderFigureSvg(spec);
  const png = await sharp(Buffer.from(rendered.svg), { density: 200 }).resize({ width: 720 }).png().toBuffer();
  const role = input.role === "answer" ? "answer" : "question";
  const sqlite = getSqlite();
  const page = sqlite.prepare("SELECT page_number AS page FROM pages WHERE document_id = ? ORDER BY page_number LIMIT 1")
    .get(question.documentId) as { page: number } | undefined;
  const id = crypto.randomUUID();
  const key = `documents/${question.documentId}/figures/${questionId}/${id}.png`;
  await putFile(key, png);
  const position = (sqlite.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS next FROM question_assets WHERE question_id = ?")
    .get(questionId) as { next: number }).next;
  const timestamp = new Date().toISOString();
  const label = (input.caption ?? spec.caption ?? "").trim() || (role === "answer" ? "矢量答案图" : "AI 矢量图");
  const bbox: BoundingBox = { x: 0, y: 0, width: 100, height: 100 };
  sqlite.prepare(
    `INSERT INTO question_assets
      (id, question_id, page_id, kind, role, label, source_key, crop_key, bbox_json, position, created_at, vector_json, generated_kind)
     VALUES (?, ?, NULL, 'figure', ?, ?, ?, ?, ?, ?, ?, ?, 'vector')`,
  ).run(id, questionId, role, label, key, key, JSON.stringify(bbox), position, timestamp, JSON.stringify(spec));
  return {
    id, kind: "figure", role, page: page?.page ?? 1, bbox, label,
    sourceKey: key, cropKey: key, url: fileUrl(key), vector: spec, generatedKind: "vector",
  };
}
