import { evaluateMathExpression } from "./figure-vector.ts";

export type MathLabModule = "function" | "conic" | "solid3d" | "trig_vector";
export type ConicKind = "ellipse" | "hyperbola" | "parabola";
export type SolidKind = "cube" | "pyramid" | "prism" | "tetrahedron" | "cone";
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

export function inferMathLabModule(
  stem = "",
  tags: string[] = []
): { module: MathLabModule; subPreset?: string } {
  const hay = `${stem} ${tags.join(" ")}`;
  if (/椭圆/.test(hay)) return { module: "conic", subPreset: "ellipse" };
  if (/双曲线/.test(hay)) return { module: "conic", subPreset: "hyperbola" };
  if (/抛物线/.test(hay)) return { module: "conic", subPreset: "parabola" };
  if (/圆锥曲线|离心率|焦点|准线|渐近线/.test(hay)) return { module: "conic", subPreset: "ellipse" };
  if (/正方体/.test(hay)) return { module: "solid3d", subPreset: "cube" };
  if (/四面体/.test(hay)) return { module: "solid3d", subPreset: "tetrahedron" };
  if (/棱柱/.test(hay)) return { module: "solid3d", subPreset: "prism" };
  if (/棱锥/.test(hay)) return { module: "solid3d", subPreset: "pyramid" };
  if (/圆锥/.test(hay)) return { module: "solid3d", subPreset: "cone" };
  if (/立体几何|外接球|内切球|二面角|线面角|面面垂直|空间/.test(hay)) return { module: "solid3d", subPreset: "cube" };
  if (/向量|数量积|投影向量/.test(hay)) return { module: "trig_vector", subPreset: "vector" };
  if (/单位圆|三角函数|正弦|余弦|正切/.test(hay)) return { module: "trig_vector", subPreset: "unit_circle" };
  if (/同构|ln|e\^/.test(hay)) return { module: "function", subPreset: "exp_ln" };
  return { module: "function", subPreset: "trig" };
}
