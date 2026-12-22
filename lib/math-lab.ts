import { evaluateMathExpression } from "./figure-vector.ts";

export type MathLabModule = "function" | "conic" | "solid3d" | "trig_vector" | "hidden_circle" | "prob_stats";
export type ConicKind = "ellipse" | "hyperbola" | "parabola";
export type SolidKind = "cube" | "pyramid" | "prism" | "tetrahedron" | "cone" | "corner_pyramid";
export type Vec3 = [number, number, number];

export function evaluateParamExpr(
  rawExpr: string,
  x: number,
  params: Record<string, number> = {}
): number {
  const trimmed = rawExpr.trim();
  if (!trimmed) return Number.NaN;
  // Replace single-letter parameter identifiers safely without touching function names like sin/cos/tan/exp/ln/abs/sqrt/pi
  const substituted = trimmed.replace(/\b([a-zA-Z]+)\b/g, (token) => {
    if (token === "x" || token === "X") return token;
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      const val = params[token];
      if (Number.isFinite(val)) return `(${val})`;
    }
    return token;
  });
  return evaluateMathExpression(substituted, x);
}

export function numericalDerivative(fn: (x: number) => number, x: number, h = 1e-4): number {
  const y1 = fn(x + h);
  const y0 = fn(x - h);
  if (!Number.isFinite(y1) || !Number.isFinite(y0)) return Number.NaN;
  return (y1 - y0) / (2 * h);
}

export function simpsonIntegral(
  fn: (x: number) => number,
  x1: number,
  x2: number,
  steps = 80
): number {
  if (!Number.isFinite(x1) || !Number.isFinite(x2) || x1 === x2) return 0;
  const sign = x2 < x1 ? -1 : 1;
  const a = Math.min(x1, x2);
  const b = Math.max(x1, x2);
  const n = steps % 2 === 0 ? steps : steps + 1;
  const h = (b - a) / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const y = fn(a + i * h);
    if (!Number.isFinite(y)) return Number.NaN;
    const weight = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += weight * y;
  }
  return sign * ((h / 3) * sum);
}

export type ConicMetrics = {
  kind: ConicKind;
  a: number;
  b: number;
  c: number;
  p: number;
  e: number;
  point: [number, number];
  f1: [number, number];
  f2: [number, number] | null;
  directrixX: number | null;
  pf1: number;
  pf2: number | null;
  footH: [number, number] | null;
  focalTriangleArea: number | null;
};

export function conicPointAndMetrics(
  kind: ConicKind,
  rawA: number,
  rawB: number,
  rawP: number,
  theta: number
): ConicMetrics {
  const a = Math.max(0.5, rawA);
  const b = Math.max(0.5, rawB);
  const p = Math.max(0.4, rawP);

  if (kind === "ellipse") {
    const major = Math.max(a, b);
    const minor = Math.min(a, b);
    const c = Math.sqrt(Math.max(0, major * major - minor * minor));
    const e = c / major;
    const px = a * Math.cos(theta);
    const py = b * Math.sin(theta);
    const horizontal = a >= b;
    const f1: [number, number] = horizontal ? [-c, 0] : [0, -c];
    const f2: [number, number] = horizontal ? [c, 0] : [0, c];
    const pf1 = Math.hypot(px - f1[0], py - f1[1]);
    const pf2 = Math.hypot(px - f2[0], py - f2[1]);
    const area = horizontal ? c * Math.abs(py) : c * Math.abs(px);
    return {
      kind,
      a,
      b,
      c,
      p,
      e,
      point: [px, py],
      f1,
      f2,
      directrixX: null,
      pf1,
      pf2,
      footH: null,
      focalTriangleArea: area,
    };
  }

  if (kind === "hyperbola") {
    const c = Math.hypot(a, b);
    const e = c / a;
    const branch = Math.cos(theta) >= 0 ? 1 : -1;
    const u = Math.sin(theta) * 1.45;
    const px = branch * a * Math.cosh(u);
    const py = b * Math.sinh(u);
    const f1: [number, number] = [-c, 0];
    const f2: [number, number] = [c, 0];
    const pf1 = Math.hypot(px - f1[0], py - f1[1]);
    const pf2 = Math.hypot(px - f2[0], py - f2[1]);
    return {
      kind,
      a,
      b,
      c,
      p,
      e,
      point: [px, py],
      f1,
      f2,
      directrixX: null,
      pf1,
      pf2,
      footH: null,
      focalTriangleArea: c * Math.abs(py),
    };
  }

  // parabola: y^2 = 2px
  const py = Math.sin(theta) * Math.max(3.6, p * 2.2);
  const px = (py * py) / (2 * p);
  const f1: [number, number] = [p / 2, 0];
  const directrixX = -p / 2;
  const footH: [number, number] = [directrixX, py];
  const pf1 = Math.hypot(px - f1[0], py - f1[1]);
  return {
    kind: "parabola",
    a,
    b,
    c: p / 2,
    p,
    e: 1,
    point: [px, py],
    f1,
    f2: null,
    directrixX,
    pf1,
    pf2: null,
    footH,
    focalTriangleArea: null,
  };
}

