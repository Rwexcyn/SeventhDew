import assert from 'node:assert/strict';
import {
  buildPolyhedronRetryText,
  buildTrapezoidPyramidPreset,
  descriptionConflictsWithPreset,
  detectPolyhedronPreset,
  inspectPolyhedronSpec,
  looksLikeComplexPyramid,
  normalizeMathText,
} from '../../lib/polyhedron-preset.ts';
import { normalizeFigureSpec } from '../../lib/figure-vector.ts';

const Q22_STEM = '如图，四棱锥$P-ABCD$中，$\\angle ABC=\\angle BCD=90^\\circ$，$AB=2$，$CD=CB=CP=1$，点$P$在底面$ABCD$上的射影为线段$BD$的中点$M$.\n（1）若$E$为棱$PB$的中点，求证：$CE\\parallel$平面$PAD$；\n（2）求二面角$A-PB-C$的平面角的余弦值.';
const Q22_ANALYSIS = '（1）取 $AB$ 的中点为 $F$，连接 $EF$，$CF$。由题意可证 $CF\\parallel AD$，$EF\\parallel AP$……所以 $CE\\parallel$ 平面 $PAD$。';
const Q17_STEM = '如图，在多面体 $ABCDPQ$ 中，底面 $ABCD$ 是平行四边形，$\\angle DAB=60^\\circ,BC=2PQ=4AB=4,M$ 为 $BC$ 的中点，$PQ\\parallel BC,PD\\perp DC,QB\\perp MD$。';

/* ---------- 1. 题干识别与描述冲突 ---------- */
const preset = detectPolyhedronPreset({ stem: Q22_STEM, analysis: Q22_ANALYSIS, description: '' });
assert.ok(preset, '第22题题干应命中直角梯形底四棱锥预设');
assert.equal(preset.id, 'trapezoid-pyramid-PABCDME');
assert.equal(preset.height, 2);

// 第17题仍命中自己的预设
assert.equal(detectPolyhedronPreset({ stem: Q17_STEM, analysis: '' })?.id, 'parallelogram-wedge-ABCDPQ');
// 纯标准四棱锥/非本题题型不应误命中
assert.equal(detectPolyhedronPreset({ stem: '如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是正方形，$PA=PB=PC=PD=2$，求体积。', analysis: '' }), null);
assert.equal(detectPolyhedronPreset({ stem: '如图，在四棱锥 $P-ABCD$ 中，$\\angle ABC=\\angle BCD=90^\\circ$，$AB=2$，$CD=CB=CP=1$，点 $P$ 在底面 $ABCD$ 上的射影为线段 $BD$ 的中点 $M$。', analysis: '' }), null, '缺少 E 为 PB 中点时不应命中第22题预设');

// 老师描述冲突：换标准四棱锥 / 删 M/E / 额外点线 → 不走预设
for (const description of ['只要标准四棱锥 P-ABCD', '按四棱锥 P-ABCD 画', '删掉 E 点', '不要画 M 点', '去掉 E、M', '连接 PE', '连接 EF', '取 AB 中点 F 连 EF']) {
  assert.equal(detectPolyhedronPreset({ stem: Q22_STEM, analysis: '', description }), null, `描述「${description}」应尊重描述、禁用预设`);
}
// 与结构一致的描述不应禁用预设
for (const description of ['P 在 M 正上方，CE 用实线', 'E 为 PB 中点，BD/PM 用虚线', '不要画 F 点', '连接 CE、BD', '不要画成四棱锥，按多面体画']) {
  assert.ok(detectPolyhedronPreset({ stem: Q22_STEM, analysis: '', description }), `描述「${description}」不应禁用预设`);
}
assert.equal(descriptionConflictsWithPreset('只要标准四棱锥 P-ABCD'), true);

