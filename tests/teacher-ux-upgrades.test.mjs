import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('随手录单题、难度筛选与标注、知识点题数统计与同义标签归并', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'jianti-teacher-ux-'));
  try {
    const result = spawnSync(process.execPath, ['--import', './server/register.mjs', '--import', 'tsx', 'tests/fixtures/teacher-ux-upgrades.mjs'], {
      env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
