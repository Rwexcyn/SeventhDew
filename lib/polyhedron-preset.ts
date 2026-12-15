/**
 * 通用多面体（polyhedron）识别、校验与确定性兜底。
 *
 * 目前覆盖两类「套不进标准模板」的题：
 *  1) 多面体 ABCDPQ：底面平行四边形 + 顶边 PQ 的楔形多面体（第17题）；
 *  2) 带额外点/辅助线、直角梯形底的四棱锥 P-ABCD（第22题，含 M/E/F 等点、CE/PM/BD 等线）。
 *
 * 这里提供三层保障（全部是纯函数，便于单测）：
 *  1) detectPolyhedronPreset：从题干识别结构，产出确定的 polyhedron FigureSpec；
 *  2) inspectPolyhedronSpec：检查模型输出是否真的画对了（模板、顶点、棱、虚线、辅助线、坐标关系）；
 *  3) buildPolyhedronRetryText：模型输出不对时，给第二次调用的纠正提示。
 *
 * 注意：这里只负责「识别 + 兜底 + 校验」，渲染在 lib/figure-vector.ts 的 polyhedron 模板里。
 */
import type { FigureSpec, SpacePoint, SpaceSegment } from "./figure-vector";

type Vec3 = [number, number, number];

const SQRT3 = Math.sqrt(3);

export type PolyhedronPresetId = "parallelogram-wedge-ABCDPQ" | "trapezoid-pyramid-PABCDME";

/** 确定性预设：描述一种题型应有的顶点/棱/隐藏线/辅助线，以及校验与重试提示。 */
export type PolyhedronPreset = {
  id: PolyhedronPresetId;
  /** 题型一句话说明（错误提示用） */
  topic: string;
  labels: string[];
  spec: FigureSpec;
  /** 必须恰好出现的顶点 */
  vertices: string[];
  /** 可见棱（顶点名，无向） */
  visibleEdges: Array<[string, string]>;
  /** 被遮挡棱（hidden:true 虚线） */
  hiddenEdges: Array<[string, string]>;
  /** 辅助线（hidden:true 且 auxiliary:true） */
  auxiliaryEdges: Array<[string, string]>;
  /** 顶点齐全时的额外几何关系校验 */
  geometryIssues: (coords: Map<string, Vec3>, tolerance: number) => string[];
  /** 重试提示里的本题结构说明 */
  retryNote: string;
  /** 多出顶点时的提示 */
  extraVertexHint: string;
  /** 多出/缺少线段时的总览 */
  segmentHint: string;
  /** 示意高度（预设用；校验几何关系时不强制等于它） */
  height?: number;
};

export type PolyhedronSpecVerdict = { ok: boolean; issues: string[] };

/* ------------------------------------------------------------------ 公共工具 */

function round4(value: number) {
  return Number(value.toFixed(4));
}

