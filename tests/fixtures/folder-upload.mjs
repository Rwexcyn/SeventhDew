import assert from 'node:assert/strict';
import { getSqlite } from '../../db/index.ts';
import { ensureDatabase } from '../../db/bootstrap.ts';
import { uploadDocument } from '../../server/services/document-upload.ts';

await ensureDatabase();
const base = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const ids = [];
for (const [name, suffix] of [['试卷.pdf', 'paper'], ['全解析.pdf', 'answer']]) {
  const form = new FormData();
  form.append('file', new File([Buffer.concat([base, Buffer.from(suffix)])], name, { type: 'application/pdf' }));
  form.append('pageCount', '0');
  form.append('paperSetName', '文件夹上传测试');
  form.append('paperSetMode', 'folder');
  form.append('subject', '数学');
  form.append('grade', '高三');
  const result = await uploadDocument('teacher', form, { subject: '数学', stage: 'high' });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.ok(result.body?.id);
  ids.push(result.body.id);
}
const db = getSqlite();
const set = db.prepare("SELECT id, name, import_mode FROM paper_sets WHERE owner_id='teacher'").get();
assert.equal(set.name, '文件夹上传测试');
assert.equal(set.import_mode, 'folder');
const docs = db.prepare("SELECT id, paper_set_id, source_role FROM documents WHERE owner_id='teacher' ORDER BY id").all();
assert.equal(docs.length, 2);
assert.ok(docs.every((doc) => doc.paper_set_id === set.id));
// 文件夹导入不在上传阶段猜角色：两份都先落 paper，等识别内容判断
assert.ok(docs.every((doc) => doc.source_role === 'paper'));
db.close();
