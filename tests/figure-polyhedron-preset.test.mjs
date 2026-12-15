import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('多面体预设：识别第17题结构、校验 polyhedron 输出并拒绝四棱锥错位', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'jianti-figure-polyhedron-preset-'));
  try {
    const result = spawnSync(process.execPath, ['--import', './server/register.mjs', '--import', 'tsx', 'tests/fixtures/figure-polyhedron-preset.mjs'], {
      env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: 'utf8', timeout: 60000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