/** 把题干/解析里的 LaTeX 写法归一成便于匹配的纯文本（保留字母、数字与 ∥/⊥/∠/√/°）。 */
export function normalizeMathText(value: unknown): string {
  return String(value ?? "")
    .replace(/\^\s*\{\s*\\circ\s*\}/g, "°")
    .replace(/\^\s*\\circ/g, "°")
    .replace(/\\parallel/g, "∥")
    .replace(/\\perp/g, "⊥")
    .replace(/\\angle/g, "∠")
    .replace(/\\triangle/g, "△")
    .replace(/\\sqrt\s*\{\s*([^{}]*?)\s*\}/g, "√$1")
    .replace(/\\[,;:!]/g, " ")
    .replace(/\$+/g, " ")
    .replace(/\s*([∥⊥∠△√°])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** 去掉剩余 LaTeX 命令名，便于提取题干里出现的点字母。 */
function stripMathCommands(text: string) {
  return text.replace(/\\[a-zA-Z]+/g, " ").replace(/[{}]/g, " ");
}

function pointKey(name: unknown): string {
  return String(name ?? "").trim().toUpperCase();
}

function distance(a: Vec3, b: Vec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function edgeKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function asVec3(value: unknown): Vec3 | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const vector = value.slice(0, 3).map(Number);
  return vector.every(Number.isFinite) ? vector as Vec3 : null;
}

function formatPoint(point: Vec3) {
  return `(${point.map((value) => Number(value.toFixed(2))).join(",")})`;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function removableTerms(vertices: readonly string[], edges: Array<[string, string]>) {
  const terms = new Set<string>([...vertices, "辅助线", "虚线"]);
  for (const [a, b] of edges) {
    terms.add(`${a}${b}`);
    terms.add(`${b}${a}`);
  }
  return [...terms];
}

function removalPattern(terms: readonly string[]) {
  const alternatives = [...terms].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
  return new RegExp(`(?:不要|不用|别|去掉|去除|删掉|删除|删|不画|无需|不需要|省去|省略)\\s*(?:画|加|标|标出|保留|掉)?\\s*(?:点\\s*)?(?:${alternatives})`);
}

/* ------------------------------------------------------------------ 第17题：多面体 ABCDPQ */

const WEDGE_VERTICES = ["A", "B", "C", "D", "P", "Q", "M"];
const WEDGE_VISIBLE_EDGES: Array<[string, string]> = [
  ["Q", "A"], ["Q", "B"], ["Q", "P"], ["P", "C"], ["A", "B"], ["B", "C"], ["C", "D"],
];
const WEDGE_HIDDEN_EDGES: Array<[string, string]> = [["A", "D"], ["P", "D"]];
const WEDGE_AUXILIARY_EDGES: Array<[string, string]> = [["M", "D"]];
const WEDGE_ALL_EDGES: Array<[string, string]> = [...WEDGE_VISIBLE_EDGES, ...WEDGE_HIDDEN_EDGES, ...WEDGE_AUXILIARY_EDGES];

const WEDGE_CAPTION = "多面体 ABCDPQ 示意图（示意，请按题目核对）";

function wedgeGeometryIssues(coords: Map<string, Vec3>, tolerance: number): string[] {
  const issues: string[] = [];
  const A = coords.get("A")!;
  const B = coords.get("B")!;
  const C = coords.get("C")!;
  const D = coords.get("D")!;
  const M = coords.get("M")!;
  const P = coords.get("P")!;
  const Q = coords.get("Q")!;
  for (const name of ["A", "B", "C", "D", "M"] as const) {
    const point = coords.get(name)!;
    if (Math.abs(point[2]) > tolerance) issues.push(`底面点 ${name} 的 z 应为 0（底面 z=0），当前 z=${Number(point[2].toFixed(2))}`);
  }
  // ABCD 为平行四边形：AB = DC
  if (distance([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - D[0], C[1] - D[1], C[2] - D[2]]) > tolerance) {
    issues.push("底面 ABCD 应为平行四边形（A→B 与 D→C 应平行且相等）");
  }
  // M 为 BC 中点
  const midBC: Vec3 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2, (B[2] + C[2]) / 2];
  if (distance(M, midBC) > tolerance) issues.push("M 应为 BC 的中点（在底面上，位于 B、C 正中间）");
  // P 在 M 正上方、Q 在 B 正上方；PQ 与底面平行（同高）
  if (Math.abs(P[0] - M[0]) > tolerance || Math.abs(P[1] - M[1]) > tolerance || P[2] <= tolerance) {
    issues.push("P 必须在 M 正上方（x、y 与 M 相同，z>0）；不是 P 在底面中心上方的四棱锥 P-ABCD");
  }
  if (Math.abs(Q[0] - B[0]) > tolerance || Math.abs(Q[1] - B[1]) > tolerance || Q[2] <= tolerance) {
    issues.push("Q 必须在 B 正上方（x、y 与 B 相同，z>0）");
  }
  if (Math.abs(P[2] - Q[2]) > tolerance) issues.push("P、Q 应在同一高度（PQ 是平行于 BC 的顶边）");
  return issues;
}

/**
 * 构造 ABCDPQ 楔形多面体的确定性 spec：
 *   A=(0,0,0), B=(1,0,0), D=(2,2√3,0), C=(3,2√3,0), M=(2,√3,0), Q=(1,0,h), P=(2,√3,h)
 * 即：底面 ABCD 是平行四边形；P 在 M（BC 中点）正上方、Q 在 B 正上方，PQ 是顶边。
 * 棱：QA,QB,QP,PC,AB,BC,CD 可见；AD,PD 被遮挡（hidden）；MD 为辅助线（hidden + auxiliary）。
 */
export function buildWedgePreset(height = 3 * SQRT3): PolyhedronPreset {
  const h = round4(Math.max(0.6, Number.isFinite(height) ? height : 3 * SQRT3));
  const coords: Record<string, Vec3> = {
    A: [0, 0, 0],
    B: [1, 0, 0],
    C: [3, round4(2 * SQRT3), 0],
    D: [2, round4(2 * SQRT3), 0],
    M: [2, round4(SQRT3), 0],
    Q: [1, 0, h],
    P: [2, round4(SQRT3), h],
  };
  const ordered = ["A", "B", "C", "D", "P", "Q", "M"];
  const spacePoints: SpacePoint[] = ordered.map((name) => {
    const [x, y, z] = coords[name];
    return { id: name, x, y, z, label: name };
  });
  const segment = (from: string, to: string, options: { hidden?: boolean; auxiliary?: boolean } = {}): SpaceSegment => {
    const [fx, fy, fz] = coords[from];
    const [tx, ty, tz] = coords[to];
    const item: SpaceSegment = { from: [fx, fy, fz], to: [tx, ty, tz], hidden: options.hidden === true };
    if (options.auxiliary) item.auxiliary = true;
    return item;
  };
  // 顺序与手工目标图一致：先虚线（被遮挡棱、辅助线），再可见棱。
  const spaceSegments: SpaceSegment[] = [
    segment("A", "D", { hidden: true }),
    segment("P", "D", { hidden: true }),
    segment("M", "D", { hidden: true, auxiliary: true }),
    segment("A", "B"),
    segment("B", "C"),
    segment("C", "D"),
    segment("Q", "A"),
    segment("Q", "B"),
    segment("Q", "P"),
    segment("P", "C"),
  ];
  const spec: FigureSpec = {
    template: "polyhedron",
    labels: [...ordered],
    params: {},
    spacePoints,
    spaceSegments,
    showHidden: true,
    caption: WEDGE_CAPTION,
  };
  return {
    id: "parallelogram-wedge-ABCDPQ",
    topic: "多面体 ABCDPQ（底面平行四边形 + 顶边 PQ）",
    labels: [...ordered],
    spec,
    vertices: [...WEDGE_VERTICES],
    visibleEdges: WEDGE_VISIBLE_EDGES,
    hiddenEdges: WEDGE_HIDDEN_EDGES,
    auxiliaryEdges: WEDGE_AUXILIARY_EDGES,
    geometryIssues: wedgeGeometryIssues,
    retryNote: "本题是多面体 ABCDPQ（底面 ABCD 是平行四边形 + 顶边 PQ），必须用 template=\"polyhedron\"；P 在 M 正上方、Q 在 B 正上方，不是 P 在底面中心上方的四棱锥 P-ABCD，不要用 pyramid/cuboid/solid。",
    extraVertexHint: "顶点只保留 A,B,C,D,P,Q,M（不需要 E 等辅助点）",
    segmentHint: "本题只应有棱 QA,QB,QP,PC,PD,AB,BC,CD,AD 和辅助线 MD",
    height: h,
  };
}

/** 从描述/解析/题干里取高 h：优先 3√3（本题标准答案 PM=h=3√3），其次显式 h=数值，最后回退 3√3。 */
export function extractWedgeHeight(description: string, analysis: string, stem: string): number {
  const desc = normalizeMathText(description);
  const explicitInDesc = /(?:高|h)\s*(?:=|取|为|是|约)\s*(\d+(?:\.\d+)?)/.exec(desc);
  if (explicitInDesc) {
    const value = Number(explicitInDesc[1]);
    if (Number.isFinite(value) && value > 0.5 && value < 30) return value;
  }
  const combined = normalizeMathText(`${description} ${analysis} ${stem}`);
  if (/3\s*√\s*3/.test(combined)) return 3 * SQRT3;
  const explicit = /(?:PM|高|h)\s*(?:=|取|为|是|约)\s*(\d+(?:\.\d+)?)/.exec(combined);
  if (explicit) {
    const value = Number(explicit[1]);
    if (Number.isFinite(value) && value > 0.5 && value < 30) return value;
  }
  return 3 * SQRT3;
}

/* ------------------------------------------------------------------ 第22题：带额外点的直角梯形底四棱锥 */

const PYRAMID_VERTICES = ["A", "B", "C", "D", "P", "M", "E"];
const PYRAMID_VISIBLE_EDGES: Array<[string, string]> = [
  ["A", "B"], ["B", "C"], ["P", "A"], ["P", "B"], ["P", "C"], ["C", "E"],
];
const PYRAMID_HIDDEN_EDGES: Array<[string, string]> = [
  ["A", "D"], ["D", "C"], ["P", "D"], ["B", "D"], ["P", "M"],
];
const PYRAMID_AUXILIARY_EDGES: Array<[string, string]> = [];
const PYRAMID_ALL_EDGES: Array<[string, string]> = [...PYRAMID_VISIBLE_EDGES, ...PYRAMID_HIDDEN_EDGES, ...PYRAMID_AUXILIARY_EDGES];

const PYRAMID_CAPTION = "四棱锥 P-ABCD 示意图（示意，请按题目核对）";
const PYRAMID_TOPIC = "带额外点/辅助线、直角梯形底的四棱锥 P-ABCD（pyramid 画不出 E/M 等额外的点和 CE/PM/BD 等线）";

// 视角：整体绕 z 轴旋转 -45°（xy 旋转，z 不变），让 C 落在 PB 右侧、CE 与 PB 明显分开。
// 未旋转坐标在 polyhedron 固定投影（ex=(1.4,.18), ey=(-.15,-.38), ez=(0,-.78)）下，
// C 几乎落在 PB 线上，CE 与 PB 重叠，看不出 CE。
const PYRAMID_YAW_DEG = -45;
const PYRAMID_YAW = (PYRAMID_YAW_DEG * Math.PI) / 180;
const PYRAMID_YAW_TOLERANCE = (10 * Math.PI) / 180;

function rotateZ(point: Vec3, angle: number): Vec3 {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [point[0] * cos - point[1] * sin, point[0] * sin + point[1] * cos, point[2]];
}

/**
 * 第22题几何校验：
 *  - 形状约束旋转不变：AB=2、BC=CD=1、AB∥CD（D→C 与 A→B 同向且 DC=0.5AB）、AB⊥BC、BC⊥CD、
 *    底面 A/B/C/D/M 在 z=0、M=BD 中点、P 在 M 正上、E=PB 中点、A→B→C→D 逆时针（不镜像）；
 *  - 视角约束：A→B 方向需接近 -45°（与示例/目标图一致），否则 C 会落回 PB 线上导致 CE 与 PB 重叠。
 */
function pyramidGeometryIssues(coords: Map<string, Vec3>, tolerance: number): string[] {
  const issues: string[] = [];
  const A = coords.get("A")!;
  const B = coords.get("B")!;
  const C = coords.get("C")!;
  const D = coords.get("D")!;
  const M = coords.get("M")!;
  const P = coords.get("P")!;
  const E = coords.get("E")!;
  for (const name of ["A", "B", "C", "D", "M"] as const) {
    const point = coords.get(name)!;
    if (Math.abs(point[2]) > tolerance) issues.push(`底面点 ${name} 的 z 应为 0（底面 z=0），当前 z=${Number(point[2].toFixed(2))}`);
  }
  const ab: Vec3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
  const bc: Vec3 = [C[0] - B[0], C[1] - B[1], C[2] - B[2]];
  const dc: Vec3 = [C[0] - D[0], C[1] - D[1], C[2] - D[2]];
  const abLength = Math.hypot(...ab);
  const bcLength = Math.hypot(...bc);
  const dcLength = Math.hypot(...dc);
  const lenTol = Math.max(0.12, abLength * 0.06);

  // ---- 形状约束（旋转不变）----
  if (Math.abs(abLength - 2) > lenTol) issues.push(`底面应满足 AB=2（当前 |AB|≈${abLength.toFixed(2)}）`);
  if (Math.abs(bcLength - 1) > lenTol) issues.push(`底面应满足 BC=1（当前 |BC|≈${bcLength.toFixed(2)}）`);
  if (Math.abs(dcLength - 1) > lenTol) issues.push(`底面应满足 CD=1（当前 |CD|≈${dcLength.toFixed(2)}）`);
  // AB∥CD：D→C 与 A→B 同向，且 DC = 0.5·AB
  const halfAb: Vec3 = [ab[0] / 2, ab[1] / 2, ab[2] / 2];
  if (distance(dc, halfAb) > lenTol) {
    issues.push("底面应满足 AB∥CD（D→C 与 A→B 同向且 DC=AB/2）");
  }
  if (abLength > 0 && bcLength > 0 && Math.abs(ab[0] * bc[0] + ab[1] * bc[1] + ab[2] * bc[2]) / (abLength * bcLength) > 0.05) {
    issues.push("底面应满足 ∠ABC=90°（AB⊥BC）");
  }
  if (bcLength > 0 && dcLength > 0 && Math.abs(bc[0] * dc[0] + bc[1] * dc[1] + bc[2] * dc[2]) / (bcLength * dcLength) > 0.05) {
    issues.push("底面应满足 ∠BCD=90°（BC⊥CD）");
  }
  // 方向：A→B→C→D 逆时针（不镜像）
  if (ab[0] * bc[1] - ab[1] * bc[0] <= lenTol * lenTol) {
    issues.push("底面梯形方向不对：A→B→C→D 应按逆时针摆放（与示例同向），不要镜像");
  }
  // ---- 视角约束：必须接近示例的 -45° 旋转，否则 CE 与 PB 重叠 ----
  const yaw = Math.atan2(ab[1], ab[0]);
  const yawDelta = Math.atan2(Math.sin(yaw - PYRAMID_YAW), Math.cos(yaw - PYRAMID_YAW));
  if (Math.abs(yawDelta) > PYRAMID_YAW_TOLERANCE) {
    issues.push(`视角不对：请按示例把整体绕 z 轴旋转 -45°（当前 A→B 方向偏离 ${Math.round((yawDelta * 180) / Math.PI)}°）；未旋转的坐标会让 C 落在 PB 线上、CE 与 PB 重叠，看不出 CE`);
  }
  // ---- 中点/垂直关系 ----
  // M 为 BD 中点
  const midBD: Vec3 = [(B[0] + D[0]) / 2, (B[1] + D[1]) / 2, (B[2] + D[2]) / 2];
  if (distance(M, midBD) > lenTol) issues.push("M 应为 BD 的中点（在 BD 上，位于 B、D 正中间）");
  // P 在 M 正上方（P 在底面的射影为 BD 中点 M，PM 是高）
  if (Math.abs(P[0] - M[0]) > lenTol || Math.abs(P[1] - M[1]) > lenTol || P[2] <= lenTol) {
    issues.push("P 必须在 M 正上方（x、y 与 M 相同，z>0；P 在底面的射影是 BD 中点 M）");
  }
  // E 为 PB 中点
  const midPB: Vec3 = [(P[0] + B[0]) / 2, (P[1] + B[1]) / 2, (P[2] + B[2]) / 2];
  if (distance(E, midPB) > lenTol) issues.push("E 应为 PB 的中点（在 PB 上，位于 P、B 正中间）");
  return issues;
}

/**
 * 构造第22题「带额外点的直角梯形底四棱锥 P-ABCD」的确定性 spec（h=2 作示意）：
 * 先取 A=(0,0,0), B=(2,0,0), C=(2,1,0), D=(1,1,0), M=(1.5,0.5,0), P=(1.5,0.5,h), E=(1.75,0.25,h/2)，
 * 再整体绕 z 轴旋转 -45°（xy 旋转，z 不变）：
 *   A≈(0,0,0), B≈(1.4142,-1.4142,0), C≈(2.1213,-0.7071,0), D≈(1.4142,0,0),
 *   M≈(1.4142,-0.7071,0), P≈(1.4142,-0.7071,2), E≈(1.4142,-1.0607,1)
 * 这样投影后 C 在 PB 右侧、CE 与 PB 明显分开（未旋转时 C 几乎落在 PB 线上）。
 * 底面 ABCD 是直角梯形（∠ABC=∠BCD=90°, AB=2, BC=CD=1）；M 为 BD 中点；E 为 PB 中点。
 * 可见棱：AB,BC,PA,PB,PC,CE；隐藏：AD,DC,PD,BD,PM；原图没有 F/EF。
 */
export function buildTrapezoidPyramidPreset(height = 2): PolyhedronPreset {
  const h = round4(Math.max(0.6, Number.isFinite(height) ? height : 2));
  const baseCoords: Record<string, Vec3> = {
    A: [0, 0, 0],
    B: [2, 0, 0],
    C: [2, 1, 0],
    D: [1, 1, 0],
    M: [1.5, 0.5, 0],
    P: [1.5, 0.5, h],
    E: [1.75, 0.25, round4(h / 2)],
  };
  const coords: Record<string, Vec3> = {};
  for (const [name, point] of Object.entries(baseCoords)) {
    const [x, y, z] = rotateZ(point, PYRAMID_YAW);
    coords[name] = [round4(x), round4(y), round4(z)];
  }
  const ordered = ["A", "B", "C", "D", "M", "P", "E"];
  const spacePoints: SpacePoint[] = ordered.map((name) => {
    const [x, y, z] = coords[name];
    return { id: name, x, y, z, label: name };
  });
  const segment = (from: string, to: string, options: { hidden?: boolean; auxiliary?: boolean } = {}): SpaceSegment => {
    const [fx, fy, fz] = coords[from];
    const [tx, ty, tz] = coords[to];
    const item: SpaceSegment = { from: [fx, fy, fz], to: [tx, ty, tz], hidden: options.hidden === true };
    if (options.auxiliary) item.auxiliary = true;
    return item;
  };
  // 与 /tmp/q22-spec-test2.png 目标布局一致：先 5 条隐藏虚线，再 6 条可见棱。
  const spaceSegments: SpaceSegment[] = [
    segment("A", "D", { hidden: true }),
    segment("D", "C", { hidden: true }),
    segment("P", "D", { hidden: true }),
    segment("B", "D", { hidden: true }),
    segment("P", "M", { hidden: true }),
    segment("A", "B"),
    segment("B", "C"),
    segment("P", "A"),
    segment("P", "B"),
    segment("P", "C"),
    segment("C", "E"),
  ];
  const spec: FigureSpec = {
    template: "polyhedron",
    labels: [...ordered],
    params: {},
    spacePoints,
    spaceSegments,
    showHidden: true,
    caption: PYRAMID_CAPTION,
  };
  return {
    id: "trapezoid-pyramid-PABCDME",
    topic: PYRAMID_TOPIC,
    labels: [...ordered],
    spec,
    vertices: [...PYRAMID_VERTICES],
    visibleEdges: PYRAMID_VISIBLE_EDGES,
    hiddenEdges: PYRAMID_HIDDEN_EDGES,
    auxiliaryEdges: PYRAMID_AUXILIARY_EDGES,
    geometryIssues: pyramidGeometryIssues,
    retryNote: "本题是四棱锥 P-ABCD，但底面是直角梯形（∠ABC=∠BCD=90°, AB=2, BC=CD=CP=1）、P 在 BD 中点 M 正上方（PM 是高）、E 为 PB 中点，图中还有 CE、PM、BD、PD、AD、DC；必须用 template=\"polyhedron\"，不要用 pyramid（pyramid 只能画标准棱锥，画不出额外点/辅助线/直角梯形底）；请直接采用示例坐标（已整体绕 z 轴旋转 -45°），不要改回 AB 沿 x 轴的水平摆放，否则 C 会落在 PB 线上、CE 与 PB 重叠；原图没有 F，不要画解析里为证明临时构造的 F/EF/H/O 等点。",
    extraVertexHint: "原图没有 F，解析里为证明临时构造的点（F/EF/H/O 等）不要画；顶点只保留 A,B,C,D,P,M,E",
    segmentHint: "本题只应有可见棱 AB,BC,PA,PB,PC,CE、隐藏线 AD,DC,PD,BD,PM（原图没有 F/EF，不要多画）",
    height: h,
  };
}

function extractPyramidHeight(description: string, fallback = 2): number {
  const desc = normalizeMathText(description);
  const match = /(?:高|h|PM)\s*(?:=|取|为|是|约)\s*(\d+(?:\.\d+)?)/.exec(desc);
  if (match) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > 0.5 && value < 30) return value;
  }
  return fallback;
}

