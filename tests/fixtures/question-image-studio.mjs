import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  QuestionImageStudio,
  originalAssetPage,
  resolveInitialPage,
  resolvePageSwitch,
} from '../../components/QuestionImageStudio.tsx';

// 通过 tsx 直接加载真实 .tsx 组件，校验初始页纯函数与参考图页签的渲染结构。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const box = { x: 10, y: 10, width: 80, height: 20 };
const page = (n) => ({
  id: `page-${n}`,
  pageNumber: n,
  imageUrl: `/api/files/documents/doc-1/pages/p${n}.jpg`,
  width: 1200,
  height: 1700,
  extractionStatus: 'complete',
  extractionAttempt: 1,
});
const pages = [1, 2, 3, 4].map(page);
const asset = (overrides = {}) => ({
  id: 'asset',
  kind: 'figure',
  role: 'question',
  page: 2,
  bbox: box,
  label: '题图',
  url: '/api/files/a.jpg',
  generatedKind: null,
  ...overrides,
});
const question = (overrides = {}) => ({
  id: 'q-16',
  number: '16',
  type: 'answer',
  stem: '题干',
  answer: '',
  analysis: '',
  page: 2,
  bbox: box,
  regions: [{ page: 2, bbox: box }],
  assets: [],
  tags: [],
  confidence: 0.9,
  needsHumanReview: false,
  status: 'pending',
  source: { documentId: 'doc-1', documentName: 'Word 导入卷', subject: '数学', grade: '高一' },
  ...overrides,
});

// 1. 第16题：文字/region 在 page 2，原卷配图资产在 page 3；已生成的 vector/sculta/crop/jsxgraph 资产页不参与。
const q16 = question({
  assets: [
    asset({ id: 'vector', page: 2, generatedKind: 'vector' }),
    asset({ id: 'sculta', page: 2, generatedKind: 'sculta' }),
    asset({ id: 'crop', page: 2, role: 'answer', generatedKind: 'crop' }),
    asset({ id: 'jsx', page: 2, generatedKind: 'jsxgraph' }),
    asset({ id: 'original-question', page: 3, role: 'question', label: '配图', generatedKind: null }),
  ],
});
assert.equal(originalAssetPage({ page: 3, generatedKind: null }), 3);
for (const kind of ['vector', 'sculta', 'crop', 'jsxgraph']) {
  assert.equal(originalAssetPage({ page: 3, generatedKind: kind }), null, `生成图 ${kind} 不应作为初始页依据`);
}
assert.equal(originalAssetPage({ page: 0, generatedKind: null }), null);
assert.equal(originalAssetPage({ page: Number.NaN, generatedKind: null }), null);
assert.equal(resolveInitialPage(q16, pages), 3);

// 2. 只有生成图时退回题目范围页 / 题目页 / 首页。
assert.equal(
  resolveInitialPage(question({ page: 1, regions: [{ page: 2, bbox: box }], assets: [asset({ page: 3, generatedKind: 'vector' })] }), pages),
  2,
);
assert.equal(
  resolveInitialPage(question({ page: 2, regions: [], assets: [asset({ page: 3, generatedKind: 'sculta' })] }), pages),
  2,
);
assert.equal(resolveInitialPage(question({ page: 4, regions: [], assets: [] }), pages), 4);

// 3. pages 尚未加载（空数组）时仍能按原卷配图资产页定位。
assert.equal(resolveInitialPage(q16, []), 3);

// 4. 原卷题图优先于答案图；只有原卷答案图时也可作为参考页；生成图不能越权。
assert.equal(
  resolveInitialPage(question({ assets: [asset({ id: 'answer', page: 4, role: 'answer' }), asset({ id: 'q', page: 3, role: 'question' })] }), pages),
  3,
);
assert.equal(resolveInitialPage(question({ assets: [asset({ id: 'answer-only', page: 4, role: 'answer' })] }), pages), 4);
assert.equal(resolveInitialPage(question({ regions: [], assets: [asset({ page: 3, generatedKind: 'crop' })] }), pages), 2);

// 5. 资产页/区域页不在 pages 或页码非法时不选，避免页码与画面不一致。
assert.equal(resolveInitialPage(question({ assets: [asset({ page: 99 })] }), pages), 2);
assert.equal(resolveInitialPage(question({ assets: [asset({ page: 0 })] }), pages), 2);
assert.equal(resolveInitialPage(question({ page: 9, regions: [{ page: 8, bbox: box }], assets: [] }), [page(3), page(4)]), 3);

// 6. 切页时换页并清空裁剪框；点击当前页保持原框不动。
assert.deepEqual(resolvePageSwitch(2, 3), { pageNumber: 3, cropBox: { x: 0, y: 0, width: 0, height: 0 } });
assert.equal(resolvePageSwitch(3, 3), null);
assert.equal(resolvePageSwitch(3, 0), null);

// 7. 参考图页签渲染：默认第 3 页；缩略图含全部页的 imageUrl + 页码；当前页高亮且唯一；缩略图条在裁剪画布之前。
const html = renderToStaticMarkup(
  React.createElement(QuestionImageStudio, {
    open: true,
    onClose() {},
    question: q16,
    pages,
    onInsert() {},
    onDelete() {},
    onAdvancedCrop() {},
  }),
);
const thumbs = [...html.matchAll(/aria-label="切换到第 (\d+) 页"/g)].map((match) => Number(match[1]));
assert.deepEqual(thumbs, [1, 2, 3, 4]);
for (const item of pages) {
  assert.ok(html.includes(`src="${item.imageUrl}"`), `缩略图缺少第 ${item.pageNumber} 页图片`);
  assert.ok(html.includes(`<span>第 ${item.pageNumber} 页</span>`), `缩略图缺少第 ${item.pageNumber} 页页码`);
}
assert.match(html, /<button[^>]*class="active"[^>]*aria-current="page"[^>]*aria-label="切换到第 3 页"/);
assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
assert.match(html, /alt="原卷第 3 页"/);
assert.ok(html.includes('src="/api/files/documents/doc-1/pages/p3.jpg"'));
assert.ok(
  html.indexOf('class="image-studio-page-thumbs"') > 0
    && html.indexOf('class="image-studio-page-thumbs"') < html.indexOf('class="image-crop-stage"'),
  '缩略图条应位于裁剪画布之前（正常文档流，不覆盖画布）',
);

// 8. 样式：缩略图条横向可滚动、正常文档流、当前页高亮，窄屏有适配。
const css = readFileSync(path.join(root, 'app/globals.css'), 'utf8');
const thumbRule = css.match(/\.image-studio-page-thumbs\s*\{([^}]*)\}/)?.[1] ?? '';
assert.match(thumbRule, /overflow-x:\s*auto/);
assert.match(thumbRule, /overflow-y:\s*hidden/);
assert.doesNotMatch(thumbRule, /position:\s*(absolute|fixed)/);
assert.match(css, /\.image-studio-page-thumbs button\.active\s*\{[^}]*border-color/);
assert.match(css, /@media \(max-width: 760px\) \{[^}]*\.image-studio-page-thumbs/);

console.log('question image studio ok');