/* ---------- 2. 预设 spec 内容 ---------- */
const spec = preset.spec;
assert.equal(spec.template, 'polyhedron');
const points = new Map(spec.spacePoints.map((point) => [point.label, point]));
assert.deepEqual([...points.keys()].sort(), ['A', 'B', 'C', 'D', 'E', 'M', 'P']);
for (const name of ['A', 'B', 'C', 'D', 'P', 'M', 'E']) assert.ok(points.has(name), `应有顶点 ${name}`);
assert.equal(points.has('F'), false, '预设不能有 F');
const xyz = (name) => [points.get(name).x, points.get(name).y, points.get(name).z];
// 未旋转坐标为 A(0,0,0),B(2,0,0),C(2,1,0),D(1,1,0),M(1.5,.5,0),P(1.5,.5,2),E(1.75,.25,1)；
// 预设整体绕 z 轴旋转 -45°（xy 旋转、z 不变），让 C 落在 PB 右侧、CE 与 PB 分明。
assert.deepEqual(xyz('A'), [0, 0, 0]);
assert.deepEqual(xyz('B'), [1.4142, -1.4142, 0]);
assert.deepEqual(xyz('C'), [2.1213, -0.7071, 0]);
assert.deepEqual(xyz('D'), [1.4142, 0, 0]);
assert.deepEqual(xyz('M'), [1.4142, -0.7071, 0]);
assert.deepEqual(xyz('P'), [1.4142, -0.7071, 2]);
assert.deepEqual(xyz('E'), [1.4142, -1.0607, 1]);
assert.deepEqual(spec.labels, ['A', 'B', 'C', 'D', 'M', 'P', 'E']);
assert.match(spec.caption, /示意，请按题目核对/);

// 视角检查（与 renderPolyhedron 固定投影一致）：-45° 旋转后 C 在 PB 右侧、CE 与 PB 明显分开。
const project = ([x, y, z]) => ({ x: 1.4 * x - 0.15 * y, y: 0.18 * x - 0.38 * y - 0.78 * z });
const [Pp, Bp, Cp, Ep] = [project(xyz('P')), project(xyz('B')), project(xyz('C')), project(xyz('E'))];
const pbVec = { x: Bp.x - Pp.x, y: Bp.y - Pp.y };
const pbLen = Math.hypot(pbVec.x, pbVec.y);
const cToPb = Math.abs((Cp.x - Pp.x) * pbVec.y - (Cp.y - Pp.y) * pbVec.x) / pbLen;
const ceVec = { x: Cp.x - Ep.x, y: Cp.y - Ep.y };
const cePbAngle = (Math.acos((pbVec.x * ceVec.x + pbVec.y * ceVec.y) / (pbLen * Math.hypot(ceVec.x, ceVec.y))) * 180) / Math.PI;
assert.ok(cToPb / pbLen > 0.4, `C 应明显离开 PB 线（归一化距离 ${(cToPb / pbLen).toFixed(3)}，未旋转时约 0.004）`);
assert.ok(cePbAngle > 35, `CE 与 PB 应明显分开（夹角 ${cePbAngle.toFixed(1)}°）`);

const segmentPairs = spec.spaceSegments.map((segment) => {
  const from = spec.spacePoints.find((point) => point.x === segment.from[0] && point.y === segment.from[1] && point.z === segment.from[2]);
  const to = spec.spacePoints.find((point) => point.x === segment.to[0] && point.y === segment.to[1] && point.z === segment.to[2]);
  return { name: [from?.label, to?.label].sort().join(''), hidden: segment.hidden, auxiliary: Boolean(segment.auxiliary) };
});
const findSegment = (pair) => segmentPairs.find((segment) => segment.name === pair);
for (const pair of ['AB', 'BC', 'AP', 'BP', 'CP', 'CE']) {
  const segment = findSegment(pair);
  assert.ok(segment, `应有可见棱 ${pair}`);
  assert.equal(segment.hidden, false, `${pair} 应为实线`);
  assert.equal(segment.auxiliary, false, `${pair} 不应是辅助线`);
}
for (const pair of ['AD', 'CD', 'DP', 'BD', 'MP']) {
  const segment = findSegment(pair);
  assert.ok(segment, `应有隐藏线 ${pair}`);
  assert.equal(segment.hidden, true, `${pair} 应为 hidden 虚线`);
  assert.equal(segment.auxiliary, false, `${pair} 不是 auxiliary 辅助线`);
}
assert.equal(spec.spaceSegments.length, 11, '本题只应有 11 条线段');
assert.equal(segmentPairs.some((segment) => segment.auxiliary), false, '第22题不需要 auxiliary');
assert.equal(segmentPairs.some((segment) => ['EF', 'CF', 'AF', 'BF'].includes(segment.name)), false, '不要画解析里的 EF/CF 等');