/* ------------------------------------------------------------------ 描述冲突与检测 */

/**
 * 老师补充描述是否明确与预设冲突（要求换图/删点删线/额外点线）；有冲突时尊重描述，不走确定性预设。
 * 默认按第17题（ABCDPQ）的顶点/棱判断；第22题传入自己的选项。
 */
export function descriptionConflictsWithPreset(
  description: string,
  options: { allowedLetters?: readonly string[]; edges?: Array<[string, string]> } = {},
): boolean {
  const text = normalizeMathText(description);
  if (!text) return false;
  const allowedLetters = options.allowedLetters ?? WEDGE_VERTICES;
  const edges = options.edges ?? WEDGE_ALL_EDGES;
  const otherShape = /(?:改用|换成|换为|替换为|按|用|画成|改成|只要|要)\s*(?:标准|简单|普通)?\s*(?:四棱锥|三棱锥|棱锥|长方体|正方体|圆柱|圆锥|球|棱台)/.test(text)
    && !/(?:不要|不用|别|不能|不是|并非|不可)\s*(?:按|用|画|改|换|当|作为)?\s*(?:成|为|作)?\s*(?:标准|简单|普通)?\s*(?:四棱锥|三棱锥|棱锥|长方体|正方体)/.test(text);
  const removeParts = removalPattern(removableTerms(allowedLetters, edges)).test(text);
  const onlyParts = /只画|仅画/.test(text);
  // 描述里要求额外标点/连线（出现预设之外的字母，如 E、PE、H）时交给模型按描述画，
  // 避免预设把老师要求吞掉；被明确否定的字母不算（如“不要画 E 点”）。
  const negated = text.replace(/(?:不要|不用|别|去掉|去除|删掉|删除|删|不画|无需|不需要|省去|省略)\s*(?:画|加|标|标出|保留|掉)?\s*(?:点|线|线段)?\s*[A-Z](?:\s*[、,，和与]\s*[A-Z])*/g, " ");
  const extraLetters = [...new Set(negated.match(/[A-Z]/g) ?? [])].filter((letter) => !allowedLetters.includes(letter));
  // 描述里明确要求“连接/画/加某条线段”，而该线段不在预设里 → 尊重描述。
  const edgePairs = new Set(edges.flatMap(([a, b]) => [`${a}${b}`, `${b}${a}`]));
  const requestedPairs = [...text.matchAll(/(?:连接|画出|画|加上|加|补画|补|标出|标|连|作)\s*(?:线段|直线|辅助线)?\s*([A-Z]{2})/g)]
    .map((match) => match[1])
    .filter((pair) => pair[0] !== pair[1]);
  const extraRequestedEdge = requestedPairs.some((pair) => !edgePairs.has(pair));
  return otherShape || removeParts || onlyParts || extraLetters.length > 0 || extraRequestedEdge;
}

