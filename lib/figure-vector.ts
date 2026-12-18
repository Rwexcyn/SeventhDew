/**
 * 题图的「参数化重绘」：把裁切出来的 PNG 图，转成一组可编辑的参数 + 一段 SVG。
 *
 * 关键取舍：这里不是"任意矢量绘图"，而是**先认成模板、再填参数**——
 * 也就是让图形像公式一样有语义（`\frac{a}{b}` 之于分数，`cuboid{w:3,d:2,h:2}` 之于长方体）。
 * 模板化的好处是约束强、不会画出似是而非的图；代价是只覆盖常见题型插图。
 *
 * 纯函数、无 DOM 依赖，前端预览与后端导出共用同一份渲染代码。
 */

export type FigureTemplate = "cuboid" | "pyramid" | "triangle" | "axes" | "conic" | "solid" | "polyhedron" | "chart";

export type FigureSpec = {
  template: FigureTemplate;
  /** 顶点/端点标签，顺序与模板约定的顶点顺序一致，如 ["A","B","C","D","A₁","B₁","C₁","D₁"] */
  labels: string[];
  /** 模板参数，含义见各模板注释 */
  params: Record<string, number>;
  /** 同一模板下的变体，如圆锥曲线的 ellipse / hyperbola / parabola */
  variant?: string;
  /** 题目里额外标出的点（如 P、Q），坐标是曲线所在坐标系里的真实坐标 */
  points?: FigurePoint[];
  /** 点与点之间的连线（PF₁、PQ 这类辅助线） */
  segments?: FigureSegment[];
  /** 平面坐标系内的函数曲线或圆（用于 axes 模板，如正弦函数、指对数函数、抛物线、圆） */
  curves?: FigureCurve[];
  /** 概率与统计图参数（用于 chart 模板：频率分布直方图 / 正态分布 / 散点回归 / 条形图 / 折线图 / 韦恩图） */
  chart?: FigureChartSpec;
  /** 是否画不可见棱（虚线）。默认 true */
  showHidden?: boolean;
  /** 图注，导出时显示在图下方 */
  caption?: string;
  width?: number;
  height?: number;
  /** 3D 附加点（长方体/正方体坐标系，0..w / 0..d / 0..h） */
  spacePoints?: SpacePoint[];
  /** 3D 辅助线（端点用同一坐标系） */
  spaceSegments?: SpaceSegment[];
  /** 3D 截面多边形 */
  spacePolygons?: SpacePolygon[];
  /** 立体图水平旋转角度（度，-180..180；0 或未填表示默认视角） */
  viewYaw?: number;
  /** 立体图俯仰角微调（度，-35..45；0 或未填表示默认俯仰） */
  viewPitch?: number;
  /** 立体图画面平面旋转 / 滚转角度（度，-180..180；旋转几何本身，文字标注保持正向） */
  viewRoll?: number;
  /** 立体图左右镜像翻转（几何水平翻转，文字标注保持正向） */
  viewFlipX?: boolean;
};

export type FigureCurve = {
  /** 曲线类型：默认 "function" (y = f(x))；也可为 "circle"（用 cx, cy, r） */
  kind?: "function" | "circle";
  /** 函数表达式，如 "sin(1.5*x + 0.5)"、"x^2 - 2*x"、"ln(x)" */
  expr?: string;
  xMin?: number;
  xMax?: number;
  cx?: number;
  cy?: number;
  r?: number;
  label?: string;
  dashed?: boolean;
};

export type FigureChartSpec = {
  /** 横轴标签，如 "红灯等待时间/秒"、"成绩/分" */
  xLabel?: string;
  /** 纵轴标签，如 "频率/组距"、"频数" */
  yLabel?: string;
  /** 频率分布直方图：组距边界（长度 = 柱数 + 1），如 [55, 65, 75, 85, 95, 105] */
  bins?: number[];
  /** 直方图每组柱高数值（用于精确按比例绘制）；纵轴若有字母如 a，数值填按面积和为 1 推算的高度 */
  heights?: number[];
  /** 直方图对应每组柱高在纵轴上显示的标签（可含字母如 "a"、"2a"，缺省则显示数值） */
  yLabels?: string[];
  /** 柱内或柱顶可选文字标注 */
  barLabels?: string[];
  /** 条形图 / 折线图分类名 */
  categories?: string[];
  /** 条形图 / 折线图数值 */
  values?: number[];
  /** 条形图 / 折线图数值显示文字（可含字母或百分号） */
  valueLabels?: string[];
  /** 正态分布：均值 μ 与标准差 σ */
  mu?: number;
  sigma?: number;
  /** 正态分布阴影区间 [from, to]（可用 -999/999 表示一侧无限延伸） */
  shadeFrom?: number;
  shadeTo?: number;
  /** 正态分布横轴标注刻度，如 [{ x: 70, label: "70" }, { x: 80, label: "μ" }] */
  xTicks?: Array<{ x: number; label: string }>;
  /** 散点图数据点 */
  dataPoints?: Array<{ x: number; y: number; label?: string }>;
  /** 散点图线性回归直线 y = slope * x + intercept（或 showRegression: true 自动最小二乘拟合） */
  showRegression?: boolean;
  regression?: { slope: number; intercept: number; label?: string };
  /** 韦恩图：2 个或 3 个集合名称，如 ["A", "B"] */
  sets?: string[];
  /** 韦恩图样本空间名称，默认 "Ω" */
  universe?: string;
  /** 韦恩图区域文字（2 集合：[仅A, A∩B, 仅B, 外部]；3 集合：[仅A, 仅B, 仅C, AB, AC, BC, ABC, 外部]） */
  regions?: string[];
};

export type SpacePoint = { id?: string; x: number; y: number; z: number; label?: string };
export type SpaceSegment = {
  from: [number, number, number];
  to: [number, number, number];
  /** 被遮挡的棱：虚线；showHidden:false 时不画 */
  hidden?: boolean;
  /** 题目给出的辅助线（如 MD、高、垂线）：略浅的虚线，始终保留 */
  auxiliary?: boolean;
};
export type SpacePolygon = { points: Array<[number, number, number]>; label?: string };

export type RenderedFigure = { svg: string; width: number; height: number };

const INK = "#17232c";
const HIDDEN = "#8b96a0";
const ACCENT = "#154d6d";
/** 辅助线颜色：比主墨色略浅，和隐藏棱的深色虚线区分开 */
const AUX = "#40525e";
const FONT = "'Times New Roman', 'Songti SC', serif";

function escapeXml(value: string) {
  return value.replace(/[<>&"']/g, (character) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[character] ?? character));
}

function line(from: Point, to: Point, hidden: boolean) {
  return `<line x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}" stroke="${hidden ? HIDDEN : INK}" stroke-width="1.4"${hidden ? ' stroke-dasharray="5 4"' : ""} stroke-linecap="round" />`;
}

type Point = { x: number; y: number };

function label(anchor: Point, text: string, offset: Point = { x: 0, y: 0 }, size = 15) {
  if (!text) return "";
  return `<text x="${(anchor.x + offset.x).toFixed(1)}" y="${(anchor.y + offset.y).toFixed(1)}" font-family="${FONT}" font-size="${size}" font-style="italic" fill="${INK}" text-anchor="middle" dominant-baseline="middle">${escapeXml(text)}</text>`;
}

/** 标签放在顶点「远离图形中心」的一侧，避免压到线条 */
function outward(anchor: Point, center: Point, distance = 18): Point {
  const dx = anchor.x - center.x;
  const dy = anchor.y - center.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: (dx / length) * distance, y: (dy / length) * distance };
}

function centroid(points: Point[]): Point {
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}

/** 对投影后的 2D 点应用水平镜像与画面平面滚转（度），保持几何居中且不旋转文字。 */
function transformProjected2D(point: Point, viewRoll = 0, viewFlipX = false): Point {
  let x = viewFlipX ? -point.x : point.x;
  let y = point.y;
  if (Math.abs(viewRoll) > 1e-4) {
    const rad = (viewRoll * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const rx = x * cosR - y * sinR;
    const ry = x * sinR + y * cosR;
    x = rx;
    y = ry;
  }
  return { x, y };
}

/**
 * 安全数学表达式求值器（零 eval，供函数图象曲线渲染使用）。
 * 支持 + - * / ^、隐式乘法（如 2x、2sin(x)）、常用初等函数与常数 pi/π/e；
 * 若模型不小心输出含未赋值字母（如 ω、φ、w、phi、a、k），自动代入合理示意常数避免画成空图。
 */
export function evaluateMathExpression(rawExpr: string, xValue: number): number {
  const normalized = normalizeMathExpr(rawExpr);
  if (!normalized) return Number.NaN;
  const tokens = tokenizeMathExpr(normalized);
  if (!tokens.length) return Number.NaN;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek() === "*" || peek() === "/") {
      const op = consume();
      const right = parsePower();
      left = op === "*" ? left * right : left / right;
    }
    return left;
  };

  const parsePower = (): number => {
    let base = parseUnary();
    if (peek() === "^") {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek() === "+") { consume(); return parseUnary(); }
    if (peek() === "-") { consume(); return -parseUnary(); }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) return Number.NaN;
    if (tok === "(") {
      consume();
      const val = parseExpr();
      if (peek() === ")") consume();
      return val;
    }
    if (/^\d/.test(tok)) {
      consume();
      return Number(tok);
    }
    if (/^[a-zA-Z_]+$/.test(tok)) {
      consume();
      const name = tok.toLowerCase();
      if (name === "x" || name === "t") return xValue;
      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;
      // 函数调用，允许 sin(x) 或 sin x
      let arg: number;
      if (peek() === "(") {
        consume();
        arg = parseExpr();
        if (peek() === ")") consume();
      } else {
        arg = parseUnary();
      }
      switch (name) {
        case "sin": return Math.sin(arg);
        case "cos": return Math.cos(arg);
        case "tan": return Math.tan(arg);
        case "asin": case "arcsin": return Math.asin(arg);
        case "acos": case "arccos": return Math.acos(arg);
        case "atan": case "arctan": return Math.atan(arg);
        case "sinh": return Math.sinh(arg);
        case "cosh": return Math.cosh(arg);
        case "tanh": return Math.tanh(arg);
        case "exp": return Math.exp(arg);
        case "ln": case "log": return Math.log(arg);
        case "log10": case "lg": return Math.log10(arg);
        case "log2": return Math.log2(arg);
        case "sqrt": return Math.sqrt(arg);
        case "cbrt": return Math.cbrt(arg);
        case "abs": return Math.abs(arg);
        case "floor": return Math.floor(arg);
        case "ceil": return Math.ceil(arg);
        default: return Number.NaN;
      }
    }
    return Number.NaN;
  };

  try {
    const result = parseExpr();
    return Number.isFinite(result) ? result : Number.NaN;
  } catch {
    return Number.NaN;
  }
}

function normalizeMathExpr(raw: string): string {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  // 去掉 y = / f(x) = 前缀和外层 $
  s = s.replace(/^\$+|\$+$/g, "").trim();
  s = s.replace(/^(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\))\s*=\s*/i, "");
  // 兼容常见 LaTeX 与中文符号
  s = s
    .replaceAll("−", "-")
    .replaceAll("–", "-")
    .replaceAll("×", "*")
    .replaceAll("·", "*")
    .replaceAll("÷", "/")
    .replaceAll("（", "(")
    .replaceAll("）", ")")
    .replaceAll("**", "^")
    .replace(/\\left|\\right/g, "")
    .replace(/\\(?:sin|cos|tan|ln|log|lg|exp|sqrt|abs|pi)/g, (m) => m.slice(1))
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "(($1)/($2))")
    .replace(/Math\./g, "")
    .replaceAll("π", "pi")
    .replace(/ω|omega/gi, "1.5")
    .replace(/φ|ϕ|phi/gi, "0.5")
    .replace(/θ|theta/gi, "0.5");
  // 未赋值的常见单字母参数兜底（仅当它不是函数名或 x/e/t 时）
  const known = new Set(["x", "t", "e", "pi", "sin", "cos", "tan", "asin", "acos", "atan", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "exp", "ln", "log", "log10", "log2", "lg", "sqrt", "cbrt", "abs", "floor", "ceil"]);
  s = s.replace(/\b([a-zA-Z_]+)\b/g, (word) => {
    const lower = word.toLowerCase();
    if (known.has(lower)) return lower;
    if (lower === "w") return "1.5";
    if (lower === "a" || lower === "k") return "1";
    if (lower === "b" || lower === "c" || lower === "m") return "0.5";
    return word;
  });
  return s;
}

function tokenizeMathExpr(expr: string): string[] {
  const raw: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (/\d|\./.test(ch)) {
      let j = i + 1;
      while (j < expr.length && /[\d.]/.test(expr[j])) j += 1;
      raw.push(expr.slice(i, j));
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i + 1;
      while (j < expr.length && /[a-zA-Z0-9_]/.test(expr[j])) j += 1;
      raw.push(expr.slice(i, j));
      i = j;
      continue;
    }
    if ("+-*/^()".includes(ch)) {
      raw.push(ch);
      i += 1;
      continue;
    }
    i += 1;
  }
  // 补隐式乘法：2x -> 2*x, 2(x+1) -> 2*(x+1), )x -> )*x, x(x+1) -> x*(x+1), pi x -> pi*x
  const funcs = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "exp", "ln", "log", "log10", "log2", "lg", "sqrt", "cbrt", "abs", "floor", "ceil"]);
  const out: string[] = [];
  for (let k = 0; k < raw.length; k += 1) {
    const cur = raw[k];
    if (out.length > 0) {
      const prev = out[out.length - 1];
      const prevVal = /^\d/.test(prev) || prev === ")" || (/^[a-zA-Z_]/.test(prev) && !funcs.has(prev.toLowerCase()));
      const curVal = /^\d/.test(cur) || cur === "(" || /^[a-zA-Z_]/.test(cur);
      if (prevVal && curVal) out.push("*");
    }
    out.push(cur);
  }
  return out;
}

/* ------------------------------------------------------------------ 长方体 */

