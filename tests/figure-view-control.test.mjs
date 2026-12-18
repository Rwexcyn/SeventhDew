import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMathExpression,
  evaluatePolyhedronView,
  findBestPolyhedronView,
  listSpaceSegments,
  normalizeFigureSpec,
  renderFigureSvg,
} from '../lib/figure-vector.ts';

/** 未旋转的直角梯形底四棱锥（原始坐标：默认视角下 C 靠近 PB，CE 与 PB 严重重叠）。 */
function unrotatedQ22Spec() {
  const pts = [
    { id: 'A', x: 0, y: 0, z: 0, label: 'A' },
    { id: 'B', x: 2, y: 0, z: 0, label: 'B' },
    { id: 'C', x: 2, y: 1, z: 0, label: 'C' },
    { id: 'D', x: 1, y: 1, z: 0, label: 'D' },
    { id: 'M', x: 1.5, y: 0.5, z: 0, label: 'M' },
    { id: 'P', x: 1.5, y: 0.5, z: 2, label: 'P' },
    { id: 'E', x: 1.75, y: 0.25, z: 1, label: 'E' },
  ];
  return normalizeFigureSpec({
    template: 'polyhedron',
    caption: '四棱锥 P-ABCD',
    spacePoints: pts,
    spaceSegments: [
      { from: 'A', to: 'B' },
      { from: 'B', to: 'C' },
      { from: 'C', to: 'D', hidden: true },
      { from: 'D', to: 'A', hidden: true },
      { from: 'P', to: 'A' },
      { from: 'P', to: 'B' },
      { from: 'P', to: 'C' },
      { from: 'P', to: 'D', hidden: true },
      { from: 'C', to: 'E' },
      { from: 'B', to: 'D', hidden: true, auxiliary: true },
      { from: 'P', to: 'M', hidden: true, auxiliary: true },
    ],
  });
}

test('viewYaw / viewPitch 归一化与边界夹紧，0° 与未设置保持一致输出', () => {
  const base = unrotatedQ22Spec();
  assert.ok(base);
  assert.equal(base.viewYaw, undefined);
  assert.equal(base.viewPitch, undefined);

  const clamped = normalizeFigureSpec({ ...base, viewYaw: 999, viewPitch: -200 });
  assert.equal(clamped.viewYaw, 180);
  assert.equal(clamped.viewPitch, -35);

  const zero = normalizeFigureSpec({ ...base, viewYaw: 0, viewPitch: 0 });
  assert.equal(zero.viewYaw, undefined);
  assert.equal(zero.viewPitch, undefined);
  assert.equal(renderFigureSvg(base).svg, renderFigureSvg(zero).svg);
});

test('自动避让视角：检出未旋转四棱锥的点压棱/棱重叠，并自动找到清晰视角', () => {
  const raw = unrotatedQ22Spec();
  assert.ok(raw);
  const before = evaluatePolyhedronView(raw);
  assert.ok(before.overlaps.length > 0, `默认视角应检出重叠，实际：${JSON.stringify(before)}`);

  const best = findBestPolyhedronView(raw);
  assert.equal(best.improved, true, '应找到明显更清晰的旋转视角');
  assert.equal(best.after.overlaps.length, 0, `优化后不应再有重叠：${JSON.stringify(best.after)}`);
  assert.ok(best.after.minPointEdgeGap >= 20, `优化后点棱距应 >=20px，实际 ${best.after.minPointEdgeGap}`);
  assert.ok(best.after.minEdgeAngleDeg >= 12 && best.after.minEdgeAngleDeg > before.minEdgeAngleDeg, `优化后棱夹角应显著增大且 >=12°，优化前 ${before.minEdgeAngleDeg}°，实际 ${best.after.minEdgeAngleDeg}°`);

  const rotatedSvg = renderFigureSvg({ ...raw, viewYaw: best.viewYaw, viewPitch: best.viewPitch }).svg;
  assert.notEqual(rotatedSvg, renderFigureSvg(raw).svg);
  for (const label of ['A', 'B', 'C', 'D', 'M', 'P', 'E']) {
    assert.match(rotatedSvg, new RegExp(`>${label}</text>`));
  }
});

