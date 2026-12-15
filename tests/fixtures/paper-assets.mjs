import assert from 'node:assert/strict';
import { getSqlite } from '../../db/index.ts';
import { ensureDatabase } from '../../db/bootstrap.ts';
import { getPaperData, getUploadedPaperData, getApprovedQuestions, searchApprovedQuestions } from '../../lib/question-repository.ts';
import { normalizePaperSettings } from '../../lib/paper-templates.ts';
import { POST } from '../../server/http/handlers/papers/route.ts';
import { getPaperLibrary, createPaperFolder, deletePaperFolder, deleteLibraryPaper, updatePaperSet, deletePaperSet } from '../../lib/paper-library.ts';

await ensureDatabase();
const db = getSqlite(), timestamp = new Date().toISOString();
db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,created_at,updated_at) VALUES ('source','teacher','原卷','application/pdf','complete','数学','九年级',?,?)").run(timestamp, timestamp);
for (const id of ['q1', 'q2', 'unrelated']) db.prepare("INSERT INTO questions (id,document_id,number,type,stem,status,page_number,bbox_json,created_at,updated_at) VALUES (?,'source',?,'fill','题干','approved',1,'{}',?,?)").run(id, String(['q1','q2','unrelated'].indexOf(id)+1), timestamp, timestamp);
const settings = { templateId: 'preset-homework', subject: '数学', stage: 'middle', notice: '原有提示', infoFields: ['姓名'], answerSpaces: { q2: 55 }, sections: [{ id: 'section', title: '保留分组', questionIds: ['q2','q1'], defaultScore: 7, acceptedTypes: ['fill'] }], style: { bodySize: 14 } };
async function save(title) {
  return POST(new Request('http://localhost/api/papers', { method: 'POST', headers: { 'content-type': 'application/json', 'oai-authenticated-user-id': 'teacher' }, body: JSON.stringify({ id: 'paper', title, subtitle: '保留副标题', questionIds: ['q2','q1'], settings }) }));
}
assert.equal((await save('首次保存')).status, 201);
assert.equal((await save('更新当前作品')).status, 200);
assert.equal(db.prepare('SELECT COUNT(*) FROM papers').pluck().get(), 1);
db.prepare("UPDATE documents SET source_year=2025, source_exam_type='期末' WHERE id='source'").run();
const combined = await searchApprovedQuestions('teacher', {query: '题干 2025期末'});
assert.equal(combined.pagination.total, 3);
assert.equal(combined.questions.find(q => q.id === 'q1').lastUsed.paperTitle, '更新当前作品');
assert.equal((await searchApprovedQuestions('teacher', {query: '2024 期末'})).pagination.total, 0);
assert.equal((await searchApprovedQuestions('teacher', {query: '%'})).pagination.total, 0);
assert.deepEqual((await searchApprovedQuestions('teacher', {excludeRecentDays: 7})).questions.map(q => q.id), ['unrelated']);
const paper = await getPaperData('paper', 'teacher');
assert.deepEqual(paper.questions.map(q => q.id), ['q2','q1']);
const restored = normalizePaperSettings(paper.settings, paper.questions);
assert.deepEqual(restored.sections[0].questionIds, ['q2','q1']);
assert.equal(restored.sections[0].title, '保留分组');
assert.equal(restored.style.bodySize, 14);
assert.equal(restored.answerSpaces.q2, 55);
assert.equal(paper.subtitle, '保留副标题');
assert.equal(await getPaperData('paper', 'other'), null);
assert.deepEqual(await getApprovedQuestions('teacher', []), []);
db.prepare("UPDATE questions SET status='pending' WHERE id='q1'").run();
assert.equal((await getPaperData('paper', 'teacher')).questions.length, 2);
assert.equal((await save('不应悄悄丢题')).status, 400);
await deleteLibraryPaper('teacher', 'paper');
assert.equal(db.prepare('SELECT COUNT(*) FROM questions').pluck().get(), 3);
assert.equal(db.prepare('SELECT COUNT(*) FROM paper_items').pluck().get(), 0);
const folder = await createPaperFolder('teacher', '原卷归档', null);
db.prepare("UPDATE documents SET paper_folder_id = ? WHERE id='source'").run(folder.id);
for (const kind of ['imported', 'generated']) db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,source_kind,status,created_at,updated_at) VALUES (?,'teacher','不能显示为原卷','application/pdf',?,'complete',?,?)").run(kind, kind, timestamp, timestamp);
db.prepare("INSERT INTO questions (id,document_id,number,type,stem,status,page_number,bbox_json,created_at,updated_at) VALUES ('import-q','imported','1','fill','导入题','approved',1,'{}',?,?)").run(timestamp, timestamp);
const imported = await searchApprovedQuestions('teacher', { sourceKind: 'imported' });
assert.equal(imported.pagination.total, 1);
assert.equal(imported.questions[0].source.origin, 'imported');
assert.equal((await searchApprovedQuestions('other', { sourceKind: 'imported' })).pagination.total, 0);
const library = await getPaperLibrary('teacher');
assert.equal(library.papers.length, 1);
assert.equal(library.papers[0].kind, 'uploaded');
assert.equal(library.papers[0].folderId, folder.id);
assert.equal(library.papers[0].questionCount, 3);
assert.equal((await getPaperLibrary('other')).papers.length, 0);
await assert.rejects(deletePaperFolder('teacher', folder.id), /不为空/);
assert.equal(await getUploadedPaperData('source', 'other'), null);
assert.equal(await getUploadedPaperData('imported', 'teacher'), null);
assert.deepEqual((await getUploadedPaperData('source', 'teacher')).questions.map(q => q.number), ['1', '2', '3']);
db.prepare("UPDATE documents SET source_removed_at = ? WHERE id='source'").run(timestamp);
assert.equal((await getUploadedPaperData('source', 'teacher')).questions.length, 3);