function renderCuboid(spec: FigureSpec, width: number, height: number): string {
  const w = Math.max(1, spec.params.w ?? 3);
  const d = Math.max(1, spec.params.d ?? 2);
  const h = Math.max(1, spec.params.h ?? 2);
  const showHidden = spec.showHidden !== false;
  const viewYaw = spec.viewYaw ?? 0;
  const viewPitch = spec.viewPitch ?? 0;
  const viewRoll = spec.viewRoll ?? 0;
  const viewFlipX = Boolean(spec.viewFlipX);

  if (Math.abs(viewYaw) > 1e-4 || Math.abs(viewPitch) > 1e-4 || Math.abs(viewRoll) > 1e-4 || viewFlipX) {
    const rad = (viewYaw * Math.PI) / 180;
    const cosY = Math.cos(rad);
    const sinY = Math.sin(rad);
    const pitchScale = clampValue(1 + viewPitch / 35, 0.28, 2.25);
    const depthRatio = 0.3536;
    const rawProject = (x: number, y: number, z: number): Point => {
      const dx = x - w / 2;
      const dy = y - d / 2;
      const dz = z - h / 2;
      const rx = dx * cosY - dy * sinY;
      const ry = dx * sinY + dy * cosY;
      return transformProjected2D({
        x: rx + ry * depthRatio,
        y: -dz - ry * depthRatio * pitchScale,
      }, viewRoll, viewFlipX);
    };
    const depthOf = (x: number, y: number) => {
      const dx = x - w / 2;
      const dy = y - d / 2;
      return dx * sinY + dy * cosY;
    };
    const corners3d: Array<[number, number, number]> = [
      [0, 0, 0], [w, 0, 0], [w, 0, h], [0, 0, h],
      [0, d, 0], [w, d, 0], [w, d, h], [0, d, h],
    ];
    const allRaw: Point[] = corners3d.map(([x, y, z]) => rawProject(x, y, z));
    for (const point of (spec.spacePoints ?? []).slice(0, 20)) {
      const p = rawProject(Number(point.x), Number(point.y), Number(point.z));
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) allRaw.push(p);
    }
    for (const seg of (spec.spaceSegments ?? []).slice(0, 20)) {
      const a = rawProject(Number(seg.from?.[0]), Number(seg.from?.[1]), Number(seg.from?.[2]));
      const b = rawProject(Number(seg.to?.[0]), Number(seg.to?.[1]), Number(seg.to?.[2]));
      if (Number.isFinite(a.x) && Number.isFinite(a.y)) allRaw.push(a);
      if (Number.isFinite(b.x) && Number.isFinite(b.y)) allRaw.push(b);
    }
    const minX = Math.min(...allRaw.map((p) => p.x));
    const maxX = Math.max(...allRaw.map((p) => p.x));
    const minY = Math.min(...allRaw.map((p) => p.y));
    const maxY = Math.max(...allRaw.map((p) => p.y));
    const margin = 34;
    const usableW = Math.max(60, width - margin * 2);
    const usableH = Math.max(60, height - margin * 2);
    const scale = Math.min(usableW / Math.max(0.35, maxX - minX), usableH / Math.max(0.35, maxY - minY));
    const offsetX = margin + usableW / 2 - ((minX + maxX) / 2) * scale;
    const offsetY = margin + usableH / 2 - ((minY + maxY) / 2) * scale;
    const project = (x: number, y: number, z: number): Point => {
      const raw = rawProject(x, y, z);
      return { x: offsetX + raw.x * scale, y: offsetY + raw.y * scale };
    };
    const screenCorners = corners3d.map(([x, y, z]) => project(x, y, z));
    const center3d = project(w / 2, d / 2, h / 2);
    // 底面 4 个顶点 (0,1,4,5) 中最靠后的顶点，其相连的 3 条棱在旋转视角下被遮挡
    const bottomIndices = [0, 1, 4, 5];
    const farthestBottom = bottomIndices.reduce((best, idx) =>
      depthOf(corners3d[idx][0], corners3d[idx][1]) > depthOf(corners3d[best][0], corners3d[best][1]) ? idx : best,
    bottomIndices[0]);
    const cuboidEdges: Array<[number, number]> = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    const parts: string[] = [];
    for (const [i, j] of cuboidEdges) {
      const hidden = i === farthestBottom || j === farthestBottom;
      if (hidden && !showHidden) continue;
      parts.push(line(screenCorners[i], screenCorners[j], hidden));
    }
    const names = spec.labels.length >= 8 ? spec.labels : ["A", "B", "C", "D", "A₁", "B₁", "C₁", "D₁"];
    screenCorners.forEach((anchor, index) => {
      parts.push(label(anchor, String(names[index] ?? ""), outward(anchor, center3d, 15)));
    });
    for (const polygon of (spec.spacePolygons ?? []).slice(0, 8)) {
      const points = polygon.points.map(([x, y, z]) => project(Number(x), Number(y), Number(z)));
      if (points.length < 3) continue;
      parts.push(`<polygon points="${points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ")}" fill="${ACCENT}" fill-opacity=".12" stroke="${ACCENT}" stroke-width="1.2" stroke-dasharray="4 3" />`);
      if (polygon.label) parts.push(label(centroid(points), polygon.label, { x: 0, y: -10 }, 12));
    }
    for (const segment of (spec.spaceSegments ?? []).slice(0, 20)) {
      const from = project(Number(segment.from?.[0]), Number(segment.from?.[1]), Number(segment.from?.[2]));
      const to = project(Number(segment.to?.[0]), Number(segment.to?.[1]), Number(segment.to?.[2]));
      if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) continue;
      parts.push(line(from, to, Boolean(segment.hidden)));
    }
    for (const point of (spec.spacePoints ?? []).slice(0, 20)) {
      const anchor = project(Number(point.x), Number(point.y), Number(point.z));
      if (![anchor.x, anchor.y].every(Number.isFinite)) continue;
      parts.push(`<circle cx="${anchor.x.toFixed(1)}" cy="${anchor.y.toFixed(1)}" r="3" fill="${ACCENT}" stroke="#ffffff" stroke-width="1" />`);
      if (point.label) parts.push(label(anchor, String(point.label), outward(anchor, center3d, 13), 14));
    }
    return parts.join("");
  }

  // 斜二测画法（课本惯例）：正面是真实矩形，深度方向 45°、长度取一半。
  const margin = 34;
  const depthRatio = 0.3536; // 0.5 * cos45 = 0.5 * sin45
  const usableWidth = Math.max(60, width - margin * 2);
  const usableHeight = Math.max(60, height - margin * 2);
  const unit = Math.min(usableWidth / (w + d * depthRatio), usableHeight / (h + d * depthRatio)) * 0.94;
  const frontW = w * unit;
  const frontH = h * unit;
  const offset = d * unit * depthRatio;

  const baseX = margin;
  const baseY = height - margin; // A 落在下留白上；高度约束已由 unit 保证
  const A: Point = { x: baseX, y: baseY };
  const B: Point = { x: baseX + frontW, y: baseY };
  const C: Point = { x: baseX + frontW, y: baseY - frontH };
  const D: Point = { x: baseX, y: baseY - frontH };
  const A1: Point = { x: A.x + offset, y: A.y - offset };
  const B1: Point = { x: B.x + offset, y: B.y - offset };
  const C1: Point = { x: C.x + offset, y: C.y - offset };
  const D1: Point = { x: D.x + offset, y: D.y - offset };
  const depth = unit * depthRatio;
  const project = (x: number, y: number, z: number): Point => ({
    x: baseX + x * unit + y * depth,
    y: baseY - z * unit - y * depth,
  });
  const center3d = project(w / 2, d / 2, h / 2);

  const hiddenEdges: Array<[Point, Point]> = [[A, A1], [A1, B1], [A1, D1]];
  const solidEdges: Array<[Point, Point]> = [
    [A, B], [B, C], [C, D], [D, A],
    [B, B1], [C, C1], [B1, C1], [C1, D1], [D1, D],
  ];
  const isHidden = (from: Point, to: Point) =>
    hiddenEdges.some(([a, b]) => (a === from && b === to) || (a === to && b === from));

  const parts = [...solidEdges, ...hiddenEdges].map(([from, to]) => line(from, to, showHidden && isHidden(from, to)));

  // 长方体顶点密集，固定偏移比"远离圆心"更稳（避免标签落在棱上或框外）
  const names = spec.labels.length >= 8 ? spec.labels : ["A", "B", "C", "D", "A₁", "B₁", "C₁", "D₁"];
  const placements: Array<[Point, string, Point]> = [
    [A, names[0], { x: -13, y: 13 }],
    [B, names[1], { x: 13, y: 13 }],
    [C, names[2], { x: 13, y: -13 }],
    [D, names[3], { x: -13, y: -13 }],
    [A1, names[4], { x: -15, y: -6 }],
    [B1, names[5], { x: 15, y: -8 }],
    [C1, names[6], { x: 13, y: -13 }],
    [D1, names[7], { x: -13, y: -13 }],
  ];
  for (const [anchor, text, shift] of placements) parts.push(label(anchor, String(text ?? ""), shift));

  // 截面多边形先画，辅助线和点后画，字母标签最后压在最上面。
  for (const polygon of (spec.spacePolygons ?? []).slice(0, 8)) {
    const points = polygon.points.map(([x, y, z]) => project(Number(x), Number(y), Number(z)));
    if (points.length < 3) continue;
    parts.push(`<polygon points="${points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ")}" fill="${ACCENT}" fill-opacity=".12" stroke="${ACCENT}" stroke-width="1.2" stroke-dasharray="4 3" />`);
    if (polygon.label) parts.push(label(centroid(points), polygon.label, { x: 0, y: -10 }, 12));
  }
  for (const segment of (spec.spaceSegments ?? []).slice(0, 20)) {
    const from = project(Number(segment.from?.[0]), Number(segment.from?.[1]), Number(segment.from?.[2]));
    const to = project(Number(segment.to?.[0]), Number(segment.to?.[1]), Number(segment.to?.[2]));
    if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) continue;
    parts.push(line(from, to, Boolean(segment.hidden)));
  }
  for (const point of (spec.spacePoints ?? []).slice(0, 20)) {
    const anchor = project(Number(point.x), Number(point.y), Number(point.z));
    if (![anchor.x, anchor.y].every(Number.isFinite)) continue;
    const shift = outward(anchor, center3d, 13);
    parts.push(`<circle cx="${anchor.x.toFixed(1)}" cy="${anchor.y.toFixed(1)}" r="3" fill="${ACCENT}" stroke="#ffffff" stroke-width="1" />`);
    if (point.label) parts.push(label(anchor, String(point.label), shift, 14));
  }

  return parts.join("");
}


/* ------------------------------------------------------------------ 棱锥 */

function renderPyramid(spec: FigureSpec, width: number, height: number): string {
  const sides = Math.min(6, Math.max(3, Math.round(spec.params.sides ?? 4)));
  const radius = Math.max(1, spec.params.r ?? 3);
  const apexHeight = Math.max(0.5, spec.params.h ?? 3);
  const showHidden = spec.showHidden !== false;

  const margin = 28;
  // 三棱锥的底面要压得更扁：太厚会看成"两个三角形拼成的四边形"，模型和人都容易误判
  const baseRyFactor = sides <= 3 ? 0.3 : 0.5;
  const ryFactor = spec.viewPitch
    ? clampValue(baseRyFactor * (1 + spec.viewPitch / 45), 0.18, 0.85)
    : baseRyFactor;
  const yawRad = ((spec.viewYaw ?? 0) * Math.PI) / 180;
  const unit = Math.min((width - margin * 2) / (radius * 2), (height - margin * 2) / (radius * ryFactor + apexHeight));
  const rx = radius * unit;
  const ry = radius * unit * ryFactor; // 底面画成扁椭圆，体现俯视透视
  const peak = apexHeight * unit;
  const centerX = width / 2;
  const baseCenterY = height - margin - ry; // 底面最下沿贴住留白

  const base: Point[] = [];
  for (let index = 0; index < sides; index += 1) {
    // 从正下方开始排布：底面最近的点在屏幕下方，最远的点在屏幕上方
    const angle = Math.PI / 2 + yawRad + (index * 2 * Math.PI) / sides;
    base.push({ x: centerX + rx * Math.cos(angle), y: baseCenterY + ry * Math.sin(angle) });
  }
  const apex: Point = { x: centerX, y: baseCenterY - peak };
  const rawCenter = centroid([...base, apex]);
  const viewRoll = spec.viewRoll ?? 0;
  const viewFlipX = Boolean(spec.viewFlipX);
  let screenBase = base;
  let screenApex = apex;
  const hiddenFlags = base.map((from, index) => {
    const to = base[(index + 1) % sides];
    return showHidden && (from.y + to.y) / 2 <= baseCenterY;
  });
  const topMostIdx = base.reduce((best, point, idx) => (point.y < base[best].y ? idx : best), 0);

  if (Math.abs(viewRoll) > 1e-4 || viewFlipX) {
    const allRaw = [...base, apex].map((p) => transformProjected2D({ x: p.x - rawCenter.x, y: p.y - rawCenter.y }, viewRoll, viewFlipX));
    const minX = Math.min(...allRaw.map((p) => p.x));
    const maxX = Math.max(...allRaw.map((p) => p.x));
    const minY = Math.min(...allRaw.map((p) => p.y));
    const maxY = Math.max(...allRaw.map((p) => p.y));
    const usableW = Math.max(60, width - margin * 2);
    const usableH = Math.max(60, height - margin * 2);
    const fit = Math.min(usableW / Math.max(1, maxX - minX), usableH / Math.max(1, maxY - minY));
    const ox = margin + usableW / 2 - ((minX + maxX) / 2) * fit;
    const oy = margin + usableH / 2 - ((minY + maxY) / 2) * fit;
    const mapped = allRaw.map((p) => ({ x: ox + p.x * fit, y: oy + p.y * fit }));
    screenBase = mapped.slice(0, sides);
    screenApex = mapped[sides];
  }
  const center = centroid([...screenBase, screenApex]);

  const parts: string[] = [];
  for (let index = 0; index < sides; index += 1) {
    const from = screenBase[index];
    const to = screenBase[(index + 1) % sides];
    parts.push(line(from, to, hiddenFlags[index]));
  }
  for (const point of screenBase) parts.push(line(screenApex, point, false));

  const names = spec.labels.length >= sides + 1 ? spec.labels : ["P", ...Array.from({ length: sides }, (_, index) => "ABCDEF"[index])];
  parts.push(label(screenApex, names[0] ?? "P", Math.abs(viewRoll) > 1e-4 ? outward(screenApex, center, 17) : { x: 0, y: -17 }));
  screenBase.forEach((point, index) => {
    const shift = Math.abs(viewRoll) <= 1e-4 && !viewFlipX && index === topMostIdx
      ? { x: 24, y: 6 }
      : outward(point, center, 20);
    parts.push(label(point, names[index + 1] ?? "", shift));
  });

  return parts.join("");
}


/* ------------------------------------------------------------------ 三角形 */

