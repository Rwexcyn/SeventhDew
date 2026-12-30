import assert from "node:assert/strict";
import { getSqlite } from "../../db/index.ts";
import { ensureDatabase } from "../../db/bootstrap.ts";
import { uploadDocument } from "../../server/services/document-upload.ts";
import { extractAnswerBody, extractDirectShortAnswer, reconcileAllSetRoles, reconcileSetRoles, splitAnswersByNumber } from "../../lib/set-recognition.ts";
import { extractDocument } from "../../server/services/extraction.ts";
import { putFile } from "../../lib/file-storage.ts";
import { encryptSecret } from "../../lib/secret-box.ts";
import { PATCH as patchDocumentRoute } from "../../server/http/handlers/documents/[documentId]/route.ts";
import { PATCH as patchPaperSetsRoute } from "../../server/http/handlers/paper-sets/route.ts";
import sharp from "sharp";

await ensureDatabase();
const db = getSqlite();
const basePdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");

// 1. 上传测试：纯参考解答自动落为 answer，纯原卷落为 paper
{
  const f1 = new FormData();
  f1.append("file", new File([Buffer.concat([basePdf, Buffer.from("p1")])], "2016年03月-非数学类-第七届全国决赛试卷.pdf", { type: "application/pdf" }));
  f1.append("pageCount", "0");
  f1.append("paperSetName", "上传自动判角色");
  f1.append("paperSetMode", "folder");
  f1.append("subject", "数学");
  f1.append("grade", "大一");
  const r1 = await uploadDocument("teacher", f1);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));

  const f2 = new FormData();
  f2.append("file", new File([Buffer.concat([basePdf, Buffer.from("a1")])], "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf", { type: "application/pdf" }));
  f2.append("pageCount", "0");
  f2.append("paperSetName", "上传自动判角色");
  f2.append("paperSetMode", "folder");
  f2.append("subject", "数学");
  f2.append("grade", "大一");
  const r2 = await uploadDocument("teacher", f2);
  assert.equal(r2.status, 201, JSON.stringify(r2.body));

  const rows = db.prepare("SELECT name, source_role FROM documents WHERE id IN (?, ?)").all(r1.body.id, r2.body.id);
  const byName = new Map(rows.map((row) => [row.name, row.source_role]));
  assert.equal(byName.get("2016年03月-非数学类-第七届全国决赛试卷.pdf"), "paper");
  assert.equal(byName.get("2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf"), "answer");
}

// 2. 存量套无损角色纠偏 + 1 对 1 精准配对 + 释放多余纯解析队列任务
{
  const stamp = new Date().toISOString();
  db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES ('set-07','teacher','07-第七届','数学','大一','folder',?,?)").run(stamp, stamp);
  const docs = [
    ["p-12", "2016年03月-数学类一、二年级-第七届全国决赛试卷.pdf", "reviewing", 2],
    ["p-nf", "2016年03月-非数学类-第七届全国决赛试卷.pdf", "reviewing", 2],
    ["a-nf", "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf", "extracting", 1],
    ["a-12", "2016年03月-数学类一、二年级参考解答-第七届全国决赛试卷.pdf", "extracting", 1],
  ];
  for (const [id, name, status, pages] of docs) {
    db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?,'teacher',?,'application/pdf',?,'数学','大一','paper','set-07',?,?,?)")
      .run(id, name, status, pages, stamp, stamp);
    for (let p = 1; p <= pages; p += 1) {
      db.prepare("INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES (?,?,?,?,800,1100,?)")
        .run(`${id}-p${p}`, id, p, `documents/${id}/pages/${p}.jpg`, stamp);
    }
    if (status === "extracting") {
      db.prepare("INSERT INTO document_jobs (document_id,owner_id,status,queued_at,updated_at) VALUES (?,'teacher','paused',?,?)")
        .run(id, stamp, stamp);
    }
  }
  db.prepare("INSERT INTO questions (id,document_id,number,type,stem,page_number,bbox_json,created_at,updated_at) VALUES ('q-nf-1','p-nf','1','fill','题干',1,'{}',?,?)").run(stamp, stamp);

  const outcome = await reconcileSetRoles("teacher", "set-07");
  assert.equal(outcome.paperCount, 2);
  assert.equal(outcome.answerCount, 2);
  assert.equal(outcome.pairedCount, 2);
  assert.equal(outcome.cancelledAnswerJobs, 2);

  const after = db.prepare("SELECT id, source_role, paired_document_id, status FROM documents WHERE paper_set_id='set-07' ORDER BY id").all();
  const byId = new Map(after.map((row) => [row.id, row]));
  assert.equal(byId.get("a-12").source_role, "answer");
  assert.equal(byId.get("a-12").paired_document_id, "p-12");
  assert.equal(byId.get("a-12").status, "complete");
  assert.equal(byId.get("a-nf").source_role, "answer");
  assert.equal(byId.get("a-nf").paired_document_id, "p-nf");
  assert.equal(byId.get("a-nf").status, "complete");
  assert.equal(byId.get("p-nf").source_role, "paper");
  // 原卷已有题目完全保留，未受任何破坏
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM questions WHERE document_id='p-nf'").get().c, 1);
}

