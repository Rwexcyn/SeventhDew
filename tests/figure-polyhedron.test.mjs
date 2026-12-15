import test from 'node:test';
import assert from 'node:assert/strict';
import {
  figureTemplateCatalog,
  figureTemplateNames,
  normalizeFigureSpec,
  renderFigureSvg,
} from '../lib/figure-vector.ts';

const SQRT3 = Math.sqrt(3);
const H = 3 * SQRT3;
const Q17_CAPTION = '多面体ABCDPQ示意图（示意，请按题目核对）';

/** 第 17 题：底面平行四边形 ABCD + 顶边 PQ，M 为 BC 中点（与 tmp/figures/polyhedron-ABCDPQ.svg 同一套坐标）。 */
function q17Raw(overrides = {}) {
  return {
    template: 'polyhedron',
    labels: ['A', 'B', 'C', 'D', 'P', 'Q', 'M'],
    params: {},
    showHidden: true,
    caption: Q17_CAPTION,
    spacePoints: [
      { id: 'A', x: 0, y: 0, z: 0, label: 'A' },
      { id: 'B', x: 1, y: 0, z: 0, label: 'B' },
      { id: 'C', x: 3, y: 2 * SQRT3, z: 0, label: 'C' },
      { id: 'D', x: 2, y: 2 * SQRT3, z: 0, label: 'D' },
      { id: 'P', x: 2, y: SQRT3, z: H, label: 'P' },
      { id: 'Q', x: 1, y: 0, z: H, label: 'Q' },
      { id: 'M', x: 2, y: SQRT3, z: 0, label: 'M' },
    ],
    spaceSegments: [
      { from: [1, 0, H], to: [0, 0, 0] }, // QA
      { from: [1, 0, H], to: [1, 0, 0] }, // QB
      { from: [1, 0, H], to: [2, SQRT3, H] }, // QP
      { from: [2, SQRT3, H], to: [3, 2 * SQRT3, 0] }, // PC
      { from: [2, SQRT3, H], to: [2, 2 * SQRT3, 0], hidden: true }, // PD
      { from: [0, 0, 0], to: [1, 0, 0] }, // AB
      { from: [1, 0, 0], to: [3, 2 * SQRT3, 0] }, // BC
      { from: [3, 2 * SQRT3, 0], to: [2, 2 * SQRT3, 0] }, // CD
      { from: [0, 0, 0], to: [2, 2 * SQRT3, 0], hidden: true }, // AD
      { from: [2, SQRT3, 0], to: [2, 2 * SQRT3, 0], hidden: true, auxiliary: true }, // MD
    ],
    ...overrides,
  };
}

/** 三棱柱 ABC-A₁B₁C₁（不同形状 + 下标标签 + 隐藏棱 + 辅助线 CM）。 */
function prismRaw() {
  return {
    template: 'polyhedron',
    caption: '三棱柱 ABC-A₁B₁C₁ 与中线 CM',
    spacePoints: [
      { id: 'A', x: 0, y: 0, z: 0, label: 'A' },
      { id: 'B', x: 2, y: 0, z: 0, label: 'B' },
      { id: 'C', x: 1, y: 2, z: 0, label: 'C' },
      { id: 'A₁', x: 0, y: 0, z: 2.5, label: 'A₁' },
      { id: 'B₁', x: 2, y: 0, z: 2.5, label: 'B₁' },
      { id: 'C₁', x: 1, y: 2, z: 2.5, label: 'C₁' },
      { id: 'M', x: 1, y: 0, z: 0, label: 'M' },
    ],
    spaceSegments: [
      { from: [0, 0, 0], to: [2, 0, 0] }, // AB
      { from: [2, 0, 0], to: [1, 2, 0], hidden: true }, // BC
      { from: [1, 2, 0], to: [0, 0, 0], hidden: true }, // CA
      { from: [0, 0, 2.5], to: [2, 0, 2.5] }, // A₁B₁
      { from: [2, 0, 2.5], to: [1, 2, 2.5] }, // B₁C₁
      { from: [1, 2, 2.5], to: [0, 0, 2.5] }, // C₁A₁
      { from: [0, 0, 0], to: [0, 0, 2.5] }, // AA₁
      { from: [2, 0, 0], to: [2, 0, 2.5] }, // BB₁
      { from: [1, 2, 0], to: [1, 2, 2.5], hidden: true }, // CC₁
      { from: [1, 0, 0], to: [1, 2, 0], hidden: true, auxiliary: true }, // CM
    ],
  };
}