test('listSpaceSegments 正确还原顶点名，且 cuboid / pyramid 也支持交互旋转视角', () => {
  const raw = unrotatedQ22Spec();
  const segments = listSpaceSegments(raw);
  assert.equal(segments.length, 11);
  assert.deepEqual(
    segments.slice(0, 4).map((s) => `${s.label}:${s.hidden ? 'H' : 'S'}`),
    ['AB:S', 'BC:S', 'CD:H', 'DA:H'],
  );
  const pm = segments.find((s) => s.label === 'PM');
  assert.ok(pm && pm.hidden && pm.auxiliary);

  const cuboid = normalizeFigureSpec({
    template: 'cuboid',
    labels: ['A', 'B', 'C', 'D', 'A₁', 'B₁', 'C₁', 'D₁'],
    params: { w: 2, d: 2, h: 2 },
    spacePoints: [{ id: 'P', x: 1, y: 1, z: 2 }],
    spaceSegments: [{ from: [0, 0, 0], to: [1, 1, 2], hidden: true }],
  });
  const cuboidDefault = renderFigureSvg(cuboid).svg;
  const cuboidRotated = renderFigureSvg({ ...cuboid, viewYaw: 35, viewPitch: 12 }).svg;
  assert.notEqual(cuboidDefault, cuboidRotated);
  assert.match(cuboidRotated, />P<\/text>/);
  assert.match(cuboidRotated, /stroke-dasharray/);

  const pyramid = normalizeFigureSpec({
    template: 'pyramid',
    labels: ['P', 'A', 'B', 'C', 'D'],
    params: { sides: 4, r: 2, h: 3 },
  });
  assert.notEqual(renderFigureSvg(pyramid).svg, renderFigureSvg({ ...pyramid, viewYaw: 25, viewPitch: 15 }).svg);
});

test('立体图新增 viewRoll（画面旋转）与 viewFlipX（左右镜像），文字保持正向', () => {
  const base = unrotatedQ22Spec();
  const clamped = normalizeFigureSpec({ ...base, viewRoll: 360, viewFlipX: true });
  assert.equal(clamped.viewRoll, 180);
  assert.equal(clamped.viewFlipX, true);

  const rolledSvg = renderFigureSvg({ ...base, viewRoll: 90 }).svg;
  const flippedSvg = renderFigureSvg({ ...base, viewFlipX: true }).svg;
  const baseSvg = renderFigureSvg(base).svg;
  assert.notEqual(rolledSvg, baseSvg);
  assert.notEqual(flippedSvg, baseSvg);
  assert.doesNotMatch(rolledSvg, /<text[^>]*transform=/);
  for (const label of ['A', 'B', 'C', 'D', 'P', 'E']) {
    assert.match(rolledSvg, new RegExp(`>${label}</text>`));
    assert.match(flippedSvg, new RegExp(`>${label}</text>`));
  }

  const cuboid = normalizeFigureSpec({ template: 'cuboid', labels: ['A', 'B', 'C', 'D', 'A₁', 'B₁', 'C₁', 'D₁'], params: { w: 2, d: 2, h: 3 }, viewRoll: -30, viewFlipX: true });
  assert.notEqual(renderFigureSvg(cuboid).svg, renderFigureSvg({ ...cuboid, viewRoll: undefined, viewFlipX: undefined }).svg);

  const pyramid = normalizeFigureSpec({ template: 'pyramid', labels: ['P', 'A', 'B', 'C', 'D'], params: { sides: 4, r: 2, h: 3 }, viewRoll: 45 });
  assert.notEqual(renderFigureSvg(pyramid).svg, renderFigureSvg({ ...pyramid, viewRoll: undefined }).svg);
});