// 3. 中文竞赛卷解析切分（一、填空题 + (1)~(5) + 二、三、）与【参考证明】提取
{
  const raw = [
    "第七届全国大学生数学竞赛初赛非数学类参考解答",
    "一、填空题（共5小题，每小题6分，共30分）",
    "(1) 【参考答案】 $e$",
    "(2) 【参考答案】 $1/2$",
    "(3) 【参考答案】 $\\pi$",
    "(4) 【参考答案】 $0$",
    "(5) 【参考答案】 $2$",
    "二、【参考解答】设半圆锥面轴线方向向量为 $(1,1,1)$，由对称性得方程。",
    "三、【参考证明】对函数应用拉格朗日中值定理并结合积分不等式即证。",
  ].join("\n");
  const segments = splitAnswersByNumber(raw);
  assert.equal(segments.length, 7);
  assert.deepEqual(segments.map((s) => s.number), ["1", "2", "3", "4", "5", "6", "7"]);
  const b6 = extractAnswerBody(segments[5].text);
  assert.match(b6.body, /设半圆锥面/);
  const b7 = extractAnswerBody(segments[6].text);
  assert.match(b7.body, /拉格朗日中值定理/);
}

// 4. 高考常规卷大题头（单项选择题 / 多项选择题）不误切、解答内部中文分点不误切、竞赛短答案 (1) 0 不丢失
{
  const gaokaoRaw = [
    "一、单项选择题（本大题共2小题，每小题5分）",
    "1. A",
    "2. C",
    "二、多项选择题（本大题共1小题，每小题6分）",
    "3. ABD",
    "三、填空题（本大题共1小题，每小题5分）",
    "4. $-\\frac{1}{2}$",
    "四、解答题",
    "5. 解：",
    "一、当 $a>0$ 时，原函数单调递增；",
    "二、当 $a\\le 0$ 时，讨论临界点即可得证。",
  ].join("\n");
  const segs = splitAnswersByNumber(gaokaoRaw);
  assert.deepEqual(segs.map((s) => s.number), ["1", "2", "3", "4", "5"]);
  assert.equal(extractDirectShortAnswer(segs[0].text), "A");
  assert.equal(extractDirectShortAnswer(segs[2].text), "ABD");
  assert.equal(extractDirectShortAnswer(segs[3].text), "$-\\frac{1}{2}$");
  assert.match(segs[4].text, /当 \$a\\le 0\$ 时/);

  // 竞赛填空题短答案 (1) 0 / (2) $\pi$
  const compShort = [
    "一、填空题",
    "(1) 0",
    "(2) $\\pi$",
  ].join("\n");
  const compSegs = splitAnswersByNumber(compShort);
  assert.deepEqual(compSegs.map((s) => s.number), ["1", "2"]);
  assert.equal(extractDirectShortAnswer(compSegs[0].text), "0");
  assert.equal(extractDirectShortAnswer(compSegs[1].text), "$\\pi$");
}