function parseTexts(svg) {
  return [...svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map((match) => {
    const attrs = match[1];
    return {
      x: Number(/\bx="([-\d.]+)"/.exec(attrs)?.[1]),
      y: Number(/\by="([-\d.]+)"/.exec(attrs)?.[1]),
      size: Number(/font-size="([-\d.]+)"/.exec(attrs)?.[1]),
      italic: attrs.includes('font-style="italic"'),
      text: match[2],
    };
  });
}

function parseLines(svg) {
  return [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"([^>]*)\/>/g)].map((match) => ({
    from: { x: Number(match[1]), y: Number(match[2]) },
    to: { x: Number(match[3]), y: Number(match[4]) },
    attrs: match[5],
  }));
}

function charWidthFactor(char) {
  return /[\u2e80-\uffff]/.test(char) ? 1 : 0.58;
}

function labelBox(entry) {
  const width = [...entry.text].reduce((sum, char) => sum + charWidthFactor(char), 0) * entry.size;
  const height = entry.size * 0.75;
  return { left: entry.x - width / 2, right: entry.x + width / 2, top: entry.y - height / 2, bottom: entry.y + height / 2 };
}

function distanceToSegment(point, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSq)) : 0;
  return Math.hypot(point.x - (from.x + dx * t), point.y - (from.y + dy * t));
}

/**
 * 通用版式检查：标签齐全、不越界、互不重叠、不压线；图注在标签下方且不压字。
 * 返回解析出的标签、线段，便于按模板再做棱/虚线计数断言。
 */
function assertCleanLayout(rendered, expected) {
  const { svg, width, height } = rendered;
  const texts = parseTexts(svg);
  const lines = parseLines(svg);
  const caption = texts.find((entry) => !entry.italic) ?? null;
  const labels = texts.filter((entry) => entry.italic);
  const names = labels.map((entry) => entry.text);

  assert.deepEqual([...names].sort(), [...expected.labels].sort(), `标签不齐：实际 ${names.join(',')}，期望 ${expected.labels.join(',')}`);

  const boxes = labels.map((entry) => ({ entry, ...labelBox(entry) }));
  for (const box of boxes) {
    assert.ok(box.left >= -0.5 && box.right <= width + 0.5, `标签 ${box.entry.text} 横向越界：${JSON.stringify(box)}`);
    assert.ok(box.top >= -0.5 && box.bottom <= height + 0.5, `标签 ${box.entry.text} 纵向越界：${JSON.stringify(box)}`);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      assert.ok(overlapX < 1 || overlapY < 1, `标签 ${a.entry.text} 与 ${b.entry.text} 重叠`);
    }
  }
  for (const entry of labels) {
    for (const line of lines) {
      const distance = distanceToSegment(entry, line.from, line.to);
      assert.ok(distance > 7, `标签 ${entry.text} 压线（到线段距离 ${distance.toFixed(1)}）`);
    }
  }

  if (expected.caption === undefined) {
    assert.equal(caption, null, '未传 caption 时不应生成图注文字');
  } else {
    assert.ok(caption, '缺少图注');
    assert.equal(caption.text, expected.caption);
    const captionWidth = [...caption.text].reduce((sum, char) => sum + charWidthFactor(char), 0) * caption.size;
    assert.ok(caption.x - captionWidth / 2 >= 0 && caption.x + captionWidth / 2 <= width, '图注横向越界');
    const captionTop = caption.y - caption.size * 0.95;
    const lowestLabel = Math.max(...boxes.map((box) => box.bottom));
    assert.ok(lowestLabel + 2 <= captionTop, `图注压字：标签最低 ${lowestLabel.toFixed(1)}，图注顶部 ${captionTop.toFixed(1)}`);
  }

  const dashed = lines.filter((line) => line.attrs.includes('stroke-dasharray'));
  assert.ok(dashed.length >= (expected.minDashed ?? 0), `虚线不足：${dashed.length} 条，至少需要 ${expected.minDashed} 条`);
  return { labels, lines, dashed, caption };
}

