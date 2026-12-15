// 多面体 / 复杂棱锥 AI 生成：纠正重试 + 确定性兜底的端到端单测（第17题 + 第22题）。
// 只使用临时 JIANTI_DATA_DIR 和本地假模型，不启动服务、不消耗真实模型额度、不触碰真实数据库。
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { register } from "node:module";

const dataDir = mkdtempSync(path.join(tmpdir(), "jianti-figure-ai-fallback-"));
process.env.JIANTI_DATA_DIR = dataDir;

const tsx = await import("tsx/esm/api");
tsx.register();
register(new URL("../server/server-only-loader.mjs", import.meta.url).href);

const { ensureDatabase } = await import("../db/bootstrap.ts");
const { getSqlite } = await import("../db/index.ts");
const { encryptSecret } = await import("../lib/secret-box.ts");
const { generateLabeledFigure } = await import("../lib/figure-ai.ts");
const {
  buildTrapezoidPyramidPreset,
  buildWedgePreset,
  inspectPolyhedronSpec,
} = await import("../lib/polyhedron-preset.ts");

const OWNER = "local-demo";
const PROFILE_ID = "mock-profile";
const DOCUMENT_ID = "fallback-doc";
const Q22_ID = "q22-trapezoid-pyramid";
const Q17_ID = "q17-wedge-abcdeq";
const STANDARD_QID = "standard-pyramid";
const COMPLEX_QID = "complex-pyramid";

const Q22_STEM = "如图，四棱锥$P-ABCD$中，$\\angle ABC=\\angle BCD=90^\\circ$，$AB=2$，$CD=CB=CP=1$，点$P$在底面$ABCD$上的射影为线段$BD$的中点$M$.\n（1）若$E$为棱$PB$的中点，求证：$CE\\parallel$平面$PAD$；\n（2）求二面角$A-PB-C$的平面角的余弦值.";
const Q22_ANALYSIS = "（1）取 $AB$ 的中点为 $F$，连接 $EF$，$CF$。由题意可证 $CF\\parallel AD$，$EF\\parallel AP$……所以 $CE\\parallel$ 平面 $PAD$。";
const Q17_STEM = "如图，在多面体 $ABCDPQ$ 中，底面 $ABCD$ 是平行四边形，$\\angle DAB=60^\\circ,BC=2PQ=4AB=4,M$ 为 $BC$ 的中点，$PQ\\parallel BC,PD\\perp DC,QB\\perp MD$。\n（1）证明：$\\angle ABQ=90^\\circ$；\n（2）若多面体 $ABCDPQ$ 的体积为 $\\frac{15}{2}$，求平面 $PCD$ 与平面 $QAB$ 夹角的余弦值.";
const Q17_ANALYSIS = "（2）因为 $QB\\perp MD$，所以 $PM\\perp MD$，所以 $PM\\perp$ 平面 $ABCD$。……解得 $PM=h=3\\sqrt{3}$。";
const STANDARD_STEM = "如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是正方形，$PA=PB=PC=PD=2$，求该棱锥的体积。";
const COMPLEX_STEM = "如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是正方形，$E$ 为 $PA$ 的中点，求证：$BE\\parallel$ 平面 $PCD$。";

/* ---------------- mock 模型服务 ---------------- */
let mock = { requests: [], handler: null };
function startScenario(handler) {
  mock = { requests: [], handler };
}
const provider = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const payload = JSON.parse(raw);
  const index = mock.requests.length;
  mock.requests.push({ payload, path: request.url, method: request.method, authorization: request.headers.authorization });
  const reply = mock.handler ? mock.handler(payload, index) : null;
  if (!reply) { response.writeHead(500, { "content-type": "application/json" }); response.end(JSON.stringify({ error: { message: "mock 未配置回复" } })); return; }
  if (reply.status) {
    response.writeHead(reply.status, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: reply.error ?? "mock error" } }));
    return;
  }
  const content = reply.content ?? JSON.stringify(reply.spec);
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({
    id: "mock-completion", object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "mock-model",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
  }));
});

function specReply(spec) { return { spec }; }
function errorReply(status = 500, error = "mock 上游故障") { return { status, error }; }