function renderTriangle(spec: FigureSpec, width: number, height: number): string {
  const a = Math.max(0.5, spec.params.a ?? 4);
  const b = Math.max(0.5, spec.params.b ?? 5);
  const c = Math.max(0.5, spec.params.c ?? 6);
  // 余弦定理求 C 点坐标；三边不成三角形时退化成等腰
  const cosA = Math.max(-1, Math.min(1, (b * b + c * c - a * a) / (2 * b * c)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const rawPoints: Point[] = [
    { x: 0, y: 0 },
    { x: c, y: 0 },
    { x: b * cosA, y: -b * sinA },
  ];
  const minX = Math.min(...rawPoints.map((point) => point.x));
  const maxX = Math.max(...rawPoints.map((point) => point.x));
  const minY = Math.min(...rawPoints.map((point) => point.y));
  const maxY = Math.max(...rawPoints.map((point) => point.y));
  const scale = Math.min((width - 90) / Math.max(1, maxX - minX), (height - 80) / Math.max(1, maxY - minY));
  const offsetX = (width - (maxX - minX) * scale) / 2 - minX * scale;
  const offsetY = (height - (maxY - minY) * scale) / 2 - minY * scale;
  const points = rawPoints.map((point) => ({ x: point.x * scale + offsetX, y: point.y * scale + offsetY }));
  const center = centroid(points);

  const parts = [
    line(points[0], points[1], false),
    line(points[1], points[2], false),
    line(points[2], points[0], false),
  ];
  const names = spec.labels.length >= 3 ? spec.labels : ["A", "B", "C"];
  points.forEach((point, index) => parts.push(label(point, names[index] ?? "", outward(point, center))));

  // 可选的边长/角度标注，按需显示，避免默认图太花
  if (spec.params.showSideLengths === 1) {
    const sides: Array<[Point, Point, number]> = [[points[0], points[1], c], [points[1], points[2], a], [points[2], points[0], b]];
    for (const [from, to, value] of sides) {
      const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const shift = outward(mid, center, 15);
      parts.push(label(mid, String(value), shift, 13));
    }
  }
  return parts.join("");
}


/* ------------------------------------------------------------------ 坐标系 */

function renderAxes(spec: FigureSpec, width: number, height: number): string {
  const xMin = spec.params.xMin ?? -3;
  const xMax = spec.params.xMax ?? 3;
  const yMin = spec.params.yMin ?? -3;
  const yMax = spec.params.yMax ?? 3;
  const padding = 38;
  const plotW = Math.max(40, width - padding * 2);
  const plotH = Math.max(40, height - padding * 2);
  const xSpan = Math.max(0.001, xMax - xMin);
  const ySpan = Math.max(0.001, yMax - yMin);
  const toX = (value: number) => padding + ((value - xMin) / xSpan) * plotW;
  const toY = (value: number) => height - padding - ((value - yMin) / ySpan) * plotH;

  const originX = toX(0);
  const originY = toY(0);
  const parts: string[] = [];

  if (yMin <= 0 && yMax >= 0) parts.push(line({ x: toX(xMin), y: originY }, { x: toX(xMax), y: originY }, false));
  if (xMin <= 0 && xMax >= 0) parts.push(line({ x: originX, y: toY(yMax) }, { x: originX, y: toY(yMin) }, false));

  // 箭头
  const arrow = (x: number, y: number, angle: number) => {
    const size = 9;
    const left = angle + Math.PI * 0.82;
    const right = angle - Math.PI * 0.82;
    return `<path d="M${x.toFixed(1)} ${y.toFixed(1)} L${(x + size * Math.cos(left)).toFixed(1)} ${(y + size * Math.sin(left)).toFixed(1)} L${(x + size * Math.cos(right)).toFixed(1)} ${(y + size * Math.sin(right)).toFixed(1)} Z" fill="${INK}" />`;
  };
  if (yMin <= 0 && yMax >= 0) parts.push(arrow(toX(xMax), originY, 0));
  if (xMin <= 0 && xMax >= 0) parts.push(arrow(originX, toY(yMax), -Math.PI / 2));

  // 函数曲线与圆
  for (const curve of (spec.curves ?? []).slice(0, 8)) {
    const stroke = curve.dashed ? HIDDEN : ACCENT;
    const dashAttr = curve.dashed ? ' stroke-dasharray="6 4"' : "";
    if (curve.kind === "circle") {
      const cx = Number(curve.cx ?? 0);
      const cy = Number(curve.cy ?? 0);
      const r = Math.abs(Number(curve.r ?? 1));
      if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || r <= 0) continue;
      const rx = (r / xSpan) * plotW;
      const ry = (r / ySpan) * plotH;
      parts.push(`<ellipse cx="${toX(cx).toFixed(1)}" cy="${toY(cy).toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="1.6"${dashAttr} />`);
      continue;
    }
    if (!curve.expr) continue;
    const cMin = Number.isFinite(curve.xMin) ? Math.max(xMin, Number(curve.xMin)) : xMin;
    const cMax = Number.isFinite(curve.xMax) ? Math.min(xMax, Number(curve.xMax)) : xMax;
    if (cMax <= cMin) continue;
    const steps = 220;
    let dPath = "";
    let prevY: number | null = null;
    for (let step = 0; step <= steps; step += 1) {
      const x = cMin + ((cMax - cMin) * step) / steps;
      const y = evaluateMathExpression(curve.expr, x);
      const outOfBounds = !Number.isFinite(y) || y < yMin - ySpan * 0.35 || y > yMax + ySpan * 0.35;
      const jumpTooLarge = prevY !== null && Math.abs(y - prevY) > ySpan * 0.85;
      if (outOfBounds || jumpTooLarge) {
        prevY = null;
        continue;
      }
      const sx = toX(x);
      const sy = clampValue(toY(y), padding - 6, height - padding + 6);
      dPath += `${prevY === null ? "M" : "L"}${sx.toFixed(1)} ${sy.toFixed(1)} `;
      prevY = y;
    }
    if (dPath.trim()) {
      parts.push(`<path d="${dPath.trim()}" fill="none" stroke="${stroke}" stroke-width="1.7"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`);
    }
  }

  // 点与连线
  const resolved = new Map<string, Point>();
  resolved.set("O", { x: originX, y: originY });
  const extraPoints = (spec.points ?? []).slice(0, 12);
  for (const point of extraPoints) {
    const pt = { x: toX(point.x), y: toY(point.y) };
    resolved.set(point.id, pt);
    if (point.label) resolved.set(point.label, pt);
  }
  for (const segment of (spec.segments ?? []).slice(0, 16)) {
    const from = resolved.get(segment.from.trim());
    const to = resolved.get(segment.to.trim());
    if (!from || !to) continue;
    parts.push(line(from, to, Boolean(segment.dashed)));
  }
  for (const point of extraPoints) {
    const pt = resolved.get(point.id);
    if (!pt) continue;
    parts.push(`<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3" fill="${ACCENT}" stroke="#ffffff" stroke-width="0.9" />`);
    const shiftX = pt.x >= originX ? 12 : -12;
    const shiftY = pt.y <= originY ? -12 : 14;
    parts.push(label(pt, point.label || point.id, { x: shiftX, y: shiftY }, 13));
  }

  if (xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) parts.push(label({ x: originX, y: originY }, "O", { x: -13, y: 13 }, 14));
  if (yMin <= 0 && yMax >= 0) parts.push(`<text x="${(width - padding + 4).toFixed(1)}" y="${(originY - 12).toFixed(1)}" font-family="${FONT}" font-size="14" font-style="italic" fill="${INK}">x</text>`);
  if (xMin <= 0 && xMax >= 0) parts.push(`<text x="${(originX + 10).toFixed(1)}" y="${(padding - 6).toFixed(1)}" font-family="${FONT}" font-size="14" font-style="italic" fill="${INK}">y</text>`);
  return parts.join("");
}



/* ------------------------------------------------------------- 圆锥曲线 */

export type FigurePoint = { id: string; x: number; y: number; label?: string };
/** 两点之间的连线；端点可以是点名，也可以是焦点 F1 / F2 或原点 O */
export type FigureSegment = { from: string; to: string; dashed?: boolean };

/**
 * 圆锥曲线：椭圆 / 双曲线 / 抛物线。
 * 这类图的价值比立体几何更高——因为它本来就有解析式，
 * 画错了对照 a、b、p 一眼就能看出来，也就更容易改对。
 * params：{ a, b }（椭圆/双曲线）或 { p }（抛物线）；可选 { showFoci, showAsymptotes, showDirectrix }
 * points / segments：题目里常见的额外点（P、Q）和辅助连线（PF₁、PQ 等）
 */
function renderConic(spec: FigureSpec, width: number, height: number): string {
  const variant = spec.variant === "hyperbola" || spec.variant === "parabola" ? spec.variant : "ellipse";
  const vertical = spec.params.vertical === 1;
  // opening: 0=右(y²=2px), 1=左(y²=-2px), 2=上(x²=2py), 3=下(x²=-2py)
  const opening = variant === "parabola"
    ? (([0, 1, 2, 3].includes(Math.round(spec.params.opening ?? -1)) ? Math.round(spec.params.opening) : (vertical ? 2 : 0)) as 0 | 1 | 2 | 3)
    : 0;
  const padding = 40;
  const parts: string[] = [];

  // 统一比例：先按曲线自身范围算出所需坐标范围，再等比缩放，避免椭圆被压成鸡蛋
  type Sample = { x: number; y: number };
  const curves: Sample[][] = [];
  const guides: Sample[][] = [];
  let xLimit = 3;
  let yLimit = 3;
  let focusPoints: Sample[] = [];
  let directrixLabelPos: Sample | null = null;

  if (variant === "ellipse") {
    const a = Math.max(0.5, Math.abs(spec.params.a ?? 3));
    const b = Math.max(0.5, Math.abs(spec.params.b ?? 2));
    const rx = vertical ? b : a;
    const ry = vertical ? a : b;
    xLimit = rx * 1.25;
    yLimit = ry * 1.35;
    const ring: Sample[] = [];
    for (let step = 0; step <= 240; step += 1) {
      const t = (step / 240) * Math.PI * 2;
      ring.push({ x: rx * Math.cos(t), y: ry * Math.sin(t) });
    }
    curves.push(ring);
    const c = Math.sqrt(Math.max(0, a * a - b * b));
    focusPoints = vertical ? [{ x: 0, y: -c }, { x: 0, y: c }] : [{ x: -c, y: 0 }, { x: c, y: 0 }];
  } else if (variant === "hyperbola") {
    const a = Math.max(0.3, Math.abs(spec.params.a ?? 2));
    const b = Math.max(0.3, Math.abs(spec.params.b ?? 1.5));
    const c = Math.sqrt(a * a + b * b);
    if (vertical) {
      xLimit = Math.max(2.2, b * 2.2);
      yLimit = a * Math.sqrt(1 + (xLimit * xLimit) / (b * b)) * 1.12;
      for (const sign of [1, -1]) {
        const branch: Sample[] = [];
        for (let step = 0; step <= 160; step += 1) {
          const x = -xLimit + (step / 160) * xLimit * 2;
          branch.push({ x, y: sign * a * Math.sqrt(1 + (x * x) / (b * b)) });
        }
        curves.push(branch);
      }
      if (spec.params.showAsymptotes === 1) {
        const slope = a / b;
        guides.push([{ x: -xLimit, y: -slope * xLimit }, { x: xLimit, y: slope * xLimit }]);
        guides.push([{ x: -xLimit, y: slope * xLimit }, { x: xLimit, y: -slope * xLimit }]);
      }
      focusPoints = [{ x: 0, y: -c }, { x: 0, y: c }];
    } else {
      yLimit = Math.max(2.2, b * 2.2);
      xLimit = a * Math.sqrt(1 + (yLimit * yLimit) / (b * b)) * 1.12;
      for (const sign of [1, -1]) {
        const branch: Sample[] = [];
        for (let step = 0; step <= 160; step += 1) {
          const y = -yLimit + (step / 160) * yLimit * 2;
          branch.push({ x: sign * a * Math.sqrt(1 + (y * y) / (b * b)), y });
        }
        curves.push(branch);
      }
      if (spec.params.showAsymptotes === 1) {
        const slope = b / a;
        guides.push([{ x: -xLimit, y: -slope * xLimit }, { x: xLimit, y: slope * xLimit }]);
        guides.push([{ x: -xLimit, y: slope * xLimit }, { x: xLimit, y: -slope * xLimit }]);
      }
      focusPoints = [{ x: -c, y: 0 }, { x: c, y: 0 }];
    }
  } else {
    const pm = Math.max(0.3, Math.abs(spec.params.p ?? 2));
    if (opening === 2 || opening === 3) {
      const sign = opening === 2 ? 1 : -1;
      yLimit = Math.max(2.2, pm * 2.2);
      xLimit = Math.sqrt(2 * pm * yLimit) * 1.15;
      const arc: Sample[] = [];
      for (let step = 0; step <= 160; step += 1) {
        const x = -xLimit + (step / 160) * xLimit * 2;
        arc.push({ x, y: (sign * x * x) / (2 * pm) });
      }
      curves.push(arc);
      focusPoints = [{ x: 0, y: (sign * pm) / 2 }];
      if (spec.params.showDirectrix === 1) {
        const dy = (-sign * pm) / 2;
        guides.push([{ x: -xLimit, y: dy }, { x: xLimit, y: dy }]);
        directrixLabelPos = { x: xLimit * 0.78, y: dy };
      }
    } else {
      const sign = opening === 1 ? -1 : 1;
      xLimit = Math.max(2.2, pm * 2.2);
      yLimit = Math.sqrt(2 * pm * xLimit) * 1.15;
      const arc: Sample[] = [];
      for (let step = 0; step <= 160; step += 1) {
        const y = -yLimit + (step / 160) * yLimit * 2;
        arc.push({ x: (sign * y * y) / (2 * pm), y });
      }
      curves.push(arc);
      focusPoints = [{ x: (sign * pm) / 2, y: 0 }];
      if (spec.params.showDirectrix === 1) {
        const dx = (-sign * pm) / 2;
        guides.push([{ x: dx, y: -yLimit }, { x: dx, y: yLimit }]);
        directrixLabelPos = { x: dx, y: yLimit * 0.85 };
      }
    }
  }

  // 题目里的点可能超出曲线范围，把它们一并纳入视野，避免画到框外
  // 远处的点只允许把视野放大到原范围的 1.6 倍：否则像 Q(4,4) 这种题外点
  // 会把椭圆压成小圈，整张图失去比例。
  const extraPoints = (spec.points ?? []).slice(0, 8);
  const baseX = xLimit;
  const baseY = yLimit;
  for (const point of extraPoints) {
    xLimit = Math.max(xLimit, Math.min(Math.abs(point.x) * 1.12, baseX * 1.6));
    yLimit = Math.max(yLimit, Math.min(Math.abs(point.y) * 1.12, baseY * 1.8));
  }

  // 等比映射
  const scale = Math.min((width - padding * 2) / (xLimit * 2), (height - padding * 2) / (yLimit * 2));
  const ox = width / 2;
  const oy = height / 2;
  const toX = (value: number) => ox + value * scale;
  const toY = (value: number) => oy - value * scale;
  const toScreen = (sample: Sample): Point => ({ x: toX(sample.x), y: toY(sample.y) });

  // 坐标轴
  parts.push(line({ x: padding - 12, y: oy }, { x: width - padding + 12, y: oy }, false));
  parts.push(line({ x: ox, y: height - padding + 12 }, { x: ox, y: padding - 12 }, false));

  // 曲线与辅助线
  for (const run of curves) {
    const path = run.map((sample, step) => `${step === 0 ? "M" : "L"}${toX(sample.x).toFixed(1)} ${toY(sample.y).toFixed(1)}`).join(" ");
    parts.push(`<path d="${path}" fill="none" stroke="${ACCENT}" stroke-width="1.6" stroke-linecap="round" />`);
  }
  for (const run of guides) {
    const path = run.map((sample, step) => `${step === 0 ? "M" : "L"}${toX(sample.x).toFixed(1)} ${toY(sample.y).toFixed(1)}`).join(" ");
    parts.push(`<path d="${path}" fill="none" stroke="${HIDDEN}" stroke-width="1.3" stroke-dasharray="6 5" stroke-linecap="round" />`);
  }
  if (variant === "parabola" && spec.params.showDirectrix === 1 && directrixLabelPos) {
    const lx = toX(directrixLabelPos.x) + (opening === 2 || opening === 3 ? 0 : 6);
    const ly = toY(directrixLabelPos.y) + (opening === 2 || opening === 3 ? -6 : 0);
    parts.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-family="${FONT}" font-size="12" fill="${HIDDEN}">准线</text>`);
  }

  // 点的解析表：焦点用 F1/F2，原点用 O，其余是题目给的点
  const resolved = new Map<string, { point: Point; label: string }>();
  const focusNames = spec.labels.slice(0, variant === "parabola" ? 1 : 2);
  focusPoints.forEach((focus, index) => {
    resolved.set(`F${index + 1}`, { point: toScreen(focus), label: focusNames[index] ?? (index === 0 ? "F₁" : "F₂") });
  });
  resolved.set("O", { point: { x: ox, y: oy }, label: "O" });
  // 焦点也用它的显示名注册一份：模型常把图上写的 F / F′ 直接当 id 用
  focusPoints.forEach((_focus, index) => {
    const entry = resolved.get(`F${index + 1}`);
    const display = focusNames[index];
    if (entry && display) resolved.set(display, entry);
  });
  // 模型/老师写焦点时会出现 F、F₁、F1、F′ 这些写法，统一成 F1 / F2
  const alias = (name: string) => {
    const key = name.trim();
    if (/^F[′'’]?$/.test(key) || key === "F1" || key === "F₁") return "F1";
    if (/^F[′'’]2?$/.test(key) || key === "F2" || key === "F₂") return "F2";
    return key;
  };
  extraPoints.forEach((point, index) => {
    resolved.set(point.id || `P${index + 1}`, {
      point: { x: toX(point.x), y: toY(point.y) },
      label: point.label || point.id || `P${index + 1}`,
    });
  });

  // 连线（画在点之前，避免盖住圆点）
  for (const segment of (spec.segments ?? []).slice(0, 14)) {
    const from = resolved.get(alias(segment.from));
    const to = resolved.get(alias(segment.to));
    if (!from || !to) continue;
    parts.push(line(from.point, to.point, Boolean(segment.dashed)));
  }

  // 焦点（除非被题目点覆盖）
  const showFoci = spec.params.showFoci !== 0;
  if (showFoci) {
    focusPoints.forEach((focus, index) => {
      const entry = resolved.get(`F${index + 1}`);
      if (!entry) return;
      parts.push(`<circle cx="${entry.point.x.toFixed(1)}" cy="${entry.point.y.toFixed(1)}" r="2.6" fill="${INK}" />`);
      parts.push(label(entry.point, entry.label, { x: focus.x <= 0 ? -7 : 7, y: -13 }, 13));
    });
  }

  // 题目里额外的点
  extraPoints.forEach((point, index) => {
    const entry = resolved.get(point.id || `P${index + 1}`);
    if (!entry) return;
    parts.push(`<circle cx="${entry.point.x.toFixed(1)}" cy="${entry.point.y.toFixed(1)}" r="3" fill="${ACCENT}" />`);
    const outwardX = entry.point.x >= ox ? 14 : -14;
    // 靠中线的点一律把标签放到右上，避免和焦点、原点挤在一起
    const nearAxis = Math.abs(entry.point.x - ox) < 26;
    parts.push(label(entry.point, entry.label, { x: nearAxis ? 16 : outwardX, y: nearAxis ? -14 : -12 }, 14));
  });

  parts.push(`<text x="${(width - padding + 6).toFixed(1)}" y="${(oy - 10).toFixed(1)}" font-family="${FONT}" font-size="13" font-style="italic" fill="${INK}">x</text>`);
  parts.push(`<text x="${(ox + 9).toFixed(1)}" y="${(padding - 14).toFixed(1)}" font-family="${FONT}" font-size="13" font-style="italic" fill="${INK}">y</text>`);
  parts.push(label({ x: ox, y: oy }, "O", { x: -11, y: 12 }, 13));

  return parts.join("");
}




/* --------------------------------------------------------- 旋转体 / 棱台 */

/**
 * 圆柱、圆锥、圆台、球、棱台（旋转体与台体）。
 * params：r 下底半径、r2 上底半径、h 高、showInsphere 画内接球
 * variant：cylinder / cone / frustum / sphere / prismfrustum
 */
function renderSolid(spec: FigureSpec, width: number, height: number): string {
  const variant = ["cylinder", "cone", "frustum", "sphere", "prismfrustum"].includes(spec.variant ?? "")
    ? spec.variant as string : "cylinder";
  const r = Math.max(0.4, Math.abs(spec.params.r ?? 2));
  const r2 = Math.max(0, Math.abs(spec.params.r2 ?? (variant === "frustum" ? r * 0.55 : r)));
  const h = Math.max(0.5, Math.abs(spec.params.h ?? 3));
  const margin = 34;
  const ryRatio = 0.34;
  const topRadius = variant === "cone" ? 0 : variant === "frustum" || variant === "prismfrustum" ? r2 : r;
  const span = Math.max(r, topRadius) * 2;
  const unit = Math.min((width - margin * 2) / (span * 1.15), (height - margin * 2) / (h + (r + topRadius) * ryRatio * 0.9));
  const cx = width / 2;
  const bottomRy = r * unit * ryRatio;
  const topRy = topRadius * unit * ryRatio;
  const bottomY = height - margin - bottomRy;
  const topY = bottomY - h * unit;
  const parts: string[] = [];

  const arc = (centerY: number, radius: number, ry: number, from: number, to: number, dashed: boolean) => {
    const steps = 40;
    const points: string[] = [];
    for (let index = 0; index <= steps; index += 1) {
      const angle = from + ((to - from) * index) / steps;
      points.push(`${index === 0 ? "M" : "L"}${(cx + radius * unit * Math.cos(angle)).toFixed(1)} ${(centerY + ry * Math.sin(angle)).toFixed(1)}`);
    }
    return `<path d="${points.join(" ")}" fill="none" stroke="${dashed ? HIDDEN : INK}" stroke-width="1.4"${dashed ? ' stroke-dasharray="5 4"' : ""} />`;
  };

  if (variant === "sphere") {
    const radius = r * unit;
    parts.push(`<circle cx="${cx}" cy="${(topY + bottomY) / 2}" r="${radius}" fill="none" stroke="${INK}" stroke-width="1.5" />`);
    parts.push(arc((topY + bottomY) / 2, r, radius * 0.32, 0, Math.PI, false));
    parts.push(arc((topY + bottomY) / 2, r, radius * 0.32, Math.PI, Math.PI * 2, true));
    parts.push(`<circle cx="${cx}" cy="${(topY + bottomY) / 2}" r="2.4" fill="${INK}" />`);
    parts.push(label({ x: cx, y: (topY + bottomY) / 2 }, spec.labels[0] ?? "O", { x: -12, y: 12 }, 13));
  } else if (variant === "prismfrustum") {
    // 棱台是四边形台，不画椭圆底
    const quad = (centerY: number, radius: number, ry: number) =>
      [0, 1, 2, 3].map((index) => {
        const angle = Math.PI / 2 + (index * Math.PI) / 2;
        return { x: cx + radius * unit * Math.cos(angle), y: centerY + ry * Math.sin(angle) };
      });
    const bottom = quad(bottomY, r, bottomRy);
    const top = quad(topY, topRadius, topRy);
    for (let index = 0; index < 4; index += 1) parts.push(line(bottom[index], bottom[(index + 1) % 4], false));
    for (let index = 0; index < 4; index += 1) parts.push(line(top[index], top[(index + 1) % 4], false));
    for (let index = 0; index < 4; index += 1) parts.push(line(bottom[index], top[index], index >= 2));
  } else {
    // 下底：前半实线、后半虚线
    parts.push(arc(bottomY, r, bottomRy, 0, Math.PI, false));
    parts.push(arc(bottomY, r, bottomRy, Math.PI, Math.PI * 2, true));
    if (topRadius > 0) {
      parts.push(arc(topY, topRadius, topRy, 0, Math.PI * 2, false));
      // 侧轮廓线
      parts.push(line({ x: cx - r * unit, y: bottomY }, { x: cx - topRadius * unit, y: topY }, false));
      parts.push(line({ x: cx + r * unit, y: bottomY }, { x: cx + topRadius * unit, y: topY }, false));
    } else {
      // 圆锥：从底面两端连到顶点
      const apex = { x: cx, y: topY };
      parts.push(line({ x: cx - r * unit, y: bottomY }, apex, false));
      parts.push(line({ x: cx + r * unit, y: bottomY }, apex, false));
      parts.push(label(apex, spec.labels[0] ?? "P", { x: 0, y: -16 }, 14));
    }
  }

  // 内接球：与侧壁相切的圆（轴截面里的内切圆），画在正中
  if (spec.params.showInsphere === 1 && variant !== "sphere") {
    const radius = Math.min(h * unit / 2, (variant === "cone" ? r * unit * 0.6 : r * unit));
    const centerY = variant === "cone" ? bottomY - radius : (topY + bottomY) / 2;
    parts.push(`<circle cx="${cx}" cy="${centerY}" r="${radius}" fill="none" stroke="${ACCENT}" stroke-width="1.3" stroke-dasharray="7 5" />`);
  }

  // 尺寸标注（可选）
  const labels = spec.labels ?? [];
  if (labels[1]) parts.push(`<text x="${cx}" y="${(bottomY + 16).toFixed(1)}" font-family="${FONT}" font-size="13" fill="${INK}" text-anchor="middle">${labels[1]}</text>`);

  return parts.join("");
}


/* ------------------------------------------------------------- 任意多面体 */

/**
 * 通用多面体（楔形、非标准棱柱、底面平行四边形 + 顶边 PQ 等多顶点立体）。
 *
 * 和 cuboid/pyramid 不同，这里不猜形状：
 * - spacePoints 就是全部顶点（标签取 label，缺省用 id）；
 * - spaceSegments 就是全部棱：hidden 画深色虚线，auxiliary 画略浅虚线，其余实线；
 * - 3D→2D 用固定斜投影，自动求包围盒后缩放居中；图注带由 renderFigureSvg 预留。
 * 坐标约定：x 向右、y 向纸面后方、z 向上，底面 z=0。
 */

type PolyVec = [number, number, number];

// 与手工目标图 tmp/figures/polyhedron-ABCDPQ.svg 一致的投影基向量（屏幕 y 向下）。
const POLY_EX = { x: 1.4, y: 0.18 };
const POLY_EY = { x: -0.15, y: -0.38 };
const POLY_EZ = { x: 0, y: -0.78 };

function polyRaw(x: number, y: number, z: number): Point {
  return {
    x: x * POLY_EX.x + y * POLY_EY.x + z * POLY_EZ.x,
    y: x * POLY_EX.y + y * POLY_EY.y + z * POLY_EZ.y,
  };
}

function makePolyProjector(viewYaw = 0, viewPitch = 0, pivot: [number, number] = [0, 0], viewRoll = 0, viewFlipX = false) {
  const hasYaw = Math.abs(viewYaw) > 1e-4;
  const hasPitch = Math.abs(viewPitch) > 1e-4;
  const hasRoll = Math.abs(viewRoll) > 1e-4;
  if (!hasYaw && !hasPitch && !hasRoll && !viewFlipX) return polyRaw;
  const rad = (viewYaw * Math.PI) / 180;
  const cosY = Math.cos(rad);
  const sinY = Math.sin(rad);
  const pitchScale = clampValue(1 + viewPitch / 35, 0.28, 2.25);
  const [px, py] = pivot;
  return (x: number, y: number, z: number): Point => {
    const dx = x - px;
    const dy = y - py;
    const rx = dx * cosY - dy * sinY;
    const ry = dx * sinY + dy * cosY;
    const projected: Point = {
      x: rx * POLY_EX.x + ry * POLY_EY.x + z * POLY_EZ.x,
      y: (rx * POLY_EX.y + ry * POLY_EY.y) * pitchScale + z * POLY_EZ.y,
    };
    return transformProjected2D(projected, viewRoll, viewFlipX);
  };
}

function distanceToSegment3D(point: PolyVec, from: PolyVec, to: PolyVec) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const lengthSq = dx * dx + dy * dy + dz * dz;
  const t = lengthSq > 0
    ? clampValue(((point[0] - from[0]) * dx + (point[1] - from[1]) * dy + (point[2] - from[2]) * dz) / lengthSq, 0, 1)
    : 0;
  return Math.hypot(
    point[0] - (from[0] + dx * t),
    point[1] - (from[1] + dy * t),
    point[2] - (from[2] + dz * t),
  );
}

function polyhedronPivot(spec: FigureSpec): [number, number] {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const point of (spec.spacePoints ?? []).slice(0, 64)) {
    const x = Number(point.x), y = Number(point.y);
    if (Number.isFinite(x) && Number.isFinite(y)) { xs.push(x); ys.push(y); }
  }
  if (!xs.length) {
    for (const seg of (spec.spaceSegments ?? []).slice(0, 160)) {
      for (const end of [seg.from, seg.to]) {
        const x = Number(end?.[0]), y = Number(end?.[1]);
        if (Number.isFinite(x) && Number.isFinite(y)) { xs.push(x); ys.push(y); }
      }
    }
  }
  if (!xs.length) return [0, 0];
  return [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}

function clampValue(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function cross(o: Point, a: Point, b: Point) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function distanceToSegment(point: Point, from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq > 0 ? clampValue(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSq, 0, 1) : 0;
  return Math.hypot(point.x - (from.x + dx * t), point.y - (from.y + dy * t));
}

function distanceToRect(point: Point, center: Point, halfW: number, halfH: number) {
  return Math.hypot(Math.max(0, Math.abs(point.x - center.x) - halfW), Math.max(0, Math.abs(point.y - center.y) - halfH));
}

/** Liang–Barsky：线段是否与轴对齐矩形相交 */
function segmentMeetsRect(from: Point, to: Point, left: number, top: number, right: number, bottom: number) {
  let t0 = 0;
  let t1 = 1;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const p = [-dx, dx, -dy, dy];
  const q = [from.x - left, right - from.x, from.y - top, bottom - from.y];
  for (let index = 0; index < 4; index += 1) {
    if (p[index] === 0) {
      if (q[index] < 0) return false;
      continue;
    }
    const ratio = q[index] / p[index];
    if (p[index] < 0) {
      if (ratio > t1) return false;
      if (ratio > t0) t0 = ratio;
    } else {
      if (ratio < t0) return false;
      if (ratio < t1) t1 = ratio;
    }
  }
  return true;
}

/** 标签矩形到线段的最短距离；0 表示压线 */
function distanceRectToSegment(center: Point, halfW: number, halfH: number, from: Point, to: Point) {
  const left = center.x - halfW;
  const right = center.x + halfW;
  const top = center.y - halfH;
  const bottom = center.y + halfH;
  if (segmentMeetsRect(from, to, left, top, right, bottom)) return 0;
  const corners: Point[] = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
  let best = Math.min(distanceToRect(from, center, halfW, halfH), distanceToRect(to, center, halfW, halfH));
  for (const corner of corners) best = Math.min(best, distanceToSegment(corner, from, to));
  return best;
}

function convexHull(points: Point[]): Point[] {
  const unique = points.filter((point, index) => points.findIndex((other) => Math.abs(other.x - point.x) < 0.01 && Math.abs(other.y - point.y) < 0.01) === index);
  if (unique.length <= 2) return unique;
  const sorted = [...unique].sort((a, b) => a.x - b.x || a.y - b.y);
  const lower: Point[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: Point[] = [];
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const point = sorted[index];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function polygonArea(points: Point[]) {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
}

function pointInConvexPolygon(point: Point, polygon: Point[]) {
  if (polygon.length < 3) return false;
  let sign = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    const value = cross(current, next, point);
    if (Math.abs(value) < 0.01) continue;
    const currentSign = value > 0 ? 1 : -1;
    if (sign === 0) sign = currentSign;
    else if (sign !== currentSign) return false;
  }
  return sign !== 0;
}

function polyLine(from: Point, to: Point, color: string, width: number, dash?: string) {
  return `<line x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}" stroke="${color}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ""} stroke-linecap="round" />`;
}

export function renderPolyhedron(spec: FigureSpec, width: number, height: number): string {
  const showHidden = spec.showHidden !== false;
  const fontSize = Math.max(13, Math.min(22, Math.round(Math.min(width, height) * 0.042)));
  const labelDistance = Math.max(15, Math.min(26, fontSize * 1.3));
  const sideMargin = Math.max(34, Math.ceil(labelDistance + 18));
  const topMargin = Math.max(26, Math.ceil(labelDistance + 16));
  const bottomMargin = Math.max(38, Math.ceil(labelDistance + 23));
  const project = makePolyProjector(spec.viewYaw ?? 0, spec.viewPitch ?? 0, polyhedronPivot(spec), spec.viewRoll ?? 0, Boolean(spec.viewFlipX));

  type Vertex = { label: string; coords: PolyVec; raw: Point };
  const vertices: Vertex[] = [];
  for (const point of (spec.spacePoints ?? []).slice(0, 64)) {
    const coords: PolyVec = [Number(point.x), Number(point.y), Number(point.z)];
    if (!coords.every(Number.isFinite)) continue;
    vertices.push({ label: String(point.label ?? point.id ?? "").trim().slice(0, 8), coords, raw: project(coords[0], coords[1], coords[2]) });
  }

  type Edge = { from: PolyVec; to: PolyVec; rawA: Point; rawB: Point; hidden: boolean; auxiliary: boolean };
  const edges: Edge[] = [];
  for (const segment of (spec.spaceSegments ?? []).slice(0, 160)) {
    const from: PolyVec = [Number(segment.from?.[0]), Number(segment.from?.[1]), Number(segment.from?.[2])];
    const to: PolyVec = [Number(segment.to?.[0]), Number(segment.to?.[1]), Number(segment.to?.[2])];
    if (![...from, ...to].every(Number.isFinite)) continue;
    if (Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) < 1e-9) continue;
    edges.push({
      from,
      to,
      rawA: project(from[0], from[1], from[2]),
      rawB: project(to[0], to[1], to[2]),
      hidden: Boolean(segment.hidden),
      auxiliary: Boolean(segment.auxiliary),
    });
  }

  type ShapePolygon = { rawPoints: Point[]; label?: string };
  const polygons: ShapePolygon[] = [];
  for (const polygon of (spec.spacePolygons ?? []).slice(0, 8)) {
    const rawPoints: Point[] = [];
    for (const point of (polygon.points ?? []).slice(0, 20)) {
      const coords: PolyVec = [Number(point?.[0]), Number(point?.[1]), Number(point?.[2])];
      if (!coords.every(Number.isFinite)) continue;
      rawPoints.push(project(coords[0], coords[1], coords[2]));
    }
    if (rawPoints.length >= 3) polygons.push({ rawPoints, label: polygon.label });
  }

  // hidden 棱受 showHidden 控制；auxiliary 辅助线是题目给出的线（如 MD），始终保留。
  const drawnEdges = edges.filter((edge) => edge.auxiliary || showHidden || !edge.hidden);
  if (!vertices.length && !drawnEdges.length && !polygons.length) return "";

  // 自动缩放：用全部几何（含被隐藏的棱）求包围盒，保证开关虚线时画面不跳。
  const rawPoints: Point[] = [];
  for (const vertex of vertices) rawPoints.push(vertex.raw);
  for (const edge of edges) rawPoints.push(edge.rawA, edge.rawB);
  for (const polygon of polygons) rawPoints.push(...polygon.rawPoints);

  const minX = Math.min(...rawPoints.map((point) => point.x));
  const maxX = Math.max(...rawPoints.map((point) => point.x));
  const minY = Math.min(...rawPoints.map((point) => point.y));
  const maxY = Math.max(...rawPoints.map((point) => point.y));
  const usableWidth = Math.max(40, width - sideMargin * 2);
  const usableHeight = Math.max(40, height - topMargin - bottomMargin);
  const spanX = Math.max(maxX - minX, 0.35);
  const spanY = Math.max(maxY - minY, 0.35);
  const scale = Math.min(usableWidth / spanX, usableHeight / spanY);
  const offsetX = sideMargin + usableWidth / 2 - ((minX + maxX) / 2) * scale;
  const offsetY = topMargin + usableHeight / 2 - ((minY + maxY) / 2) * scale;
  const toScreen = (raw: Point): Point => ({ x: offsetX + raw.x * scale, y: offsetY + raw.y * scale });

  const screenVertices = vertices.map((vertex) => ({ ...vertex, at: toScreen(vertex.raw) }));
  const screenEdges = drawnEdges.map((edge) => ({ ...edge, a: toScreen(edge.rawA), b: toScreen(edge.rawB) }));
  const screenPolygons = polygons.map((polygon) => ({ ...polygon, points: polygon.rawPoints.map(toScreen) }));
  const center = centroid(screenVertices.length ? screenVertices.map((vertex) => vertex.at) : rawPoints.map(toScreen));

  // 基面（z 最小的一层）的凸包：淡填充 + 标签尽量不压进基面内部。
  let baseHull: Point[] = [];
  const zValues = [...vertices.map((vertex) => vertex.coords[2]), ...drawnEdges.flatMap((edge) => [edge.from[2], edge.to[2]])];
  if (zValues.length) {
    const zMin = Math.min(...zValues);
    const zMax = Math.max(...zValues);
    if (zMax - zMin > 1e-6) {
      const epsilon = Math.max(1e-6, (zMax - zMin) * 1e-4);
      const basePoints: Point[] = [];
      for (const vertex of screenVertices) if (vertex.coords[2] <= zMin + epsilon) basePoints.push(vertex.at);
      for (const edge of screenEdges) {
        if (edge.from[2] <= zMin + epsilon) basePoints.push(edge.a);
        if (edge.to[2] <= zMin + epsilon) basePoints.push(edge.b);
      }
      const hull = convexHull(basePoints);
      if (hull.length >= 3 && Math.abs(polygonArea(hull)) > 2) baseHull = hull;
    }
  }

  // 顶点匹配容差：模型给的棱端点坐标可能和顶点坐标有少量四舍五入差异。
  const coordValues = [...vertices.flatMap((vertex) => vertex.coords), ...drawnEdges.flatMap((edge) => [...edge.from, ...edge.to])];
  const coordMin = coordValues.length ? Math.min(...coordValues) : 0;
  const coordMax = coordValues.length ? Math.max(...coordValues) : 0;
  const matchTolerance = Math.max(1e-4, Math.max(coordMax - coordMin, 1) * 0.015);
  const samePoint = (a: PolyVec, b: PolyVec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= matchTolerance;

  const parts: string[] = [];
  if (baseHull.length >= 3) {
    parts.push(`<polygon points="${baseHull.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ")}" fill="#f7f9fb" stroke="none" />`);
  }
  for (const polygon of screenPolygons) {
    parts.push(`<polygon points="${polygon.points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ")}" fill="${ACCENT}" fill-opacity=".12" stroke="${ACCENT}" stroke-width="1.2" stroke-dasharray="4 3" />`);
    if (polygon.label) parts.push(label(centroid(polygon.points), polygon.label, { x: 0, y: -10 }, 12));
  }

  // 先画被遮挡棱（深色虚线），再画辅助线（略浅虚线），最后画可见棱（实线）。
  for (const edge of screenEdges) {
    if (edge.auxiliary || !edge.hidden) continue;
    parts.push(polyLine(edge.a, edge.b, INK, 1.4, "6 5"));
  }
  for (const edge of screenEdges) {
    if (!edge.auxiliary) continue;
    parts.push(polyLine(edge.a, edge.b, AUX, 1.25, "4 4"));
  }
  for (const edge of screenEdges) {
    if (edge.auxiliary || edge.hidden) continue;
    parts.push(polyLine(edge.a, edge.b, INK, 1.5));
  }

  // 只被辅助线连出的点（如 BC 中点 M）或孤立点画一个小圆点；多面体顶点靠棱的交点即可识别。
  for (const vertex of screenVertices) {
    const onSkeleton = drawnEdges.some((edge) => !edge.auxiliary && (samePoint(edge.from, vertex.coords) || samePoint(edge.to, vertex.coords)));
    if (onSkeleton) continue;
    parts.push(`<circle cx="${vertex.at.x.toFixed(1)}" cy="${vertex.at.y.toFixed(1)}" r="${Math.max(2.4, fontSize * 0.17).toFixed(1)}" fill="${INK}" />`);
  }

  // 标签：候选方向 = 远离图形中心 + 各条棱之间的空扇形 + 兜底 8 方向；
  // 逐个打分（不压线、不压点、不压其它标签、不压进基面、不越界），选最优。
  const placedLabels: Array<{ x: number; y: number; halfW: number; halfH: number }> = [];
  const compassAngles = Array.from({ length: 8 }, (_, index) => (index * Math.PI) / 4);
  for (const vertex of screenVertices) {
    if (!vertex.label) continue;
    const halfW = Math.max(5, vertex.label.length * fontSize * 0.3 + 1.5);
    // 标签用 dominant-baseline="middle"，实际字形高度约 0.45em；留一点余量即可，估太大会把标签逼到奇怪方向。
    const halfH = fontSize * 0.46 + 1;
    const incidentAngles: number[] = [];
    for (const edge of screenEdges) {
      if (samePoint(edge.from, vertex.coords)) incidentAngles.push(Math.atan2(edge.b.y - vertex.at.y, edge.b.x - vertex.at.x));
      else if (samePoint(edge.to, vertex.coords)) incidentAngles.push(Math.atan2(edge.a.y - vertex.at.y, edge.a.x - vertex.at.x));
    }
    incidentAngles.sort((a, b) => a - b);
    const uniqueIncident = incidentAngles.filter((angle, index) => index === 0 || Math.abs(angle - incidentAngles[index - 1]) > 0.05);
    const gapAngles: number[] = [];
    for (let index = 0; index < uniqueIncident.length; index += 1) {
      const start = uniqueIncident[index];
      const end = index === uniqueIncident.length - 1 ? uniqueIncident[0] + Math.PI * 2 : uniqueIncident[index + 1];
      const gap = end - start;
      if (gap > 0.15) gapAngles.push(start + gap / 2);
    }
    const radialAngle = Math.hypot(vertex.at.x - center.x, vertex.at.y - center.y) > 0.5
      ? Math.atan2(vertex.at.y - center.y, vertex.at.x - center.x)
      : null;
    const candidateAngles: number[] = [];
    const pushCandidate = (angle: number) => {
      const normalized = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (!candidateAngles.some((existing) => Math.abs(Math.atan2(Math.sin(existing - normalized), Math.cos(existing - normalized))) < 0.04)) candidateAngles.push(normalized);
    };
    if (radialAngle !== null) {
      pushCandidate(radialAngle);
      pushCandidate(radialAngle + 0.45);
      pushCandidate(radialAngle - 0.45);
      pushCandidate(radialAngle + 0.9);
      pushCandidate(radialAngle - 0.9);
    }
    for (const angle of gapAngles) pushCandidate(angle);
    for (const angle of compassAngles) pushCandidate(angle);

    let bestScore = -Infinity;
    let bestCenter: Point = { x: vertex.at.x, y: vertex.at.y };
    for (const angle of candidateAngles) {
      const rawCenter = { x: vertex.at.x + Math.cos(angle) * labelDistance, y: vertex.at.y + Math.sin(angle) * labelDistance };
      const centerPoint = {
        x: clampValue(rawCenter.x, halfW + 4, Math.max(halfW + 4, width - halfW - 4)),
        y: clampValue(rawCenter.y, halfH + 4, Math.max(halfH + 4, height - halfH - 4)),
      };
      const shifted = Math.hypot(centerPoint.x - rawCenter.x, centerPoint.y - rawCenter.y);
      let score = radialAngle === null ? 0 : Math.cos(angle - radialAngle) * 6;
      for (const edge of screenEdges) {
        const distance = distanceRectToSegment(centerPoint, halfW, halfH, edge.a, edge.b);
        if (distance < 6) score -= (6 - distance) ** 2 * 3;
        if (distance < 1.5) score -= 50;
      }
      for (const other of screenVertices) {
        if (other === vertex) continue;
        const distance = Math.hypot(centerPoint.x - other.at.x, centerPoint.y - other.at.y);
        if (distance < 16) score -= (16 - distance) ** 2 * 2.5;
      }
      for (const placed of placedLabels) {
        const gapX = Math.abs(centerPoint.x - placed.x) - (halfW + placed.halfW);
        const gapY = Math.abs(centerPoint.y - placed.y) - (halfH + placed.halfH);
        if (gapX < 2 && gapY < 2) score -= 220;
      }
      if (baseHull.length >= 3 && pointInConvexPolygon(centerPoint, baseHull)) score -= 55;
      if (shifted > 0.5) score -= 30 + shifted * 2;
      if (centerPoint.x <= 2 || centerPoint.x >= width - 2 || centerPoint.y <= 2 || centerPoint.y >= height - 2) score -= 100;
      if (score > bestScore + 1e-6) {
        bestScore = score;
        bestCenter = centerPoint;
      }
    }
    placedLabels.push({ x: bestCenter.x, y: bestCenter.y, halfW, halfH });
    parts.push(label(bestCenter, vertex.label, { x: 0, y: 0 }, fontSize));
  }

  return parts.join("");
}