export type Solid3D = {
  kind: SolidKind;
  vertices: Vec3[];
  labels: string[];
  edges: Array<[number, number]>;
  faces: number[][];
  auxiliaryEdges?: Array<[number, number]>;
  sphereRadius: number;
  sphereCenter: Vec3;
};

export function buildSolid3D(
  kind: SolidKind,
  params: { scale?: number; height?: number } = {}
): Solid3D {
  const s = params.scale ?? 1.25;
  const h = params.height ?? 1.45;

  if (kind === "cube") {
    const vertices: Vec3[] = [
      [-s, -s, -s], // 0 A
      [s, -s, -s],  // 1 B
      [s, s, -s],   // 2 C
      [-s, s, -s],  // 3 D
      [-s, -s, s],  // 4 A1
      [s, -s, s],   // 5 B1
      [s, s, s],    // 6 C1
      [-s, s, s],   // 7 D1
    ];
    const labels = ["A", "B", "C", "D", "A₁", "B₁", "C₁", "D₁"];
    const edges: Array<[number, number]> = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    const faces = [
      [0, 3, 2, 1], // bottom (-z)
      [4, 5, 6, 7], // top (+z)
      [0, 1, 5, 4], // front (-y)
      [2, 3, 7, 6], // back (+y)
      [1, 2, 6, 5], // right (+x)
      [3, 0, 4, 7], // left (-x)
    ];
    return {
      kind,
      vertices,
      labels,
      edges,
      faces,
      sphereRadius: Math.sqrt(3) * s,
      sphereCenter: [0, 0, 0],
    };
  }

  if (kind === "pyramid") {
    const b = s * 1.1;
    const zBase = -h * 0.45;
    const zApex = h * 0.85;
    const vertices: Vec3[] = [
      [-b, -b, zBase], // 0 A
      [b, -b, zBase],  // 1 B
      [b, b, zBase],   // 2 C
      [-b, b, zBase],  // 3 D
      [0, 0, zApex],   // 4 P
      [0, 0, zBase],   // 5 O (center)
    ];
    const labels = ["A", "B", "C", "D", "P", "O"];
    const edges: Array<[number, number]> = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [0, 4], [1, 4], [2, 4], [3, 4],
    ];
    const faces = [
      [0, 3, 2, 1],
      [0, 1, 4],
      [1, 2, 4],
      [2, 3, 4],
      [3, 0, 4],
    ];
    const totalH = zApex - zBase;
    const rBaseSq = 2 * b * b;
    const centerZ = zApex - (totalH * totalH + rBaseSq) / (2 * totalH);
    const radius = Math.abs(zApex - centerZ);
    return {
      kind,
      vertices,
      labels,
      edges,
      faces,
      auxiliaryEdges: [[4, 5], [0, 2], [1, 3]],
      sphereRadius: radius,
      sphereCenter: [0, 0, centerZ],
    };
  }

  if (kind === "prism") {
    const r = s * 1.25;
    const z0 = -h * 0.65;
    const z1 = h * 0.65;
    const basePts: Array<[number, number]> = [
      [-r * 0.9, -r * 0.52],
      [r * 0.9, -r * 0.52],
      [0, r * 1.04],
    ];
    const vertices: Vec3[] = [
      ...basePts.map(([x, y]): Vec3 => [x, y, z0]),
      ...basePts.map(([x, y]): Vec3 => [x, y, z1]),
    ];
    const labels = ["A", "B", "C", "A₁", "B₁", "C₁"];
    const edges: Array<[number, number]> = [
      [0, 1], [1, 2], [2, 0],
      [3, 4], [4, 5], [5, 3],
      [0, 3], [1, 4], [2, 5],
    ];
    const faces = [
      [0, 2, 1],
      [3, 4, 5],
      [0, 1, 4, 3],
      [1, 2, 5, 4],
      [2, 0, 3, 5],
    ];
    const circumBase = Math.hypot(basePts[0][0], basePts[0][1]);
    return {
      kind,
      vertices,
      labels,
      edges,
      faces,
      sphereRadius: Math.hypot(circumBase, z1),
      sphereCenter: [0, 0, 0],
    };
  }

  if (kind === "tetrahedron") {
    const k = s * 1.12;
    const vertices: Vec3[] = [
      [k, k, k],
      [k, -k, -k],
      [-k, k, -k],
      [-k, -k, k],
    ];
    const labels = ["P", "A", "B", "C"];
    const edges: Array<[number, number]> = [
      [0, 1], [0, 2], [0, 3],
      [1, 2], [2, 3], [3, 1],
    ];
    const faces = [
      [0, 2, 1],
      [0, 1, 3],
      [0, 3, 2],
      [1, 2, 3],
    ];
    return {
      kind,
      vertices,
      labels,
      edges,
      faces,
      sphereRadius: Math.sqrt(3) * k,
      sphereCenter: [0, 0, 0],
    };
  }

  if (kind === "corner_pyramid") {
    // 汉堡 / 墙角模型：PA ⊥ 底面 ABC，∠BAC = 90°，外接球球心在斜边 BC 中点正上方 h/2 处
    const lx = s * 1.45;
    const ly = s * 1.25;
    const totalH = Math.max(0.7, h * 1.2);
    const z0 = -totalH * 0.45;
    const zTop = z0 + totalH;
    // Center around centroid-ish so rotation looks balanced
    const ox = -lx * 0.35;
    const oy = -ly * 0.35;
    const A: Vec3 = [ox, oy, z0];
    const B: Vec3 = [ox + lx, oy, z0];
    const C: Vec3 = [ox, oy + ly, z0];
    const P: Vec3 = [ox, oy, zTop];
    const O1: Vec3 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2, z0]; // 底面斜边中点（外心）
    const center: Vec3 = [O1[0], O1[1], (z0 + zTop) / 2];
    const radius = Math.hypot(lx, ly, totalH) / 2;
    return {
      kind,
      vertices: [A, B, C, P, O1],
      labels: ["A", "B", "C", "P", "O₁"],
      edges: [
        [0, 1], [1, 2], [2, 0],
        [0, 3], [1, 3], [2, 3],
      ],
      faces: [
        [0, 2, 1],
        [0, 1, 3],
        [1, 2, 3],
        [2, 0, 3],
      ],
      auxiliaryEdges: [[0, 4]],
      sphereRadius: radius,
      sphereCenter: center,
    };
  }

  // cone approximated with 24-segment circular base for smooth rotation & slicing
  const segments = 24;
  const r = s * 1.12;
  const z0 = -h * 0.65;
  const zApex = h * 0.85;
  const vertices: Vec3[] = [];
  const labels: string[] = [];
  const edges: Array<[number, number]> = [];
  const faces: number[][] = [];
  for (let i = 0; i < segments; i++) {
    const a = (Math.PI * 2 * i) / segments;
    vertices.push([r * Math.cos(a), r * Math.sin(a), z0]);
    labels.push(i === 0 ? "A" : i === segments / 2 ? "B" : "");
  }
  const apexIdx = segments;
  const centerIdx = segments + 1;
  vertices.push([0, 0, zApex], [0, 0, z0]);
  labels.push("S", "O");
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    edges.push([i, next]);
    faces.push([i, next, apexIdx]);
  }
  edges.push([0, apexIdx], [segments / 2, apexIdx]);
  const totalH = zApex - z0;
  const centerZ = zApex - (totalH * totalH + r * r) / (2 * totalH);
  return {
    kind: "cone",
    vertices,
    labels,
    edges,
    faces,
    auxiliaryEdges: [[apexIdx, centerIdx], [0, segments / 2]],
    sphereRadius: Math.abs(zApex - centerZ),
    sphereCenter: [0, 0, centerZ],
  };
}

