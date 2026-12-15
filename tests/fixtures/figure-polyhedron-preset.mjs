import assert from 'node:assert/strict';
import {
  buildPolyhedronRetryText,
  buildWedgePreset,
  descriptionConflictsWithPreset,
  detectPolyhedronPreset,
  extractWedgeHeight,
  inspectPolyhedronSpec,
  looksLikeGeneralPolyhedron,
  normalizeMathText,
} from '../../lib/polyhedron-preset.ts';
import { normalizeFigureSpec } from '../../lib/figure-vector.ts';

const STEM = '如图，在多面体 $ABCDPQ$ 中，底面 $ABCD$ 是平行四边形，$\\angle DAB=60^\\circ,BC=2PQ=4AB=4,M$ 为 $BC$ 的中点，$PQ\\parallel BC,PD\\perp DC,QB\\perp MD$。';
const ANALYSIS = '（2）因为 $QB\\perp MD$，所以 $PM\\perp MD$，所以 $PM\\perp$ 平面 $ABCD$。……解得 $PM=h=3\\sqrt{3}$。';

/* ---------- 1. 文本归一化与检测 ---------- */
assert.equal(normalizeMathText('$PQ\\parallel BC$'), 'PQ∥BC');
assert.equal(normalizeMathText('$M$ 为 $BC$ 的中点'), 'M 为 BC 的中点');

const preset = detectPolyhedronPreset({ stem: STEM, analysis: ANALYSIS, description: '' });
assert.ok(preset, '第17题题干应命中多面体 ABCDPQ 预设');
assert.equal(preset.id, 'parallelogram-wedge-ABCDPQ');
assert.ok(Math.abs(preset.height - 3 * Math.sqrt(3)) < 1e-3, '应从解析取到 h=3√3');

// 不相关题目不应误命中
assert.equal(detectPolyhedronPreset({ stem: '如图，在正方体 $ABCD-A_1B_1C_1D_1$ 中，求异面直线所成角。', analysis: '' }), null);
assert.equal(detectPolyhedronPreset({ stem: '如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是正方形。', analysis: '' }), null);
assert.equal(detectPolyhedronPreset({ stem: STEM, analysis: '', description: '只画底面 ABCD' }), null, '老师明确只画底面时不应走预设');
assert.equal(detectPolyhedronPreset({ stem: STEM, analysis: '', description: '不要画 MD 辅助线' }), null, '老师明确不画 MD 时不应走预设');
assert.ok(detectPolyhedronPreset({ stem: STEM, analysis: '', description: 'P 在 M 正上方，Q 在 B 正上方' }), '与结构一致的描述不应禁用预设');
assert.equal(descriptionConflictsWithPreset('按四棱锥 P-ABCD 画'), true);
assert.equal(descriptionConflictsWithPreset('不要画成四棱锥 P-ABCD，按多面体画'), false);
assert.equal(descriptionConflictsWithPreset('取 AD 中点 E，连接 PE'), true, '描述要求额外点 E/PE 时不应走预设');
assert.equal(descriptionConflictsWithPreset('不要画 E 点，保持现在的多面体'), false, '被否定的额外点不算冲突');
assert.equal(descriptionConflictsWithPreset('辅助线 MD 用虚线，P 在 M 上方'), false);
assert.equal(looksLikeGeneralPolyhedron(STEM), true);
assert.equal(looksLikeGeneralPolyhedron('如图，在正方体 $ABCD-A_1B_1C_1D_1$ 中'), false);
assert.equal(looksLikeGeneralPolyhedron('如图，多面体 $ABCD-A_1B_1C_1D_1$ 是长方体，求其外接球体积'), false, '题干明确是长方体时不应强行纠正');
assert.equal(looksLikeGeneralPolyhedron('如图，在多面体 $ABCD-A_1B_1C_1D_1$ 中，底面 $ABCD$ 是正方形，侧棱垂直于底面'), true, '非标准棱柱/多面体应走 polyhedron');
assert.equal(looksLikeGeneralPolyhedron('如图，在直三棱柱 $ABC-A_1B_1C_1$ 中，求异面直线所成角'), true);
assert.equal(extractWedgeHeight('', ANALYSIS, STEM), 3 * Math.sqrt(3));