function userText(payload) {
  const user = (payload?.messages ?? []).find((message) => message?.role === "user");
  if (!user) return "";
  if (typeof user.content === "string") return user.content;
  return (user.content ?? []).map((block) => block?.text ?? "").join("\n");
}
function systemText(payload) {
  return (payload?.messages ?? []).find((message) => message?.role === "system")?.content ?? "";
}
function userImages(payload) {
  const user = (payload?.messages ?? []).find((message) => message?.role === "user");
  if (!Array.isArray(user?.content)) return [];
  return user.content.filter((block) => block?.type === "image_url").map((block) => block.image_url?.url);
}

/* ---------------- 固定回复：旧 bug 与新预设 ---------------- */
const q22Preset = buildTrapezoidPyramidPreset(2);
const q17Preset = buildWedgePreset(3 * Math.sqrt(3));

const OLD_PYRAMID_SPEC = {
  template: "pyramid", labels: ["P", "A", "B", "C", "D"], params: { sides: 4, r: 1.2, h: 1.6 }, showHidden: true,
  caption: "四棱锥 P-ABCD 示意图（示意，请按题目核对）",
  spacePoints: [
    { id: "M", x: 0.6, y: 0.6, z: 0, label: "M" },
    { id: "E", x: 0.6, y: 0, z: 0.8, label: "E" },
    { id: "F", x: 0, y: 0, z: 0, label: "F" },
  ],
  spaceSegments: [{ from: [0.6, 0, 0.8], to: [0, 0, 0], hidden: true, auxiliary: true }],
};
const Q22_RETRY_SPEC = { ...q22Preset.spec, caption: "重试修正后的四棱锥图（示意，请核对）" };
// 旧坐标（未旋转）：几何形状关系都对，但 C 几乎落在 PB 线上、CE 与 PB 重叠，应被校验拒绝 → 重试/兜底。
const Q22_UNROTATED_SPEC = {
  ...q22Preset.spec,
  caption: "未旋转坐标的 polyhedron（CE 与 PB 重叠）",
  spacePoints: [
    { id: "A", x: 0, y: 0, z: 0, label: "A" }, { id: "B", x: 2, y: 0, z: 0, label: "B" },
    { id: "C", x: 2, y: 1, z: 0, label: "C" }, { id: "D", x: 1, y: 1, z: 0, label: "D" },
    { id: "M", x: 1.5, y: 0.5, z: 0, label: "M" }, { id: "P", x: 1.5, y: 0.5, z: 2, label: "P" },
    { id: "E", x: 1.75, y: 0.25, z: 1, label: "E" },
  ],
  spaceSegments: [
    { from: [0, 0, 0], to: [1, 1, 0], hidden: true },
    { from: [1, 1, 0], to: [2, 1, 0], hidden: true },
    { from: [1.5, 0.5, 2], to: [1, 1, 0], hidden: true },
    { from: [2, 0, 0], to: [1, 1, 0], hidden: true },
    { from: [1.5, 0.5, 2], to: [1.5, 0.5, 0], hidden: true },
    { from: [0, 0, 0], to: [2, 0, 0] },
    { from: [2, 0, 0], to: [2, 1, 0] },
    { from: [1.5, 0.5, 2], to: [0, 0, 0] },
    { from: [1.5, 0.5, 2], to: [2, 0, 0] },
    { from: [1.5, 0.5, 2], to: [2, 1, 0] },
    { from: [2, 1, 0], to: [1.75, 0.25, 1] },
  ],
};
const Q22_WITH_F_SPEC = (() => {
  const point = (name) => {
    const found = q22Preset.spec.spacePoints.find((item) => item.label === name);
    return [found.x, found.y, found.z];
  };
  const f = [1.7, 0.3, 0.6];
  return {
    ...q22Preset.spec,
    caption: "多画了 F 的错误图",
    spacePoints: [...q22Preset.spec.spacePoints, { id: "F", label: "F", x: f[0], y: f[1], z: f[2] }],
    spaceSegments: [
      ...q22Preset.spec.spaceSegments,
      { from: f, to: point("E"), hidden: false },
      { from: f, to: point("C"), hidden: false },
    ],
  };
})();
const Q17_RETRY_SPEC = { ...q17Preset.spec, caption: "重试修正后的多面体图（示意，请核对）" };
const STANDARD_PYRAMID_SPEC = { template: "pyramid", labels: ["P", "A", "B", "C", "D"], params: { sides: 4, r: 2, h: 3 }, showHidden: true, caption: "四棱锥示意" };
const GENERAL_PYRAMID_POLY_SPEC = {
  template: "polyhedron", labels: ["A", "B", "C", "D", "P", "E"], params: {}, showHidden: true, caption: "四棱锥 P-ABCD（含 E）示意",
  spacePoints: [
    { id: "A", x: 0, y: 0, z: 0, label: "A" }, { id: "B", x: 1, y: 0, z: 0, label: "B" },
    { id: "C", x: 1, y: 1, z: 0, label: "C" }, { id: "D", x: 0, y: 1, z: 0, label: "D" },
    { id: "P", x: 0.5, y: 0.5, z: 2, label: "P" }, { id: "E", x: 0.25, y: 0.25, z: 1, label: "E" },
  ],
  spaceSegments: [
    { from: [0, 0, 0], to: [1, 0, 0] }, { from: [1, 0, 0], to: [1, 1, 0] }, { from: [1, 1, 0], to: [0, 1, 0] },
    { from: [0, 0, 0], to: [0.5, 0.5, 2] }, { from: [1, 0, 0], to: [0.5, 0.5, 2] }, { from: [1, 1, 0], to: [0.5, 0.5, 2] },
    { from: [0, 1, 0], to: [0.5, 0.5, 2], hidden: true }, { from: [1, 1, 0], to: [0.25, 0.25, 1] },
  ],
};
const TINY_PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/* ---------------- 断言辅助 ---------------- */
function assertQ22Svg(svg) {
  for (const name of ["A", "B", "C", "D", "P", "M", "E"]) assert.ok(svg.includes(`>${name}</text>`), `SVG 应有标签 ${name}`);
  assert.equal(svg.includes(">F</text>"), false, "SVG 不应出现 F 标签");
  assert.equal((svg.match(/<line /g) ?? []).length, 11, "SVG 应有 11 条线段（6 可见 + 5 隐藏）");
  assert.equal((svg.match(/stroke-dasharray/g) ?? []).length, 5, "SVG 应有 5 条虚线（AD/DC/PD/BD/PM）");
  assert.equal((svg.match(/stroke-dasharray="6 5"/g) ?? []).length, 5, "5 条隐藏线应为深色虚线");
  assert.equal(svg.includes('stroke="#40525e"'), false, "第22题不应出现 auxiliary 浅色辅助线");
}

