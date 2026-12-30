import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const OWNER = "perf-opt-e2e";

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

async function seedFixtures() {
  const root = process.env.JIANTI_E2E_DATA_DIR;
  const db = new Database(path.join(root, "teacher-question-bank.sqlite3"));
  const stamp = new Date().toISOString();
  const setId = "perf-set-1";
  const doc1 = "perf-doc-1";
  const doc2 = "perf-doc-2";
  const tag1 = "perf-tag-func";

  try {
    db.prepare(
      "INSERT OR IGNORE INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES (?, ?, '性能优化验收套卷', '数学', '高三', 'folder', ?, ?)",
    ).run(setId, OWNER, stamp, stamp);
    db.prepare(
      "INSERT OR IGNORE INTO documents (id, owner_id, name, mime_type, status, subject, grade, source_role, paper_set_id, page_count, created_at, updated_at) VALUES (?, ?, '优化验收卷一.pdf', 'application/pdf', 'complete', '数学', '高三', 'paper', ?, 1, ?, ?)",
    ).run(doc1, OWNER, setId, stamp, stamp);
    db.prepare(
      "INSERT OR IGNORE INTO documents (id, owner_id, name, mime_type, status, subject, grade, source_role, paper_set_id, page_count, created_at, updated_at) VALUES (?, ?, '优化验收卷二.pdf', 'application/pdf', 'complete', '数学', '高三', 'paper', ?, 1, ?, ?)",
    ).run(doc2, OWNER, setId, stamp, stamp);
    db.prepare("INSERT OR IGNORE INTO tags (id, name, created_at) VALUES (?, '函数与导数', ?)").run(tag1, stamp);

    const key = `documents/${doc1}/page-1.png`;
    await fs.mkdir(path.join(root, "files", "documents", doc1), { recursive: true });
    const imgBuf = await sharp(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#fff"/><text x="40" y="80" font-size="24">Perf Test Page 1</text></svg>'),
    ).png().toBuffer();
    await fs.writeFile(path.join(root, "files", key), imgBuf);

    db.prepare(
      "INSERT OR IGNORE INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES ('perf-pg-1', ?, 1, ?, 800, 1000, ?)",
    ).run(doc1, key, stamp);
    db.prepare(
      "INSERT OR IGNORE INTO extraction_runs (id, document_id, page_id, page_number, provider, model, status, idempotency_key, created_at, finished_at) VALUES ('perf-run-1', ?, 'perf-pg-1', 1, 'test', 'test', 'complete', 'perf-doc-1:1', ?, ?)",
    ).run(doc1, stamp, stamp);
    db.prepare(
      "INSERT OR IGNORE INTO extraction_runs (id, document_id, page_id, page_number, provider, model, status, idempotency_key, created_at, finished_at) VALUES ('perf-run-2', ?, NULL, 1, 'test', 'test', 'complete', 'perf-doc-2:1', ?, ?)",
    ).run(doc2, stamp, stamp);

    const insertQ = db.prepare(
      `INSERT OR IGNORE INTO questions
        (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, page_number, bbox_json, created_at, updated_at)
       VALUES (?, ?, ?, 'fill', ?, '$2$', '常规配方求解。', 'approved', 0, 1, '{}', ?, ?)`,
    );
    const insertQT = db.prepare("INSERT OR IGNORE INTO question_tags (question_id, tag_id) VALUES (?, ?)");
    for (let i = 1; i <= 55; i++) {
      const qId = `perf-q-${i}`;
      const docId = i <= 40 ? doc1 : doc2;
      const stem = `优化验收第 ${i} 题：已知 $f(x)=x^2-${i}x+1$，求最小值。`;
      insertQ.run(qId, docId, String(i), stem, stamp, stamp);
      if (i <= 20) insertQT.run(qId, tag1);
    }
  } finally {
    db.close();
  }
  return { setId, doc1, doc2 };
}