/**
 * 识别「多面体 ABCDPQ / 带额外点的直角梯形底四棱锥 P-ABCD」并返回确定性预设；
 * 不匹配或老师描述有冲突时返回 null。
 */
export function detectPolyhedronPreset(input: {
  stem?: string | null;
  analysis?: string | null;
  description?: string | null;
}): PolyhedronPreset | null {
  const stem = normalizeMathText(input.stem ?? "");
  const description = String(input.description ?? "");
  const analysis = String(input.analysis ?? "");
  if (!stem) return null;

  // ---- 第17题：多面体 ABCDPQ ----
  const namedWedge = /多面体\s*ABCDPQ/.test(stem) || (/多面体/.test(stem) && /ABCDPQ/.test(stem));
  const baseParallelogram = /底面\s*ABCD\s*是平行四边形/.test(stem)
    || (/底面/.test(stem) && /ABCD/.test(stem) && /平行四边形/.test(stem));
  const topParallel = /PQ\s*∥\s*BC/.test(stem) || /PQ\s*\/\/\s*BC/.test(stem) || /PQ\s*平行\s*BC/.test(stem);
  const bcMidpoint = /M\s*(?:为|是)\s*BC\s*的?中点/.test(stem);
  if (namedWedge && baseParallelogram && topParallel && bcMidpoint) {
    if (descriptionConflictsWithPreset(description, { allowedLetters: WEDGE_VERTICES, edges: WEDGE_ALL_EDGES })) return null;
    return buildWedgePreset(extractWedgeHeight(description, analysis, stem));
  }

  // ---- 第22题：四棱锥 P-ABCD（直角梯形底 + 射影为 BD 中点 M + E 为 PB 中点）----
  const namedPyramid = /四棱锥\s*P\s*[-－—]\s*ABCD/.test(stem);
  const rightAngles = /∠ABC\s*=\s*∠BCD\s*=\s*90/.test(stem)
    || (/∠ABC[^。；;]{0,12}90/.test(stem) && /∠BCD[^。；;]{0,12}90/.test(stem));
  const lengths = /AB\s*=\s*2(?![0-9.])/.test(stem)
    && (/CD\s*=\s*CB\s*=\s*CP\s*=\s*1(?![0-9.])/.test(stem)
      || (/CD\s*=\s*CB\s*=\s*1(?![0-9.])/.test(stem) && /CP\s*=\s*1(?![0-9.])/.test(stem))
      || (/CB\s*=\s*CD\s*=\s*1(?![0-9.])/.test(stem) && /CP\s*=\s*1(?![0-9.])/.test(stem)));
  const projection = /射影[^。；;]{0,20}BD[^。；;]{0,12}中点\s*M/.test(stem)
    || /射影[^。；;]{0,20}M\s*[^。；;]{0,6}BD\s*的?中点/.test(stem);
  const eMidpoint = /E\s*(?:为|是)\s*(?:棱\s*)?PB\s*的?中点/.test(stem);
  if (namedPyramid && rightAngles && lengths && projection && eMidpoint) {
    if (descriptionConflictsWithPreset(description, { allowedLetters: PYRAMID_VERTICES, edges: PYRAMID_ALL_EDGES })) return null;
    return buildTrapezoidPyramidPreset(extractPyramidHeight(description, 2));
  }

  return null;
}