// 5. extractDocument 端到端恢复路径：模型将【参考证明】塞进 stem 时，仍能触发 isAnswerOnlyExtraction 并清除伪题干
{
  const stamp = new Date().toISOString();
  const encrypted = await encryptSecret("sk-test-key");
  db.prepare(
    `INSERT INTO model_profiles (id, owner_id, display_name, provider, base_url, api_key_ciphertext, api_key_iv, api_key_mask, model, enabled, created_at, updated_at)
     VALUES ('prof-1', 'teacher', 'TestVision', 'openai-compatible', 'http://127.0.0.1:9', ?, ?, 'sk-***test', 'test-model', 1, ?, ?)`,
  ).run(encrypted.ciphertext, encrypted.iv, stamp, stamp);
  db.prepare(
    `INSERT INTO app_settings (owner_id, automatic_ai_review_enabled, updated_at) VALUES ('teacher', 0, ?)
     ON CONFLICT(owner_id) DO UPDATE SET automatic_ai_review_enabled = 0, updated_at = excluded.updated_at`,
  ).run(stamp);
  db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES ('set-sol','teacher','中性名测试套','数学','大一','folder',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-real-paper','teacher','竞赛测试原卷.pdf','application/pdf','reviewing','数学','大一','paper','set-sol',1,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-neutral-sol','teacher','竞赛测试文档02.pdf','application/pdf','extracting','数学','大一','paper','set-sol',1,?,?)").run(stamp, stamp);
  const imgBytes = await sharp({ create: { width: 400, height: 600, channels: 3, background: { r: 245, g: 245, b: 245 } } })
    .composite([{ input: Buffer.from('<svg width="400" height="600"><rect x="40" y="40" width="320" height="520" fill="none" stroke="#222" stroke-width="4"/></svg>'), top: 0, left: 0 }])
    .jpeg()
    .toBuffer();
  const key = "documents/doc-neutral-sol/pages/1.jpg";
  await putFile(key, imgBytes);
  db.prepare("INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES ('pg-sol-1','doc-neutral-sol',1,?,400,600,?)").run(key, stamp);
  db.prepare("INSERT INTO document_jobs (document_id,owner_id,status,queued_at,updated_at) VALUES ('doc-neutral-sol','teacher','queued',?,?)").run(stamp, stamp);

  const recoveryRecords = [
    { event: "meta", questionCount: 3, documentMeta: {} },
    { event: "question", question: { number: "1", type: "answer", stem: "【参考证明】过直线作平面可证", options: [], answer: "", analysis: "详细证明1", firstLinePage: 1, sourcePages: [1], answerPages: [1], assets: [], missingImages: [], unlocatedImages: false, tags: [], needsHumanReview: false } },
    { event: "question", question: { number: "2", type: "answer", stem: "【参考解答】由矩阵迹关系得行列式", options: [], answer: "", analysis: "详细解答2", firstLinePage: 1, sourcePages: [1], answerPages: [1], assets: [], missingImages: [], unlocatedImages: false, tags: [], needsHumanReview: false } },
    { event: "question", question: { number: "3", type: "answer", stem: "证明：设所有特征值为偶数", options: [], answer: "", analysis: "详细证明3", firstLinePage: 1, sourcePages: [1], answerPages: [1], assets: [], missingImages: [], unlocatedImages: false, tags: [], needsHumanReview: false } },
    { event: "done" },
  ];
  const ext = await extractDocument("teacher", { documentId: "doc-neutral-sol", profileId: "prof-1" }, { records: recoveryRecords, evidence: { test: true } });
  assert.equal(ext.status, 200, JSON.stringify(ext.body));
  assert.equal(ext.body.answerOnly, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM questions WHERE document_id='doc-neutral-sol'").get().c, 0, "伪题干必须全部清理");
  const docRow = db.prepare("SELECT source_role, paired_document_id FROM documents WHERE id='doc-neutral-sol'").get();
  assert.equal(docRow.source_role, "answer");
  assert.equal(docRow.paired_document_id, "doc-real-paper");
}

// 6. PATCH /api/documents/[id] 手动切换为解析：自动配对并释放 0 题暂停任务
{
  const stamp = new Date().toISOString();
  db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES ('set-manual','teacher','手动切换测试套','数学','大一','folder',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-mp','teacher','测试卷A.pdf','application/pdf','reviewing','数学','大一','paper','set-manual',1,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-ma','teacher','测试卷A附页.pdf','application/pdf','extracting','数学','大一','paper','set-manual',1,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES ('pg-ma-1','doc-ma',1,'documents/doc-ma/pages/1.jpg',800,1100,?)").run(stamp);
  db.prepare("INSERT INTO document_jobs (document_id,owner_id,status,queued_at,updated_at) VALUES ('doc-ma','teacher','paused',?,?)").run(stamp, stamp);

  const req = new Request("http://127.0.0.1/api/documents/doc-ma", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher" },
    body: JSON.stringify({ sourceRole: "answer" }),
  });
  const res = await patchDocumentRoute(req, { params: Promise.resolve({ documentId: "doc-ma" }) });
  assert.equal(res.status, 200);
  const afterDoc = db.prepare("SELECT source_role, paired_document_id, status FROM documents WHERE id='doc-ma'").get();
  const afterJob = db.prepare("SELECT status FROM document_jobs WHERE document_id='doc-ma'").get();
  assert.equal(afterDoc.source_role, "answer");
  assert.equal(afterDoc.paired_document_id, "doc-mp");
  assert.equal(afterDoc.status, "complete");
  assert.equal(afterJob.status, "complete");
}

// 7. PATCH /api/paper-sets 批量无损角色纠偏：支持指定 setIds、全部扫描、严格隔离 owner 且校验非法入参
{
  const stamp = new Date().toISOString();
  for (const [setId, owner, title, pId, pName, aId, aName] of [
    ["set-batch-1", "teacher", "08-第八届", "b1-p", "2016年第八届初赛非数学类试卷.pdf", "b1-a", "2016年第八届初赛非数学类参考解答.pdf"],
    ["set-batch-2", "teacher", "09-第九届", "b2-p", "2017年第九届初赛非数学类试卷.pdf", "b2-a", "2017年第九届初赛非数学类参考解答.pdf"],
    ["set-other", "other-teacher", "他人的套卷", "bo-p", "2018年第十届初赛试卷.pdf", "bo-a", "2018年第十届初赛参考解答.pdf"],
  ]) {
    db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES (?,?,?,'数学','大一','folder',?,?)").run(setId, owner, title, stamp, stamp);
    db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?,?,?,'application/pdf','reviewing','数学','大一','paper',?,1,?,?)").run(pId, owner, pName, setId, stamp, stamp);
    db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?,?,?,'application/pdf','extracting','数学','大一','paper',?,1,?,?)").run(aId, owner, aName, setId, stamp, stamp);
    db.prepare("INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES (?,?,1,?,800,1100,?)").run(`pg-${aId}`, aId, `documents/${aId}/pages/1.jpg`, stamp);
    db.prepare("INSERT INTO document_jobs (document_id,owner_id,status,queued_at,updated_at) VALUES (?,?,'paused',?,?)").run(aId, owner, stamp, stamp);
  }

  // 非法 body（null）、非法 action、空数组 setIds、空字符串 setIds 必须返回 400（绝不回退成全库扫描或 500）
  const nullBodyRes = await patchPaperSetsRoute(new Request("http://127.0.0.1/api/paper-sets", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher" },
    body: "null",
  }));
  assert.equal(nullBodyRes.status, 400);

  const badActionRes = await patchPaperSetsRoute(new Request("http://127.0.0.1/api/paper-sets", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher" },
    body: JSON.stringify({ action: "unknown" }),
  }));
  assert.equal(badActionRes.status, 400);

  const emptyIdsRes = await patchPaperSetsRoute(new Request("http://127.0.0.1/api/paper-sets", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher" },
    body: JSON.stringify({ action: "reconcile_roles", setIds: [] }),
  }));
  assert.equal(emptyIdsRes.status, 400);

  const emptyDirect = await reconcileAllSetRoles("teacher", []);
  assert.equal(emptyDirect.scannedSetCount, 0);
  assert.equal(emptyDirect.reconciledSetCount, 0);
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='b1-a'").get().source_role, "paper");

  const badIdsRes = await patchPaperSetsRoute(new Request("http://127.0.0.1/api/paper-sets", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher" },
    body: JSON.stringify({ action: "reconcile_roles", setIds: [""] }),
  }));
  assert.equal(badIdsRes.status, 400);

  // 指定 setIds：包含不存在 ID 与他人 setId 时应安全跳过，只处理本人的 set-batch-1
  const scopedRes = await patchPaperSetsRoute(new Request("http://127.0.0.1/api/paper-sets", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher" },
    body: JSON.stringify({ action: "reconcile_roles", setIds: ["set-batch-1", "nonexistent-id", "set-other"] }),
  }));
  assert.equal(scopedRes.status, 200);
  const scopedJson = await scopedRes.json();
  assert.equal(scopedJson.scannedSetCount, 1);
  assert.equal(scopedJson.reconciledSetCount, 1);
  assert.equal(scopedJson.updatedFileCount, 1);
  assert.equal(scopedJson.pairedCount, 1);
  assert.equal(scopedJson.cancelledAnswerJobs, 1);
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='b1-a'").get().source_role, "answer");
  assert.equal(db.prepare("SELECT paired_document_id FROM documents WHERE id='b1-a'").get().paired_document_id, "b1-p");
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='b2-a'").get().source_role, "paper");
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='bo-a'").get().source_role, "paper");

  // 省略 setIds：扫描当前用户全部套，完成 set-batch-2、保留已由内容/人工判定的解析文档，且绝不触碰他人的 set-other
  const allRes = await patchPaperSetsRoute(new Request("http://127.0.0.1/api/paper-sets", {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher" },
    body: JSON.stringify({ action: "reconcile_roles" }),
  }));
  assert.equal(allRes.status, 200);
  const allJson = await allRes.json();
  assert.ok(allJson.reconciledSetCount >= 1);
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='b2-a'").get().source_role, "answer");
  assert.equal(db.prepare("SELECT paired_document_id FROM documents WHERE id='b2-a'").get().paired_document_id, "b2-p");
  // 内容兜底（doc-neutral-sol）与人工切换（doc-ma）标记为解析的 0 题中性文档不得被批量纠偏回退为原卷
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='doc-neutral-sol'").get().source_role, "answer");
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='doc-ma'").get().source_role, "answer");
  assert.equal(db.prepare("SELECT source_role FROM documents WHERE id='bo-a'").get().source_role, "paper");
}