// 与 renderPolyhedron 相同投影：确认 C 在 PB 右侧、CE 与 PB 明显分开（-45° 视角；未旋转时距离≈0）。
function cePbSeparation(spec) {
  const byName = new Map((spec.spacePoints ?? []).map((point) => [point.label ?? point.id, point]));
  const project = (point) => ({ x: 1.4 * point.x - 0.15 * point.y, y: 0.18 * point.x - 0.38 * point.y - 0.78 * point.z });
  const [P, B, C, E] = ["P", "B", "C", "E"].map((name) => byName.get(name));
  if (!P || !B || !C || !E) return { distance: 0, angle: 0 };
  const [Pp, Bp, Cp, Ep] = [project(P), project(B), project(C), project(E)];
  const pb = { x: Bp.x - Pp.x, y: Bp.y - Pp.y };
  const pbLen = Math.hypot(pb.x, pb.y) || 1;
  const distance = Math.abs((Cp.x - Pp.x) * pb.y - (Cp.y - Pp.y) * pb.x) / (pbLen * pbLen);
  const ce = { x: Cp.x - Ep.x, y: Cp.y - Ep.y };
  const cos = Math.max(-1, Math.min(1, (pb.x * ce.x + pb.y * ce.y) / (pbLen * (Math.hypot(ce.x, ce.y) || 1))));
  return { distance, angle: (Math.acos(cos) * 180) / Math.PI };
}