/* ---------- 2. 预设 spec 内容 ---------- */
const spec = preset.spec;
assert.equal(spec.template, 'polyhedron');
assert.deepEqual(spec.labels, ['A', 'B', 'C', 'D', 'P', 'Q', 'M']);
const points = new Map(spec.spacePoints.map((point) => [point.label, point]));
for (const name of ['A', 'B', 'C', 'D', 'P', 'Q', 'M']) assert.ok(points.has(name), `应有顶点 ${name}`);
assert.equal(points.size, 7);
assert.deepEqual([points.get('A').x, points.get('A').y, points.get('A').z], [0, 0, 0]);
assert.deepEqual([points.get('B').x, points.get('B').y, points.get('B').z], [1, 0, 0]);
assert.deepEqual([points.get('D').x, points.get('D').y, points.get('D').z], [2, 3.4641, 0]);
assert.deepEqual([points.get('C').x, points.get('C').y, points.get('C').z], [3, 3.4641, 0]);
assert.deepEqual([points.get('M').x, points.get('M').y, points.get('M').z], [2, 1.7321, 0]);
assert.ok(Math.abs(points.get('P').x - 2) < 1e-6 && Math.abs(points.get('P').y - 1.7321) < 1e-6 && Math.abs(points.get('P').z - 5.1962) < 1e-3);
assert.ok(Math.abs(points.get('Q').x - 1) < 1e-6 && Math.abs(points.get('Q').y - 0) < 1e-6 && Math.abs(points.get('Q').z - 5.1962) < 1e-3);
assert.ok(points.get('P').z > 0 && points.get('P').z === points.get('Q').z, 'P/Q 同高且在底面上方');

const segmentPairs = spec.spaceSegments.map((segment) => {
  const from = spec.spacePoints.find((point) => point.x === segment.from[0] && point.y === segment.from[1] && point.z === segment.from[2]);
  const to = spec.spacePoints.find((point) => point.x === segment.to[0] && point.y === segment.to[1] && point.z === segment.to[2]);
  return { name: [from?.label, to?.label].sort().join(''), hidden: segment.hidden, auxiliary: Boolean(segment.auxiliary) };
});
const findSegment = (pair) => segmentPairs.find((segment) => segment.name === pair);
for (const pair of ['AQ', 'BQ', 'PQ', 'CP', 'AB', 'BC', 'CD']) {
  const segment = findSegment(pair);
  assert.ok(segment, `应有可见棱 ${pair}`);
  assert.equal(segment.hidden, false, `${pair} 应为实线`);
  assert.equal(segment.auxiliary, false, `${pair} 不应是辅助线`);
}
for (const pair of ['AD', 'DP']) {
  const segment = findSegment(pair);
  assert.ok(segment, `应有被遮挡棱 ${pair}`);
  assert.equal(segment.hidden, true, `${pair} 应为 hidden 虚线`);
  assert.equal(segment.auxiliary, false, `${pair} 不是辅助线`);
}
const md = findSegment('DM');
assert.ok(md, '应有辅助线 MD');
assert.equal(md.hidden, true, 'MD 应为 hidden');
assert.equal(md.auxiliary, true, 'MD 应为 auxiliary');
assert.equal(spec.spaceSegments.length, 10);

/* ---------- 3. 校验器：正确通过 / 错误拒绝 ---------- */
assert.deepEqual(inspectPolyhedronSpec(spec, preset), { ok: true, issues: [] });

// normalizeFigureSpec 后仍应通过（需要 figure-vector 的 polyhedron + auxiliary 支持）
const normalized = normalizeFigureSpec(spec);
assert.ok(normalized, 'normalizeFigureSpec 应接受 polyhedron');
assert.equal(normalized.template, 'polyhedron');
assert.ok(normalized.spaceSegments.some((segment) => segment.auxiliary === true), 'normalize 后应保留 auxiliary');
assert.deepEqual(inspectPolyhedronSpec(normalized, preset), { ok: true, issues: [] });

// 旧 bug：四棱锥 P-ABCD
const pyramidSpec = normalizeFigureSpec({
  template: 'pyramid', labels: ['P', 'A', 'B', 'C', 'D'], params: { sides: 4, r: 2, h: 3 },
  spacePoints: [{ id: 'M', x: 0, y: 0, z: 0, label: 'M' }, { id: 'Q', x: -1.732, y: 1, z: 3, label: 'Q' }],
});
const pyramidVerdict = inspectPolyhedronSpec(pyramidSpec, preset);
assert.equal(pyramidVerdict.ok, false);
assert.match(pyramidVerdict.issues[0], /polyhedron/);

