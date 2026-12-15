import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { folderSetName } from '../lib/paper-pairing.ts';

test('文件夹导入：子文件夹各一套，根目录文件归选中文件夹', () => {
  assert.equal(folderSetName(['2026年4月嘉兴二模', '试卷.pdf'], '试卷.pdf'), '2026年4月嘉兴二模');
  // 角色子文件夹（原卷/解析）不是套，继续往上取到考试文件夹
  assert.equal(folderSetName(['2026年4月嘉兴二模', '原卷', '试卷.pdf'], '试卷.pdf'), '2026年4月嘉兴二模');
  assert.equal(folderSetName(['2026年4月嘉兴二模', '解析', '答案.pdf'], '答案.pdf'), '2026年4月嘉兴二模');
  assert.equal(folderSetName(['2026年4月嘉兴二模', '2026嘉兴二模', '试卷.pdf'], '试卷.pdf'), '2026嘉兴二模');
  assert.equal(folderSetName([], '2026年4月嘉兴二模全解析.docx'), '2026年4月嘉兴二模');
});

test('真实数据库：文件夹套按内容判原卷/解析并自动对齐', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'jianti-folder-test-'));
  try {
    const result = spawnSync(process.execPath, ['--import', './server/register.mjs', '--import', 'tsx', 'tests/fixtures/folder-import.mjs'], {
      env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('真实上传：文件夹模式落在同一套，且不在上传阶段猜角色', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'jianti-folder-upload-'));
  try {
    const result = spawnSync(process.execPath, ['--import', './server/register.mjs', '--import', 'tsx', 'tests/fixtures/folder-upload.mjs'], {
      env: { ...process.env, JIANTI_DATA_DIR: directory }, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