export function sliceSolidByPlane(
  solid: Solid3D,
  rawNormal: Vec3,
  offset: number
): Vec3[] {
  const nLen = Math.hypot(rawNormal[0], rawNormal[1], rawNormal[2]) || 1;
  const n: Vec3 = [rawNormal[0] / nLen, rawNormal[1] / nLen, rawNormal[2] / nLen];
  const dot = (v: Vec3) => v[0] * n[0] + v[1] * n[1] + v[2] * n[2];

  const eps = 1e-5;
  const hits: Vec3[] = [];
  const addUnique = (p: Vec3) => {
    for (const q of hits) {
      if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-3) return;
    }
    hits.push(p);
  };

  for (const [ia, ib] of solid.edges) {
    const a = solid.vertices[ia];
    const b = solid.vertices[ib];
    if (!a || !b) continue;
    const da = dot(a) - offset;
    const db = dot(b) - offset;
    if (Math.abs(da) < eps) addUnique(a);
    if (Math.abs(db) < eps) addUnique(b);
    if ((da < -eps && db > eps) || (da > eps && db < -eps)) {
      const t = da / (da - db);
      addUnique([
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ]);
    }
  }

  // Also check cone curved edges via face pairs if kind === "cone"
  if (solid.kind === "cone") {
    const apexIdx = solid.vertices.length - 2;
    const apex = solid.vertices[apexIdx];
    const daApex = dot(apex) - offset;
    for (let i = 0; i < apexIdx; i++) {
      const a = solid.vertices[i];
      const da = dot(a) - offset;
      if ((da < -eps && daApex > eps) || (da > eps && daApex < -eps)) {
        const t = da / (da - daApex);
        addUnique([
          a[0] + (apex[0] - a[0]) * t,
          a[1] + (apex[1] - a[1]) * t,
          a[2] + (apex[2] - a[2]) * t,
        ]);
      }
    }
  }

  if (hits.length < 3) return [];

  // Centroid & orthonormal tangent basis on slice plane for angular ordering
  const cx = hits.reduce((s, p) => s + p[0], 0) / hits.length;
  const cy = hits.reduce((s, p) => s + p[1], 0) / hits.length;
  const cz = hits.reduce((s, p) => s + p[2], 0) / hits.length;

  const ref: Vec3 = Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  // u = normalize(ref × n)
  const ux0 = ref[1] * n[2] - ref[2] * n[1];
  const uy0 = ref[2] * n[0] - ref[0] * n[2];
  const uz0 = ref[0] * n[1] - ref[1] * n[0];
  const uLen = Math.hypot(ux0, uy0, uz0) || 1;
  const u: Vec3 = [ux0 / uLen, uy0 / uLen, uz0 / uLen];
  // v = n × u
  const v: Vec3 = [
    n[1] * u[2] - n[2] * u[1],
    n[2] * u[0] - n[0] * u[2],
    n[0] * u[1] - n[1] * u[0],
  ];

  hits.sort((pa, pb) => {
    const ax = pa[0] - cx, ay = pa[1] - cy, az = pa[2] - cz;
    const bx = pb[0] - cx, by = pb[1] - cy, bz = pb[2] - cz;
    const angA = Math.atan2(ax * v[0] + ay * v[1] + az * v[2], ax * u[0] + ay * u[1] + az * u[2]);
    const angB = Math.atan2(bx * v[0] + by * v[1] + bz * v[2], bx * u[0] + by * u[1] + bz * u[2]);
    return angA - angB;
  });

  return hits;
}

