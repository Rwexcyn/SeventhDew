#!/usr/bin/env node
/**
 * 对 electron-builder 产出的解包应用资源做真实冷启动冒烟校验：
 * 直接使用内置的 resources/node 运行 resources/app-bundle/scripts/run-local.mjs，
 * 验证 SQLite 初始化、NestJS API、Worker 与 Next.js 页面在隔离数据目录下 100% 正常就绪。
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "desktop", "dist");

const candidateResourceDirs = process.platform === "win32"
  ? [path.join(distDir, "win-unpacked", "resources")]
  : [
      path.join(distDir, "mac-arm64", "柒墨.app", "Contents", "Resources"),
      path.join(distDir, "mac", "柒墨.app", "Contents", "Resources"),
    ];

const resourcesDir = candidateResourceDirs.find((dir) => existsSync(dir));
if (!resourcesDir) {
  throw new Error(`未找到解包后的应用 Resources 目录，已检查：\n${candidateResourceDirs.join("\n")}`);
}

const appBundleDir = path.join(resourcesDir, "app-bundle");
const nodeBin = process.platform === "win32"
  ? path.join(resourcesDir, "node", "node.exe")
  : path.join(resourcesDir, "node", "bin", "node");

const required = [
  nodeBin,
  path.join(appBundleDir, "scripts", "run-local.mjs"),
  path.join(appBundleDir, ".next", "BUILD_ID"),
  path.join(appBundleDir, "node_modules", "next", "dist", "bin", "next"),
  path.join(appBundleDir, "node_modules", "better-sqlite3"),
  path.join(appBundleDir, "node_modules", "tsx"),
];

for (const item of required) {
  if (!existsSync(item)) {
    throw new Error(`安装包资源缺失：${item}`);
  }
}

const tempBase = await mkdtemp(path.join(os.tmpdir(), "qimo-bundle-smoke-"));
const webPort = 3250;
const apiPort = 3251;
const processorPort = 3252;

console.log(`[smoke] 使用内置运行时启动冒烟测试：${nodeBin}`);
const child = spawn(
  nodeBin,
  [
    "scripts/run-local.mjs",
    `--web-port=${webPort}`,
    `--api-port=${apiPort}`,
    `--processor-port=${processorPort}`,
  ],
  {
    cwd: appBundleDir,
    env: {
      ...process.env,
      JIANTI_BUNDLED: "1",
      JIANTI_WITH_PYTHON: "0",
      JIANTI_DATA_DIR: path.join(tempBase, "data"),
      JIANTI_RUNTIME_DIR: path.join(tempBase, "runtime"),
      JIANTI_BACKUP_DIR: path.join(tempBase, "backups"),
      JIANTI_WEB_PORT: String(webPort),
      JIANTI_API_PORT: String(apiPort),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  },
);

let logs = "";
const append = (chunk) => {
  const text = chunk.toString("utf8");
  logs += text;
  if (logs.length > 12000) logs = logs.slice(-12000);
  process.stdout.write(text);
};
child.stdout.on("data", append);
child.stderr.on("data", append);

async function stopChild() {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    await once(killer, "exit").catch(() => {});
  } else {
    child.kill("SIGTERM");
    await Promise.race([once(child, "exit"), new Promise((r) => setTimeout(r, 6000))]);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await Promise.race([once(child, "exit"), new Promise((r) => setTimeout(r, 2000))]);
    }
  }
}

try {
  const deadline = Date.now() + 120_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`后台 supervisor 提前退出（code=${child.exitCode}）：\n${logs}`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${webPort}/api/ready?dependencies=1`, {
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const body = await res.json();
        if (body.ok && body.workerReady) {
          ready = true;
          break;
        }
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!ready) {
    throw new Error(`等待内置服务就绪超时：\n${logs}`);
  }

  const pageRes = await fetch(`http://127.0.0.1:${webPort}/`, { signal: AbortSignal.timeout(10_000) });
  if (!pageRes.ok) {
    throw new Error(`首页渲染失败，HTTP ${pageRes.status}`);
  }
  const html = await pageRes.text();
  if (!html.includes("<!DOCTYPE html") && !html.includes("<html")) {
    throw new Error("首页响应内容异常");
  }
  console.log(`[smoke] 冒烟校验通过！API + Worker + Web 首页均已由内置 Node 22 成功驱动。`);
} finally {
  await stopChild();
  await rm(tempBase, { recursive: true, force: true }).catch(() => {});
}