test("题库 SSR 首屏零冗余请求、私房批注隔离、筛选分页、URL 预筛与 6 主题硬约束", async ({ page }) => {
  test.setTimeout(60000);
  const { doc1, doc2 } = await seedFixtures();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  let bankApiRequests = 0;
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/api/questions" && req.method() === "GET") {
      bankApiRequests += 1;
    }
  });

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/bank", { waitUntil: "networkidle" });
  // 等待超过原先 220ms 防抖窗口，确认首屏 SSR 后绝不触发重复的 /api/questions 请求
  await page.waitForTimeout(700);
  expect(bankApiRequests).toBe(0);
  await expect(page.locator(".question-card")).toHaveCount(50);

  // 单卡教学私房批注编辑与保存（组件局部 draft 状态隔离）
  const firstCard = page.locator(".question-card").first();
  await firstCard.getByRole("button", { name: "教学私房批注" }).click();
  const noteBox = firstCard.locator("textarea");
  await expect(noteBox).toBeVisible();
  await noteBox.fill("课堂强调配方细节");
  await firstCard.getByRole("button", { name: /保存/ }).click();
  await expect(firstCard).toContainText("批注");
  await firstCard.getByRole("button", { name: "查看答案解析" }).click();
  await expect(firstCard).toContainText("课堂强调配方细节");

  // 触发关键词筛选时必须正常发起 API 查询
  const searchInput = page.getByPlaceholder(/搜索题干/);
  await searchInput.fill("优化验收第 55 题");
  await expect(page.locator(".question-card")).toHaveCount(1, { timeout: 10000 });
  expect(bankApiRequests).toBeGreaterThanOrEqual(1);

  // URL 预筛 /bank?documentId=doc2 同样应 SSR 直出 15 题且首屏零重复请求
  bankApiRequests = 0;
  await page.goto(`/bank?documentId=${doc2}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  expect(bankApiRequests).toBe(0);
  await expect(page.locator(".question-card")).toHaveCount(15);

  // URL 预筛 /bank?tag=函数与导数 同样应 SSR 直出 20 题且首屏零重复请求
  bankApiRequests = 0;
  await page.goto(`/bank?tag=${encodeURIComponent("函数与导数")}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  expect(bankApiRequests).toBe(0);
  await expect(page.locator(".question-card")).toHaveCount(20);

  // 边界 URL 参数：超长 tag 不应触发 /api/view 400 -> 500 崩溃；空白 documentId 应归一化为无筛选且零重复请求
  const longTagRes = await page.goto(`/bank?tag=${encodeURIComponent("超长标签测试".repeat(35))}`, { waitUntil: "networkidle" });
  expect(longTagRes?.status()).toBe(200);
  await expect(page.locator(".question-card")).toHaveCount(0);

  bankApiRequests = 0;
  await page.goto("/bank?documentId=%20", { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  expect(bankApiRequests).toBe(0);
  await expect(page.locator(".question-card")).toHaveCount(50);

  // 指令面板空结果按 ArrowDown 不应锁定负索引导致回车失效
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
  const cmdInput = page.getByRole("dialog", { name: "快速跳转指令面板" }).locator("input");
  await expect(cmdInput).toBeVisible();
  await cmdInput.fill("zzz_no_match_zzz");
  await cmdInput.press("ArrowDown");
  await cmdInput.fill("");
  await expect(page.getByRole("dialog", { name: "快速跳转指令面板" }).locator('[role="option"]').first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");

  // 投屏讲题（ClassroomPresenter）：同步 html[data-presenter="open"] 属性，且在未加载动态画板前 .presenter-question-pane 布局与画布尺寸完全正常
  await page.locator(".question-card").first().getByRole("button", { name: "投屏讲这道题" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.presenter)).toBe("open");
  const presenterLayout = await page.evaluate(() => {
    const wrap = document.querySelector(".presenter-stage-wrap");
    const pane = document.querySelector(".presenter-question-pane");
    const canvas = document.querySelector(".presenter-canvas");
    if (!wrap || !pane || !canvas) return null;
    const cs = getComputedStyle(pane);
    const wrapRect = wrap.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    return {
      position: cs.position,
      display: cs.display,
      flexDirection: cs.flexDirection,
      overflowY: cs.overflowY,
      wrapHeight: Math.round(wrapRect.height),
      paneHeight: Math.round(paneRect.height),
      canvasHeight: Math.round(canvasRect.height),
    };
  });
  expect(presenterLayout).not.toBeNull();
  expect(presenterLayout.position).toBe("relative");
  expect(presenterLayout.display).toBe("flex");
  expect(presenterLayout.flexDirection).toBe("column");
  expect(presenterLayout.overflowY).toBe("hidden");
  expect(Math.abs(presenterLayout.paneHeight - presenterLayout.wrapHeight)).toBeLessThanOrEqual(2);
  expect(Math.abs(presenterLayout.canvasHeight - presenterLayout.wrapHeight)).toBeLessThanOrEqual(2);
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.presenter ?? "")).toBe("");

  // 全部 6 种视觉主题组合硬约束校验（无 SeventhDew 外露、无 transform / backdrop-filter 污染）
  for (const style of ["minimal", "vivid"]) {
    for (const appearance of ["light", "paper", "dark"]) {
      await page.evaluate(([s, a]) => {
        document.documentElement.dataset.visualStyle = s;
        document.documentElement.dataset.appearance = a;
      }, [style, appearance]);
      const audit = await page.evaluate(() => {
        const bodyText = document.body.innerText ?? "";
        const nodes = [
          document.querySelector(".app-frame"),
          document.querySelector(".app-main"),
          document.querySelector(".app-main > *"),
          document.querySelector(".qm-hub-bar"),
        ].filter(Boolean);
        const cssViolations = [];
        for (const el of nodes) {
          const cs = getComputedStyle(el);
          if (cs.transform && cs.transform !== "none") cssViolations.push(`${el.className}: transform=${cs.transform}`);
          if (cs.backdropFilter && cs.backdropFilter !== "none") cssViolations.push(`${el.className}: backdropFilter=${cs.backdropFilter}`);
        }
        return {
          hasSeventhDew: /SeventhDew/i.test(bodyText),
          cssViolations,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(audit.hasSeventhDew, `${style}/${appearance} leaked SeventhDew`).toBe(false);
      expect(audit.cssViolations, `${style}/${appearance} CSS violations`).toEqual([]);
      expect(audit.overflowX, `${style}/${appearance} overflowX`).toBeLessThanOrEqual(1);
    }
  }

  // 审核页按需动态弹窗校验（识别日志 + 大窗编辑 + 题目图片工坊）
  await page.goto(`/review/${doc1}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^识别日志/ }).click();
  await expect(page.getByRole("dialog", { name: "识别日志" })).toBeVisible();
  await page.getByRole("button", { name: "关闭识别日志" }).click();

  await page.getByRole("button", { name: "大窗编辑" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /题目图片/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // 组卷页动态弹窗（TeachingDraft + ExamPaperMasterModal）
  await page.goto("/papers/new", { waitUntil: "networkidle" });
  await expect(page.locator(".teaching-draft")).toBeVisible();
  await page.getByRole("button", { name: /整卷命题大师/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  expect(pageErrors).toEqual([]);
});

test("工作台空闲状态零后台轮询，展开交互正常", async ({ page }) => {
  test.setTimeout(30000);
  await seedFixtures();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  let queueSummaryPolls = 0;
  let queueFullPolls = 0;
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/api/extraction-queue" && req.method() === "GET") {
      if (url.searchParams.get("summary") === "1") queueSummaryPolls += 1;
      else queueFullPolls += 1;
    }
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator(".wb-set-table tbody tr.set-row", { hasText: "性能优化验收套卷" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "独立 AI 复核", exact: true })).toBeEnabled();
  // 等待 6 秒（超过原先的 5 秒轮询间隔），空闲工作台只应在首次挂载拉取 1 次轻量队列摘要，不再发全量队列查询或周期轮询
  await page.waitForTimeout(6000);
  expect(queueSummaryPolls).toBe(1);
  expect(queueFullPolls).toBe(0);

  const row = page.locator(".wb-set-table tbody tr.set-row", { hasText: "性能优化验收套卷" });
  await row.getByRole("button", { name: /展开/ }).click();
  await expect(page.locator(".wb-set-files li")).toHaveCount(2);
  expect(pageErrors).toEqual([]);
});