test('polyhedron 模板已注册，catalog 说明覆盖 spacePoints/spaceSegments/hidden/auxiliary', () => {
  assert.ok(figureTemplateNames.includes('polyhedron'));
  const catalog = figureTemplateCatalog();
  assert.match(catalog, /polyhedron/);
  assert.match(catalog, /spacePoints/);
  assert.match(catalog, /spaceSegments/);
  assert.match(catalog, /hidden/);
  assert.match(catalog, /auxiliary/);
  assert.match(catalog, /z=0/);

  const spec = normalizeFigureSpec({ template: 'polyhedron', spacePoints: [], spaceSegments: [] });
  assert.ok(spec);
  assert.equal(spec.template, 'polyhedron');
});

test('第17题 ABCDPQ：标签齐全、隐藏棱深色虚线、MD 辅助虚线、不是四棱锥、图注不压字', () => {
  const spec = normalizeFigureSpec(q17Raw());
  assert.ok(spec);
  assert.equal(spec.template, 'polyhedron');
  assert.equal(spec.spacePoints.length, 7);
  assert.equal(spec.spaceSegments.length, 10);
  assert.equal(spec.spaceSegments.filter((segment) => segment.hidden).length, 3, 'AD、PD、MD 都标记为 hidden');
  assert.equal(spec.spaceSegments.filter((segment) => segment.auxiliary).length, 1, '只有 MD 是 auxiliary');

  const rendered = renderFigureSvg(spec);
  assert.equal(rendered.width, 420);
  assert.equal(rendered.height, 360);
  assert.match(rendered.svg, /viewBox="0 0 420 360"/);

  const { lines, dashed } = assertCleanLayout(rendered, {
    labels: ['A', 'B', 'C', 'D', 'P', 'Q', 'M'],
    caption: Q17_CAPTION,
    minDashed: 3,
  });

  const solid = lines.filter((line) => !line.attrs.includes('stroke-dasharray'));
  const darkDashed = dashed.filter((line) => line.attrs.includes('#17232c'));
  const auxiliaryDashed = dashed.filter((line) => line.attrs.includes('#40525e'));

  // QA,QB,QP,PC,AB,BC,CD = 7 条实线；AD,PD = 2 条深色虚线；MD = 1 条浅色辅助虚线。
  assert.equal(lines.length, 10, '总棱数应为 10（8 条多面体棱 + AD 隐藏棱 + MD 辅助线）');
  assert.equal(solid.length, 7, '可见实线应为 7 条');
  assert.equal(darkDashed.length, 2, '隐藏棱虚线应为 2 条（AD、PD）');
  assert.equal(auxiliaryDashed.length, 1, '辅助虚线应为 1 条（MD）');

  // 四棱锥 P-ABCD 只有 8 条棱且没有 Q；这里用标签 + 棱数 + 虚线分布卡死，不能退化成四棱锥。
  assert.ok(!rendered.svg.includes('四棱锥'), '图注/画面不应出现“四棱锥”');
  assert.match(rendered.svg, />Q<\/text>/);
  assert.match(rendered.svg, />M<\/text>/);

  // 只有 M 是“只被辅助线连出”的点，应画小圆点标记；其他多面体顶点不画圆点。
  assert.equal((rendered.svg.match(/<circle /g) ?? []).length, 1, '仅 M 应画圆点');
  assert.ok(rendered.svg.includes('fill="#f7f9fb"'), '基面应有淡填充，便于看出底面平行四边形');
});

