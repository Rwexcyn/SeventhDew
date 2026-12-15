import assert from 'node:assert/strict';
import { getSqlite } from '../../db/index.ts';
import { ensureDatabase } from '../../db/bootstrap.ts';
import { autoAlignSet, recognizeSet } from '../../lib/set-recognition.ts';

await ensureDatabase();
const db = getSqlite(), stamp = new Date().toISOString();
db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES ('set-folder','teacher','文件夹导入测试','数学','高三','folder',?,?)").run(stamp, stamp);
for (const [id, name, role, status] of [
  ['doc-paper', '原卷.pdf', 'paper', 'reviewing'],
  ['doc-answer-1', '解析一.pdf', 'paper', 'complete'],
  ['doc-answer-2', '解析二.pdf', 'paper', 'complete'],
]) {
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?, 'teacher', ?, 'application/pdf', ?, '数学', '高三', ?, 'set-folder', 1, ?, ?)")
    .run(id, name, status, role, stamp, stamp);
}
for (const [id, number, stem] of [['q1', '1', '第一题'], ['q2', '2', '第二题']]) {
  db.prepare("INSERT INTO questions (id,document_id,number,type,stem,page_number,bbox_json,created_at,updated_at) VALUES (?, 'doc-paper', ?, 'fill', ?, 1, '{}', ?, ?)")
    .run(id, number, stem, stamp, stamp);
}

// 原卷自己也带答案/解析（真实场景：试卷识别时就把答案带出来了）也不能被误判成解析。
db.prepare("UPDATE questions SET answer='1', analysis=? WHERE document_id='doc-paper'").run('解析'.repeat(1200));
// 文件夹模式：即使三份文档都还是 paper 角色，也按内容判出两份解析，并选有题的原卷。
const result = await recognizeSet('teacher', 'set-folder');
assert.equal(result.paperName, '原卷.pdf');
assert.equal(result.answerDocCount, 2);
assert.deepEqual(
  db.prepare("SELECT id, source_role FROM documents WHERE paper_set_id='set-folder' ORDER BY id").all().map((row) => ({ ...row })),
  [
    { id: 'doc-answer-1', source_role: 'answer' },
    { id: 'doc-answer-2', source_role: 'answer' },
    { id: 'doc-paper', source_role: 'paper' },
  ],
);
assert.ok(result.errors.some((message) => message.includes('没有已保存的页面')));

// 自动对齐：文件夹套不要求先有解析角色，全部文档收尾后应触发识别。
const auto = await autoAlignSet('teacher', 'set-folder');
assert.ok(auto, 'autoAlignSet should run for a folder set without a pre-labeled answer document');
assert.equal(auto.answerDocCount, 2);
db.close();