export type PolyhedronViewMetrics = {
  viewYaw: number;
  viewPitch: number;
  score: number;
  minVertexGap: number;
  minPointEdgeGap: number;
  minEdgeAngleDeg: number;
  overlaps: string[];
};

export type PolyhedronSegmentItem = {
  index: number;
  label: string;
  hidden: boolean;
  auxiliary: boolean;
};

/** 列出多面体/长方体中的空间线段，自动匹配顶点字母，供交互式虚实线切换使用。 */
export function listSpaceSegments(spec: FigureSpec): PolyhedronSegmentItem[] {
  const segments = (spec.spaceSegments ?? []).slice(0, spec.template === "polyhedron" ? 160 : 20);
  if (!segments.length) return [];
  const points: Array<{ label: string; coords: PolyVec }> = [];
  if (spec.template === "cuboid") {
    const w = Math.max(1, spec.params.w ?? 3);
    const d = Math.max(1, spec.params.d ?? 2);
    const h = Math.max(1, spec.params.h ?? 2);
    const names = spec.labels.length >= 8 ? spec.labels : ["A", "B", "C", "D", "A₁", "B₁", "C₁", "D₁"];
    const corners: PolyVec[] = [
      [0, 0, 0], [w, 0, 0], [w, 0, h], [0, 0, h],
      [0, d, 0], [w, d, 0], [w, d, h], [0, d, h],
    ];
    corners.forEach((coords, i) => points.push({ label: String(names[i] ?? ""), coords }));
  }
  for (const point of (spec.spacePoints ?? []).slice(0, 64)) {
    const coords: PolyVec = [Number(point.x), Number(point.y), Number(point.z)];
    if (!coords.every(Number.isFinite)) continue;
    const text = String(point.label ?? point.id ?? "").trim();
    if (text) points.push({ label: text, coords });
  }
  const allCoords = [...points.flatMap((p) => p.coords), ...segments.flatMap((s) => [...(s.from ?? []), ...(s.to ?? [])])].filter(Number.isFinite);
  const span = allCoords.length ? Math.max(Math.max(...allCoords) - Math.min(...allCoords), 1) : 1;
  const tol = Math.max(1e-3, span * 0.03);
  const nameOf = (vec: PolyVec, fallback: string) => {
    let best = "";
    let bestDist = tol;
    for (const point of points) {
      const dist = Math.hypot(point.coords[0] - vec[0], point.coords[1] - vec[1], point.coords[2] - vec[2]);
      if (dist <= bestDist) { bestDist = dist; best = point.label; }
    }
    return best || fallback;
  };
  return segments.map((segment, index) => {
    const from: PolyVec = [Number(segment.from?.[0]), Number(segment.from?.[1]), Number(segment.from?.[2])];
    const to: PolyVec = [Number(segment.to?.[0]), Number(segment.to?.[1]), Number(segment.to?.[2])];
    const a = nameOf(from, `P${index * 2 + 1}`);
    const b = nameOf(to, `P${index * 2 + 2}`);
    return {
      index,
      label: `${a}${b}`,
      hidden: Boolean(segment.hidden),
      auxiliary: Boolean(segment.auxiliary),
    };
  });
}