test('第17题 showHidden:false：隐藏棱 AD/PD 不画，辅助线 MD 仍保留', () => {
  const spec = normalizeFigureSpec(q17Raw({ showHidden: false }));
  assert.ok(spec);
  assert.equal(spec.showHidden, false);

  const rendered = renderFigureSvg(spec);
  const { lines, dashed } = assertCleanLayout(rendered, {
    labels: ['A', 'B', 'C', 'D', 'P', 'Q', 'M'],
    caption: Q17_CAPTION,
    minDashed: 1,
  });
  const darkDashed = dashed.filter((line) => line.attrs.includes('#17232c'));
  const auxiliaryDashed = dashed.filter((line) => line.attrs.includes('#40525e'));
  assert.equal(darkDashed.length, 0, 'showHidden:false 时不画隐藏棱');
  assert.equal(auxiliaryDashed.length, 1, '辅助线 MD 默认仍画（始终保留）');
  assert.equal(lines.length, 8, '7 条可见棱 + 1 条辅助线');
});

test('无图注默认 420x360；自定义尺寸按传入宽高排版且标签/图注不重叠', () => {
  const plain = normalizeFigureSpec(q17Raw({ caption: undefined }));
  assert.ok(plain);
  const plainRendered = renderFigureSvg(plain);
  assert.equal(plainRendered.width, 420);
  assert.equal(plainRendered.height, 360);
  assertCleanLayout(plainRendered, {
    labels: ['A', 'B', 'C', 'D', 'P', 'Q', 'M'],
    caption: undefined,
    minDashed: 3,
  });

  const big = normalizeFigureSpec(q17Raw({ width: 640, height: 480 }));
  assert.ok(big);
  const bigRendered = renderFigureSvg(big);
  assert.equal(bigRendered.width, 640);
  assert.equal(bigRendered.height, 480);
  assert.match(bigRendered.svg, /viewBox="0 0 640 480"/);
  assertCleanLayout(bigRendered, {
    labels: ['A', 'B', 'C', 'D', 'P', 'Q', 'M'],
    caption: Q17_CAPTION,
    minDashed: 3,
  });
});

test('第二个多面体（三棱柱，含下标标签）：不同形状也能自动缩放/避让/区分隐藏棱与辅助线', () => {
  const spec = normalizeFigureSpec(prismRaw());
  assert.ok(spec);
  const rendered = renderFigureSvg(spec);
  const { lines, dashed } = assertCleanLayout(rendered, {
    labels: ['A', 'B', 'C', 'A₁', 'B₁', 'C₁', 'M'],
    caption: '三棱柱 ABC-A₁B₁C₁ 与中线 CM',
    minDashed: 4,
  });
  const solid = lines.filter((line) => !line.attrs.includes('stroke-dasharray'));
  const darkDashed = dashed.filter((line) => line.attrs.includes('#17232c'));
  const auxiliaryDashed = dashed.filter((line) => line.attrs.includes('#40525e'));
  assert.equal(lines.length, 10, '三棱柱 9 条棱 + 1 条辅助线');
  assert.equal(solid.length, 6, 'AB、A₁B₁、B₁C₁、C₁A₁、AA₁、BB₁ 为可见实线');
  assert.equal(darkDashed.length, 3, 'BC、CA、CC₁ 为隐藏虚线');
  assert.equal(auxiliaryDashed.length, 1, 'CM 为辅助虚线');
  assert.equal((rendered.svg.match(/<circle /g) ?? []).length, 1, '仅 M 画圆点');
});

