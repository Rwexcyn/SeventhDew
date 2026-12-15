import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import path from "node:path";

test.use({ extraHTTPHeaders: { "oai-authenticated-user-id": "workbench-sets-browser" } });
test.use({ storageState: { cookies: [{ name: 'teacher-db-scope', value: encodeURIComponent(JSON.stringify({ subject: '数学', stage: 'high' })), domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }], origins: [] } });

test("工作台按套显示识别/审核进度，单份文档只在展开里列文件名", async ({ page }) => {
  test.setTimeout(60000);
  const db = new Database(path.join(process.env.JIANTI_E2E_DATA_DIR, "teacher-question-bank.sqlite3"));
  const stamp = new Date().toISOString();
  db.prepare("INSERT INTO paper_sets (id,owner_id,name,subject,grade,import_mode,created_at,updated_at) VALUES ('set-b','workbench-sets-browser','按套验收','数学','高一','folder',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-p','workbench-sets-browser','按套验收试卷.pdf','application/pdf','reviewing','数学','高一','paper','set-b',5,?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES ('doc-a','workbench-sets-browser','按套验收解析.pdf','application/pdf','complete','数学','高一','answer','set-b',3,?,?)").run(stamp, stamp);
  for (let pageNumber = 1; pageNumber <= 5; pageNumber++) {
    db.prepare("INSERT INTO extraction_runs (id,document_id,page_number,provider,model,status,created_at) VALUES (?,?,?,'test','test','complete',?)").run(crypto.randomUUID(), 'doc-p', pageNumber, stamp);
  }
  db.prepare("INSERT INTO questions (id,document_id,number,type,stem,status,page_number,bbox_json,created_at,updated_at) VALUES ('q1','doc-p','1','fill','第一题','approved',1,'{}',?,?)").run(stamp, stamp);
  db.prepare("INSERT INTO questions (id,document_id,number,type,stem,status,page_number,bbox_json,created_at,updated_at) VALUES ('q2','doc-p','2','fill','第二题','pending',1,'{}',?,?)").run(stamp, stamp);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator(".wb-set-table tbody tr.set-row")).toHaveCount(1);
  await expect(page.locator(".wb-overview button").first()).toContainText("0套试卷");
  const row = page.locator(".wb-set-table tbody tr.set-row").first();
  await expect(row).toContainText("按套验收");
  await expect(row).toContainText("2 份文件 · 1 份解析");
  await expect(row).toContainText("8/8 页");
  await expect(row).toContainText("1/2 题");
  await expect(row).toContainText("待审核");
  // 单份文档只列名字/页数，不再有识别/审核进度条
  await row.getByRole("button", { name: /展开/ }).click();
  await expect(page.locator(".wb-set-files li")).toHaveCount(2);
  await expect(page.locator(".wb-set-files li").first()).toContainText("原卷");
  await expect(page.locator(".wb-set-files li").last()).toContainText("解析");
  await expect(page.locator(".wb-set-files-row .wb-mini-progress")).toHaveCount(0);
  await expect(page.locator(".wb-set-recognize")).toHaveCount(1);
  await page.screenshot({ path: "tmp/workbench-sets-1440.png", fullPage: false });
  db.close();
});