/* ---------- 3. 校验器：正确通过 / 错误拒绝 ---------- */
assert.deepEqual(inspectPolyhedronSpec(spec, preset), { ok: true, issues: [] });

const normalized = normalizeFigureSpec(spec);
assert.ok(normalized, 'normalizeFigureSpec 应接受 polyhedron');
assert.equal(normalized.template, 'polyhedron');
assert.equal(normalized.spacePoints.length, 7);
assert.equal(normalized.spaceSegments.length, 11);
assert.deepEqual(inspectPolyhedronSpec(normalized, preset), { ok: true, issues: [] });

// 旧 bug：pyramid（P-ABCD + 额外点 M/E/F）判不合格
const oldPyramid = normalizeFigureSpec({
  template: 'pyramid', labels: ['P', 'A', 'B', 'C', 'D'], params: { sides: 4, r: 1.2, h: 1.6 },
  spacePoints: [{ id: 'M', x: 0.6, y: 0.6, z: 0, label: 'M' }, { id: 'E', x: 0.6, y: 0, z: 0.8, label: 'E' }, { id: 'F', x: 0, y: 0, z: 0, label: 'F' }],
});
const oldVerdict = inspectPolyhedronSpec(oldPyramid, preset);
assert.equal(oldVerdict.ok, false);
assert.match(oldVerdict.issues[0], /polyhedron/);
assert.match(oldVerdict.issues[0], /pyramid/);

// 画了 F + EF/CF
const withF = {
  ...normalized,
  spacePoints: [...normalized.spacePoints, { id: 'F', label: 'F', x: 1.7, y: 0.3, z: 0.6 }],
  spaceSegments: [
    ...normalized.spaceSegments,
    { from: [1.7, 0.3, 0.6], to: [1.4142, -1.0607, 1], hidden: false },
    { from: [1.7, 0.3, 0.6], to: [2.1213, -0.7071, 0], hidden: false },
  ],
};
const fVerdict = inspectPolyhedronSpec(withF, preset);
assert.equal(fVerdict.ok, false);
assert.ok(fVerdict.issues.some((issue) => /多了本题没有的顶点 F/.test(issue)), '应指出多画了 F');
assert.ok(fVerdict.issues.some((issue) => /原图没有 F/.test(issue)));
assert.ok(fVerdict.issues.some((issue) => /多画了线段/.test(issue)));

// 缺少 E
const missingE = { ...normalized, spacePoints: normalized.spacePoints.filter((point) => point.label !== 'E') };
assert.equal(inspectPolyhedronSpec(missingE, preset).ok, false);
assert.ok(inspectPolyhedronSpec(missingE, preset).issues.some((issue) => /缺少顶点 E/.test(issue)));

// CE 被画成虚线
const ceHidden = {
  ...normalized,
  spaceSegments: normalized.spaceSegments.map((segment) => {
    const isCe = Math.abs(segment.to[0] - 1.4142) < 1e-3 && Math.abs(segment.to[1] + 1.0607) < 1e-3 && Math.abs(segment.to[2] - 1) < 1e-3;
    return isCe ? { ...segment, hidden: true } : segment;
  }),
};
assert.equal(inspectPolyhedronSpec(ceHidden, preset).ok, false);
assert.ok(inspectPolyhedronSpec(ceHidden, preset).issues.some((issue) => /CE/.test(issue)));

// PM 被标成 auxiliary 而不是普通隐藏线
const pmAux = {
  ...normalized,
  spaceSegments: normalized.spaceSegments.map((segment) => {
    const isPm = Math.abs(segment.from[2] - 2) < 1e-6 && Math.abs(segment.to[2]) < 1e-6
      && Math.abs(segment.from[0] - 1.4142) < 1e-3 && Math.abs(segment.to[1] + 0.7071) < 1e-3;
    return isPm ? { ...segment, auxiliary: true } : segment;
  }),
};
assert.equal(inspectPolyhedronSpec(pmAux, preset).ok, false);
assert.ok(inspectPolyhedronSpec(pmAux, preset).issues.some((issue) => /PM/.test(issue)));

