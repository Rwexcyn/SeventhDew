import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { selectDocumentWindow } from '../lib/document-list.ts';

test('解析文档不会被算进待处理；全部题目已入库的 reviewing 原卷算已入库', () => {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE documents(id TEXT PRIMARY KEY,owner_id TEXT,name TEXT,status TEXT,page_count INTEGER,source_removed_at TEXT,created_at TEXT,source_role TEXT DEFAULT 'paper');
    CREATE TABLE extraction_runs(document_id TEXT,page_number INTEGER,status TEXT);
    CREATE TABLE document_jobs(document_id TEXT PRIMARY KEY,status TEXT);
    CREATE TABLE questions(document_id TEXT,status TEXT);
  `);
  const insert = db.prepare("INSERT INTO documents VALUES(?, 'teacher', ?, ?, ?, NULL, '2026-12-09T00:00:00Z', ?)");
  insert.run('ans-complete', '解析-完成', 'complete', 10, 'answer');
  insert.run('ans-uploading', '解析-分页中', 'uploading', 10, 'answer');
  insert.run('paper-approved', '原卷-全入库', 'reviewing', 1, 'paper');
  insert.run('paper-pending', '原卷-待审', 'reviewing', 1, 'paper');
  insert.run('paper-incomplete', '原卷-页未齐', 'reviewing', 2, 'paper');
  db.exec(`
    INSERT INTO extraction_runs VALUES ('paper-approved',1,'complete');
    INSERT INTO extraction_runs VALUES ('paper-pending',1,'complete');
    INSERT INTO extraction_runs VALUES ('paper-incomplete',1,'complete');
    INSERT INTO questions VALUES ('paper-approved','approved');
    INSERT INTO questions VALUES ('paper-pending','pending');
    INSERT INTO questions VALUES ('paper-incomplete','approved');
  `);
  const window = selectDocumentWindow(db, 'teacher', { pageSize: 50 });
  assert.deepEqual(window.counts, { all: 5, preprocessing: 2, pending_review: 1, reviewed: 2 });
  assert.deepEqual(selectDocumentWindow(db, 'teacher', { group: 'preprocessing' }).ids.sort(), ['ans-uploading', 'paper-incomplete']);
  assert.deepEqual(selectDocumentWindow(db, 'teacher', { group: 'reviewed' }).ids.sort(), ['ans-complete', 'paper-approved']);
  db.close();
});
