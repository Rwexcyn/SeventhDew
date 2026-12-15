import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// .tsx 需要 tsx 加载器；用子进程运行 fixture，保证 `node --experimental-strip-types --test tests/*.test.mjs`（npm test）仍可通过。
test('题目图片弹窗：初始页优先原卷配图页 + 页码缩略图条', () => {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', path.join(root, 'tests/fixtures/question-image-studio.mjs')],
    { cwd: root, encoding: 'utf8', timeout: 60000 },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
