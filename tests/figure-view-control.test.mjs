import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