function assertQ17Svg(svg) {
  for (const name of ["A", "B", "C", "D", "P", "Q", "M"]) assert.ok(svg.includes(`>${name}</text>`), `SVG 应有标签 ${name}`);
  const dashed = (svg.match(/stroke-dasharray/g) ?? []).length;
  assert.ok(dashed >= 3, `第17题 SVG 至少 3 条虚线，实际 ${dashed}`);
  assert.equal((svg.match(/stroke-dasharray="4 4"/g) ?? []).length, 1, "MD 应为 auxiliary 浅色辅助虚线");
}

/* ---------------- 测试环境 ---------------- */
before(async () => {
  await new Promise((resolve, reject) => {
    provider.once("error", reject);
    provider.listen(0, "127.0.0.1", resolve);
  });
  await ensureDatabase();
  const sqlite = getSqlite();
  const timestamp = new Date().toISOString();
  const secret = await encryptSecret("sk-mock-figure-test");
  sqlite.prepare(`INSERT INTO model_profiles (id,owner_id,display_name,provider,base_url,model,api_key_ciphertext,api_key_iv,service,is_multimodal,enabled,timeout_ms,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,'custom',1,1,120000,?,?)`).run(
    PROFILE_ID, OWNER, "Mock 识题模型", "openai-chat-completions", `http://127.0.0.1:${provider.address().port}`,
    "mock-model", secret.ciphertext, secret.iv, timestamp, timestamp,
  );
  sqlite.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,page_count,subject,grade,created_at,updated_at) VALUES (?,?,'图形兜底测试卷','application/pdf','complete',1,'数学','高一',?,?)")
    .run(DOCUMENT_ID, OWNER, timestamp, timestamp);
  const insertQuestion = (id, number, stem, analysis) => {
    sqlite.prepare(`INSERT INTO questions (id,document_id,number,type,stem,options_json,answer,analysis,page_number,bbox_json,confidence,created_at,updated_at)
      VALUES (?,?,?,'solve',?,'[]','略',?,1,?,1,?,?)`).run(id, DOCUMENT_ID, number, stem, analysis, JSON.stringify({ x: 0, y: 0, width: 100, height: 100 }), timestamp, timestamp);
  };
  insertQuestion(Q22_ID, "22", Q22_STEM, Q22_ANALYSIS);
  insertQuestion(Q17_ID, "17", Q17_STEM, Q17_ANALYSIS);
  insertQuestion(STANDARD_QID, "23", STANDARD_STEM, "略");
  insertQuestion(COMPLEX_QID, "24", COMPLEX_STEM, "略");
});

after(async () => {
  await new Promise((resolve) => provider.close(resolve));
  try { getSqlite().close(); } catch { /* already closed */ }
  rmSync(dataDir, { recursive: true, force: true });
});

/* ---------------- 测试用例 ---------------- */

test("第22题：首轮返回 pyramid（带 M/E/F）→ 纠正重试后采纳正确 polyhedron", async () => {
  startScenario((payload, index) => index === 0 ? specReply(OLD_PYRAMID_SPEC) : specReply(Q22_RETRY_SPEC));
  const result = await generateLabeledFigure(OWNER, Q22_ID, "", PROFILE_ID);

  assert.equal(mock.requests.length, 2, "首轮 pyramid 应触发一次纠正重试");
  assert.equal(result.spec.template, "polyhedron");
  assert.equal(result.model, "Mock 识题模型");
  assert.match(result.caption, /重试修正后的四棱锥图/);
  assert.deepEqual(inspectPolyhedronSpec(result.spec, q22Preset), { ok: true, issues: [] });
  assertQ22Svg(result.svg);
  const separation = cePbSeparation(result.spec);
  assert.ok(separation.distance > 0.4, `C 应明显在 PB 右侧（归一化距离 ${separation.distance.toFixed(3)}）`);
  assert.ok(separation.angle > 35, `CE 与 PB 夹角应明显（${separation.angle.toFixed(1)}°）`);

  const firstText = userText(mock.requests[0].payload);
  const secondText = userText(mock.requests[1].payload);
  assert.doesNotMatch(firstText, /上一轮输出不符合/, "首次请求不应带纠正提示");
  assert.match(secondText, /上一轮输出不符合/);
  assert.match(secondText, /template="polyhedron"/);
  assert.match(secondText, /不要用 pyramid/);
  assert.match(secondText, /原图没有 F/);
  assert.match(secondText, /"label":"E"/);

  const system = systemText(mock.requests[0].payload);
  assert.match(system, /简单标准棱锥才用 pyramid/);
  assert.match(system, /四棱锥 P-ABCD 带额外点（第22题）题型示例/);
  assert.match(system, /原图没有 F/);
  assert.match(system, /解析里为证明临时构造/);
  assert.match(system, /多面体 ABCDPQ 题型示例/);
});