// 漏画 MD 辅助线
const withoutMd = { ...normalized, spaceSegments: normalized.spaceSegments.filter((segment) => segment.auxiliary !== true) };
assert.equal(inspectPolyhedronSpec(withoutMd, preset).ok, false);
assert.ok(inspectPolyhedronSpec(withoutMd, preset).issues.some((issue) => /MD/.test(issue)));

// MD 只当隐藏棱、没标 auxiliary
const mdNotAux = {
  ...normalized,
  spaceSegments: normalized.spaceSegments.map((segment) => segment.auxiliary ? { from: segment.from, to: segment.to, hidden: true } : segment),
};
assert.equal(inspectPolyhedronSpec(mdNotAux, preset).ok, false);

// AD 没画成虚线
const adVisible = {
  ...normalized,
  spaceSegments: normalized.spaceSegments.map((segment) => {
    const isAd = segment.hidden && segment.from[2] === 0 && segment.to[2] === 0
      && segment.from[0] === 0 && segment.to[0] === 2;
    return isAd ? { ...segment, hidden: false } : segment;
  }),
};
assert.equal(inspectPolyhedronSpec(adVisible, preset).ok, false);
assert.ok(inspectPolyhedronSpec(adVisible, preset).issues.some((issue) => /AD/.test(issue)));

// 把 P 放到 BC 中点 M 上方之外：P 在底面中心上方（四棱锥错位）
const pAboveCenter = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => point.label === 'P' ? { ...point, x: 1.5, y: 1.7321 } : point),
};
assert.equal(inspectPolyhedronSpec(pAboveCenter, preset).ok, false);
assert.ok(inspectPolyhedronSpec(pAboveCenter, preset).issues.some((issue) => /P 必须在 M 正上方/.test(issue)));

// 把 Q 放到 A 上方（Q 应在 B 上方）
const qAboveA = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => point.label === 'Q' ? { ...point, x: 0, y: 0 } : point),
};
assert.equal(inspectPolyhedronSpec(qAboveA, preset).ok, false);

// 缺少顶点
const missingM = { ...normalized, spacePoints: normalized.spacePoints.filter((point) => point.label !== 'M') };
assert.equal(inspectPolyhedronSpec(missingM, preset).ok, false);
assert.ok(inspectPolyhedronSpec(missingM, preset).issues.some((issue) => /缺少顶点 M/.test(issue)));

// 多画了 PM 实线 / 多出顶点 E
const extraEdge = {
  ...normalized,
  spaceSegments: [...normalized.spaceSegments, { from: [2, 1.7321, 0], to: [2, 1.7321, 5.1962], hidden: false }],
};
assert.equal(inspectPolyhedronSpec(extraEdge, preset).ok, false);
const extraVertex = {
  ...normalized,
  spacePoints: [...normalized.spacePoints, { id: 'E', x: 1, y: 1.7321, z: 0, label: 'E' }],
};
assert.equal(inspectPolyhedronSpec(extraVertex, preset).ok, false);

// 不同缩放比例的等价坐标也应通过（渲染器会自动缩放）
const scaled = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => ({ ...point, x: point.x * 2, y: point.y * 2, z: point.z * 2 })),
  spaceSegments: normalized.spaceSegments.map((segment) => ({
    ...segment,
    from: segment.from.map((value) => value * 2),
    to: segment.to.map((value) => value * 2),
  })),
};
assert.deepEqual(inspectPolyhedronSpec(scaled, preset), { ok: true, issues: [] });

/* ---------- 4. 纠正提示 ---------- */
const retry = buildPolyhedronRetryText(preset, ['template 用了 pyramid']);
assert.match(retry, /polyhedron/);
assert.match(retry, /确定性|直接采用/);
assert.match(retry, /"label":"M"/);
assert.match(retry, /"auxiliary":true/);
assert.match(retry, /不是 P 在底面中心上方的四棱锥/);
const generalRetry = buildPolyhedronRetryText(null, ['template 用了 cuboid'], { general: true });
assert.match(generalRetry, /必须用 template="polyhedron"/);
assert.match(generalRetry, /auxiliary:true/);

// 不同高度也能构造
const custom = buildWedgePreset(4);
assert.equal(custom.height, 4);
assert.equal(custom.spec.spacePoints.find((point) => point.id === 'P').z, 4);

console.log('figure polyhedron preset ok');