// AD 被画成实线
const adVisible = {
  ...normalized,
  spaceSegments: normalized.spaceSegments.map((segment) => {
    const isAd = Math.abs(segment.from[0]) < 1e-6 && Math.abs(segment.from[1]) < 1e-6
      && Math.abs(segment.to[0] - 1.4142) < 1e-3 && Math.abs(segment.to[1]) < 1e-3 && Math.abs(segment.to[2]) < 1e-6;
    return isAd ? { ...segment, hidden: false } : segment;
  }),
};
assert.equal(inspectPolyhedronSpec(adVisible, preset).ok, false);
assert.ok(inspectPolyhedronSpec(adVisible, preset).issues.some((issue) => /AD/.test(issue)));

// P 画在底面中心上方（不在 M 正上方）
// 旋转后底面中心 ≈ (1.2374, -0.5303)；M = (1.4142, -0.7071)。
const pAboveCenter = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => point.label === 'P' ? { ...point, x: 1.2374, y: -0.5303 } : point),
};
assert.equal(inspectPolyhedronSpec(pAboveCenter, preset).ok, false);
assert.ok(inspectPolyhedronSpec(pAboveCenter, preset).issues.some((issue) => /P 必须在 M 正上方/.test(issue)));

// E 不在 PB 中点
const eWrong = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => point.label === 'E' ? { ...point, x: 1.4142, y: -0.7071, z: 1 } : point),
};
assert.equal(inspectPolyhedronSpec(eWrong, preset).ok, false);
assert.ok(inspectPolyhedronSpec(eWrong, preset).issues.some((issue) => /E 应为 PB 的中点/.test(issue)));

// 底面画成镜像（x 取反）：形状长度仍对，但方向/视角不对
const mirrored = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => ({ ...point, x: -point.x })),
  spaceSegments: normalized.spaceSegments.map((segment) => ({
    ...segment,
    from: [-segment.from[0], segment.from[1], segment.from[2]],
    to: [-segment.to[0], segment.to[1], segment.to[2]],
  })),
};
assert.equal(inspectPolyhedronSpec(mirrored, preset).ok, false);
assert.ok(inspectPolyhedronSpec(mirrored, preset).issues.some((issue) => /逆时针|视角不对/.test(issue)));

// 多画 PE（虽然 P/E 都是合法顶点，但 PE 不是本题允许的线段）
const extraPe = {
  ...normalized,
  spaceSegments: [...normalized.spaceSegments, { from: [1.4142, -0.7071, 2], to: [1.4142, -1.0607, 1], hidden: false }],
};
assert.equal(inspectPolyhedronSpec(extraPe, preset).ok, false);
assert.ok(inspectPolyhedronSpec(extraPe, preset).issues.some((issue) => /多画了线段 (PE|EP)/.test(issue)));

// 整体 ×2 缩放不符合 AB=2、BC=CD=1 的绝对长度，应判不合格
const scaled = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => ({ ...point, x: point.x * 2, y: point.y * 2, z: point.z * 2 })),
  spaceSegments: normalized.spaceSegments.map((segment) => ({
    ...segment,
    from: segment.from.map((value) => value * 2),
    to: segment.to.map((value) => value * 2),
  })),
};
const scaledVerdict = inspectPolyhedronSpec(scaled, preset);
assert.equal(scaledVerdict.ok, false);
assert.ok(scaledVerdict.issues.some((issue) => /AB=2/.test(issue)));

