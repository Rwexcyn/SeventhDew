import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSolid3D,
  conicPointAndMetrics,
  evaluateParamExpr,
  inferMathLabModule,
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
});