/** 题干是否明显是多面体/楔形/非标准棱柱（用于模型硬套 pyramid/cuboid 时触发一次纠正重试）。 */
export function looksLikeGeneralPolyhedron(stem: string): boolean {
  const text = normalizeMathText(stem);
  if (!/多面体|楔形|楔体|棱柱/.test(text)) return false;
  // 题干明确是标准长方体/正方体/棱锥/旋转体/棱台时，不强行纠正（仍用原模板）。
  if (/长方体|正方体|棱锥|圆柱|圆锥|圆台|球|棱台/.test(text)) return false;
  return true;
}

/**
 * 题干是不是「带额外点/辅助线/非标准底面/顶点不在底面中心正上」的棱锥/四面体：
 * 这类题虽然叫“四棱锥”，但 pyramid 模板只能画纯标准棱锥，必须改用 polyhedron。
 * 用于非预设题：模型首轮返回 pyramid 时触发一次纠正重试。
 */
export function looksLikeComplexPyramid(stem: string): boolean {
  const text = normalizeMathText(stem);
  if (!/棱锥|四面体/.test(text)) return false;
  if (/长方体|正方体|圆柱|圆锥|圆台|球|棱台/.test(text)) return false;
  const cleaned = stripMathCommands(text);
  const letters = [...new Set(cleaned.match(/[A-Z]/g) ?? [])];
  const pyramidName = /棱锥\s*([A-Z])\s*[-－—]\s*([A-Z]{2,6})/.exec(cleaned);
  const tetraName = /四面体\s*([A-Z]{3,4})/.exec(cleaned);
  if (pyramidName) {
    const allowed = new Set([pyramidName[1], ...pyramidName[2].split("")]);
    if (letters.some((letter) => !allowed.has(letter))) return true;
  } else if (tetraName) {
    const allowed = new Set(tetraName[1].split(""));
    if (letters.some((letter) => !allowed.has(letter))) return true;
  } else if (letters.length > 5) {
    return true;
  }
  const nonStandardBase = /梯形|平行四边形|菱形|矩形|四边形/.test(text) && !/正方形/.test(text);
  const projection = /射影|投影|垂足/.test(text);
  const apexOnBase = /(?<![A-Z])[A-Z]{2}\s*⊥\s*(?:底面|平面)|(?:侧棱|棱)\s*垂直\s*于?\s*底面/.test(text);
  const parallelBase = /(?:AB|AD)\s*∥\s*(?:CD|BC)/.test(text);
  const extraLines = /连接\s*[A-Z]{2}|辅助线|中点|重心|外心|内心|垂心/.test(text);
  return nonStandardBase || projection || apexOnBase || parallelBase || extraLines;
}