test("第22题：两次都失败（pyramid / 画了 F / 模型报错）→ 确定性预设兜底", async () => {
  // (a) 两次都返回旧 pyramid（E/M/F 全丢）
  startScenario(() => specReply(OLD_PYRAMID_SPEC));
  const a = await generateLabeledFigure(OWNER, Q22_ID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 2);
  assert.equal(a.model, "确定性多面体模板");
  assert.equal(a.spec.template, "polyhedron");
  assert.match(a.caption, /四棱锥 P-ABCD 示意图（示意，请按题目核对）/);
  assert.deepEqual(inspectPolyhedronSpec(a.spec, q22Preset), { ok: true, issues: [] });
  assertQ22Svg(a.svg);
  assert.deepEqual(
    a.spec.spacePoints.map((point) => point.label).sort(),
    ["A", "B", "C", "D", "E", "M", "P"],
  );
  const segments = a.spec.spaceSegments.map((segment) => ({ ...segment }));
  assert.equal(segments.length, 11);
  assert.equal(segments.filter((segment) => segment.hidden).length, 5);
  assert.equal(segments.some((segment) => segment.auxiliary), false);

  // (b) 两次都返回「画了 F/EF/CF 的 polyhedron」→ 校验拒绝 F → 兜底
  startScenario(() => specReply(Q22_WITH_F_SPEC));
  const b = await generateLabeledFigure(OWNER, Q22_ID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 2);
  assert.equal(b.model, "确定性多面体模板");
  assert.equal(b.spec.template, "polyhedron");
  assert.equal((b.spec.spacePoints ?? []).some((point) => point.label === "F"), false, "兜底图不能有 F");
  assert.deepEqual(inspectPolyhedronSpec(b.spec, q22Preset), { ok: true, issues: [] });
  assertQ22Svg(b.svg);
  const secondText = userText(mock.requests[1].payload);
  assert.match(secondText, /上一轮输出不符合/);
  assert.match(secondText, /原图没有 F/);

  // (c) 模型两次都 HTTP 500 → 仍然兜底出图
  startScenario(() => errorReply(500, "mock 上游故障"));
  const c = await generateLabeledFigure(OWNER, Q22_ID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 2);
  assert.equal(c.model, "确定性多面体模板");
  assert.deepEqual(inspectPolyhedronSpec(c.spec, q22Preset), { ok: true, issues: [] });
  assertQ22Svg(c.svg);
  assert.match(userText(mock.requests[1].payload), /上一轮模型调用失败/);

  // (d) 两次都返回「未旋转坐标的 polyhedron」→ 视角校验拒绝（C 会落在 PB 线上）→ 重试仍失败 → 兜底旋转预设
  startScenario(() => specReply(Q22_UNROTATED_SPEC));
  const d = await generateLabeledFigure(OWNER, Q22_ID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 2, "未旋转坐标应被拒绝并重试一次");
  assert.equal(d.model, "确定性多面体模板");
  assert.equal(d.spec.template, "polyhedron");
  assert.deepEqual(inspectPolyhedronSpec(d.spec, q22Preset), { ok: true, issues: [] });
  assertQ22Svg(d.svg);
  const rotatedB = d.spec.spacePoints.find((point) => point.label === "B");
  assert.ok(Math.abs(rotatedB.x - 1.4142) < 1e-3 && Math.abs(rotatedB.y + 1.4142) < 1e-3, "兜底图应为旋转后的 B≈(1.4142,-1.4142,0)");
  const fallbackSeparation = cePbSeparation(d.spec);
  assert.ok(fallbackSeparation.distance > 0.4, `兜底图 C 应明显在 PB 右侧（归一化距离 ${fallbackSeparation.distance.toFixed(3)}）`);
  const retryText = userText(mock.requests[1].payload);
  assert.match(retryText, /视角不对/);
  assert.match(retryText, /绕 z 轴旋转 -45°/);
  assert.match(retryText, /CE 与 PB 重叠/);
});

