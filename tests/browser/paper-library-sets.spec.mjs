import { test, expect } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'node:path';

// 试卷库合并后：上传原卷按套聚合（一行一套，展开看原卷/解析），组卷作品仍单独一行。
test.use({ extraHTTPHeaders: { 'oai-authenticated-user-id': 'paper-sets-browser' } });
test.use({ storageState: { cookies: [{ name: 'teacher-db-scope', value: encodeURIComponent(JSON.stringify({ subject: '数学', stage: 'high' })), domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }], origins: [] } });

test('试卷库按套聚合、展开文件、修改详情、移动与旧入口跳转', async ({ page, request }) => {
  test.setTimeout(90000);
  const db = new Database(path.join(process.env.JIANTI_E2E_DATA_DIR, 'teacher-question-bank.sqlite3'));
  const stamp = new Date().toISOString();
  const folderResponse = await request.post('/api/paper-folders', { data: { name: '2026' } });
  expect(folderResponse.ok()).toBe(true);
  const folder = (await folderResponse.json()).folder;

  // 一套 = 1 原卷 + 1 解析；解析上的题不应算进套的题量。
  db.prepare("INSERT INTO paper_sets (id,owner_id,name,subject,grade,folder_id,created_at,updated_at) VALUES ('set-merge','paper-sets-browser','合并测试套','数学','高三',?,?,?)").run(folder.id, stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('set-paper','paper-sets-browser','合并测试套原卷.pdf','application/pdf','reviewing','数学','高三','paper','set-merge',12,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('set-answer','paper-sets-browser','合并测试套解析.pdf','application/pdf','complete','数学','高三','answer','set-merge',8,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO questions (id,document_id,number,type,stem,answer,analysis,status,needs_human_review,page_number,bbox_json,created_at,updated_at) VALUES ('set-q1','set-paper','1','fill','第一题','2','代入求解','approved',0,1,'{}',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO questions (id,document_id,number,type,stem,answer,analysis,status,needs_human_review,page_number,bbox_json,created_at,updated_at) VALUES ('set-q2','set-paper','2','fill','第二题','','','pending',0,1,'{}',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO questions (id,document_id,number,type,stem,status,needs_human_review,page_number,bbox_json,created_at,updated_at) VALUES ('set-aq1','set-answer','1','fill','解析里的题','approved',0,1,'{}',?,?)").run(stamp, stamp);

  const paperResponse = await request.post('/api/papers', { data: {
    id: 'assembled-merge', title: '合并后的组卷作品', questionIds: ['set-q1'],
    settings: { templateId: 'preset-homework', subject: '数学', stage: 'high', sections: [{ id: 'one', title: '一、填空', acceptedTypes: ['fill'], questionIds: ['set-q1'], defaultScore: 5 }] },
  } });
  expect(paperResponse.ok()).toBe(true);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/papers');
  await expect(page.locator('.asset-table tbody tr')).toHaveCount(2);
  await expect(page.locator('.paper-library-header')).toContainText('1 套原卷 · 2 份文件 · 1 份组卷作品');
  await expect(page.getByRole('tab', { name: /全部试卷/ })).toContainText('2');
  await expect(page.getByRole('tab', { name: /上传原卷/ })).toContainText('1');
  await expect(page.getByRole('tab', { name: /组卷作品/ })).toContainText('1');
  await expect(page.locator('.side-nav')).not.toContainText('试卷套');
  await page.screenshot({ path: 'tmp/paper-library-merged-1440.png', fullPage: true });

  // 展开：原卷 + 解析都在套里，题量只统计原卷
  await page.getByLabel('展开 合并测试套 的文件').click();
  const files = page.locator('.asset-expand-row .asset-set-files');
  await expect(files).toContainText('合并测试套原卷.pdf');
  await expect(files).toContainText('合并测试套解析.pdf');
  await expect(files).toContainText('待审核 1/2');
  await expect(files).toContainText('已对齐');
  await expect(page.locator('.asset-expand-actions')).toContainText('按套识别（1）');
  await expect(page.locator('.asset-expand-actions')).toContainText('生成解析（1）');
  const setRow = page.locator('.asset-table tbody tr').filter({ hasText: '合并测试套' }).first();
  await expect(setRow).toContainText('2 题');
  await expect(setRow).toContainText('1 题已入库');
  await page.screenshot({ path: 'tmp/paper-library-merged-expanded-1440.png', fullPage: true });

  // 修改详情：标题落套，年级同步到套内文件
  await page.getByLabel('合并测试套 操作').click();
  await page.getByRole('button', { name: '修改详情', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '修改试卷详情' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('试卷名称').fill('合并测试套改名');
  await dialog.getByLabel('年级').fill('高二');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('.asset-title').filter({ hasText: '合并测试套改名' })).toBeVisible();
  expect(db.prepare("SELECT name FROM paper_sets WHERE id='set-merge'").pluck().get()).toBe('合并测试套改名');
  expect(db.prepare("SELECT grade FROM documents WHERE paper_set_id='set-merge' AND id='set-paper'").pluck().get()).toBe('高二');
  expect(db.prepare("SELECT grade FROM documents WHERE paper_set_id='set-merge' AND id='set-answer'").pluck().get()).toBe('高二');

  // 移动到未分文件夹
  await page.getByLabel('合并测试套改名 操作').click();
  await page.getByLabel('移动合并测试套改名').selectOption('');
  await expect.poll(() => db.prepare("SELECT folder_id FROM paper_sets WHERE id='set-merge'").pluck().get()).toBe(null);

  // 旧入口统一跳回试卷库
  await page.goto('/papers/sets');
  await expect(page).toHaveURL(/\/papers$/);
  await expect(page.getByRole('heading', { name: '试卷库' })).toBeVisible();
  db.close();
});