test('spaceSegments 也接受顶点 id 写法；>20 个顶点/棱不会被旧上限截断', () => {
  // id → 坐标解析；找不到的 id 线段直接丢弃，不会画到原点。
  const tetra = normalizeFigureSpec({
    template: 'polyhedron',
    spacePoints: [
      { id: 'A', x: 0, y: 0, z: 0, label: 'A' },
      { id: 'B', x: 2, y: 0, z: 0, label: 'B' },
      { id: 'C', x: 1, y: 2, z: 0, label: 'C' },
      { id: 'D', x: 1, y: 0.8, z: 2.4, label: 'D' },
    ],
    spaceSegments: [
      { from: 'A', to: 'B' },
      { from: 'B', to: 'C', hidden: true },
      { from: 'C', to: 'A', hidden: true },
      { from: 'A', to: 'D' },
      { from: 'B', to: 'D' },
      { from: 'C', to: 'D' },
      { from: 'A', to: '不存在' }, // 丢弃
      { from: 'Q', to: [1, 1, 1] }, // 丢弃
    ],
  });
  assert.ok(tetra);
  assert.equal(tetra.spaceSegments.length, 6);
  assert.deepEqual(tetra.spaceSegments[0].from, [0, 0, 0]);
  assert.deepEqual(tetra.spaceSegments[0].to, [2, 0, 0]);
  const tetraRendered = renderFigureSvg(tetra);
  const tetraLines = parseLines(tetraRendered.svg);
  assert.equal(tetraLines.length, 6);
  assert.equal(tetraLines.filter((line) => line.attrs.includes('stroke-dasharray')).length, 2);

  // 旧上限是 20；polyhedron 需要完整保留全部顶点与棱。
  const pointCount = 24;
  const chain = normalizeFigureSpec({
    template: 'polyhedron',
    caption: '链式多面体',
    spacePoints: Array.from({ length: pointCount }, (_, index) => ({
      id: `V${index}`, x: index, y: (index % 3) * 0.6, z: (index % 4) * 0.5, label: `V${index}`,
    })),
    spaceSegments: Array.from({ length: pointCount - 1 }, (_, index) => ({ from: `V${index}`, to: `V${index + 1}` })),
  });
  assert.ok(chain);
  assert.equal(chain.spacePoints.length, pointCount);
  assert.equal(chain.spaceSegments.length, pointCount - 1);
  const chainRendered = renderFigureSvg(chain);
  assert.match(chainRendered.svg, /^<svg [^>]+><rect [^>]+\/>/);
  assert.equal(parseLines(chainRendered.svg).length, pointCount - 1);
});

test('空/非法多面体数据容错：不抛异常、输出仍是合法 SVG', () => {
  for (const raw of [
    { template: 'polyhedron' },
    { template: 'polyhedron', spacePoints: [], spaceSegments: [], spacePolygons: [] },
    { template: 'polyhedron', spacePoints: 'not-array', spaceSegments: 'not-array' },
  ]) {
    const spec = normalizeFigureSpec(raw);
    assert.ok(spec, '合法 template 应归一化成 spec');
    const rendered = renderFigureSvg(spec);
    assert.equal(rendered.width, 420);
    assert.equal(rendered.height, 360);
    assert.match(rendered.svg, /^<svg [^>]+viewBox="0 0 420 360"[^>]*>[\s\S]*<\/svg>$/);
    assert.equal(parseLines(rendered.svg).length, 0, '没有几何数据时不应画线');
    assert.equal(parseTexts(rendered.svg).length, 0, '没有 caption 时不应有文字');
  }

  // 非法坐标被夹成 0、非法棱被丢弃、零长度棱渲染时跳过。
  const messy = normalizeFigureSpec({
    template: 'polyhedron',
    caption: '非法数据兜底',
    spacePoints: [
      { id: 'A', x: 'oops', y: null, z: 0 },
      { id: 'B', x: 1, y: 2, z: 3 },
    ],
    spaceSegments: [
      { from: ['a', 0, 0], to: [1, 2, 3] },
      { from: [0, 0, 0], to: [0, 0, 0] },
      { from: 'A', to: 'B' },
    ],
  });
  assert.ok(messy);
  assert.equal(messy.spacePoints.length, 2);
  assert.deepEqual([messy.spacePoints[0].x, messy.spacePoints[0].y, messy.spacePoints[0].z], [0, 0, 0]);
  assert.equal(messy.spaceSegments.length, 2, '非法端点丢弃，零长度保留给渲染层跳过');
  const messyRendered = renderFigureSvg(messy);
  assert.match(messyRendered.svg, /^<svg [^>]+>/);
  assert.equal(parseLines(messyRendered.svg).length, 1, '零长度棱不画，只画 A-B');
  assert.equal(parseTexts(messyRendered.svg).filter((entry) => entry.italic).length, 2, 'A、B 标签仍在');

  // 非法原始输入直接返回 null。
  assert.equal(normalizeFigureSpec(null), null);
  assert.equal(normalizeFigureSpec(undefined), null);
  assert.equal(normalizeFigureSpec('polyhedron'), null);
  assert.equal(normalizeFigureSpec({ template: 'not-a-template' }), null);
});

