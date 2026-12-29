import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

test.use({ extraHTTPHeaders: { "oai-authenticated-user-id": "immersive-hub-browser" } });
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

function boxesDoNotOverlap(a, b) {
  return (
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

test("形态A全屏沉浸布局：100%宽度工作区、5大板块零滚动浮层抽屉、左边缘热区、快捷键与板块内标签页秒切", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // Seed one document & question so review workspace and classroom presenter can also be verified
  const root = process.env.JIANTI_E2E_DATA_DIR;
  const db = new Database(path.join(root, "teacher-question-bank.sqlite3"));
  const docId = crypto.randomUUID();
  const pageId = crypto.randomUUID();
  const questionId = crypto.randomUUID();
  const now = new Date().toISOString();
  await fs.mkdir(path.join(root, "files", "documents", docId), { recursive: true });
  const key = `documents/${docId}/page-1.png`;
  await fs.writeFile(
    path.join(root, "files", key),
    await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1120"><rect width="800" height="1120" fill="white"/><text x="80" y="140" font-size="22">1. 已知 f(x)=x^2-2x，求最小值。</text></svg>`,
      ),
    )
      .png()
      .toBuffer(),
  );
  db.prepare(
    "INSERT INTO documents (id,owner_id,name,mime_type,status,page_count,subject,grade,created_at,updated_at) VALUES (?,'immersive-hub-browser','高三数学沉浸布局验收卷.pdf','application/pdf','reviewing',1,'数学','高三',?,?)",
  ).run(docId, now, now);
  db.prepare("INSERT INTO pages (id,document_id,page_number,storage_key,width,height,created_at) VALUES (?,?,1,?,800,1120,?)").run(
    pageId,
    docId,
    key,
    now,
  );
  db.prepare(
    "INSERT INTO extraction_runs (id,document_id,page_id,page_number,provider,model,status,created_at,finished_at) VALUES (?,?,?,1,'openai-chat-completions','fixture','complete',?,?)",
  ).run(crypto.randomUUID(), docId, pageId, now, now);
  db.prepare(
    "INSERT INTO questions (id,document_id,number,type,stem,answer,analysis,page_number,bbox_json,confidence,needs_human_review,status,created_at,updated_at) VALUES (?,?,'1','fill','已知函数 $f(x)=x^2-2x$，求最小值。','-1','配方法得 $-1$',1,'{\"x\":10,\"y\":10,\"width\":80,\"height\":20}',0.95,0,'approved',?,?)",
  ).run(questionId, docId, now, now);

  try {
    // 1. Test at 1280x760 and 1280x700 (minimum Electron window height) for 100% fullscreen width + 0 drawer vertical scrollbar
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.goto("/");

    const closedMetrics = await page.evaluate(() => {
      const main = document.querySelector(".app-main").getBoundingClientRect();
      const drawer = document.querySelector("#qimo-nav-drawer");
      const drawerRect = drawer.getBoundingClientRect();
      const mainTransform = getComputedStyle(document.querySelector(".app-main")).transform;
      return {
        mainX: main.x,
        mainWidth: main.width,
        clientWidth: document.documentElement.clientWidth,
        drawerRight: drawerRect.x + drawerRect.width,
        drawerHidden: drawer.getAttribute("aria-hidden"),
        mainTransform,
        visibleText: document.body.innerText,
      };
    });

    expect(closedMetrics.mainX).toBe(0);
    expect(closedMetrics.mainWidth).toBe(closedMetrics.clientWidth);
    expect(closedMetrics.drawerRight).toBeLessThanOrEqual(0);
    expect(closedMetrics.drawerHidden).toBe("true");
    expect(closedMetrics.mainTransform).toBe("none");
    expect(/seventhdew/i.test(closedMetrics.visibleText)).toBe(false);

    // Top-left menu capsule must not overlap workbench H1
    const capsuleBox = await page.locator(".qm-menu-capsule").boundingBox();
    const wbTitleBox = await page.getByRole("heading", { name: "工作台", level: 1 }).boundingBox();
    expect(boxesDoNotOverlap(capsuleBox, wbTitleBox)).toBe(true);

    // 2. Open drawer by clicking menu capsule -> verify 5 hubs & 0 vertical scrollbar even at 700px height!
    for (const testHeight of [760, 700]) {
      await page.setViewportSize({ width: 1280, height: testHeight });
      if ((await page.locator("#qimo-nav-drawer").getAttribute("aria-hidden")) === "true") {
        await page.locator(".qm-menu-capsule").click();
      }
      await expect(page.locator("#qimo-nav-drawer")).toHaveClass(/is-open/);
      const scrollMetrics = await page.evaluate(() => {
        const drawer = document.querySelector("#qimo-nav-drawer");
        const shellNav = document.querySelector("#shell-navigation");
        const sideNav = document.querySelector(".qm-hub-drawer-nav");
        const items = Array.from(sideNav.querySelectorAll("a.qm-hub-nav-item strong")).map((el) => el.textContent);
        return {
          items,
          drawerScrollDiff: drawer.scrollHeight - drawer.clientHeight,
          shellScrollDiff: shellNav.scrollHeight - shellNav.clientHeight,
          navScrollDiff: sideNav.scrollHeight - sideNav.clientHeight,
        };
      });
      expect(scrollMetrics.items).toEqual(["工作台", "题库中心", "新课与画板", "AI 教研工坊", "组卷与批改"]);
      expect(scrollMetrics.drawerScrollDiff).toBeLessThanOrEqual(0);
      expect(scrollMetrics.shellScrollDiff).toBeLessThanOrEqual(0);
      expect(scrollMetrics.navScrollDiff).toBeLessThanOrEqual(0);
    }

    // 3. Auto-close via Escape
    await page.keyboard.press("Escape");
    await expect(page.locator("#qimo-nav-drawer")).toHaveAttribute("aria-hidden", "true");

    // 4. Open via keyboard shortcut Ctrl+\ and auto-close via clicking backdrop
    await page.keyboard.press("Control+\\");
    await expect(page.locator("#qimo-nav-drawer")).toHaveAttribute("aria-hidden", "false");
    await page.mouse.click(900, 400);
    await expect(page.locator("#qimo-nav-drawer")).toHaveAttribute("aria-hidden", "true");

    // 5. Open via left screen-edge hotzone hover and auto-close immediately upon selecting「题库中心」
    await page.mouse.move(2, 320);
    await expect(page.locator("#qimo-nav-drawer")).toHaveAttribute("aria-hidden", "false");
    await page.locator(".qm-hub-drawer-nav").getByRole("link", { name: /题库中心/ }).click();
    await expect(page).toHaveURL(/\/bank$/);
    await expect(page.locator("#qimo-nav-drawer")).toHaveAttribute("aria-hidden", "true");

    // 6. Verify in-page hub tabs inside「题库中心」(我的题库 -> 错题本 -> 题库查重 -> 我的题库)
    const hubTabs = page.locator(".qm-hub-tabs");
    await expect(hubTabs.getByRole("link", { name: "我的题库" })).toHaveAttribute("aria-current", "page");
    await hubTabs.getByRole("link", { name: "错题本" }).click();
    await expect(page).toHaveURL(/\/wrong-book$/);
    await hubTabs.getByRole("link", { name: "题库查重" }).click();
    await expect(page).toHaveURL(/\/duplicates$/);
    await hubTabs.getByRole("link", { name: "我的题库" }).click();
    await expect(page).toHaveURL(/\/bank$/);

    // 7. Classroom Presenter fullscreen overlay covers the menu capsule cleanly
    await page.locator(".question-card").first().getByRole("button", { name: /投屏|讲题/ }).click();
    await expect(page.locator(".presenter-overlay")).toBeVisible();
    const topElementAtCapsule = await page.evaluate(() => {
      const el = document.elementFromPoint(36, 22);
      return Boolean(el?.closest(".presenter-overlay"));
    });
    expect(topElementAtCapsule).toBe(true);
    await page.locator(".presenter-overlay").getByRole("button", { name: /退出|关闭/ }).first().click();
    await expect(page.locator(".presenter-overlay")).toHaveCount(0);

    // 8. Verify「新课与画板」hub tabs sync bidirectionally (/knowledge-map?view=mindmap <-> /knowledge-map <-> /math-lab)
    await page.locator(".qm-menu-capsule").click();
    await page.locator(".qm-hub-drawer-nav").getByRole("link", { name: /新课与画板/ }).click();
    await expect(page).toHaveURL(/\/knowledge-map\?view=mindmap$/);
    await expect(hubTabs.getByRole("link", { name: "新课讲义" })).toHaveAttribute("aria-current", "page");
    await hubTabs.getByRole("link", { name: "知识星图" }).click();
    await expect(hubTabs.getByRole("link", { name: "知识星图" })).toHaveAttribute("aria-current", "page");
    await hubTabs.getByRole("link", { name: "动态画板 2.0" }).click();
    await expect(page).toHaveURL(/\/math-lab$/);

    // 9. Verify consolidated Settings & Appearance modal (简约/炫彩 + 清透/护眼/夜间 + settings pages)
    await page.getByRole("button", { name: "打开设置与外观面板" }).click();
    const settingsDialog = page.getByRole("dialog", { name: "设置与外观" });
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole("button", { name: "简约" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-visual-style", "minimal");
    await settingsDialog.getByRole("button", { name: "深色夜间" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
    await settingsDialog.getByRole("button", { name: "炫彩" }).first().click();
    await settingsDialog.getByRole("button", { name: "清透白" }).click();
    await settingsDialog.getByRole("link", { name: "模型配置" }).click();
    await expect(page).toHaveURL(/\/settings\/models$/);
    await expect(settingsDialog).toHaveCount(0);
    await expect(hubTabs.getByRole("link", { name: "识题规则" })).toBeVisible();

    // 10. Review workspace (/review/[documentId]): 100dvh full-bleed + zero overlap between floating capsule and back button
    await page.goto(`/review/${docId}`);
    const reviewCapsule = await page.locator(".qm-menu-capsule.is-review-floating").boundingBox();
    const reviewBack = await page.getByRole("link", { name: "返回" }).boundingBox();
    expect(boxesDoNotOverlap(reviewCapsule, reviewBack)).toBe(true);
    expect(reviewCapsule.x + reviewCapsule.width).toBeLessThanOrEqual(reviewBack.x);

    expect(errors).toEqual([]);
  } finally {
    db.close();
  }
});
