import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('查重全量扫描、精确计数与默认学段兜底', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'jianti-question-dedup-'));
  try {
    const result = spawnSync(process.execPath, ['--import', './server/register.mjs', '--import', 'tsx', 'tests/fixtures/question-dedup.mjs'], {
      env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