/** 评估某个 (viewYaw, viewPitch) 视角下多面体的清晰度，检出点压棱、棱重叠等视觉遮挡问题。 */
export function evaluatePolyhedronView(
  spec: FigureSpec,
  override?: { viewYaw?: number; viewPitch?: number },
): PolyhedronViewMetrics {
  const viewYaw = Math.round(override?.viewYaw ?? spec.viewYaw ?? 0);
  const viewPitch = Math.round(override?.viewPitch ?? spec.viewPitch ?? 0);
  const width = 420;
  const height = 340;
  const sideMargin = 40;
  const topMargin = 34;
  const bottomMargin = 44;
  const project = makePolyProjector(viewYaw, viewPitch, polyhedronPivot(spec), spec.viewRoll ?? 0, Boolean(spec.viewFlipX));

  const vertices: Array<{ label: string; coords: PolyVec; raw: Point }> = [];
  for (const point of (spec.spacePoints ?? []).slice(0, 64)) {
    const coords: PolyVec = [Number(point.x), Number(point.y), Number(point.z)];
    if (!coords.every(Number.isFinite)) continue;
    vertices.push({ label: String(point.label ?? point.id ?? "").trim() || "?", coords, raw: project(coords[0], coords[1], coords[2]) });
  }
  const edges: Array<{ from: PolyVec; to: PolyVec; rawA: Point; rawB: Point; label: string }> = [];
  const segLabels = listSpaceSegments(spec);
  for (let idx = 0; idx < (spec.spaceSegments ?? []).slice(0, 160).length; idx += 1) {
    const segment = spec.spaceSegments![idx];
    const from: PolyVec = [Number(segment.from?.[0]), Number(segment.from?.[1]), Number(segment.from?.[2])];
    const to: PolyVec = [Number(segment.to?.[0]), Number(segment.to?.[1]), Number(segment.to?.[2])];
    if (![...from, ...to].every(Number.isFinite)) continue;
    if (Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) < 1e-9) continue;
    edges.push({
      from,
      to,
      rawA: project(from[0], from[1], from[2]),
      rawB: project(to[0], to[1], to[2]),
      label: segLabels[idx]?.label || `棱${idx + 1}`,
    });
  }

  if (vertices.length < 2 || !edges.length) {
    return { viewYaw, viewPitch, score: 0, minVertexGap: 999, minPointEdgeGap: 999, minEdgeAngleDeg: 180, overlaps: [] };
  }

  const rawPoints = [...vertices.map((v) => v.raw), ...edges.flatMap((e) => [e.rawA, e.rawB])];
  const minX = Math.min(...rawPoints.map((p) => p.x));
  const maxX = Math.max(...rawPoints.map((p) => p.x));
  const minY = Math.min(...rawPoints.map((p) => p.y));
  const maxY = Math.max(...rawPoints.map((p) => p.y));
  const usableW = width - sideMargin * 2;
  const usableH = height - topMargin - bottomMargin;
  const scale = Math.min(usableW / Math.max(maxX - minX, 0.35), usableH / Math.max(maxY - minY, 0.35));
  const offsetX = sideMargin + usableW / 2 - ((minX + maxX) / 2) * scale;
  const offsetY = topMargin + usableH / 2 - ((minY + maxY) / 2) * scale;
  const toScreen = (p: Point): Point => ({ x: offsetX + p.x * scale, y: offsetY + p.y * scale });

  const sVerts = vertices.map((v) => ({ ...v, at: toScreen(v.raw) }));
  const sEdges = edges.map((e) => ({ ...e, a: toScreen(e.rawA), b: toScreen(e.rawB) }));

  const coordValues = [...vertices.flatMap((v) => v.coords), ...edges.flatMap((e) => [...e.from, ...e.to])];
  const span3d = Math.max(Math.max(...coordValues) - Math.min(...coordValues), 1);
  const tol3d = Math.max(1e-3, span3d * 0.025);

  let score = 0;
  let minVertexGap = 999;
  let minPointEdgeGap = 999;
  let minEdgeAngleDeg = 180;
  const overlaps: string[] = [];

  // 1) 不同顶点在 2D 投影中不能贴太近
  for (let i = 0; i < sVerts.length; i += 1) {
    for (let j = i + 1; j < sVerts.length; j += 1) {
      const dist3 = Math.hypot(
        sVerts[i].coords[0] - sVerts[j].coords[0],
        sVerts[i].coords[1] - sVerts[j].coords[1],
        sVerts[i].coords[2] - sVerts[j].coords[2],
      );
      if (dist3 <= tol3d) continue;
      const dist2 = Math.hypot(sVerts[i].at.x - sVerts[j].at.x, sVerts[i].at.y - sVerts[j].at.y);
      if (dist2 < minVertexGap) minVertexGap = dist2;
      if (dist2 < 28) score -= (28 - dist2) ** 2 * 1.8;
      if (dist2 < 14) {
        score -= 350;
        if (overlaps.length < 4) overlaps.push(`点 ${sVerts[i].label} 与 ${sVerts[j].label} 过于接近`);
      }
    }
  }

  // 2) 非棱上顶点在 2D 投影中不能压到棱上（3D 本来就在棱上的点如中点 M/E 跳过）
  for (const v of sVerts) {
    for (const e of sEdges) {
      if (distanceToSegment3D(v.coords, e.from, e.to) <= tol3d) continue;
      const dist2 = distanceToSegment(v.at, e.a, e.b);
      if (dist2 < minPointEdgeGap) minPointEdgeGap = dist2;
      if (dist2 < 22) score -= (22 - dist2) ** 2 * 3.8;
      if (dist2 < 11) {
        score -= 520;
        if (overlaps.length < 4) overlaps.push(`点 ${v.label} 压到棱 ${e.label}`);
      }
    }
  }

  // 3) 3D 原本不共线的两条棱，在 2D 投影中如果共端点（或一点落在另一条棱上）且夹角过小，说明视角重叠
  for (let i = 0; i < sEdges.length; i += 1) {
    const e1 = sEdges[i];
    const len1 = Math.hypot(e1.b.x - e1.a.x, e1.b.y - e1.a.y);
    if (len1 < 20) score -= (20 - len1) ** 2 * 2;
    const v1 = [e1.to[0] - e1.from[0], e1.to[1] - e1.from[1], e1.to[2] - e1.from[2]] as PolyVec;
    const n1 = Math.hypot(v1[0], v1[1], v1[2]) || 1;
    for (let j = i + 1; j < sEdges.length; j += 1) {
      const e2 = sEdges[j];
      const sharesOrMeets3d =
        distanceToSegment3D(e2.from, e1.from, e1.to) <= tol3d
        || distanceToSegment3D(e2.to, e1.from, e1.to) <= tol3d
        || distanceToSegment3D(e1.from, e2.from, e2.to) <= tol3d
        || distanceToSegment3D(e1.to, e2.from, e2.to) <= tol3d;
      if (!sharesOrMeets3d) continue;
      const v2 = [e2.to[0] - e2.from[0], e2.to[1] - e2.from[1], e2.to[2] - e2.from[2]] as PolyVec;
      const n2 = Math.hypot(v2[0], v2[1], v2[2]) || 1;
      const cos3d = clampValue(Math.abs((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (n1 * n2)), 0, 1);
      const deg3d = (Math.acos(cos3d) * 180) / Math.PI;
      if (deg3d < 12) continue; // 3D 本身就几乎平行/共线
      const d1x = e1.b.x - e1.a.x, d1y = e1.b.y - e1.a.y;
      const d2x = e2.b.x - e2.a.x, d2y = e2.b.y - e2.a.y;
      const m1 = Math.hypot(d1x, d1y), m2 = Math.hypot(d2x, d2y);
      if (m1 < 1 || m2 < 1) continue;
      const cos2d = clampValue(Math.abs((d1x * d2x + d1y * d2y) / (m1 * m2)), 0, 1);
      const deg2d = (Math.acos(cos2d) * 180) / Math.PI;
      if (deg2d < minEdgeAngleDeg) minEdgeAngleDeg = deg2d;
      if (deg2d < 18) score -= (18 - deg2d) ** 2 * 6;
      if (deg2d < 9) {
        score -= 420;
        if (overlaps.length < 4) overlaps.push(`棱 ${e1.label} 与 ${e2.label} 视角重叠`);
      }
    }
  }

  // 轻微偏好接近默认视角（默认已清晰时不必大幅旋转）
  score -= Math.abs(viewYaw) * 0.08 + Math.abs(viewPitch) * 0.14;
  return {
    viewYaw,
    viewPitch,
    score: Number(score.toFixed(2)),
    minVertexGap: Number(minVertexGap.toFixed(1)),
    minPointEdgeGap: Number(minPointEdgeGap.toFixed(1)),
    minEdgeAngleDeg: Number(minEdgeAngleDeg.toFixed(1)),
    overlaps,
  };
}