export type CircumsphereDemo = {
  baseCenter: Vec3;
  baseRadius: number;
  sphereCenter: Vec3;
  sphereRadius: number;
  /** Signed vertical distance from baseCenter to sphereCenter (negative means center lies below base!) */
  centerOffsetZ: number;
  outsideBase: boolean;
  anchorVertex: Vec3;
  apexVertex: Vec3 | null;
  formulaLatex: string;
  tip: string;
};

export function computeCircumsphereDemo(
  kind: SolidKind,
  params: { scale?: number; height?: number } = {}
): CircumsphereDemo {
  const s = params.scale ?? 1.25;
  const h = params.height ?? 1.45;
  const solid = buildSolid3D(kind, { scale: s, height: h });

  if (kind === "cube") {
    const baseCenter: Vec3 = [0, 0, -s];
    const baseRadius = Math.SQRT2 * s;
    return {
      baseCenter,
      baseRadius,
      sphereCenter: solid.sphereCenter,
      sphereRadius: solid.sphereRadius,
      centerOffsetZ: s,
      outsideBase: false,
      anchorVertex: solid.vertices[0],
      apexVertex: solid.vertices[6],
      formulaLatex: "R = \\frac{\\sqrt{a^2+b^2+c^2}}{2} = \\frac{\\sqrt{3}}{2}a",
      tip: "正方体球心与体对角线中点重合，满足 R² = r² + (h/2)²",
    };
  }

  if (kind === "pyramid") {
    const zBase = -h * 0.45;
    const baseCenter: Vec3 = [0, 0, zBase];
    const baseRadius = Math.SQRT2 * (s * 1.1);
    const offsetZ = solid.sphereCenter[2] - zBase;
    return {
      baseCenter,
      baseRadius,
      sphereCenter: solid.sphereCenter,
      sphereRadius: solid.sphereRadius,
      centerOffsetZ: offsetZ,
      outsideBase: offsetZ < 0,
      anchorVertex: solid.vertices[0],
      apexVertex: solid.vertices[4],
      formulaLatex: "R^2 = r^2 + (h - R)^2 \\Rightarrow R = \\frac{h^2 + r^2}{2h}",
      tip: offsetZ < 0
        ? "注意：当前棱锥较扁（h < r），外接球球心 O 已落到底面外侧！"
        : "正棱锥球心必在高 PO 所在直线上，由 Rt△OO₁A 列出勾股方程",
    };
  }

  if (kind === "prism") {
    const z0 = -h * 0.65;
    const baseCenter: Vec3 = [0, 0, z0];
    const baseRadius = Math.hypot(solid.vertices[0][0], solid.vertices[0][1]);
    return {
      baseCenter,
      baseRadius,
      sphereCenter: solid.sphereCenter,
      sphereRadius: solid.sphereRadius,
      centerOffsetZ: -z0,
      outsideBase: false,
      anchorVertex: solid.vertices[0],
      apexVertex: solid.vertices[3],
      formulaLatex: "R^2 = r_{\\text{底}}^2 + \\left(\\frac{h}{2}\\right)^2",
      tip: "直棱柱球心在上下底面外心连线中点，直接套用汉堡模型公式",
    };
  }

  if (kind === "corner_pyramid") {
    const O1 = solid.vertices[4];
    const baseRadius = Math.hypot(solid.vertices[0][0] - O1[0], solid.vertices[0][1] - O1[1]);
    const offsetZ = solid.sphereCenter[2] - O1[2];
    return {
      baseCenter: O1,
      baseRadius,
      sphereCenter: solid.sphereCenter,
      sphereRadius: solid.sphereRadius,
      centerOffsetZ: offsetZ,
      outsideBase: false,
      anchorVertex: solid.vertices[0],
      apexVertex: solid.vertices[3],
      formulaLatex: "R = \\frac{1}{2}\\sqrt{PA^2 + AB^2 + AC^2} = \\sqrt{r^2 + \\left(\\frac{PA}{2}\\right)^2}",
      tip: "墙角模型（PA⊥底面且∠BAC=90°）：底面外心 O₁ 为斜边 BC 中点，球心在 O₁ 正上方 PA/2 处",
    };
  }

  if (kind === "cone") {
    const z0 = -h * 0.65;
    const baseCenter: Vec3 = [0, 0, z0];
    const baseRadius = s * 1.12;
    const offsetZ = solid.sphereCenter[2] - z0;
    return {
      baseCenter,
      baseRadius,
      sphereCenter: solid.sphereCenter,
      sphereRadius: solid.sphereRadius,
      centerOffsetZ: offsetZ,
      outsideBase: offsetZ < 0,
      anchorVertex: solid.vertices[0],
      apexVertex: solid.vertices[solid.vertices.length - 2],
      formulaLatex: "R = \\frac{h^2 + r^2}{2h}",
      tip: offsetZ < 0
        ? "圆锥较矮（h < r），外接球球心位于底面圆心下方"
        : "轴截面等腰三角形的外接圆即圆锥外接球大圆",
    };
  }

  // regular tetrahedron
  const k = s * 1.12;
  const baseCenter: Vec3 = [k / 3, -k / 3, -k / 3];
  const baseRadius = Math.hypot(solid.vertices[1][0] - baseCenter[0], solid.vertices[1][1] - baseCenter[1], solid.vertices[1][2] - baseCenter[2]);
  return {
    baseCenter,
    baseRadius,
    sphereCenter: solid.sphereCenter,
    sphereRadius: solid.sphereRadius,
    centerOffsetZ: Math.hypot(baseCenter[0], baseCenter[1], baseCenter[2]),
    outsideBase: false,
    anchorVertex: solid.vertices[1],
    apexVertex: solid.vertices[0],
    formulaLatex: "R = \\frac{\\sqrt{6}}{4}a,\\quad r_{\\text{内}} = \\frac{\\sqrt{6}}{12}a,\\quad R = 3r_{\\text{内}}",
    tip: "正四面体可嵌入正方体对角线中，球心为体心，外接球与内切球半径比恒为 3:1",
  };
}

