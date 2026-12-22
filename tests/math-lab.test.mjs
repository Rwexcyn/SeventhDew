import test from "node:test";
import assert from "node:assert/strict";
import {
  apolloniusCircle,
  buildSolid3D,
  computeCircumsphereDemo,
  conicPointAndMetrics,
  evaluateParamExpr,
  fixedChordCircle,
  histogramStats,
  inferMathLabModule,
  normalCdf,
  normalIntervalProb,
  normalPdf,
  numericalDerivative,
  simpsonIntegral,
  sliceSolidByPlane,
} from "../lib/math-lab.ts";

test("evaluateParamExpr evaluates parameterized trig and algebraic expressions", () => {
  const y1 = evaluateParamExpr("a*sin(b*x + c)", 0, { a: 2, b: 3, c: Math.PI / 2 });
  assert.ok(Math.abs(y1 - 2) < 1e-6);

  const y2 = evaluateParamExpr("a*x^2 + b*x + c", 3, { a: 2, b: -1, c: 4 });
  assert.ok(Math.abs(y2 - 19) < 1e-6);
});

test("numericalDerivative and simpsonIntegral match analytical calculus", () => {
  const f = (x) => x * x * x - 3 * x;
  assert.ok(Math.abs(numericalDerivative(f, 2) - 9) < 1e-4);
  const area = simpsonIntegral((x) => x * x, 0, 3, 100);
  assert.ok(Math.abs(area - 9) < 1e-5);
});

test("conicPointAndMetrics preserves ellipse, hyperbola, and parabola definitions", () => {
  const ell = conicPointAndMetrics("ellipse", 4, 2.5, 2, 0.9);
  assert.ok(Math.abs(ell.pf1 + ell.pf2 - 8) < 1e-6);

  const hyp = conicPointAndMetrics("hyperbola", 2.2, 1.8, 2, 0.7);
  assert.ok(Math.abs(Math.abs(hyp.pf1 - hyp.pf2) - 4.4) < 1e-6);

  const para = conicPointAndMetrics("parabola", 3, 2, 2.5, 0.8);
  const ph = Math.abs(para.point[0] - para.directrixX);
  assert.ok(Math.abs(para.pf1 - ph) < 1e-6);
});

test("sliceSolidByPlane cuts cube center diagonally into a 6-vertex regular hexagon", () => {
  const cube = buildSolid3D("cube", { scale: 1 });
  const poly = sliceSolidByPlane(cube, [1, 1, 1], 0);
  assert.equal(poly.length, 6);
  // Every vertex of the central diagonal slice should be at equal distance sqrt(2) from origin
  for (const [x, y, z] of poly) {
    assert.ok(Math.abs(Math.hypot(x, y, z) - Math.SQRT2) < 1e-4);
  }
});

test("inferMathLabModule maps question stems and tags to the right module", () => {
  assert.equal(inferMathLabModule("已知椭圆 x^2/4+y^2=1 的左右焦点", []).module, "conic");
  assert.equal(inferMathLabModule("在正方体 ABCD-A1B1C1D1 中求二面角", []).module, "solid3d");
  assert.equal(inferMathLabModule("已知平面向量 a 与 b 的夹角", []).module, "trig_vector");
  assert.equal(inferMathLabModule("证明 e^x - ln x >= 2", []).module, "function");
  assert.equal(inferMathLabModule("已知动点 P 满足 |PA|=2|PB|，求阿氏圆方程", []).module, "hidden_circle");
  assert.equal(inferMathLabModule("定弦定角隐圆求最值", []).subPreset, "fixed_chord");
  assert.equal(inferMathLabModule("某次考试成绩服从正态分布 N(100, 10^2)", []).module, "prob_stats");
  assert.equal(inferMathLabModule("根据频率分布直方图估计第 75 百分位数", []).subPreset, "histogram");
  assert.equal(inferMathLabModule("利用切线放缩证明不等式", []).subPreset, "deriv_tangent_bound");
});