/* ------------------------------------------------------------------ 校验 */

/**
 * 校验模型返回的 spec 是否画对了本题预设：
 *  - template = polyhedron，spacePoints 恰好包含预设要求的顶点（多 F 或漏点都不行）；
 *  - 预设的几何关系（各题自己的 geometryIssues）；
 *  - 可见棱实线、被遮挡棱 hidden 虚线、辅助线 hidden+auxiliary；没有多余/缺失线段。
 */
export function inspectPolyhedronSpec(spec: FigureSpec | null | undefined, preset: PolyhedronPreset): PolyhedronSpecVerdict {
  const issues: string[] = [];
  if (!spec) return { ok: false, issues: ["模型没有返回可用的 FigureSpec"] };
  if (spec.template !== "polyhedron") {
    return {
      ok: false,
      issues: [`template 用了 ${String(spec.template)}，本题是${preset.topic}，必须用 template="polyhedron"；不要用 pyramid/cuboid/solid 硬套`],
    };
  }

  // ---- 1. 顶点 ----
  const coords = new Map<string, Vec3>();
  for (const point of spec.spacePoints ?? []) {
    if (!point) continue;
    const xyz: Vec3 = [Number(point.x), Number(point.y), Number(point.z)];
    if (!xyz.every(Number.isFinite)) continue;
    const name = pointKey(point.label) || pointKey(point.id);
    if (name) coords.set(name, xyz);
  }
  const required = preset.vertices;
  const missing = required.filter((name) => !coords.has(name));
  if (missing.length) issues.push(`spacePoints 缺少顶点 ${missing.join("、")}；polyhedron 的 spacePoints 必须放全部顶点 ${required.join(",")}`);
  const extras = [...coords.keys()].filter((name) => !required.includes(name));
  if (extras.length) issues.push(`spacePoints 多了本题没有的顶点 ${extras.join("、")}；${preset.extraVertexHint}`);

  const allPoints = [...coords.values()];
  let span = 1;
  for (let i = 0; i < allPoints.length; i += 1) {
    for (let j = i + 1; j < allPoints.length; j += 1) span = Math.max(span, distance(allPoints[i], allPoints[j]));
  }
  const tol = Math.max(0.05, span * 0.04);

  // ---- 2. 顶点坐标的几何关系（题目各自的规则） ----
  if (!missing.length) issues.push(...preset.geometryIssues(coords, tol));

  // ---- 3. 棱与辅助线 ----
  type SegmentFlags = { hidden: boolean; auxiliary: boolean };
  const edgeMap = new Map<string, SegmentFlags[]>();
  const vertices = [...coords.entries()];
  const resolve = (xyz: Vec3): string | null => {
    let best: string | null = null;
    let bestDistance = Infinity;
    for (const [name, point] of vertices) {
      const current = distance(xyz, point);
      if (current < bestDistance) { bestDistance = current; best = name; }
    }
    return best && bestDistance <= tol ? best : null;
  };
  for (const segment of spec.spaceSegments ?? []) {
    if (!segment) continue;
    const from = asVec3(segment.from);
    const to = asVec3(segment.to);
    if (!from || !to) { issues.push("spaceSegments 里存在坐标不是 [x,y,z] 的线段"); continue; }
    const a = resolve(from);
    const b = resolve(to);
    if (!a || !b) {
      issues.push(`spaceSegments 里有端点不在顶点上的线段 ${formatPoint(from)}→${formatPoint(to)}；每条线段端点都必须是 ${required.join(",")} 之一`);
      continue;
    }
    if (a === b) { issues.push(`spaceSegments 里有退化线段 ${a}→${b}`); continue; }
    const key = edgeKey(a, b);
    const list = edgeMap.get(key) ?? [];
    list.push({ hidden: segment.hidden === true, auxiliary: segment.auxiliary === true });
    edgeMap.set(key, list);
  }
  const edgeLabel = ([a, b]: [string, string]) => `${a}${b}`;
  const getEdge = (edge: [string, string]) => edgeMap.get(edgeKey(edge[0], edge[1]));

  for (const edge of preset.visibleEdges) {
    const label = edgeLabel(edge);
    const list = getEdge(edge);
    if (!list?.length) { issues.push(`缺少棱 ${label}（可见实线 hidden:false）`); continue; }
    if (list.some((entry) => entry.hidden)) issues.push(`棱 ${label} 应为可见实线，不能 hidden:true`);
    if (list.some((entry) => entry.auxiliary)) issues.push(`棱 ${label} 是棱，不是辅助线，不能加 auxiliary:true`);
  }
  for (const edge of preset.hiddenEdges) {
    const label = edgeLabel(edge);
    const list = getEdge(edge);
    if (!list?.length) { issues.push(`缺少被遮挡棱 ${label}（应为 hidden:true 虚线）`); continue; }
    if (list.some((entry) => !entry.hidden)) issues.push(`被遮挡棱 ${label} 必须 hidden:true（虚线），不能画成实线`);
    if (list.some((entry) => entry.auxiliary)) issues.push(`棱 ${label} 是被遮挡棱，不是辅助线，不要加 auxiliary:true`);
  }
  for (const edge of preset.auxiliaryEdges) {
    const label = edgeLabel(edge);
    const list = getEdge(edge);
    if (!list?.length) { issues.push(`缺少辅助线 ${label}（应为 hidden:true 且 auxiliary:true 的虚线）`); continue; }
    if (!list.some((entry) => entry.auxiliary)) issues.push(`辅助线 ${label} 必须加 auxiliary:true（且 hidden:true），不能漏画或只当普通棱`);
    if (list.some((entry) => entry.auxiliary && !entry.hidden)) issues.push(`辅助线 ${label} 要同时 hidden:true 和 auxiliary:true`);
    if (list.some((entry) => !entry.auxiliary && !entry.hidden)) issues.push(`辅助线 ${label} 不能画成可见实线`);
    if (list.some((entry) => !entry.auxiliary && entry.hidden)) issues.push(`辅助线 ${label} 需要 auxiliary:true，不要只当被遮挡棱`);
  }
  const allowedKeys = new Set([...preset.visibleEdges, ...preset.hiddenEdges, ...preset.auxiliaryEdges].map(([a, b]) => edgeKey(a, b)));
  for (const key of edgeMap.keys()) {
    if (allowedKeys.has(key)) continue;
    const [a, b] = key.split("|");
    issues.push(`多画了线段 ${a}${b}；${preset.segmentHint}`);
  }

  return { ok: issues.length === 0, issues };
}