// ============================================================================
// Hidden Circle / Apollonius Circle (隐圆 / 阿氏圆 / 定弦定角)
// ============================================================================

export type ApolloniusMetrics = {
  isPerpBisector: boolean;
  a: [number, number];
  b: [number, number];
  k: number;
  center: [number, number];
  radius: number;
  /** Internal and external division points M, N along line AB */
  pointM: [number, number];
  pointN: [number, number];
  pointP: [number, number];
  pa: number;
  pb: number;
  ratio: number;
};

export function apolloniusCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rawK: number,
  theta = 0.85
): ApolloniusMetrics {
  const k = Math.max(0.15, Math.min(5, rawK));
  const dx = bx - ax;
  const dy = by - ay;
  const ab = Math.hypot(dx, dy);
  const k2 = k * k;

  // When k ≈ 1, locus degenerates to perpendicular bisector of AB
  if (Math.abs(k - 1) < 1e-3 || ab < 1e-6) {
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const ux = ab > 1e-6 ? -dy / ab : 0;
    const uy = ab > 1e-6 ? dx / ab : 1;
    const slide = Math.sin(theta) * Math.max(2.5, ab * 0.8);
    const px = mx + ux * slide;
    const py = my + uy * slide;
    const pa = Math.hypot(px - ax, py - ay);
    const pb = Math.hypot(px - bx, py - by);
    return {
      isPerpBisector: true,
      a: [ax, ay],
      b: [bx, by],
      k: 1,
      center: [mx, my],
      radius: Number.POSITIVE_INFINITY,
      pointM: [mx, my],
      pointN: [mx, my],
      pointP: [px, py],
      pa,
      pb,
      ratio: pb > 1e-6 ? pa / pb : 1,
    };
  }

  // |PA| / |PB| = k => (x - ax)^2 + (y - ay)^2 = k^2 ((x - bx)^2 + (y - by)^2)
  // Center = (k^2 * B - A) / (k^2 - 1), Radius = (k * |AB|) / |k^2 - 1|
  const denom = k2 - 1;
  const cx = (k2 * bx - ax) / denom;
  const cy = (k2 * by - ay) / denom;
  const radius = (k * ab) / Math.abs(denom);

  // Internal division M: AM / MB = k => M = (A + k*B) / (1 + k)
  const pointM: [number, number] = [(ax + k * bx) / (1 + k), (ay + k * by) / (1 + k)];
  // External division N: AN / NB = k => N = (k*B - A) / (k - 1)
  const pointN: [number, number] = [(k * bx - ax) / (k - 1), (k * by - ay) / (k - 1)];

  const px = cx + radius * Math.cos(theta);
  const py = cy + radius * Math.sin(theta);
  const pa = Math.hypot(px - ax, py - ay);
  const pb = Math.hypot(px - bx, py - by);
  return {
    isPerpBisector: false,
    a: [ax, ay],
    b: [bx, by],
    k,
    center: [cx, cy],
    radius,
    pointM,
    pointN,
    pointP: [px, py],
    pa,
    pb,
    ratio: pb > 1e-6 ? pa / pb : k,
  };
}