test("apolloniusCircle maintains exact |PA|/|PB| = k ratio and handles k = 1 perpendicular bisector", () => {
  const c = apolloniusCircle(-2, 0, 2, 0, 2, 1.1);
  assert.equal(c.isPerpBisector, false);
  assert.ok(Math.abs(c.ratio - 2) < 1e-6);
  // Center = (4*2 - (-2)) / (4 - 1) = 10/3, Radius = 2*4 / 3 = 8/3
  assert.ok(Math.abs(c.center[0] - 10 / 3) < 1e-6);
  assert.ok(Math.abs(c.radius - 8 / 3) < 1e-6);

  const bisector = apolloniusCircle(-2, 0, 2, 0, 1, 0.7);
  assert.equal(bisector.isPerpBisector, true);
  assert.ok(Math.abs(bisector.pa - bisector.pb) < 1e-6);
});

test("fixedChordCircle preserves exact inscribed angle across arc positions", () => {
  for (const deg of [45, 60, 90, 120]) {
    for (const t of [0.2, 0.5, 0.8]) {
      const m = fixedChordCircle(2.5, deg, t);
      assert.ok(Math.abs(m.measuredDeg - deg) < 1e-4, `expected ${deg}°, got ${m.measuredDeg}°`);
    }
  }
  // 90° inscribed angle gives Thales diameter circle centered at origin
  const thales = fixedChordCircle(3, 90, 0.4);
  assert.ok(Math.abs(thales.center[1]) < 1e-6);
  assert.ok(Math.abs(thales.radius - 3) < 1e-6);
});

test("computeCircumsphereDemo computes exact corner_pyramid radius and detects outside-base center", () => {
  const corner = buildSolid3D("corner_pyramid", { scale: 1.0, height: 1.5 });
  // Verify every vertex A, B, C, P is equidistant (sphereRadius) from sphereCenter!
  for (let i = 0; i < 4; i++) {
    const v = corner.vertices[i];
    const dist = Math.hypot(
      v[0] - corner.sphereCenter[0],
      v[1] - corner.sphereCenter[1],
      v[2] - corner.sphereCenter[2]
    );
    assert.ok(Math.abs(dist - corner.sphereRadius) < 1e-6);
  }

  // Flat square pyramid (height small relative to base) should place center below base!
  const flatDemo = computeCircumsphereDemo("pyramid", { scale: 1.4, height: 0.6 });
  assert.equal(flatDemo.outsideBase, true);
  assert.ok(flatDemo.centerOffsetZ < 0);
});

test("normal distribution and histogramStats match analytical probability values", () => {
  assert.ok(Math.abs(normalPdf(0, 0, 1) - 1 / Math.sqrt(2 * Math.PI)) < 1e-6);
  assert.ok(Math.abs(normalCdf(0, 0, 1) - 0.5) < 1e-6);
  // 1-sigma, 2-sigma, 3-sigma rules
  assert.ok(Math.abs(normalIntervalProb(-1, 1, 0, 1) - 0.682689) < 1e-4);
  assert.ok(Math.abs(normalIntervalProb(-2, 2, 0, 1) - 0.954499) < 1e-4);
  assert.ok(Math.abs(normalIntervalProb(-3, 3, 0, 1) - 0.997300) < 1e-4);

  // Symmetric histogram [0,10,20,30,40] with weights [1,3,3,1] -> mean = median = 20, area = 1
  const h = histogramStats([0, 10, 20, 30, 40], [1, 3, 3, 1], 50);
  const totalArea = h.densities.reduce((sum, d) => sum + d * 10, 0);
  assert.ok(Math.abs(totalArea - 1) < 1e-6);
  assert.ok(Math.abs(h.mean - 20) < 1e-6);
  assert.ok(Math.abs(h.median - 20) < 1e-6);
  assert.ok(Math.abs(h.percentileValue - 20) < 1e-6);
});