test("第17题回归：纠正重试与兜底保留 ABCDPQ 与 MD auxiliary", async () => {
  // 首轮 pyramid → 重试成功
  startScenario((payload, index) => index === 0 ? specReply(OLD_PYRAMID_SPEC) : specReply(Q17_RETRY_SPEC));
  const retried = await generateLabeledFigure(OWNER, Q17_ID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 2);
  assert.equal(retried.spec.template, "polyhedron");
  assert.equal(retried.model, "Mock 识题模型");
  assert.match(retried.caption, /重试修正后的多面体图/);
  assert.deepEqual(inspectPolyhedronSpec(retried.spec, q17Preset), { ok: true, issues: [] });
  assertQ17Svg(retried.svg);

  // 两次都 pyramid → 预设兜底
  startScenario(() => specReply(OLD_PYRAMID_SPEC));
  const fallback = await generateLabeledFigure(OWNER, Q17_ID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 2);
  assert.equal(fallback.model, "确定性多面体模板");
  assert.equal(fallback.spec.template, "polyhedron");
  assert.deepEqual(inspectPolyhedronSpec(fallback.spec, q17Preset), { ok: true, issues: [] });
  assertQ17Svg(fallback.svg);
  const md = fallback.spec.spaceSegments.find((segment) => segment.auxiliary === true);
  assert.ok(md, "兜底图应保留 MD 辅助线");
  assert.equal(md.hidden, true);
});

test("标准棱锥不触发重试；其他带额外点的棱锥首轮 pyramid 会纠正重试", async () => {
  // 纯标准四棱锥：模型给 pyramid 就采纳，只调用一次
  startScenario(() => specReply(STANDARD_PYRAMID_SPEC));
  const standard = await generateLabeledFigure(OWNER, STANDARD_QID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 1, "标准棱锥不应重试");
  assert.equal(standard.spec.template, "pyramid");
  assert.equal(standard.model, "Mock 识题模型");
  assert.doesNotMatch(userText(mock.requests[0].payload), /上一轮输出不符合/);

  // 正方形底 + 额外点 E：首轮 pyramid → 通用纠正 → 采纳 polyhedron
  startScenario((payload, index) => index === 0 ? specReply(STANDARD_PYRAMID_SPEC) : specReply(GENERAL_PYRAMID_POLY_SPEC));
  const complex = await generateLabeledFigure(OWNER, COMPLEX_QID, "", PROFILE_ID);
  assert.equal(mock.requests.length, 2);
  assert.equal(complex.spec.template, "polyhedron");
  assert.equal(complex.model, "Mock 识题模型");
  assert.match(complex.caption, /四棱锥 P-ABCD（含 E）/);
  const secondText = userText(mock.requests[1].payload);
  assert.match(secondText, /上一轮输出不符合/);
  assert.match(secondText, /必须用 template="polyhedron"/);
  assert.match(secondText, /带额外点或非标准底面的棱锥/);
});

test("带参考图时，纠正重试仍携带原图并最终返回 polyhedron", async () => {
  startScenario((payload, index) => index === 0 ? specReply(OLD_PYRAMID_SPEC) : specReply(Q22_RETRY_SPEC));
  const result = await generateLabeledFigure(OWNER, Q22_ID, "", PROFILE_ID, TINY_PNG_DATA_URL);
  assert.equal(mock.requests.length, 2);
  for (const request of mock.requests) {
    assert.deepEqual(userImages(request.payload), [TINY_PNG_DATA_URL], "纠正请求应继续携带原卷参考图");
    assert.match(userText(request.payload), /题目原图已随消息提供/);
  }
  assert.equal(result.spec.template, "polyhedron");
  assert.deepEqual(inspectPolyhedronSpec(result.spec, q22Preset), { ok: true, issues: [] });
  assertQ22Svg(result.svg);
});