test('兼容现有 cuboid / pyramid / solid：默认尺寸、caption、spacePoints/spaceSegments 行为不变', () => {
  const cuboid = normalizeFigureSpec({
    template: 'cuboid',
    labels: ['A', 'B', 'C', 'D', 'A₁', 'B₁', 'C₁', 'D₁'],
    params: { w: 2, d: 2, h: 2 },
    spacePoints: [{ id: 'P', x: 1, y: 1, z: 2 }],
    spaceSegments: [{ from: [0, 0, 0], to: [1, 1, 0], hidden: true }],
    caption: '正方体截面示意',
  });
  assert.ok(cuboid);
  const cuboidRendered = renderFigureSvg(cuboid);
  assert.equal(cuboidRendered.width, 360);
  assert.equal(cuboidRendered.height, 240);
  assert.match(cuboidRendered.svg, />P<\/text>/);
  assert.match(cuboidRendered.svg, /stroke-dasharray/);
  assert.match(cuboidRendered.svg, />正方体截面示意<\/text>/);
  assert.ok(!cuboidRendered.svg.includes('#40525e'), 'cuboid 不使用 polyhedron 的辅助线画法');

  // auxiliary 字段在旧模板上也能被 normalize 保留，且不破坏 cuboid 渲染。
  const cuboidWithAux = normalizeFigureSpec({
    template: 'cuboid',
    params: { w: 2, d: 2, h: 2 },
    spaceSegments: [{ from: [0, 0, 0], to: [1, 1, 1], auxiliary: true }],
  });
  assert.ok(cuboidWithAux);
  assert.equal(cuboidWithAux.spaceSegments?.[0]?.auxiliary, true);
  assert.match(renderFigureSvg(cuboidWithAux).svg, /<line /);

  const pyramidRendered = renderFigureSvg(normalizeFigureSpec({
    template: 'pyramid', labels: ['P', 'A', 'B', 'C', 'D'], params: { sides: 4, r: 2, h: 3 }, caption: '四棱锥',
  }));
  assert.equal(pyramidRendered.width, 360);
  assert.equal(pyramidRendered.height, 240);
  assert.match(pyramidRendered.svg, />P<\/text>/);
  assert.match(pyramidRendered.svg, />四棱锥<\/text>/);

  const solidRendered = renderFigureSvg(normalizeFigureSpec({
    template: 'solid', variant: 'cylinder', params: { r: 2, h: 3 }, labels: ['O'],
  }));
  assert.equal(solidRendered.width, 360);
  assert.equal(solidRendered.height, 240);
  assert.match(solidRendered.svg, /<path /);

  // 带 caption 时 body 高度扣除图注带：cuboid 底部标签不应压到图注。
  const cuboidLabels = parseTexts(cuboidRendered.svg).filter((entry) => entry.italic);
  const cuboidCaption = parseTexts(cuboidRendered.svg).find((entry) => !entry.italic);
  assert.ok(cuboidCaption);
  const lowestCuboidLabel = Math.max(...cuboidLabels.map((entry) => labelBox(entry).bottom));
  assert.ok(lowestCuboidLabel + 2 <= cuboidCaption.y - cuboidCaption.size * 0.95, 'cuboid 标签不应压图注');
});
