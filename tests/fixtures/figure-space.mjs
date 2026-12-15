import assert from 'node:assert/strict';
import { normalizeFigureSpec, renderFigureSvg } from '../../lib/figure-vector.ts';

const spec = normalizeFigureSpec({
  template: 'cuboid', labels: ['A', 'B', 'C', 'D', 'A₁', 'B₁', 'C₁', 'D₁'], params: { w: 2, d: 2, h: 2 },
  spacePoints: [{ id: 'P', x: 2, y: 1, z: 0 }, { id: 'Q', x: 1, y: 2, z: 2 }],
  spaceSegments: [{ from: [0, 0, 0], to: [2, 1, 0] }],
  spacePolygons: [{ points: [[0, 0, 0], [2, 1, 0], [1, 2, 2]] }],
  caption: '正方体截面示意',
});
assert.ok(spec);
const { svg } = renderFigureSvg(spec);
assert.match(svg, />P<\/text>/);
assert.match(svg, />Q<\/text>/);
assert.match(svg, /<polygon /);
assert.match(svg, /<line /);
console.log('figure space ok');
