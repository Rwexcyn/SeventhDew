import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import path from "node:path";

const OWNER = "multiset-review-e2e";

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

test("审核页同套三卷无缝切换 + 陈旧缺答案警告清理 + 解答题去重排版 + 6套主题零溢出", async ({ page }) => {
  test.setTimeout(90000);
  const db = new Database(path.join(process.env.JIANTI_E2E_DATA_DIR, "teacher-question-bank.sqlite3"));
  const stamp = new Date().toISOString();

  const setId = "set-e2e-13";
  db.prepare(
    "INSERT INTO paper_sets (id, owner_id, name, subject, grade, import_mode, created_at, updated_at) VALUES (?, ?, '13-第十三届', '数学', '高三', 'folder', ?, ?)",
  ).run(setId, OWNER, stamp, stamp);

  const papers = [
    { id: "e2e-p-a", name: "第13届全国大学生数学竞赛数学类A卷初赛试卷（2021年）.pdf", status: "reviewing", ansId: "e2e-a-a", ansName: "第13届全国大学生数学竞赛数学类A卷初赛试卷参考答案（2021年）.pdf" },
    { id: "e2e-p-b", name: "第13届全国大学生数学竞赛数学类B卷初赛试卷（2021年）.pdf", status: "reviewing", ansId: "e2e-a-b", ansName: "第13届全国大学生数学竞赛数学类B卷初赛试卷参考答案（2021年）.pdf" },
    { id: "e2e-p-non", name: "第13届全国大学生数学竞赛非数学类初赛试卷（2021年）.pdf", status: "extracting", ansId: "e2e-a-non", ansName: "第13届全国大学生数学竞赛非数学类初赛试卷参考答案（2021年）.pdf" },
  ];

  for (const p of papers) {
    db.prepare(
      "INSERT INTO documents (id, owner_id, name, mime_type, status, subject, grade, source_role, paper_set_id, page_count, created_at, updated_at) VALUES (?, ?, ?, 'application/pdf', ?, '数学', '高三', 'paper', ?, 1, ?, ?)",
    ).run(p.id, OWNER, p.name, p.status, setId, stamp, stamp);
    db.prepare(
      "INSERT INTO documents (id, owner_id, name, mime_type, status, subject, grade, source_role, paired_document_id, paper_set_id, page_count, created_at, updated_at) VALUES (?, ?, ?, 'application/pdf', 'complete', '数学', '高三', 'answer', ?, ?, 1, ?, ?)",
    ).run(p.ansId, OWNER, p.ansName, p.id, setId, stamp, stamp);
    db.prepare(
      "INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES (?, ?, 1, ?, 800, 1100, ?)",
    ).run(`pg-${p.id}`, p.id, `documents/${p.id}/pages/1.jpg`, stamp);
    db.prepare(
      "INSERT INTO pages (id, document_id, page_number, storage_key, width, height, created_at) VALUES (?, ?, 1, ?, 800, 1100, ?)",
    ).run(`pg-${p.ansId}`, p.ansId, `documents/${p.ansId}/pages/1.jpg`, stamp);

    if (p.status === "reviewing") {
      db.prepare(
        "INSERT INTO extraction_runs (id, document_id, page_id, page_number, provider, model, status, idempotency_key, created_at, finished_at) VALUES (?, ?, ?, 1, 'test', 'test', 'complete', ?, ?, ?)",
      ).run(`run-${p.id}`, p.id, `pg-${p.id}`, `${p.id}:1`, stamp, stamp);
    } else {
      db.prepare(
        "INSERT INTO document_jobs (document_id, owner_id, status, queued_at, updated_at) VALUES (?, ?, 'paused', ?, ?)",
      ).run(p.id, OWNER, stamp, stamp);
    }
  }

  const longProof = "【解法一】设 $L$ 为过顶点 $M_0(0,0,a)$ 且方向为 $\\vec{s}=(l,m,n)$ 的母线，方程为 $$\\frac{x}{l}=\\frac{y}{m}=\\frac{z-a}{n}$$ 联立球面方程 $x^2+y^2+z^2=1$ 并令判别式为零即可化简得到切锥面方程。";
  const staleIssues = JSON.stringify([
    { code: "transcription_absent", field: "answer", page: 1, kind: "absent", message: "原卷未提供答案" },
    { code: "transcription_absent", field: "analysis", page: 1, kind: "absent", message: "原卷未提供解析" },
  ]);

  const validBbox = JSON.stringify({ x: 5, y: 5, width: 90, height: 20 });

  // A卷：1 题待审（答案=解析，带陈旧 absent 警告）
  db.prepare(
    "INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, extraction_issues_json, page_number, bbox_json, created_at, updated_at) VALUES ('e2e-qa-1', 'e2e-p-a', '1', 'answer', '设球面 $S:x^2+y^2+z^2=1$，求以 $M_0(0,0,a)$ 为顶点的切锥面方程。', ?, ?, 'needs_attention', 1, ?, 1, ?, ?, ?)",
  ).run(longProof, longProof, staleIssues, validBbox, stamp, stamp);

  // B卷：2 题（1 题已入库，1 题待审）
  db.prepare(
    "INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, extraction_issues_json, page_number, bbox_json, created_at, updated_at) VALUES ('e2e-qb-1', 'e2e-p-b', '1', 'fill', '求极限 $\\lim_{n\\to\\infty}\\frac{1}{n^3}[1^2+3^2+\\cdots+(2n-1)^2]=$ ______', '$\\frac{4}{3}$', '直接求和计算可得 $\\frac{4}{3}$。', 'approved', 0, '[]', 1, ?, ?, ?)",
  ).run(validBbox, stamp, stamp);
  db.prepare(
    "INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, status, needs_human_review, extraction_issues_json, page_number, bbox_json, created_at, updated_at) VALUES ('e2e-qb-2', 'e2e-p-b', '2', 'answer', '证明多项式 $f(x)=x^{2021}+\\cdots+a_0$ 不可能全为实根。', ?, ?, 'pending', 0, '[]', 1, ?, ?, ?)",
  ).run(longProof, longProof, validBbox, stamp, stamp);
  db.close();

  // 1. 工作台：明确展示「3 份原卷 · 3 份解析」，点击操作直接进入待审原卷（A卷或B卷，绝不进 extracting）
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "networkidle" });
  const row13 = page.locator(".wb-set-table tbody tr.set-row", { hasText: "13-第十三届" });
  await expect(row13).toContainText("3 份原卷");
  await expect(row13).toContainText("3 份解析");

  // 直接进入 A卷审核页
  await page.goto("/review/e2e-p-a", { waitUntil: "networkidle" });

  // 2. 同套多卷切换栏可见，展示 3 份原卷差异短名（数学类A卷 / 数学类B卷 / 非数学类）
  const switcher = page.locator(".review-set-switcher");
  await expect(switcher).toBeVisible();
  await expect(switcher).toContainText("13-第十三届");
  await expect(switcher).toContainText("3 份原卷");
  const tabA = switcher.locator(".rss-tab", { hasText: "数学类A卷" });
  const tabB = switcher.locator(".rss-tab", { hasText: "数学类B卷" });
  const tabNon = switcher.locator(".rss-tab", { hasText: "非数学类" });
  await expect(tabA).toHaveAttribute("aria-current", "page");
  await expect(tabB).toBeVisible();
  await expect(tabNon).toBeVisible();

  // 3. 陈旧 transcription_absent 警告已自动清除（页面不出现红字「识别异常」），且解答题重复答案已折叠为简洁提示
  await expect(page.locator(".review-issues")).toHaveCount(0);
  const mirrorNote = page.locator(".review-answer-mirror-note");
  await expect(mirrorNote).toBeVisible();
  await expect(mirrorNote).toContainText("解答题完整过程与下方「解析」一致");
  // 点击折叠提示依然可以直接进入 LaTeX 编辑态
  await mirrorNote.click();
  await expect(page.locator('textarea[aria-label="答案 LaTeX"]')).toBeVisible();
  await page.keyboard.press("Escape");

  // 4. 在审核页内点「确认入库」审完 A卷 → 切换栏自动出现「下一待审：数学类B卷」CTA，一键切换
  await page.getByRole("button", { name: /确认入库/ }).click();
  const nextCta = switcher.locator(".rss-next-cta");
  await expect(nextCta).toBeVisible({ timeout: 10000 });
  await expect(nextCta).toContainText("数学类B卷");
  await nextCta.click();
  await expect(page).toHaveURL(/\/review\/e2e-p-b/, { timeout: 10000 });
  await expect(page.locator(".review-set-switcher .rss-tab", { hasText: "数学类B卷" })).toHaveAttribute("aria-current", "page");

  // 5. 切到仍在暂停/待识别的「非数学类」→ ReviewPending 页也保留同套切换栏，可直接切回 B卷
  await page.locator(".review-set-switcher .rss-tab", { hasText: "非数学类" }).click();
  await expect(page).toHaveURL(/\/review\/e2e-p-non/, { timeout: 10000 });
  await expect(page.locator(".review-pending-switcher .review-set-switcher")).toBeVisible();
  await page.locator(".review-pending-switcher .rss-tab", { hasText: "数学类B卷" }).click();
  await expect(page).toHaveURL(/\/review\/e2e-p-b/, { timeout: 10000 });

  // 6. 全部 6 种视觉组合 × 3 档视口验证：无横向溢出、无胶囊遮挡、无 transform/backdrop-filter 污染、暗色表面真正生效
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 820, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    for (const [style, appearance] of [
      ["vivid", "light"],
      ["vivid", "paper"],
      ["vivid", "dark"],
      ["minimal", "light"],
      ["minimal", "paper"],
      ["minimal", "dark"],
    ]) {
      await page.evaluate(([s, a]) => {
        document.documentElement.dataset.visualStyle = s;
        document.documentElement.dataset.appearance = a;
      }, [style, appearance]);
      const audit = await page.evaluate(() => {
        const forbidden = [
          document.querySelector(".app-frame"),
          document.querySelector(".app-main"),
          document.querySelector(".app-main > *"),
          document.querySelector(".qm-hub-bar"),
        ].filter(Boolean);
        const violations = [];
        for (const el of forbidden) {
          const cs = getComputedStyle(el);
          if (cs.transform && cs.transform !== "none") violations.push(`${el.className}: transform=${cs.transform}`);
          if (cs.backdropFilter && cs.backdropFilter !== "none") violations.push(`${el.className}: backdropFilter=${cs.backdropFilter}`);
        }
        const capsule = document.querySelector(".qm-menu-capsule.is-review-floating")?.getBoundingClientRect() ?? null;
        const back = document.querySelector('.review-topbar a[aria-label="返回"]')?.getBoundingClientRect() ?? null;
        const footerBg = document.querySelector(".review-editor-footer")
          ? getComputedStyle(document.querySelector(".review-editor-footer")).backgroundColor
          : "";
        const contentStyle = document.querySelector(".review-formatted-content")
          ? getComputedStyle(document.querySelector(".review-formatted-content"))
          : null;
        return {
          violations,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          capsule,
          back,
          footerBg,
          contentPaddingLeft: contentStyle ? parseFloat(contentStyle.paddingLeft) : 0,
          hasForbiddenBrand: document.body.innerText.includes("SeventhDew"),
        };
      });
      expect(audit.violations, `${vp.width} ${style}/${appearance}`).toEqual([]);
      expect(audit.overflowX, `${vp.width} ${style}/${appearance} overflowX`).toBeLessThanOrEqual(1);
      expect(audit.hasForbiddenBrand).toBe(false);
      expect(audit.contentPaddingLeft, "editorial review card padding should override theme-blue.css").toBeGreaterThanOrEqual(13);
      if (audit.capsule && audit.back) {
        expect(boxesOverlap(audit.capsule, audit.back), `${vp.width} ${style}/${appearance} overlap`).toBe(false);
      }
      if (appearance === "dark") {
        expect(audit.footerBg, `dark footer should not stay pure white`).not.toBe("rgb(255, 255, 255)");
      }
    }
  }
});