// 试卷库按套聚合：一行 = 一套，套内文件（原卷 + 解析）全部列出，统计只看原卷。
db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, folder_id, created_at, updated_at) VALUES ('set-a','teacher','套聚合测试','数学','九年级',?,?,?)")
  .run(folder.id, timestamp, timestamp);
db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('set-paper','teacher','套聚合测试原卷.pdf','application/pdf','reviewing','数学','九年级','paper','set-a',2,?,?)").run(timestamp, timestamp);
db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('set-answer','teacher','套聚合测试解析.pdf','application/pdf','complete','数学','九年级','answer','set-a',2,?,?)").run(timestamp, timestamp);
db.prepare("INSERT INTO questions (id,document_id,number,type,stem,answer,analysis,status,page_number,bbox_json,created_at,updated_at) VALUES ('set-q1','set-paper','1','fill','套题一','','','approved',1,'{}',?,?)").run(timestamp, timestamp);
db.prepare("INSERT INTO questions (id,document_id,number,type,stem,answer,analysis,status,page_number,bbox_json,created_at,updated_at) VALUES ('set-q2','set-paper','2','fill','套题二','','','pending',1,'{}',?,?)").run(timestamp, timestamp);
// 文件级题目（模拟 12-09 后解析也出题）不应算进套的题量
db.prepare("INSERT INTO questions (id,document_id,number,type,stem,status,page_number,bbox_json,created_at,updated_at) VALUES ('set-aq1','set-answer','1','fill','解析里的题','approved',1,'{}',?,?)").run(timestamp, timestamp);
const setRow = (await getPaperLibrary('teacher')).papers.find((paper) => paper.id === 'set-a');
assert.equal(setRow.kind, 'uploaded');
assert.equal(setRow.setId, 'set-a');
assert.equal(setRow.title, '套聚合测试');
assert.equal(setRow.folderId, folder.id);
assert.equal(setRow.subject, '数学');
assert.equal(setRow.grade, '九年级');
assert.equal(setRow.files.length, 2);
assert.equal(setRow.answerFileCount, 1);
assert.equal(setRow.questionCount, 2);
assert.equal(setRow.approvedCount, 1);
assert.equal(setRow.missingAnswerCount, 2);
assert.equal(setRow.primaryDocumentId, 'set-paper');
assert.equal(setRow.status, 'reviewing');
assert.equal((await getPaperLibrary('teacher', { subject: '数学', stage: 'high' })).papers.some((paper) => paper.id === 'set-a'), false);

// 改详情：标题落套，科目/年级/年份同步到套内全部文件；文件夹范围不匹配时自动移出。
await updatePaperSet('teacher', 'set-a', { name: '套改名', year: 2026, examType: '二模' });
assert.equal(db.prepare("SELECT name FROM paper_sets WHERE id='set-a'").pluck().get(), '套改名');
assert.equal(db.prepare("SELECT source_year FROM documents WHERE id='set-paper'").pluck().get(), 2026);
assert.equal(db.prepare("SELECT source_exam_type FROM documents WHERE id='set-answer'").pluck().get(), '二模');
await updatePaperSet('teacher', 'set-a', { grade: '高三' });
assert.equal(db.prepare("SELECT folder_id FROM paper_sets WHERE id='set-a'").pluck().get(), null);
assert.equal((await getPaperLibrary('teacher', { subject: '数学', stage: 'high' })).papers.find((paper) => paper.id === 'set-a').questionCount, 2);
await updatePaperSet('teacher', 'set-a', { grade: '九年级', folderId: folder.id });
assert.equal(db.prepare("SELECT folder_id FROM paper_sets WHERE id='set-a'").pluck().get(), folder.id);

// 删除原文件：套和题目都保留，只清来源。
const setDelete = await deletePaperSet('teacher', 'set-a');
assert.equal(setDelete.questionsRetained, true);
assert.equal(db.prepare("SELECT COUNT(*) FROM paper_sets WHERE id='set-a'").pluck().get(), 1);
assert.equal(db.prepare("SELECT COUNT(*) FROM questions WHERE document_id='set-paper'").pluck().get(), 2);
assert.equal(db.prepare("SELECT COUNT(*) FROM documents WHERE paper_set_id='set-a' AND source_removed_at IS NULL").pluck().get(), 0);
const removedSet = (await getPaperLibrary('teacher')).papers.find((paper) => paper.id === 'set-a');
assert.equal(removedSet.sourceRemoved, true);
assert.equal(removedSet.questionCount, 2);
await assert.rejects(deletePaperSet('teacher', 'set-a'), /原文件已删除/);
db.close();