export type FixedChordMetrics = {
  a: [number, number];
  b: [number, number];
  angleDeg: number;
  center: [number, number];
  radius: number;
  pointP: [number, number];
  measuredDeg: number;
  arcStart: number;
  arcEnd: number;
};

/**
 * 定弦定角隐圆：弦 AB 位于 (-halfChord, 0) 到 (halfChord, 0)，
 * 动点 P 在上半平面满足 ∠APB = angleDeg（15° ~ 165°）。
 */
export function fixedChordCircle(
  rawHalfChord: number,
  rawAngleDeg: number,
  t = 0.5
): FixedChordMetrics {
  const half = Math.max(0.5, rawHalfChord);
  const angleDeg = Math.max(20, Math.min(160, rawAngleDeg));
  const angleRad = (angleDeg * Math.PI) / 180;
  // R = (AB / 2) / sin(theta), cy = (AB / 2) / tan(theta)
  const radius = half / Math.sin(angleRad);
  const cy = half / Math.tan(angleRad);
  const a: [number, number] = [-half, 0];
  const b: [number, number] = [half, 0];

  // Angles from center (0, cy) to B and A (going counter-clockwise across top arc!)
  const angB = Math.atan2(-cy, half);
  const angA = Math.atan2(-cy, -half);
  const arcStart = angB;
  const arcEnd = angA < angB ? angA + Math.PI * 2 : angA;

  // Keep point P strictly on the upper arc between B and A
  const clampedT = Math.max(0.06, Math.min(0.94, t));
  const phi = arcStart + (arcEnd - arcStart) * clampedT;
  const px = radius * Math.cos(phi);
  const py = cy + radius * Math.sin(phi);

  // Verify ∠APB via dot product
  const vax = a[0] - px, vay = a[1] - py;
  const vbx = b[0] - px, vby = b[1] - py;
  const cosVal = Math.max(
    -1,
    Math.min(1, (vax * vbx + vay * vby) / (Math.hypot(vax, vay) * Math.hypot(vbx, vby) || 1))
  );
  const measuredDeg = (Math.acos(cosVal) * 180) / Math.PI;

  return {
    a,
    b,
    angleDeg,
    center: [0, cy],
    radius,
    pointP: [px, py],
    measuredDeg,
    arcStart,
    arcEnd,
  };
}