/** 自动搜索避免点压棱与棱重叠的最佳立体视角。 */
export function findBestPolyhedronView(spec: FigureSpec): {
  viewYaw: number;
  viewPitch: number;
  before: PolyhedronViewMetrics;
  after: PolyhedronViewMetrics;
  improved: boolean;
} {
  const before = evaluatePolyhedronView(spec);
  let best = evaluatePolyhedronView(spec, { viewYaw: 0, viewPitch: 0 });
  const pitches = [-10, 0, 12, 24];
  for (let yaw = -170; yaw <= 180; yaw += 10) {
    for (const pitch of pitches) {
      const candidate = evaluatePolyhedronView(spec, { viewYaw: yaw, viewPitch: pitch });
      if (candidate.score > best.score + 1e-6) best = candidate;
    }
  }
  // 在最优角度附近 ±5° 做一次细搜索
  for (const dy of [-5, 0, 5]) {
    for (const dp of [-4, 0, 4]) {
      const yaw = clampValue(best.viewYaw + dy, -180, 180);
      const pitch = clampValue(best.viewPitch + dp, -35, 45);
      const candidate = evaluatePolyhedronView(spec, { viewYaw: yaw, viewPitch: pitch });
      if (candidate.score > best.score + 1e-6) best = candidate;
    }
  }
  const improved = best.score > before.score + 5 || (before.overlaps.length > 0 && best.overlaps.length < before.overlaps.length);
  return {
    viewYaw: improved ? best.viewYaw : before.viewYaw,
    viewPitch: improved ? best.viewPitch : before.viewPitch,
    before,
    after: improved ? best : before,
    improved,
  };
}

/* ---------------------------------------------------------- 概率与统计图 */

function formatTickNum(value: number): string {
  if (!Number.isFinite(value)) return "";
  const rounded = Math.round(value * 10000) / 10000;
  return String(rounded);
}

function axisArrow(x: number, y: number, angle: number) {
  const size = 8;
  const left = angle + Math.PI * 0.82;
  const right = angle - Math.PI * 0.82;
  return `<path d="M${x.toFixed(1)} ${y.toFixed(1)} L${(x + size * Math.cos(left)).toFixed(1)} ${(y + size * Math.sin(left)).toFixed(1)} L${(x + size * Math.cos(right)).toFixed(1)} ${(y + size * Math.sin(right)).toFixed(1)} Z" fill="${INK}" />`;
}

function renderHistogram(chart: FigureChartSpec, width: number, height: number): string {
  const heights = (chart.heights ?? []).filter((v) => Number.isFinite(v) && v >= 0);
  const barCount = heights.length;
  if (!barCount) return "";
  const bins = Array.isArray(chart.bins) && chart.bins.length === barCount + 1
    ? chart.bins
    : Array.from({ length: barCount + 1 }, (_, i) => i * 10);
  const yLabels = Array.isArray(chart.yLabels) ? chart.yLabels : [];
  const barLabels = Array.isArray(chart.barLabels) ? chart.barLabels : [];
  const xLabel = chart.xLabel ?? "";
  const yLabel = chart.yLabel ?? "频率/组距";

  const leftPad = 62;
  const rightPad = xLabel ? Math.min(92, Math.max(46, xLabel.length * 9 + 18)) : 34;
  const topPad = 32;
  const bottomPad = 42;
  const originX = leftPad;
  const originY = height - bottomPad;
  const axisTopY = topPad;
  const axisRightX = width - 16;
  const plotLeft = originX + 18;
  const plotRight = Math.max(plotLeft + 80, width - rightPad);
  const plotW = plotRight - plotLeft;
  const plotH = Math.max(50, originY - axisTopY - 18);

  const minBin = bins[0];
  const maxBin = bins[bins.length - 1];
  const binSpan = Math.max(1e-6, maxBin - minBin);
  const maxH = Math.max(...heights, 1e-6);
  const toX = (b: number) => plotLeft + ((b - minBin) / binSpan) * plotW;
  const toY = (h: number) => originY - (h / maxH) * plotH;

  const parts: string[] = [];
  // 坐标轴（留出原点 O 左侧与下方一小段，符合人教版教材习惯）
  parts.push(line({ x: originX - 16, y: originY }, { x: axisRightX, y: originY }, false));
  parts.push(line({ x: originX, y: originY + 14 }, { x: originX, y: axisTopY }, false));
  parts.push(axisArrow(axisRightX, originY, 0));
  parts.push(axisArrow(originX, axisTopY, -Math.PI / 2));
  parts.push(label({ x: originX, y: originY }, "O", { x: -10, y: 12 }, 13));
  parts.push(`<text x="${(originX + 8).toFixed(1)}" y="${(axisTopY + 5).toFixed(1)}" font-family="${FONT}" font-size="12" fill="${INK}">${escapeXml(yLabel)}</text>`);
  if (xLabel) {
    parts.push(`<text x="${(axisRightX - 2).toFixed(1)}" y="${(originY + 28).toFixed(1)}" font-family="${FONT}" font-size="11.5" fill="${INK}" text-anchor="end">${escapeXml(xLabel)}</text>`);
  }

  // 先画横向虚线引线（从每根柱子顶部连到 y 轴），并按数值去重纵轴刻度
  const yTickEntries: Array<{ h: number; y: number; text: string; maxBarX: number }> = [];
  for (let i = 0; i < barCount; i += 1) {
    const h = heights[i];
    if (h <= 0) continue;
    const text = (yLabels[i] ?? "").trim() || formatTickNum(h);
    const barLeftX = toX(bins[i]);
    const existing = yTickEntries.find((entry) => Math.abs(entry.h - h) / maxH < 0.015 && entry.text === text);
    if (existing) {
      existing.maxBarX = Math.max(existing.maxBarX, barLeftX);
    } else {
      yTickEntries.push({ h, y: toY(h), text, maxBarX: barLeftX });
    }
  }
  for (const tick of yTickEntries) {
    parts.push(`<line x1="${originX.toFixed(1)}" y1="${tick.y.toFixed(1)}" x2="${tick.maxBarX.toFixed(1)}" y2="${tick.y.toFixed(1)}" stroke="${HIDDEN}" stroke-width="1" stroke-dasharray="3 3" />`);
  }

  // 柱体
  for (let i = 0; i < barCount; i += 1) {
    const x1 = toX(bins[i]);
    const x2 = toX(bins[i + 1]);
    const yTop = toY(heights[i]);
    const rectH = Math.max(0, originY - yTop);
    parts.push(`<rect x="${x1.toFixed(1)}" y="${yTop.toFixed(1)}" width="${Math.max(1, x2 - x1).toFixed(1)}" height="${rectH.toFixed(1)}" fill="#eef5fc" fill-opacity="0.45" stroke="${INK}" stroke-width="1.35" />`);
    const bLabel = (barLabels[i] ?? "").trim();
    if (bLabel) {
      parts.push(`<text x="${((x1 + x2) / 2).toFixed(1)}" y="${(yTop - 6).toFixed(1)}" font-family="${FONT}" font-size="11" fill="${INK}" text-anchor="middle">${escapeXml(bLabel)}</text>`);
    }
  }

  // 纵轴刻度文字（按 y 排序，若相邻太近微调避让）
  yTickEntries.sort((a, b) => a.y - b.y);
  let lastLabelY = -Infinity;
  for (const tick of yTickEntries) {
    const drawY = tick.y - lastLabelY < 13 ? lastLabelY + 13 : tick.y;
    lastLabelY = drawY;
    const isSymbolic = /^[a-zA-Z]$/.test(tick.text) || /[a-zA-Z]/.test(tick.text);
    parts.push(`<text x="${(originX - 6).toFixed(1)}" y="${(drawY + 4).toFixed(1)}" font-family="${FONT}" font-size="12"${isSymbolic ? ' font-style="italic"' : ""} fill="${INK}" text-anchor="end">${escapeXml(tick.text)}</text>`);
  }

  // 横轴组距刻度
  for (let i = 0; i < bins.length; i += 1) {
    const x = toX(bins[i]);
    parts.push(`<line x1="${x.toFixed(1)}" y1="${originY.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(originY + 4).toFixed(1)}" stroke="${INK}" stroke-width="1.1" />`);
    parts.push(`<text x="${x.toFixed(1)}" y="${(originY + 16).toFixed(1)}" font-family="${FONT}" font-size="11.5" fill="${INK}" text-anchor="middle">${escapeXml(formatTickNum(bins[i]))}</text>`);
  }

  return parts.join("");
}

function renderNormalChart(chart: FigureChartSpec, width: number, height: number): string {
  const mu = Number.isFinite(chart.mu) ? Number(chart.mu) : 0;
  const sigma = Number.isFinite(chart.sigma) && Number(chart.sigma) > 0 ? Number(chart.sigma) : 1;
  const xMin = mu - 3.6 * sigma;
  const xMax = mu + 3.6 * sigma;
  const padX = 34;
  const topPad = 28;
  const bottomPad = 42;
  const plotW = Math.max(80, width - padX * 2);
  const plotH = Math.max(60, height - topPad - bottomPad);
  const baseY = height - bottomPad;
  const toX = (x: number) => padX + ((x - xMin) / (xMax - xMin)) * plotW;
  const pdf = (x: number) => Math.exp(-0.5 * ((x - mu) / sigma) ** 2);
  const toY = (val: number) => baseY - val * plotH * 0.92;

  const parts: string[] = [];
  // 阴影区域
  if (Number.isFinite(chart.shadeFrom) || Number.isFinite(chart.shadeTo)) {
    const from = Math.max(xMin, Number.isFinite(chart.shadeFrom) ? Number(chart.shadeFrom) : xMin);
    const to = Math.min(xMax, Number.isFinite(chart.shadeTo) ? Number(chart.shadeTo) : xMax);
    if (to > from) {
      const steps = 80;
      const pts: string[] = [`M${toX(from).toFixed(1)} ${baseY.toFixed(1)}`];
      for (let i = 0; i <= steps; i += 1) {
        const x = from + ((to - from) * i) / steps;
        pts.push(`L${toX(x).toFixed(1)} ${toY(pdf(x)).toFixed(1)}`);
      }
      pts.push(`L${toX(to).toFixed(1)} ${baseY.toFixed(1)} Z`);
      parts.push(`<path d="${pts.join(" ")}" fill="${ACCENT}" fill-opacity="0.18" stroke="none" />`);
      if (from > xMin + 0.05 * sigma) parts.push(line({ x: toX(from), y: baseY }, { x: toX(from), y: toY(pdf(from)) }, true));
      if (to < xMax - 0.05 * sigma) parts.push(line({ x: toX(to), y: baseY }, { x: toX(to), y: toY(pdf(to)) }, true));
    }
  }

  // x 轴与钟形曲线
  parts.push(line({ x: padX - 8, y: baseY }, { x: width - padX + 12, y: baseY }, false));
  parts.push(axisArrow(width - padX + 12, baseY, 0));
  parts.push(`<text x="${(width - padX + 16).toFixed(1)}" y="${(baseY + 4).toFixed(1)}" font-family="${FONT}" font-size="13" font-style="italic" fill="${INK}">${escapeXml(chart.xLabel || "x")}</text>`);

  const curvePts: string[] = [];
  for (let i = 0; i <= 160; i += 1) {
    const x = xMin + ((xMax - xMin) * i) / 160;
    curvePts.push(`${i === 0 ? "M" : "L"}${toX(x).toFixed(1)} ${toY(pdf(x)).toFixed(1)}`);
  }
  parts.push(`<path d="${curvePts.join(" ")}" fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-linecap="round" />`);

  // 对称轴 x = μ
  parts.push(line({ x: toX(mu), y: baseY }, { x: toX(mu), y: toY(1) - 6 }, true));

  const ticks = Array.isArray(chart.xTicks) && chart.xTicks.length
    ? chart.xTicks
    : [
        { x: mu - sigma, label: mu === 0 && sigma === 1 ? "μ-σ" : formatTickNum(mu - sigma) },
        { x: mu, label: mu === 0 && sigma === 1 ? "μ" : formatTickNum(mu) },
        { x: mu + sigma, label: mu === 0 && sigma === 1 ? "μ+σ" : formatTickNum(mu + sigma) },
      ];
  for (const tick of ticks.slice(0, 8)) {
    if (!Number.isFinite(tick.x) || tick.x < xMin || tick.x > xMax) continue;
    const tx = toX(tick.x);
    parts.push(`<line x1="${tx.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(baseY + 4).toFixed(1)}" stroke="${INK}" stroke-width="1.1" />`);
    parts.push(`<text x="${tx.toFixed(1)}" y="${(baseY + 18).toFixed(1)}" font-family="${FONT}" font-size="12" fill="${INK}" text-anchor="middle">${escapeXml(tick.label)}</text>`);
  }
  return parts.join("");
}

