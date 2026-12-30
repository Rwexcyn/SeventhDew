import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import path from "node:path";

const OWNER = "layout-overlap-audit";

test.use({ extraHTTPHeaders: { "oai-authenticated-user-id": OWNER } });
test.use({
  storageState: {
    cookies: [
      {
        name: "teacher-db-scope",
        value: encodeURIComponent(JSON.stringify({ subject: "数学", stage: "high" })),
        domain: "127.0.0.1",
        path: "/",
        expires: -1,
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ],
    origins: [],
  },
});

function boxesOverlap(a, b) {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

test("无遮挡与角色纠偏综合验收：宽品牌名审核页、工作台底行菜单、待识别页返回键与角色一键纠偏", async ({ page }) => {
  test.setTimeout(90000);
  const db = new Database(path.join(process.env.JIANTI_E2E_DATA_DIR, "teacher-question-bank.sqlite3"));
  const stamp = new Date().toISOString();

  // 设置更宽的自定义品牌名「康神开播了」，复现截图 1 & 2 的胶囊宽度
  db.prepare(
    `INSERT INTO app_settings (owner_id, brand_title, brand_subtitle, sidebar_footnote, updated_at)
     VALUES (?, '康神开播了', '高中 · 数学', '从原卷到题库', ?)
     ON CONFLICT(owner_id) DO UPDATE SET brand_title = excluded.brand_title, updated_at = excluded.updated_at`,
  ).run(OWNER, stamp);

  // 造 6 套试卷（保证底部行贴近表格底边与视口底边，复现截图 4）
  for (let i = 1; i <= 6; i++) {
    const setId = `set-layout-${i}`;
    const setName = i === 6 ? "07-第七届" : `2026年模拟套卷 ${i}`;
    db.prepare(
      "INSERT INTO paper_sets (id,owner_id,name,subject,grade,import_mode,created_at,updated_at) VALUES (?,?,?, '数学','高三','folder',?,?)",
    ).run(setId, OWNER, setName, stamp, stamp);

    const pId = `doc-paper-${i}`;
    const aId = `doc-answer-${i}`;
    const paperName = i === 6
      ? "2016年03月-非数学类-第七届全国决赛试卷.pdf"
      : `模拟卷${i}.pdf`;
    const answerName = i === 6
      ? "2016年03月-非数学类参考解答-第七届全国决赛试卷.pdf"
      : `模拟卷${i}参考解答.pdf`;
    // 故意把最后一套的参考解答标成 paper，验证一键「智能识别原卷/解析」纠偏
    db.prepare(
      "INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?,?,?,'application/pdf',?,'数学','高三','paper',?,1,?,?)",
    ).run(pId, OWNER, paperName, i === 6 ? "reviewing" : "extracting", setId, stamp, stamp);
    db.prepare(
      "INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?,?,?,'application/pdf','extracting','数学','高三',?,?,1,?,?)",
    ).run(aId, OWNER, answerName, i === 6 ? "paper" : "answer", setId, stamp, stamp);
    db.prepare(
      "INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES (?,?,1,?,800,1100,?)",
    ).run(`pg-${pId}`, pId, `documents/${pId}/pages/1.jpg`, stamp);
    db.prepare(
      "INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES (?,?,1,?,800,1100,?)",
    ).run(`pg-${aId}`, aId, `documents/${aId}/pages/1.jpg`, stamp);

    if (i === 6) {
      db.prepare(
        "INSERT INTO questions (id,document_id,number,type,stem,answer,analysis,status,page_number,bbox_json,created_at,updated_at) VALUES ('q-layout-1',?,'1','fill','求极限 $\\lim_{x\\to 0}\\frac{\\sin x}{x}$','','','pending',1,'{}',?,?)",
      ).run(pId, stamp, stamp);
    }
  }
  db.close();

  // 1. 工作台底行「…」菜单不得被表格或视口裁剪（复现截图 4）
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto("/", { waitUntil: "networkidle" });
  const rows = page.locator(".wb-set-table tbody tr.set-row");
  await expect(rows).toHaveCount(6);

  const lastRow = rows.last();
  await lastRow.scrollIntoViewIfNeeded();
  await lastRow.locator(".wb-more-trigger").click();

  const portalMenu = page.locator(".wb-more-menu.is-portal");
  await expect(portalMenu).toBeVisible();
  const menuBox = await portalMenu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox.y).toBeGreaterThanOrEqual(4);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(760 - 4);
  expect(menuBox.x).toBeGreaterThanOrEqual(4);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(1280 - 4);
  // 确认最后一项「删除原文件」也完整在视口内可见
  const deleteItem = portalMenu.getByRole("menuitem", { name: /删除原文件/ });
  const deleteBox = await deleteItem.boundingBox();
  expect(deleteBox).not.toBeNull();
  expect(deleteBox.y + deleteBox.height).toBeLessThanOrEqual(760);

  // 2. 点击「智能识别原卷/解析」，07-第七届立即从「无解析」纠偏为「1 份解析」
  const set07Row = page.locator(".wb-set-table tbody tr.set-row", { hasText: "07-第七届" });
  await expect(set07Row).toContainText("无解析");
  await page.keyboard.press("Escape");
  await set07Row.locator(".wb-more-trigger").click();
  await page.locator(".wb-more-menu.is-portal").getByRole("menuitem", { name: /智能识别原卷\/解析/ }).click();
  await expect(set07Row).toContainText("1 份解析", { timeout: 10000 });

  // 3. 展开 07-第七届并点击角色胶囊可无损切换 原卷 ⇄ 解析
  await set07Row.getByRole("button", { name: /展开/ }).click();
  const answerItem = page.locator(".wb-set-files li", { hasText: "参考解答" });
  await expect(answerItem.locator(".wb-file-role-btn")).toHaveText("解析");

  // 4. 暗色模式 + 简约/炫彩不变式检查（无 transform/backdrop-filter 污染、无横向溢出）
  for (const [style, appearance] of [
    ["vivid", "light"],
    ["vivid", "paper"],
    ["vivid", "dark"],
    ["minimal", "dark"],
  ]) {
    await page.evaluate(([s, a]) => {
      document.documentElement.dataset.visualStyle = s;
      document.documentElement.dataset.appearance = a;
    }, [style, appearance]);
    const shellCheck = await page.evaluate(() => {
      const nodes = [
        document.querySelector(".app-frame"),
        document.querySelector(".app-main"),
        document.querySelector(".app-main > *"),
        document.querySelector(".qm-hub-bar"),
      ].filter(Boolean);
      const violations = [];
      for (const el of nodes) {
        const cs = getComputedStyle(el);
        if (cs.transform && cs.transform !== "none") violations.push(`${el.className}: transform=${cs.transform}`);
        if (cs.backdropFilter && cs.backdropFilter !== "none") violations.push(`${el.className}: backdropFilter=${cs.backdropFilter}`);
      }
      return {
        violations,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(shellCheck.violations, `${style}/${appearance}`).toEqual([]);
    expect(shellCheck.overflowX, `${style}/${appearance} overflowX`).toBeLessThanOrEqual(1);
  }

  // 5. 审核页（有题状态 ReviewWorkspace）宽品牌名「康神开播了」绝不遮挡「← 返回」（复现截图 2）
  //    并验证窄屏下「更多」菜单不出右边界
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 820, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto("/review/doc-paper-6", { waitUntil: "networkidle" });
    const capsule = page.locator(".qm-menu-capsule.is-review-floating");
    const backBtn = page.locator('.review-topbar a[aria-label="返回"]');
    await expect(capsule).toBeVisible();
    await expect(backBtn).toBeVisible();
    await expect(capsule).toContainText("康神开播了");
    const capBox = await capsule.boundingBox();
    const backBox = await backBtn.boundingBox();
    expect(capBox).not.toBeNull();
    expect(backBox).not.toBeNull();
    expect(boxesOverlap(capBox, backBox), `ReviewWorkspace overlap at ${vp.width}x${vp.height}: capsule=${JSON.stringify(capBox)}, back=${JSON.stringify(backBox)}`).toBe(false);
    expect(backBox.x, `Back button should sit cleanly right of capsule at ${vp.width}px`).toBeGreaterThanOrEqual(capBox.x + capBox.width + 6);

    if (vp.width <= 900) {
      await page.locator(".review-more-menu > summary").click();
      const morePopup = page.locator(".review-more-menu > div");
      await expect(morePopup).toBeVisible();
      const moreBox = await morePopup.boundingBox();
      expect(moreBox).not.toBeNull();
      expect(moreBox.x).toBeGreaterThanOrEqual(4);
      expect(moreBox.x + moreBox.width).toBeLessThanOrEqual(vp.width - 4);
    }
  }

  // 6. 审核页待识别状态（ReviewPending）在常规/超宽/窄屏均不遮挡「← 返回」且不双重缩进（复现截图 1）
  for (const vp of [
    { width: 1920, height: 1000 },
    { width: 1280, height: 800 },
    { width: 820, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto("/review/doc-paper-1", { waitUntil: "networkidle" });
    const pendingCapsule = page.locator(".qm-menu-capsule.is-review-floating");
    const pendingBack = page.locator(".review-pending-topbar a.btn");
    await expect(pendingCapsule).toBeVisible();
    await expect(pendingBack).toBeVisible();
    const pCapBox = await pendingCapsule.boundingBox();
    const pBackBox = await pendingBack.boundingBox();
    expect(pCapBox).not.toBeNull();
    expect(pBackBox).not.toBeNull();
    expect(boxesOverlap(pCapBox, pBackBox), `ReviewPending overlap at ${vp.width}px`).toBe(false);
    expect(pBackBox.x).toBeGreaterThanOrEqual(pCapBox.x + pCapBox.width + 6);
    // 确认 padding-top: 12px 实际生效（未被 .app-main > .page-shell 覆盖成 22px）
    const shellPaddingTop = await page.locator(".page-shell.review-pending-shell").evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
    expect(shellPaddingTop).toBe(12);
    // 确认宽屏不双重缩进（按钮离胶囊/内容左侧合理对齐）
    if (vp.width === 1280) {
      expect(pBackBox.x).toBeLessThanOrEqual(pCapBox.x + pCapBox.width + 24);
    }
  }

  // 7. 试卷库（/papers）展开文件列表点击切换「原卷 ⇄ 解析」立即生效，且底行操作菜单不裁切
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto("/papers", { waitUntil: "networkidle" });
  const paperRow07 = page.locator(".asset-table tbody tr", { hasText: "07-第七届" }).first();
  await expect(paperRow07).toBeVisible();
  await paperRow07.getByRole("button", { name: /展开/ }).click();
  const libAnswerItem = page.locator(".asset-set-files li", { hasText: "参考解答" }).first();
  const libRoleBtn = libAnswerItem.locator(".wb-file-role-btn");
  await expect(libRoleBtn).toHaveText("解析");
  await libRoleBtn.click();
  await expect(libRoleBtn).toHaveText("原卷", { timeout: 8000 });
  // 再点一次「智能识别原卷/解析」一键恢复
  await page.locator(".asset-expand-actions").getByRole("button", { name: /智能识别原卷\/解析/ }).click();
  await expect(libRoleBtn).toHaveText("解析", { timeout: 8000 });
});

test("工作台一键批量纠偏多套误标原卷/解析：单次点击完成全部纠偏且界面无溢出", async ({ page }) => {
  test.setTimeout(60000);
  const batchOwner = "batch-reconcile-e2e";
  const db = new Database(path.join(process.env.JIANTI_E2E_DATA_DIR, "teacher-question-bank.sqlite3"));
  const stamp = new Date().toISOString();

  for (const [idx, title, pName, aName] of [
    [1, "08-第八届", "2016年第八届初赛非数学类试卷.pdf", "2016年第八届初赛非数学类参考解答.pdf"],
    [2, "09-第九届", "2017年第九届初赛非数学类试卷.pdf", "2017年第九届初赛非数学类参考解答.pdf"],
  ]) {
    const setId = `batch-set-${idx}`;
    const pId = `batch-paper-${idx}`;
    const aId = `batch-ans-${idx}`;
    db.prepare(
      "INSERT INTO paper_sets (id,owner_id,name,subject,grade,import_mode,created_at,updated_at) VALUES (?,?,?, '数学','高三','folder',?,?)",
    ).run(setId, batchOwner, title, stamp, stamp);
    db.prepare(
      "INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?,?,?,'application/pdf','reviewing','数学','高三','paper',?,1,?,?)",
    ).run(pId, batchOwner, pName, setId, stamp, stamp);
    db.prepare(
      "INSERT INTO documents (id,owner_id,name,mime_type,status,subject,grade,source_role,paper_set_id,page_count,created_at,updated_at) VALUES (?,?,?,'application/pdf','extracting','数学','高三','paper',?,1,?,?)",
    ).run(aId, batchOwner, aName, setId, stamp, stamp);
    db.prepare(
      "INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES (?,?,1,?,800,1100,?)",
    ).run(`pg-${aId}`, aId, `documents/${aId}/pages/1.jpg`, stamp);
  }
  db.close();

  await page.setExtraHTTPHeaders({ "oai-authenticated-user-id": batchOwner });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "networkidle" });

  const auditBar = page.locator(".wb-role-audit-bar");
  await expect(auditBar).toBeVisible();
  await expect(auditBar).toContainText("检测到 2 套试卷共 2 份文件疑似原卷/解析标错");

  await auditBar.getByRole("button", { name: /一键智能纠偏全部 \(2 套\)/ }).click();
  await expect(auditBar).toContainText("已完成 2 套纠偏", { timeout: 10000 });

  for (const title of ["08-第八届", "09-第九届"]) {
    const row = page.locator(".wb-set-table tbody tr.set-row", { hasText: title });
    await expect(row).toContainText("1 份解析", { timeout: 10000 });
  }

  // 键盘操作多行更多菜单互斥：一次仅展示一个 Portal 菜单，绝不双重重叠
  const rowTriggers = page.locator(".wb-set-table tbody tr.set-row .wb-more-trigger");
  await rowTriggers.nth(0).focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".wb-more-menu.is-portal")).toHaveCount(1);
  await expect(page.locator(".wb-more-menu.is-portal")).toBeVisible();
  await rowTriggers.nth(1).focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".wb-more-menu.is-portal")).toHaveCount(1);
  await expect(page.locator(".wb-more-menu.is-portal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".wb-more-menu.is-portal")).toHaveCount(0);

  // CommandPaletteDialog（⌘K 指令面板）交互回归：筛选、键盘上下键、回车切换主题、点击跳转页面
  await page.locator(".qm-top-cmd-btn").click();
  const cmdDialog = page.locator(".cmd-dialog");
  await expect(cmdDialog).toBeVisible();
  const cmdInput = cmdDialog.locator("input");
  await cmdInput.fill("深色夜间");
  await expect(cmdDialog.locator(".cmd-item")).toHaveCount(1);
  await cmdInput.press("Enter");
  await expect(cmdDialog).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");

  await page.locator(".qm-top-cmd-btn").click();
  await expect(cmdDialog).toBeVisible();
  await cmdInput.fill("题库");
  await cmdInput.press("ArrowDown");
  await cmdInput.press("ArrowUp");
  await cmdDialog.locator(".cmd-item").first().click();
  await expect(cmdDialog).toBeHidden();
  await expect(page).toHaveURL(/\/bank/);
});
