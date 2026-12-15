import "server-only";

import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

declare global {
  var __JIANTI_ACTIVE_PDF_EXPORTS__: number | undefined;
}

export class PdfExportBusyError extends Error {}

const knownExecutables = process.platform === "win32"
  ? [
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    ]
  : process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
    : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];

export function chromiumExecutable() {
  const configured = process.env.CHROMIUM_EXECUTABLE_PATH?.trim();
  if (configured) {
    if (!existsSync(configured)) throw new Error("CHROMIUM_EXECUTABLE_PATH 指向的文件不存在");
    return configured;
  }
  const detected = knownExecutables.find(existsSync) ?? playwrightBundledBrowser();
  if (!detected) throw new Error("未找到 Chrome/Edge/Chromium。请安装浏览器或设置 CHROMIUM_EXECUTABLE_PATH");
  return detected;
}

/** 没装 Chrome/Edge 时退回到 Playwright 自带的内核（项目依赖里已有 playwright-core）。 */
function playwrightBundledBrowser() {
  const home = os.homedir();
  const roots = process.platform === "darwin"
    ? [path.join(home, "Library/Caches/ms-playwright")]
    : process.platform === "win32"
      ? [path.join(home, "AppData/Local/ms-playwright")]
      : [path.join(home, ".cache/ms-playwright")];
  for (const root of roots) {
    let entries: string[] = [];
    try { entries = readdirSync(root); } catch { continue; }
    const versions = entries
      .filter((name) => /^chromium(-\d+|_headless_shell-\d+)$/.test(name))
      .sort((left, right) => Number(right.split("-").pop()) - Number(left.split("-").pop()));
    for (const version of versions) {
      const found = findBrowserBinary(path.join(root, version), 0);
      if (found) return found;
    }
  }
  return undefined;
}

/** Playwright 各版本的目录布局不一样，直接按可执行文件名找，最多下钻 3 层。 */
const BROWSER_BINARY_NAMES = ["Google Chrome for Testing", "Chromium", "chrome", "chrome-headless-shell", "headless_shell"];

function findBrowserBinary(directory: string, depth: number): string | undefined {
  if (depth > 3) return undefined;
  let entries;
  try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return undefined; }
  for (const name of BROWSER_BINARY_NAMES) {
    const hit = entries.find((entry) => entry.isFile() && (entry.name === name || entry.name === `${name}.exe`));
    if (hit) return path.join(directory, hit.name);
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findBrowserBinary(path.join(directory, entry.name), depth + 1);
    if (found) return found;
  }
  return undefined;
}

export async function renderUrlToPdf(url: string, timeoutMs = 60000) {
  globalThis.__JIANTI_ACTIVE_PDF_EXPORTS__ ??= 0;
  if (globalThis.__JIANTI_ACTIVE_PDF_EXPORTS__ >= 2) throw new PdfExportBusyError("PDF 生成任务较多，请稍后重试");
  globalThis.__JIANTI_ACTIVE_PDF_EXPORTS__ += 1;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    browser = await chromium.launch({ executablePath: chromiumExecutable(), headless: true, timeout: timeoutMs });
    const exportBrowser = browser;
    const work = async () => {
      const page = await exportBrowser.newPage();
      page.setDefaultTimeout(timeoutMs);
      // Measure in print media from the start, with no UI or screen-only background.
      await page.emulateMedia({ media: "print" });
      const response = await page.goto(url, { waitUntil: "load" });
      if (!response?.ok()) throw new Error("打印页面加载失败，请重新导出");
      await page.locator('.printable-paper[data-pagination-ready="true"]').waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        const images = Array.from(document.querySelectorAll<HTMLImageElement>(".printable-paper img"));
        await Promise.all(images.map(image => image.decode()));
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
      return page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
    };
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`PDF 生成超过 ${Math.round(timeoutMs / 1000)} 秒，已中止`)), timeoutMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    await browser?.close().catch(() => undefined);
    globalThis.__JIANTI_ACTIVE_PDF_EXPORTS__ = Math.max(0, (globalThis.__JIANTI_ACTIVE_PDF_EXPORTS__ ?? 1) - 1);
  }
}