function renderScatterChart(chart: FigureChartSpec, width: number, height: number): string {
  const pts = (chart.dataPoints ?? []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) return "";
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const padValX = Math.max(0.5, (maxX - minX) * 0.18);
  const padValY = Math.max(0.5, (maxY - minY) * 0.18);
  const x0 = minX >= 0 && minX < (maxX - minX || 1) * 0.5 ? 0 : minX - padValX;
  const y0 = minY >= 0 && minY < (maxY - minY || 1) * 0.5 ? 0 : minY - padValY;
  const x1 = maxX + padValX;
  const y1 = maxY + padValY;

  const leftPad = 52, rightPad = 32, topPad = 28, bottomPad = 38;
  const plotW = Math.max(80, width - leftPad - rightPad);
  const plotH = Math.max(60, height - topPad - bottomPad);
  const toX = (x: number) => leftPad + ((x - x0) / Math.max(1e-6, x1 - x0)) * plotW;
  const toY = (y: number) => height - bottomPad - ((y - y0) / Math.max(1e-6, y1 - y0)) * plotH;

  const parts: string[] = [];
  const originY = height - bottomPad;
  parts.push(line({ x: leftPad - 10, y: originY }, { x: width - rightPad + 12, y: originY }, false));
  parts.push(line({ x: leftPad, y: originY + 10 }, { x: leftPad, y: topPad - 6 }, false));
  parts.push(axisArrow(width - rightPad + 12, originY, 0));
  parts.push(axisArrow(leftPad, topPad - 6, -Math.PI / 2));
  parts.push(`<text x="${(width - rightPad + 14).toFixed(1)}" y="${(originY + 4).toFixed(1)}" font-family="${FONT}" font-size="12" font-style="italic" fill="${INK}">${escapeXml(chart.xLabel || "x")}</text>`);
  parts.push(`<text x="${(leftPad + 8).toFixed(1)}" y="${(topPad - 2).toFixed(1)}" font-family="${FONT}" font-size="12" font-style="italic" fill="${INK}">${escapeXml(chart.yLabel || "y")}</text>`);

  // 回归直线（可选手动或自动最小二乘）
  let reg = chart.regression;
  if (!reg && chart.showRegression && pts.length >= 2) {
    const mx = xs.reduce((a, b) => a + b, 0) / pts.length;
    const my = ys.reduce((a, b) => a + b, 0) / pts.length;
    const num = pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
    const den = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0);
    if (den > 1e-9) {
      const slope = num / den;
      reg = { slope, intercept: my - slope * mx };
    }
  }
  if (reg && Number.isFinite(reg.slope) && Number.isFinite(reg.intercept)) {
    const rx1 = minX - padValX * 0.4;
    const rx2 = maxX + padValX * 0.4;
    const ry1 = reg.slope * rx1 + reg.intercept;
    const ry2 = reg.slope * rx2 + reg.intercept;
    parts.push(`<line x1="${toX(rx1).toFixed(1)}" y1="${clampValue(toY(ry1), topPad, originY).toFixed(1)}" x2="${toX(rx2).toFixed(1)}" y2="${clampValue(toY(ry2), topPad, originY).toFixed(1)}" stroke="${ACCENT}" stroke-width="1.5" stroke-dasharray="6 4" />`);
  }

  for (const p of pts.slice(0, 40)) {
    const sx = toX(p.x), sy = toY(p.y);
    parts.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="3.2" fill="${ACCENT}" />`);
    if (p.label) parts.push(label({ x: sx, y: sy }, p.label, { x: 8, y: -8 }, 11));
  }
  return parts.join("");
}

function renderBarOrLineChart(chart: FigureChartSpec, isLine: boolean, width: number, height: number): string {
  const values = (chart.values ?? []).filter((v) => Number.isFinite(v));
  if (!values.length) return "";
  const categories = Array.isArray(chart.categories) && chart.categories.length === values.length
    ? chart.categories
    : values.map((_, i) => String(i + 1));
  const valueLabels = Array.isArray(chart.valueLabels) ? chart.valueLabels : [];
  const leftPad = 52, rightPad = 28, topPad = 30, bottomPad = 40;
  const originY = height - bottomPad;
  const plotW = Math.max(80, width - leftPad - rightPad);
  const plotH = Math.max(50, originY - topPad - 12);
  const maxV = Math.max(...values.map(Math.abs), 1e-6);

  const parts: string[] = [];
  parts.push(line({ x: leftPad - 10, y: originY }, { x: width - rightPad + 10, y: originY }, false));
  parts.push(line({ x: leftPad, y: originY + 10 }, { x: leftPad, y: topPad - 4 }, false));
  parts.push(axisArrow(width - rightPad + 10, originY, 0));
  parts.push(axisArrow(leftPad, topPad - 4, -Math.PI / 2));
  if (chart.yLabel) parts.push(`<text x="${(leftPad + 8).toFixed(1)}" y="${(topPad + 2).toFixed(1)}" font-family="${FONT}" font-size="11.5" fill="${INK}">${escapeXml(chart.yLabel)}</text>`);
  if (chart.xLabel) parts.push(`<text x="${(width - rightPad + 4).toFixed(1)}" y="${(originY + 28).toFixed(1)}" font-family="${FONT}" font-size="11.5" fill="${INK}" text-anchor="end">${escapeXml(chart.xLabel)}</text>`);

  const stepW = plotW / values.length;
  const linePts: Point[] = [];
  for (let i = 0; i < values.length; i += 1) {
    const cx = leftPad + stepW * (i + 0.5);
    const y = originY - (Math.max(0, values[i]) / maxV) * plotH;
    linePts.push({ x: cx, y });
    const vText = (valueLabels[i] ?? "").trim() || formatTickNum(values[i]);
    if (!isLine) {
      const bw = Math.min(38, stepW * 0.56);
      parts.push(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, originY - y).toFixed(1)}" fill="#e6f2fc" stroke="${INK}" stroke-width="1.3" />`);
    }
    parts.push(`<text x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" font-family="${FONT}" font-size="11" fill="${INK}" text-anchor="middle">${escapeXml(vText)}</text>`);
    parts.push(`<text x="${cx.toFixed(1)}" y="${(originY + 16).toFixed(1)}" font-family="${FONT}" font-size="11.5" fill="${INK}" text-anchor="middle">${escapeXml(categories[i])}</text>`);
  }
  if (isLine && linePts.length) {
    const d = linePts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
    parts.push(`<path d="${d}" fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />`);
    for (const p of linePts) parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="${ACCENT}" stroke="#ffffff" stroke-width="1" />`);
  }
  return parts.join("");
}

function renderVennChart(chart: FigureChartSpec, width: number, height: number): string {
  const sets = Array.isArray(chart.sets) && chart.sets.length >= 2 ? chart.sets.slice(0, 3) : ["A", "B"];
  const regions = Array.isArray(chart.regions) ? chart.regions : [];
  const universe = (chart.universe ?? "Ω").trim() || "Ω";
  const pad = 22;
  const cx = width / 2;
  const cy = height / 2 + 4;
  const parts: string[] = [];

  parts.push(`<rect x="${pad}" y="${pad - 4}" width="${width - pad * 2}" height="${height - pad * 2 + 4}" rx="6" fill="#fafcfe" stroke="${INK}" stroke-width="1.3" />`);
  parts.push(`<text x="${width - pad - 12}" y="${pad + 14}" font-family="${FONT}" font-size="14" font-style="italic" fill="${INK}" text-anchor="end">${escapeXml(universe)}</text>`);

  if (sets.length === 2) {
    const r = Math.min(width, height) * 0.27;
    const dx = r * 0.58;
    parts.push(`<circle cx="${(cx - dx).toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${ACCENT}" fill-opacity="0.09" stroke="${INK}" stroke-width="1.4" />`);
    parts.push(`<circle cx="${(cx + dx).toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${ACCENT}" fill-opacity="0.09" stroke="${INK}" stroke-width="1.4" />`);
    parts.push(label({ x: cx - dx - r * 0.58, y: cy - r * 0.85 }, sets[0], { x: 0, y: 0 }, 15));
    parts.push(label({ x: cx + dx + r * 0.58, y: cy - r * 0.85 }, sets[1], { x: 0, y: 0 }, 15));
    const coords: Point[] = [
      { x: cx - dx - r * 0.22, y: cy },
      { x: cx, y: cy },
      { x: cx + dx + r * 0.22, y: cy },
      { x: pad + 26, y: height - pad - 14 },
    ];
    regions.slice(0, 4).forEach((text, i) => {
      if (text) parts.push(`<text x="${coords[i].x.toFixed(1)}" y="${(coords[i].y + 4).toFixed(1)}" font-family="${FONT}" font-size="12.5" fill="${INK}" text-anchor="middle">${escapeXml(text)}</text>`);
    });
  } else {
    const r = Math.min(width, height) * 0.24;
    const d = r * 0.56;
    const centers: Point[] = [
      { x: cx - d, y: cy - d * 0.48 },
      { x: cx + d, y: cy - d * 0.48 },
      { x: cx, y: cy + d * 0.68 },
    ];
    const labelPos: Point[] = [
      { x: centers[0].x - r * 0.88, y: centers[0].y - r * 0.65 },
      { x: centers[1].x + r * 0.88, y: centers[1].y - r * 0.65 },
      { x: centers[2].x + r * 0.92, y: centers[2].y + r * 0.72 },
    ];
    centers.forEach((c, i) => {
      parts.push(`<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${ACCENT}" fill-opacity="0.08" stroke="${INK}" stroke-width="1.35" />`);
      parts.push(label(labelPos[i], sets[i], { x: 0, y: 0 }, 14));
    });
    const rCoords: Point[] = [
      { x: centers[0].x - d * 0.45, y: centers[0].y - d * 0.15 },
      { x: centers[1].x + d * 0.45, y: centers[1].y - d * 0.15 },
      { x: centers[2].x, y: centers[2].y + d * 0.5 },
      { x: cx, y: centers[0].y - d * 0.22 },
      { x: cx - d * 0.52, y: cy + d * 0.16 },
      { x: cx + d * 0.52, y: cy + d * 0.16 },
      { x: cx, y: cy },
      { x: pad + 26, y: height - pad - 14 },
    ];
    regions.slice(0, 8).forEach((text, i) => {
      if (text) parts.push(`<text x="${rCoords[i].x.toFixed(1)}" y="${(rCoords[i].y + 4).toFixed(1)}" font-family="${FONT}" font-size="11.5" fill="${INK}" text-anchor="middle">${escapeXml(text)}</text>`);
    });
  }
  return parts.join("");
}

function renderChart(spec: FigureSpec, width: number, height: number): string {
  const variant = ["histogram", "normal", "scatter", "bar", "line", "venn"].includes(spec.variant ?? "")
    ? (spec.variant as string)
    : "histogram";
  const chart = spec.chart ?? {};
  if (variant === "normal") return renderNormalChart(chart, width, height);
  if (variant === "scatter") return renderScatterChart(chart, width, height);
  if (variant === "bar") return renderBarOrLineChart(chart, false, width, height);
  if (variant === "line") return renderBarOrLineChart(chart, true, width, height);
  if (variant === "venn") return renderVennChart(chart, width, height);
  return renderHistogram(chart, width, height);
}

/* ------------------------------------------------------------------ 入口 */

const renderers: Record<FigureTemplate, (spec: FigureSpec, width: number, height: number) => string> = {
  cuboid: renderCuboid,
  pyramid: renderPyramid,
  triangle: renderTriangle,
  axes: renderAxes,
  conic: renderConic,
  solid: renderSolid,
  polyhedron: renderPolyhedron,
  chart: renderChart,
};

export const figureTemplateNames: FigureTemplate[] = ["cuboid", "pyramid", "triangle", "axes", "conic", "solid", "polyhedron", "chart"];

export function renderFigureSvg(spec: FigureSpec): RenderedFigure {
  const polyhedron = spec.template === "polyhedron";
  const isChart = spec.template === "chart";
  const width = Math.round(spec.width && spec.width > 80 ? spec.width : polyhedron ? 420 : isChart ? 420 : 360);
  const height = Math.round(spec.height && spec.height > 60 ? spec.height : polyhedron ? 360 : isChart ? 270 : 240);
  const renderer = renderers[spec.template] ?? renderers.cuboid;
  const captionText = spec.caption && spec.caption.length > 30 ? `${spec.caption.slice(0, 29)}…` : spec.caption;
  // 图注单独占底部一条带，主体按去掉图注带后的高度排版，避免字母和图注叠在一起。
  const captionBand = captionText ? 20 : 0;
  const body = renderer(spec, width, Math.max(40, height - captionBand));
  const caption = captionText
    ? `<text x="${width / 2}" y="${height - 5}" font-family="${FONT}" font-size="11" fill="${HIDDEN}" text-anchor="middle">${escapeXml(captionText)}</text>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img"><rect width="${width}" height="${height}" fill="#ffffff" />${body}${caption}</svg>`;
  return { svg, width, height };
}