// ============================================================================
// Probability & Statistics (正态分布与频率分布直方图)
// ============================================================================

export function normalPdf(x: number, mu = 0, sigma = 1): number {
  const s = Math.max(0.15, sigma);
  const z = (x - mu) / s;
  return Math.exp(-0.5 * z * z) / (s * Math.sqrt(2 * Math.PI));
}

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t);
  return sign * (1 - poly * Math.exp(-ax * ax));
}

export function normalCdf(x: number, mu = 0, sigma = 1): number {
  const s = Math.max(0.15, sigma);
  return 0.5 * (1 + erfApprox((x - mu) / (s * Math.SQRT2)));
}

export function normalIntervalProb(x1: number, x2: number, mu = 0, sigma = 1): number {
  const lo = Math.min(x1, x2);
  const hi = Math.max(x1, x2);
  return Math.max(0, Math.min(1, normalCdf(hi, mu, sigma) - normalCdf(lo, mu, sigma)));
}

export type HistogramStats = {
  edges: number[];
  binWidth: number;
  frequencies: number[];
  densities: number[];
  mean: number;
  median: number;
  percentile: number;
  percentileValue: number;
  variance: number;
  stdDev: number;
};

/**
 * 频率分布直方图核心统计量计算（自动归一化使总面积 = 1）：
 * 返回各组频率、纵轴密度（频率/组距）、估计平均数、中位数、任意 p 分位数与标准差。
 */