test('axes 平面坐标系支持函数表达式（含未知参数兜底）、圆、点与连线绘制', () => {
  assert.ok(Math.abs(evaluateMathExpression('sin(1.5*x + 0.5)', 0) - Math.sin(0.5)) < 1e-6);
  assert.ok(Math.abs(evaluateMathExpression('2x^2 - 3x + 1', 2) - 3) < 1e-6);
  assert.ok(Math.abs(evaluateMathExpression('\\frac{1}{2}x + 1', 4) - 3) < 1e-6);
  // 含未知字母参数 ω、φ 时自动代合理示意常数，不返回 NaN
  assert.ok(Number.isFinite(evaluateMathExpression('sin(ωx + φ)', 0.5)));

  const spec = normalizeFigureSpec({
    template: 'axes',
    labels: [],
    params: { xMin: -3, xMax: 3, yMin: -1.5, yMax: 1.5 },
    curves: [
      { kind: 'function', expr: 'sin(1.5*x + 0.5)', xMin: -2.5, xMax: 2.5 },
      { kind: 'circle', cx: 0, cy: 0, r: 1, dashed: true },
    ],
    points: [
      { id: 'A', x: -0.33, y: 0, label: 'A' },
      { id: 'B', x: 0.71, y: 1, label: 'B' },
      { id: 'C', x: 1.75, y: 0.04, label: 'C' },
    ],
    segments: [{ from: 'A', to: 'C', dashed: true }],
    caption: '正弦函数部分图象示意图',
  });
  assert.equal(spec.curves?.length, 2);
  const svg = renderFigureSvg(spec).svg;
  assert.match(svg, /<path d="M/);
  assert.match(svg, /<ellipse /);
  assert.match(svg, />A<\/text>/);
  assert.match(svg, />B<\/text>/);
  assert.match(svg, />C<\/text>/);
});

test('conic 圆锥曲线支持竖轴焦点（vertical:1）与抛物线四方向开口（opening:0/1/2/3）', () => {
  const ellipseY = normalizeFigureSpec({
    template: 'conic',
    variant: 'ellipse_y',
    labels: ['F₁', 'F₂'],
    params: { a: 4, b: 2 },
  });
  assert.equal(ellipseY.variant, 'ellipse');
  assert.equal(ellipseY.params.vertical, 1);
  const ellipseX = normalizeFigureSpec({
    template: 'conic',
    variant: 'ellipse',
    labels: ['F₁', 'F₂'],
    params: { a: 4, b: 2 },
  });
  assert.notEqual(renderFigureSvg(ellipseY).svg, renderFigureSvg(ellipseX).svg);

  const hyperbolaY = normalizeFigureSpec({
    template: 'conic',
    variant: 'hyperbola',
    labels: ['F₁', 'F₂'],
    params: { a: 2, b: 1.5, vertical: 1, showAsymptotes: 1 },
  });
  assert.match(renderFigureSvg(hyperbolaY).svg, /stroke-dasharray/);

  const paraUp = normalizeFigureSpec({
    template: 'conic',
    variant: 'parabola_up',
    labels: ['F'],
    params: { p: 2, showDirectrix: 1 },
  });
  const paraRight = normalizeFigureSpec({
    template: 'conic',
    variant: 'parabola',
    labels: ['F'],
    params: { p: 2, showDirectrix: 1 },
  });
  assert.equal(paraUp.variant, 'parabola');
  assert.equal(paraUp.params.opening, 2);
  assert.notEqual(renderFigureSvg(paraUp).svg, renderFigureSvg(paraRight).svg);
  assert.match(renderFigureSvg(paraUp).svg, />准线<\/text>/);
});

test('chart 概率统计模板支持直方图（含纵轴字母刻度）、正态分布、散点回归、条形/折线与韦恩图', () => {
  // 频率分布直方图（含未知字母 a 与组距刻度 55..105）
  const hist = normalizeFigureSpec({
    template: 'chart',
    variant: 'histogram',
    labels: [],
    params: {},
    chart: {
      xLabel: '红灯等待时间/秒',
      yLabel: '频率/组距',
      bins: [55, 65, 75, 85, 95, 105],
      heights: [0.01, 0.025, 0.035, 0.02, 0.01],
      yLabels: ['0.01', '0.025', 'a', '0.02', '0.01'],
    },
    caption: '红灯等待时间频率分布直方图',
  });
  const histSvg = renderFigureSvg(hist).svg;
  assert.match(histSvg, />频率\/组距<\/text>/);
  assert.match(histSvg, />红灯等待时间\/秒<\/text>/);
  assert.match(histSvg, /font-style="italic"[^>]*>a<\/text>/);
  assert.match(histSvg, />55<\/text>/);
  assert.match(histSvg, />105<\/text>/);
  assert.match(histSvg, /stroke-dasharray="3 3"/);

  // 正态分布曲线与阴影
  const normal = normalizeFigureSpec({
    template: 'chart',
    variant: 'normal',
    labels: [],
    params: {},
    chart: { mu: 110, sigma: 10, shadeFrom: 100, shadeTo: 120 },
  });
  const normalSvg = renderFigureSvg(normal).svg;
  assert.match(normalSvg, /fill-opacity="0\.18"/);
  assert.match(normalSvg, />110<\/text>/);

  // 散点图 + 自动最小二乘回归线
  const scatter = normalizeFigureSpec({
    template: 'chart',
    variant: 'scatter',
    labels: [],
    params: {},
    chart: {
      xLabel: 'x',
      yLabel: 'y',
      dataPoints: [{ x: 1, y: 2.1 }, { x: 2, y: 3.9 }, { x: 3, y: 6.2 }, { x: 4, y: 7.8 }],
      showRegression: true,
    },
  });
  const scatterSvg = renderFigureSvg(scatter).svg;
  assert.match(scatterSvg, /<circle /);
  assert.match(scatterSvg, /stroke-dasharray="6 4"/);

  // 条形图与折线图
  const bar = normalizeFigureSpec({
    template: 'chart',
    variant: 'bar',
    labels: [],
    params: {},
    chart: { categories: ['甲', '乙', '丙'], values: [12, 24, 18] },
  });
  assert.match(renderFigureSvg(bar).svg, />乙<\/text>/);

  const lineChart = normalizeFigureSpec({
    template: 'chart',
    variant: 'line',
    labels: [],
    params: {},
    chart: { categories: ['1月', '2月', '3月'], values: [10, 18, 15] },
  });
  assert.match(renderFigureSvg(lineChart).svg, /<path d="M/);

  // 韦恩图
  const venn = normalizeFigureSpec({
    template: 'chart',
    variant: 'venn',
    labels: [],
    params: {},
    chart: { universe: 'Ω', sets: ['A', 'B'], regions: ['0.3', '0.2', '0.4', '0.1'] },
  });
  const vennSvg = renderFigureSvg(venn).svg;
  assert.match(vennSvg, />Ω<\/text>/);
  assert.match(vennSvg, />0\.2<\/text>/);
});