/** 把模型/用户给的原始对象收敛成可渲染的 spec：未知模板降级、数值夹到安全区间。 */
export function normalizeFigureSpec(raw: unknown): FigureSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<FigureSpec>;
  const template = figureTemplateNames.includes(value.template as FigureTemplate) ? value.template as FigureTemplate : null;
  if (!template) return null;
  const params: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value.params ?? {})) {
    const numeric = typeof entry === "number" ? entry : Number(entry);
    if (Number.isFinite(numeric)) params[key] = Math.max(-1000, Math.min(1000, numeric));
  }
  const labels = Array.isArray(value.labels)
    ? value.labels.slice(0, 12).map((item) => String(item ?? "").slice(0, 8))
    : [];
  // 多面体把全部顶点/棱都放进 spacePoints / spaceSegments，上限需要比 cuboid 的辅助点宽松。
  const pointCap = template === "polyhedron" ? 64 : 20;
  const segmentCap = template === "polyhedron" ? 160 : 20;
  const spacePoints = Array.isArray(value.spacePoints)
    ? value.spacePoints.slice(0, pointCap).map((point, index) => {
      const entry = point as unknown as SpacePoint;
      return {
        id: String(entry?.id ?? `P${index + 1}`).slice(0, 6),
        x: Number.isFinite(Number(entry?.x)) ? Math.max(-1000, Math.min(1000, Number(entry.x))) : 0,
        y: Number.isFinite(Number(entry?.y)) ? Math.max(-1000, Math.min(1000, Number(entry.y))) : 0,
        z: Number.isFinite(Number(entry?.z)) ? Math.max(-1000, Math.min(1000, Number(entry.z))) : 0,
        label: typeof entry?.label === "string" ? entry.label.slice(0, 8) : String(entry?.id ?? "").slice(0, 8) || undefined,
      };
    })
    : undefined;
  // 棱端点一般是 [x,y,z]；也兼容直接写顶点 id（如 from:"A"），解析成坐标后统一存储。
  const pointByRef = new Map<string, [number, number, number]>();
  for (const point of spacePoints ?? []) {
    const coords: [number, number, number] = [point.x, point.y, point.z];
    if (point.id) pointByRef.set(point.id, coords);
    if (point.label) pointByRef.set(point.label, coords);
  }
  const resolveSegmentEnd = (raw: unknown): [number, number, number] | null => {
    if (typeof raw === "string") {
      const key = raw.trim();
      const hit = pointByRef.get(key) ?? pointByRef.get(key.slice(0, 6));
      return hit ? [hit[0], hit[1], hit[2]] : null;
    }
    if (!Array.isArray(raw)) return null;
    const values = [Number(raw[0]), Number(raw[1]), Number(raw[2] ?? 0)];
    return values.every(Number.isFinite) ? values as [number, number, number] : null;
  };
  const spaceSegments = Array.isArray(value.spaceSegments)
    ? value.spaceSegments.slice(0, segmentCap).map((segment): SpaceSegment | null => {
      const entry = segment as unknown as { from?: unknown; to?: unknown; hidden?: unknown; auxiliary?: unknown };
      const from = resolveSegmentEnd(entry?.from);
      const to = resolveSegmentEnd(entry?.to);
      if (!from || !to) return null;
      return { from, to, hidden: Boolean(entry?.hidden), auxiliary: Boolean(entry?.auxiliary) };
    }).filter((segment): segment is SpaceSegment => segment !== null)
    : undefined;
  const rawYaw = typeof value.viewYaw === "number" ? value.viewYaw : Number(value.viewYaw);
  const rawPitch = typeof value.viewPitch === "number" ? value.viewPitch : Number(value.viewPitch);
  const rawRoll = typeof value.viewRoll === "number" ? value.viewRoll : Number(value.viewRoll);
  const viewYaw = Number.isFinite(rawYaw) && Math.abs(rawYaw) > 1e-4 ? Math.max(-180, Math.min(180, Math.round(rawYaw))) : undefined;
  const viewPitch = Number.isFinite(rawPitch) && Math.abs(rawPitch) > 1e-4 ? Math.max(-35, Math.min(45, Math.round(rawPitch))) : undefined;
  const viewRoll = Number.isFinite(rawRoll) && Math.abs(rawRoll) > 1e-4 ? Math.max(-180, Math.min(180, Math.round(rawRoll))) : undefined;
  const viewFlipX = value.viewFlipX === true ? true : undefined;
  const curves = Array.isArray(value.curves)
    ? value.curves.slice(0, 8).map((curve): FigureCurve | null => {
      const entry = curve as unknown as Partial<FigureCurve>;
      if (entry?.kind === "circle") {
        const cx = Number(entry.cx ?? 0);
        const cy = Number(entry.cy ?? 0);
        const r = Math.abs(Number(entry.r ?? 0));
        if (![cx, cy, r].every(Number.isFinite) || r <= 0) return null;
        return {
          kind: "circle",
          cx: Math.max(-1000, Math.min(1000, cx)),
          cy: Math.max(-1000, Math.min(1000, cy)),
          r: Math.min(1000, r),
          label: typeof entry.label === "string" ? entry.label.slice(0, 24) : undefined,
          dashed: Boolean(entry.dashed) || undefined,
        };
      }
      const expr = typeof entry?.expr === "string" ? entry.expr.trim().slice(0, 120) : "";
      if (!expr) return null;
      const xMin = entry?.xMin !== undefined && Number.isFinite(Number(entry.xMin)) ? Math.max(-1000, Math.min(1000, Number(entry.xMin))) : undefined;
      const xMax = entry?.xMax !== undefined && Number.isFinite(Number(entry.xMax)) ? Math.max(-1000, Math.min(1000, Number(entry.xMax))) : undefined;
      return {
        kind: "function",
        expr,
        xMin,
        xMax,
        label: typeof entry?.label === "string" ? entry.label.slice(0, 24) : undefined,
        dashed: Boolean(entry?.dashed) || undefined,
      };
    }).filter((item): item is FigureCurve => item !== null)
    : undefined;
  let normalizedVariant = typeof value.variant === "string" ? value.variant.slice(0, 20) : undefined;
  if (template === "conic" && normalizedVariant) {
    if (normalizedVariant === "ellipse_y") { normalizedVariant = "ellipse"; params.vertical = 1; }
    else if (normalizedVariant === "hyperbola_y") { normalizedVariant = "hyperbola"; params.vertical = 1; }
    else if (normalizedVariant === "parabola_left") { normalizedVariant = "parabola"; params.opening = 1; }
    else if (normalizedVariant === "parabola_up") { normalizedVariant = "parabola"; params.opening = 2; }
    else if (normalizedVariant === "parabola_down") { normalizedVariant = "parabola"; params.opening = 3; }
  }
  let chartSpec: FigureChartSpec | undefined;
  if (template === "chart" && value.chart && typeof value.chart === "object") {
    const rawChart = value.chart as Record<string, unknown>;
    const numArr = (arr: unknown, cap = 24) =>
      Array.isArray(arr) ? arr.slice(0, cap).map(Number).filter(Number.isFinite) : undefined;
    const strArr = (arr: unknown, cap = 24) =>
      Array.isArray(arr) ? arr.slice(0, cap).map((item) => String(item ?? "").slice(0, 20)) : undefined;
    const xTicks = Array.isArray(rawChart.xTicks)
      ? rawChart.xTicks.slice(0, 10).map((t) => {
        const entry = t as { x?: unknown; label?: unknown };
        const x = Number(entry?.x);
        return Number.isFinite(x) ? { x, label: String(entry?.label ?? formatTickNum(x)).slice(0, 16) } : null;
      }).filter((item): item is { x: number; label: string } => item !== null)
      : undefined;
    const dataPoints = Array.isArray(rawChart.dataPoints)
      ? rawChart.dataPoints.slice(0, 40).map((p) => {
        const entry = p as { x?: unknown; y?: unknown; label?: unknown };
        const x = Number(entry?.x), y = Number(entry?.y);
        return Number.isFinite(x) && Number.isFinite(y)
          ? { x, y, label: typeof entry?.label === "string" ? entry.label.slice(0, 12) : undefined }
          : null;
      }).filter((item): item is { x: number; y: number; label: string | undefined } => item !== null)
      : undefined;
    const rawReg = rawChart.regression && typeof rawChart.regression === "object" ? rawChart.regression as { slope?: unknown; intercept?: unknown; label?: unknown } : null;
    const regression = rawReg && Number.isFinite(Number(rawReg.slope)) && Number.isFinite(Number(rawReg.intercept))
      ? { slope: Number(rawReg.slope), intercept: Number(rawReg.intercept), label: typeof rawReg.label === "string" ? rawReg.label.slice(0, 24) : undefined }
      : undefined;
    chartSpec = {
      xLabel: typeof rawChart.xLabel === "string" ? rawChart.xLabel.slice(0, 24) : undefined,
      yLabel: typeof rawChart.yLabel === "string" ? rawChart.yLabel.slice(0, 24) : undefined,
      bins: numArr(rawChart.bins, 20),
      heights: numArr(rawChart.heights, 20),
      yLabels: strArr(rawChart.yLabels, 20),
      barLabels: strArr(rawChart.barLabels, 20),
      categories: strArr(rawChart.categories, 16),
      values: numArr(rawChart.values, 16),
      valueLabels: strArr(rawChart.valueLabels, 16),
      mu: rawChart.mu !== undefined && Number.isFinite(Number(rawChart.mu)) ? Number(rawChart.mu) : undefined,
      sigma: rawChart.sigma !== undefined && Number.isFinite(Number(rawChart.sigma)) && Number(rawChart.sigma) > 0 ? Number(rawChart.sigma) : undefined,
      shadeFrom: rawChart.shadeFrom !== undefined && Number.isFinite(Number(rawChart.shadeFrom)) ? Number(rawChart.shadeFrom) : undefined,
      shadeTo: rawChart.shadeTo !== undefined && Number.isFinite(Number(rawChart.shadeTo)) ? Number(rawChart.shadeTo) : undefined,
      xTicks: xTicks?.length ? xTicks : undefined,
      dataPoints: dataPoints?.length ? dataPoints : undefined,
      showRegression: rawChart.showRegression === true ? true : undefined,
      regression,
      sets: strArr(rawChart.sets, 3),
      universe: typeof rawChart.universe === "string" ? rawChart.universe.slice(0, 8) : undefined,
      regions: strArr(rawChart.regions, 8),
    };
  }
  return {
    template,
    labels,
    params,
    variant: normalizedVariant,
    points: Array.isArray(value.points)
      ? value.points.slice(0, 12).map((point, index) => {
        const entry = point as unknown as FigurePoint;
        const x = Number(entry?.x);
        const y = Number(entry?.y);
        return {
          id: String(entry?.id ?? `P${index + 1}`).slice(0, 6),
          x: Number.isFinite(x) ? Math.max(-1000, Math.min(1000, x)) : 0,
          y: Number.isFinite(y) ? Math.max(-1000, Math.min(1000, y)) : 0,
          label: typeof entry?.label === "string" ? entry.label.slice(0, 8) : String(entry?.id ?? "").slice(0, 8) || undefined,
        };
      }).filter((point) => point.id)
      : undefined,
    segments: Array.isArray(value.segments)
      ? value.segments.slice(0, 16).map((segment) => {
        const entry = segment as unknown as FigureSegment;
        return { from: String(entry?.from ?? "").slice(0, 6), to: String(entry?.to ?? "").slice(0, 6), dashed: Boolean(entry?.dashed) };
      }).filter((segment) => segment.from && segment.to)
      : undefined,
    curves: curves?.length ? curves : undefined,
    chart: chartSpec,
    showHidden: value.showHidden !== false,
    caption: typeof value.caption === "string" ? value.caption.slice(0, 80) : undefined,
    width: typeof value.width === "number" ? value.width : undefined,
    height: typeof value.height === "number" ? value.height : undefined,
    spacePoints,
    spaceSegments,
    spacePolygons: Array.isArray(value.spacePolygons)
      ? value.spacePolygons.slice(0, 8).map((polygon) => {
        const entry = polygon as unknown as SpacePolygon;
        return {
          points: Array.isArray(entry?.points) ? entry.points.slice(0, 20).map((point) => {
            const values = Array.isArray(point) ? point.slice(0, 3).map(Number) : [0, 0, 0];
            return values as [number, number, number];
          }) : [],
          label: typeof entry?.label === "string" ? entry.label.slice(0, 8) : undefined,
        };
      })
      : undefined,
    viewYaw,
    viewPitch,
    viewRoll,
    viewFlipX,
  };
}

/** 给模型看的能力清单：告诉它只在这几类里选，选不上就放弃（不要硬凑）。 */
export function figureTemplateCatalog() {
  return [
    "cuboid 长方体/正方体：params{w:长, d:宽, h:高}，labels 按 A,B,C,D,A₁,B₁,C₁,D₁ 顺序",
    "pyramid 棱锥/四面体：params{sides:底面边数3-6, r:底面半径, h:高}，labels 第一个是顶点再跟底面顶点",
    "triangle 平面三角形：params{a:BC长, b:CA长, c:AB长, showSideLengths:0或1}，labels 为 A,B,C",
    "axes 平面直角坐标系与函数图象/圆/直线：params{xMin,xMax,yMin,yMax}，labels 留空；curves 放函数曲线或圆，函数写 {kind:'function', expr:'sin(1.5*x + 0.5)', xMin:-2.5, xMax:2.5}（支持 sin/cos/tan/exp/ln/log/sqrt/abs/pi/e/^，含未知参数 ω/φ/a/k 时必须结合原图代具体数值，切勿留空或写裸字母），圆写 {kind:'circle', cx:0, cy:0, r:2}；points 放图上标注的点 [{id:'A',x:-0.8,y:0},{id:'B',x:0.4,y:0.9},{id:'C',x:1.6,y:0.5}]；segments 放点间连线或虚线 [{from:'A',to:'C',dashed:false}]",
    "solid 旋转体/台体：variant 取 cylinder(圆柱)/cone(圆锥)/frustum(圆台)/sphere(球)/prismfrustum(棱台)；params{r:下底半径, r2:上底半径(仅圆台/棱台), h:高, showInsphere:1 画内接球}",
    "polyhedron 任意多面体/楔形/非标准棱柱（底面平行四边形 + 顶边 PQ、ABCDPQ 等多顶点立体，或任何套不进长方体/棱锥/旋转体的立体；不要硬套 pyramid/cuboid/solid）：spacePoints 列出全部顶点 [{id:'A',x:数值,y:数值,z:数值,label:'A'},...]（标签取 label，缺省用 id）；spaceSegments 列出全部棱 [{from:[x,y,z],to:[x,y,z],hidden:true/false,auxiliary:true/false}]；坐标约定 x 向右、y 向纸面后方、z 向上、底面 z=0。被遮挡的棱 hidden:true（深色虚线；showHidden:false 时不画）；题目给出的辅助线（如 MD、高、垂线）hidden:true 且 auxiliary:true（略浅虚线，始终保留）；可见棱不写 hidden。from/to 也可直接写顶点 id（如 from:'A',to:'B'）。labels/params 对 polyhedron 不需要，图注用 caption",
    "conic 圆锥曲线：variant 取 ellipse/hyperbola/parabola；椭圆与双曲线用 params{a,b}（a 半长轴/实半轴、b 半短轴/虚半轴，焦点在 y 轴时加 vertical:1），抛物线用 params{p}（默认开口向右 y²=2px；opening:1 开口向左 y²=-2px，opening:2 开口向上 x²=2py，opening:3 开口向下 x²=-2py）；可选 params{showFoci:1/0, showAsymptotes:1/0, showDirectrix:1/0}；labels 前两个是焦点（如 F₁,F₂）。图上有额外点（P、Q）时用 points:[{id:P,x:数值,y:数值}]，坐标取图中坐标系里的真实值；点之间的连线用 segments:[{from:P,to:F1}]。注意：segments 里焦点一律写 F1、F2，虚线加 dashed:true",
    "chart 概率与统计图（频率分布直方图、正态分布密度曲线、散点图/回归直线、条形图、折线图、韦恩图；params/labels 留空，数据全部写在 chart 字段里）：",
    "  · variant=\"histogram\"（频率分布直方图）：chart{xLabel:'红灯等待时间/秒', yLabel:'频率/组距', bins:[55,65,75,85,95,105], heights:[0.01,0.025,0.035,0.02,0.01], yLabels:['0.01','0.025','a','0.02','0.01']}。若纵轴有字母如 a/2a，heights 必须按总面积=1（Σheight×组距=1）或原图比例填具体正数，yLabels 对应位置写字母 'a'！",
    "  · variant=\"normal\"（正态分布密度曲线）：chart{mu:110, sigma:10, shadeFrom:100, shadeTo:120, xTicks:[{x:100,label:'100'},{x:110,label:'110'},{x:120,label:'120'}], xLabel:'x'}",
    "  · variant=\"scatter\"（散点图与回归直线）：chart{xLabel:'x', yLabel:'y', dataPoints:[{x:1,y:2},{x:2,y:3.8},...], showRegression:true}",
    "  · variant=\"bar\" 或 \"line\"（条形图/折线图）：chart{xLabel:'类别', yLabel:'频数', categories:['A','B','C'], values:[12,25,18], valueLabels:['12','25','18']}",
    "  · variant=\"venn\"（韦恩图/集合事件关系）：chart{universe:'Ω', sets:['A','B'], regions:['0.3','0.2','0.4','0.1']}",
  ].join("\n");
}