export function histogramStats(
  edges: number[],
  rawWeights: number[],
  rawPercentile = 75
): HistogramStats {
  const n = Math.max(1, edges.length - 1);
  const weights = Array.from({ length: n }, (_, i) => Math.max(0.01, Number(rawWeights[i]) || 0));
  const sum = weights.reduce((acc, v) => acc + v, 0) || 1;
  const frequencies = weights.map((w) => w / sum);
  const binWidth = Math.max(1e-6, (edges[n] - edges[0]) / n);
  const densities = frequencies.map((f, i) => {
    const w = Math.max(1e-6, edges[i + 1] - edges[i]);
    return f / w;
  });

  let mean = 0;
  for (let i = 0; i < n; i++) {
    const mid = (edges[i] + edges[i + 1]) / 2;
    mean += mid * frequencies[i];
  }
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const mid = (edges[i] + edges[i + 1]) / 2;
    variance += (mid - mean) * (mid - mean) * frequencies[i];
  }

  const quantileAt = (q: number): number => {
    const target = Math.max(0, Math.min(1, q));
    let cum = 0;
    for (let i = 0; i < n; i++) {
      const nextCum = cum + frequencies[i];
      if (nextCum >= target - 1e-12 || i === n - 1) {
        const frac = frequencies[i] > 1e-12 ? Math.max(0, Math.min(1, (target - cum) / frequencies[i])) : 0;
        return edges[i] + frac * (edges[i + 1] - edges[i]);
      }
      cum = nextCum;
    }
    return edges[n];
  };

  const percentile = Math.max(1, Math.min(99, rawPercentile));
  return {
    edges,
    binWidth,
    frequencies,
    densities,
    mean,
    median: quantileAt(0.5),
    percentile,
    percentileValue: quantileAt(percentile / 100),
    variance,
    stdDev: Math.sqrt(Math.max(0, variance)),
  };
}

export function inferMathLabModule(
  stem = "",
  tags: string[] = []
): { module: MathLabModule; subPreset?: string } {
  const hay = `${stem} ${tags.join(" ")}`;
  if (/阿氏圆|阿波罗尼斯/.test(hay)) return { module: "hidden_circle", subPreset: "apollonius" };
  if (/隐圆|定弦定角/.test(hay)) return { module: "hidden_circle", subPreset: "fixed_chord" };
  if (/正态分布|3σ|标准正态|N\(/.test(hay)) return { module: "prob_stats", subPreset: "normal" };
  if (/频率分布直方图|直方图|百分位数/.test(hay)) return { module: "prob_stats", subPreset: "histogram" };
  if (/椭圆/.test(hay)) return { module: "conic", subPreset: "ellipse" };
  if (/双曲线/.test(hay)) return { module: "conic", subPreset: "hyperbola" };
  if (/抛物线/.test(hay)) return { module: "conic", subPreset: "parabola" };
  if (/圆锥曲线|离心率|焦点|准线|渐近线/.test(hay)) return { module: "conic", subPreset: "ellipse" };
  if (/正方体/.test(hay)) return { module: "solid3d", subPreset: "cube" };
  if (/四面体/.test(hay)) return { module: "solid3d", subPreset: "tetrahedron" };
  if (/棱柱/.test(hay)) return { module: "solid3d", subPreset: "prism" };
  if (/棱锥/.test(hay)) return { module: "solid3d", subPreset: "pyramid" };
  if (/圆锥/.test(hay)) return { module: "solid3d", subPreset: "cone" };
  if (/外接球/.test(hay)) return { module: "solid3d", subPreset: "corner_pyramid" };
  if (/立体几何|内切球|二面角|线面角|面面垂直|空间/.test(hay)) return { module: "solid3d", subPreset: "cube" };
  if (/向量|数量积|投影向量/.test(hay)) return { module: "trig_vector", subPreset: "vector" };
  if (/单位圆|三角函数|正弦|余弦|正切/.test(hay)) return { module: "trig_vector", subPreset: "unit_circle" };
  if (/切线放缩|放缩/.test(hay)) return { module: "function", subPreset: "deriv_tangent_bound" };
  if (/同构|ln|e\^/.test(hay)) return { module: "function", subPreset: "exp_ln" };
  return { module: "function", subPreset: "trig" };
}