// 8. 短名合订版（全解析.pdf）纠偏 + 运行中 processing 租约不被提前改成 complete + 14届补赛答案自动配对
{
  const stamp = new Date().toISOString();
  db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES ('set-short','teacher','2026年4月温州二模','数学','高三','folder',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('short-p','teacher','2026年4月温州二模数学试卷.pdf','application/pdf','reviewing','数学','高三','paper','set-short',1,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('short-a','teacher','全解析.pdf','application/pdf','extracting','数学','高三','paper','set-short',1,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES ('pg-short-a','short-a',1,'documents/short-a/pages/1.jpg',800,1100,?)").run(stamp);
  db.prepare("INSERT INTO document_jobs (document_id,owner_id,status,queued_at,updated_at) VALUES ('short-a','teacher','processing',?,?)").run(stamp, stamp);

  const res = await reconcileSetRoles("teacher", "set-short");
  assert.equal(res.paperCount, 1);
  assert.equal(res.answerCount, 1);
  assert.equal(res.pairedCount, 1);
  assert.equal(res.cancelledAnswerJobs, 0, "运行中的 processing 任务不得被强行标成 complete 或计入取消数");
  const afterShort = db.prepare("SELECT source_role, paired_document_id, status FROM documents WHERE id='short-a'").get();
  assert.equal(afterShort.source_role, "answer");
  assert.equal(afterShort.paired_document_id, "short-p");
  assert.equal(afterShort.status, "extracting");

  // 14届补赛短标题参考答案在 extractDocument 自动拦截时也能精准绑定到唯一原卷
  db.prepare("INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES ('set-14','teacher','14-第十四届','数学','大一','folder',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-14-p','teacher','第14届全国初赛第二次补赛竞赛题.pdf','application/pdf','reviewing','数学','大一','paper','set-14',1,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-14-a','teacher','14届初赛补赛2A试题参考答案.pdf','application/pdf','extracting','数学','大一','paper','set-14',1,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES ('pg-14-a','doc-14-a',1,'documents/doc-neutral-sol/pages/1.jpg',400,600,?)").run(stamp);
  db.prepare("INSERT INTO document_jobs (document_id,owner_id,status,queued_at,updated_at) VALUES ('doc-14-a','teacher','queued',?,?)").run(stamp, stamp);

  const ext14 = await extractDocument("teacher", { documentId: "doc-14-a", profileId: "prof-1" });
  assert.equal(ext14.status, 200, JSON.stringify(ext14.body));
  assert.equal(ext14.body.answerOnly, true);
  const after14 = db.prepare("SELECT source_role, paired_document_id FROM documents WHERE id='doc-14-a'").get();
  assert.equal(after14.source_role, "answer");
  assert.equal(after14.paired_document_id, "doc-14-p");
}

db.close();