/* ------------------------------------------------------------------ 重试提示 */

/**
 * 构造第二次调用的纠正提示：把上一轮的问题说清楚；检测到本题预设时直接给出
 * 正确的 spacePoints/spaceSegments，让模型照抄或在其基础上修正，避免再画错。
 */
export function buildPolyhedronRetryText(
  preset: PolyhedronPreset | null,
  issues: string[],
  options: { general?: boolean } = {},
): string {
  const lines: string[] = ["上一轮输出不符合本题图形要求，请立即纠正并重新输出完整 FigureSpec JSON（只输出 JSON，不要解释）："];
  for (const issue of issues.length ? issues : ["上一轮输出不可用"]) lines.push(`- ${issue}`);
  lines.push("");
  if (preset) {
    lines.push(
      `纠正要求：${preset.retryNote}`,
      "请直接采用下面这套顶点/棱（可原样输出，不要增删点线）：",
      `spacePoints: ${JSON.stringify(preset.spec.spacePoints)}`,
      `spaceSegments: ${JSON.stringify(preset.spec.spaceSegments)}`,
      `labels: ${JSON.stringify(preset.labels)}，params: {}，showHidden: true，caption: ${JSON.stringify(preset.spec.caption)}`,
    );
  } else {
    if (options.general !== false) {
      lines.push(
        "纠正要求：题干明确是多面体/楔形/非标准棱柱/带额外点或非标准底面的棱锥，必须用 template=\"polyhedron\"，不要用 pyramid/cuboid/solid 硬套。",
        "spacePoints 放全部顶点 {id,x,y,z,label}；spaceSegments 放全部棱 {from:[x,y,z],to:[x,y,z],hidden}；被遮挡棱 hidden:true；题干/原图提到的辅助线（如 MD、CE、高、垂线、中线）hidden:true 且 auxiliary:true，不能漏。",
        "坐标约定：x 向右、y 向纸面后方、z 向上，底面 z=0；字母按题干。可参考系统提示里的多面体示例格式。解析里为证明临时构造的点/线（如 F、EF、CF 等）若题干/原图没有，不要画。",
      );
    }
  }
  return lines.join("\n");
}
