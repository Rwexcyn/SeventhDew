import assert from 'node:assert/strict';
import { ensureDatabase } from '../../db/bootstrap.ts';
import { getSqlite } from '../../db/index.ts';
import { getWorkbenchSets } from '../../lib/workbench-sets.ts';

await ensureDatabase();
const db = getSqlite(), stamp = new Date().toISOString();
db.prepare("INSERT INTO paper_sets (id,owner_id,name,subject,grade,import_mode,created_at,updated_at) VALUES ('set-a','teacher','按套进度测试','数学','高一','folder',?,?)").run(stamp, stamp);
for (const [id, name, role, status, pages] of [
  ['doc-p', '原卷.pdf', 'paper', 'reviewing', 2],
  ['doc-a', '解析.pdf', 'answer', 'complete', 3],
]) {
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?, 'teacher', ?, 'application/pdf', ?, '数学', '高一', ?, 'set-a', ?, ?, ?)")
    .run(id, name, status, role, pages, stamp, stamp);
}
db.exec(`
  INSERT INTO extraction_runs (id,document_id,page_number,provider,model,status,created_at) VALUES ('run-p1','doc-p',1,'test','test','complete','${stamp}'),('run-p2','doc-p',2,'test','test','complete','${stamp}');
  INSERT INTO questions (id,document_id,number,type,stem,status,page_number,bbox_json,created_at,updated_at) VALUES ('q1','doc-p','1','fill','第一题','approved',1,'{}','${stamp}','${stamp}'),('q2','doc-p','2','fill','第二题','pending',1,'{}','${stamp}','${stamp}');
`);
const sets = await getWorkbenchSets('teacher');
assert.equal(sets.length, 1);
const set = sets[0];
assert.equal(set.name, '按套进度测试');
assert.equal(set.fileCount, 2);
assert.equal(set.answerFileCount, 1);
assert.equal(set.pageCount, 5);
assert.equal(set.completedPageCount, 5);
assert.equal(set.questionCount, 2);
assert.equal(set.approvedCount, 1);
assert.equal(set.group, 'pending_review');
assert.equal(set.recognitionStatus, 'ready');
assert.equal(set.primaryDocumentId, 'doc-p');
assert.deepEqual(set.files.map((file) => [file.role, file.name]), [['paper', '原卷.pdf'], ['answer', '解析.pdf']]);
db.close();