// 旧的未旋转坐标：形状关系全对，但 C 会落在 PB 线上、CE 与 PB 重叠 → 必须判不合格
const unrotatedCoords = {
  A: [0, 0, 0], B: [2, 0, 0], C: [2, 1, 0], D: [1, 1, 0], M: [1.5, 0.5, 0], P: [1.5, 0.5, 2], E: [1.75, 0.25, 1],
};
const unrotatedPairs = [
  ['A', 'D', true], ['D', 'C', true], ['P', 'D', true], ['B', 'D', true], ['P', 'M', true],
  ['A', 'B', false], ['B', 'C', false], ['P', 'A', false], ['P', 'B', false], ['P', 'C', false], ['C', 'E', false],
];
const unrotated = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => ({ ...point, x: unrotatedCoords[point.label][0], y: unrotatedCoords[point.label][1], z: unrotatedCoords[point.label][2] })),
  spaceSegments: unrotatedPairs.map(([a, b, hidden]) => ({ from: unrotatedCoords[a], to: unrotatedCoords[b], hidden })),
};
const unrotatedVerdict = inspectPolyhedronSpec(unrotated, preset);
assert.equal(unrotatedVerdict.ok, false, '未旋转坐标应被判不合格');
assert.ok(unrotatedVerdict.issues.some((issue) => /视角不对/.test(issue)), '应提示视角偏离 -45°');
assert.ok(unrotatedVerdict.issues.some((issue) => /CE 与 PB 重叠/.test(issue)), '应说明 CE 与 PB 重叠');

// 不同示意高度（h=3）不影响视角与形状，应通过
const taller = {
  ...normalized,
  spacePoints: normalized.spacePoints.map((point) => {
    if (point.label === 'P') return { ...point, z: 3 };
    if (point.label === 'E') return { ...point, z: 1.5 };
    return point;
  }),
  spaceSegments: normalized.spaceSegments.map((segment) => ({
    ...segment,
    from: [segment.from[0], segment.from[1], segment.from[2] === 2 ? 3 : segment.from[2] === 1 ? 1.5 : segment.from[2]],
    to: [segment.to[0], segment.to[1], segment.to[2] === 2 ? 3 : segment.to[2] === 1 ? 1.5 : segment.to[2]],
  })),
};
assert.deepEqual(inspectPolyhedronSpec(taller, preset), { ok: true, issues: [] });

/* ---------- 4. 通用复杂棱锥判定 ---------- */
assert.equal(looksLikeComplexPyramid(Q22_STEM), true);
assert.equal(looksLikeComplexPyramid('如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是正方形，$PA=PB=PC=PD=2$，求该棱锥的体积。'), false, '纯标准四棱锥不应强行改 polyhedron');
assert.equal(looksLikeComplexPyramid('如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是正方形，$E$ 为 $PA$ 的中点，求证：$BE\\parallel$ 平面 $PCD$。'), true, '带额外点 E 的四棱锥应走 polyhedron');
assert.equal(looksLikeComplexPyramid('如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是直角梯形，$AB\\parallel CD$，求其体积。'), true, '非标准底应走 polyhedron');
assert.equal(looksLikeComplexPyramid('如图，在四棱锥 $P-ABCD$ 中，底面 $ABCD$ 是正方形，$PA\\perp$ 底面 $ABCD$，$AB=2$。'), true, '顶点不在底面中心正上应走 polyhedron');
assert.equal(looksLikeComplexPyramid('如图，在正四棱锥 $P-ABCD$ 中，底面边长为 2，侧棱长为 3，求其体积。'), false);
assert.equal(looksLikeComplexPyramid('如图，在四面体 $ABCD$ 中，$E$ 为 $AB$ 的中点，求异面直线 $CE$ 与 $AD$ 所成角。'), true);
assert.equal(looksLikeComplexPyramid('如图，在正四面体 $ABCD$ 中，棱长为 2，求其体积。'), false);
assert.equal(looksLikeComplexPyramid(Q17_STEM), false);

/* ---------- 5. 重试提示 ---------- */
const retry = buildPolyhedronRetryText(preset, ['template 用了 pyramid']);
assert.match(retry, /polyhedron/);
assert.match(retry, /不要用 pyramid/);
assert.match(retry, /原图没有 F/);
assert.match(retry, /"label":"E"/);
assert.match(retry, /"label":"M"/);
assert.match(retry, /"hidden":true/);
assert.match(retry, /直接采用/);
assert.doesNotMatch(retry, /auxiliary":true/, '第22题重试提示不应要求 auxiliary');

// 不同高度构造
const custom = buildTrapezoidPyramidPreset(3);
assert.equal(custom.height, 3);
assert.equal(custom.spec.spacePoints.find((point) => point.id === 'P').z, 3);
assert.equal(custom.spec.spacePoints.find((point) => point.id === 'E').z, 1.5);

console.log('figure pyramid preset ok');
