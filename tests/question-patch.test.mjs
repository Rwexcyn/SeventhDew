import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('题库轻量编辑支持原卷已删除、变式与共享包题目，且已入库题重复编辑不被旧异常拦截', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'jianti-question-patch-'));
  try {
    const result = spawnSync(process.execPath, ['--import', './server/register.mjs', '--import', 'tsx', 'tests/fixtures/question-patch.mjs'], {
      env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
