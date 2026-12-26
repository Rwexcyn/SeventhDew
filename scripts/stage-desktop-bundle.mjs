#!/usr/bin/env node
/**
 * 组装 Electron 跨平台独立安装包所需的运行资源：
 * 1. desktop/app-bundle  —— 预构建 .next + 生产 node_modules + 服务端/脚本运行时文件（不含 data/.env/测试）
 * 2. desktop/node-runtime —— 目标平台/架构匹配的独立 Node.js 22 可执行文件（ABI 127，供 better-sqlite3 / sharp 直接加载）
 *
 * 支持同架构直接嵌入本机 Node 22，也支持在 macos-15-intel (x64) 上通过 `--target-arch=arm64`
 * 自动拉取官方 darwin-arm64 Node 22 二进制并校验原生模块架构。
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, copyFile, cp, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopDir = path.join(root, "desktop");
const bundleDir = path.join(desktopDir, "app-bundle");
const nodeRuntimeDir = path.join(desktopDir, "node-runtime");

const argValue = (name) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3);
const targetArch = argValue("target-arch") || process.arch;

const buildIdPath = path.join(root, ".next", "BUILD_ID");
if (!existsSync(buildIdPath)) {
  throw new Error("未检测到 .next/BUILD_ID，请先执行 `npm run build` 生成前端生产构建产物。");
}

console.log(`[stage] 目标平台: ${process.platform}-${targetArch}（宿主: ${process.platform}-${process.arch}）`);
console.log(`[stage] 正在清理旧打包缓存...`);
await rm(bundleDir, { recursive: true, force: true });
await rm(nodeRuntimeDir, { recursive: true, force: true });
await mkdir(bundleDir, { recursive: true });
await mkdir(nodeRuntimeDir, { recursive: true });

const RUNTIME_DIRS = [
  "app",
  "components",
  "lib",
  "server",
  "db",
  "drizzle",
  "public",
  "processor",
  "scripts",
];

const RUNTIME_FILES = [
  "package.json",
  "package-lock.json",
  "next.config.ts",
  "tsconfig.json",
  "postcss.config.mjs",
  "instrumentation.ts",
  "next-env.d.ts",
];

console.log(`[stage] 正在复制应用运行时源码与配置...`);
for (const dir of RUNTIME_DIRS) {
  const src = path.join(root, dir);
  if (!existsSync(src)) continue;
  await cp(src, path.join(bundleDir, dir), {
    recursive: true,
    filter: (item) => {
      const base = path.basename(item);
      return base !== ".DS_Store" && base !== "__pycache__" && !base.endsWith(".pyc");
    },
  });
}

for (const file of RUNTIME_FILES) {
  const src = path.join(root, file);
  if (!existsSync(src)) continue;
  await copyFile(src, path.join(bundleDir, file));
}

console.log(`[stage] 正在复制预构建前端 (.next)...`);
const excludedNextTopDirs = new Set(["cache", "diagnostics", "trace", "trace-build"]);
await cp(path.join(root, ".next"), path.join(bundleDir, ".next"), {
  recursive: true,
  filter: (item) => {
    const rel = path.relative(path.join(root, ".next"), item);
    if (!rel) return true;
    const top = rel.split(path.sep)[0];
    if (excludedNextTopDirs.has(top)) return false;
    return path.basename(item) !== ".DS_Store";
  },
});

console.log(`[stage] 正在复制生产依赖 (node_modules)...`);
const nmRoot = path.join(root, "node_modules");
if (!existsSync(nmRoot)) {
  throw new Error("未检测到 node_modules，请先安装依赖。");
}

await cp(nmRoot, path.join(bundleDir, "node_modules"), {
  recursive: true,
  filter: (item) => {
    const base = path.basename(item);
    // 跳过所有 .bin 软链接目录与构建缓存，杜绝跨平台符号链接报错
    if (base === ".bin" || base === ".cache" || base === ".DS_Store") return false;
    const rel = path.relative(nmRoot, item).split(path.sep).join("/");
    // 剔除 better-sqlite3 编译期的 C 源码与中间目标文件，保留预编译 .node 二进制
    if (rel === "better-sqlite3/deps" || rel.startsWith("better-sqlite3/deps/")) return false;
    if (rel === "better-sqlite3/build/Release/obj" || rel.startsWith("better-sqlite3/build/Release/obj/")) return false;
    return true;
  },
});

const targetNodeBin = process.platform === "win32"
  ? path.join(nodeRuntimeDir, "node.exe")
  : path.join(nodeRuntimeDir, "bin", "node");
await mkdir(path.dirname(targetNodeBin), { recursive: true });

const explicitNodeBin = argValue("node-bin") || process.env.JIANTI_STAGE_NODE_BIN;
if (explicitNodeBin || targetArch === process.arch) {
  const sourceNodeBin = explicitNodeBin || process.execPath;
  if (!existsSync(sourceNodeBin)) {
    throw new Error(`找不到 Node 可执行文件：${sourceNodeBin}`);
  }
  const nodeAbi = execFileSync(sourceNodeBin, ["-p", "process.versions.modules"], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();
  const nodeVersion = execFileSync(sourceNodeBin, ["-p", "process.version"], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();
  if (nodeAbi !== "127") {
    throw new Error(`嵌入式 Node 必须为 Node.js 22（ABI 127），当前为 ${nodeVersion}（ABI ${nodeAbi}）`);
  }
  console.log(`[stage] 正在嵌入本机独立 Node 运行时 (${nodeVersion}, ABI ${nodeAbi}) -> ${path.relative(root, targetNodeBin)}`);
  await copyFile(sourceNodeBin, targetNodeBin);
} else {
  if (process.versions.modules !== "127") {
    throw new Error(`宿主 Node 必须为 Node.js 22（ABI 127），当前为 ${process.version}（ABI ${process.versions.modules}）`);
  }
  if (process.platform === "win32") {
    throw new Error(`Windows 暂不支持跨架构下载 Node (${process.arch} -> ${targetArch})`);
  }
  const distName = `node-${process.version}-${process.platform}-${targetArch}`;
  const url = `https://nodejs.org/dist/${process.version}/${distName}.tar.gz`;
  console.log(`[stage] 跨架构打包：正在从官方镜像下载 ${url} ...`);
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "qimo-node-dist-"));
  try {
    const tarball = path.join(tempDir, `${distName}.tar.gz`);
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) {
      throw new Error(`下载官方 Node 失败 (${response.status}): ${url}`);
    }
    await writeFile(tarball, Buffer.from(await response.arrayBuffer()));
    execFileSync("tar", ["-xzf", tarball, "-C", tempDir, `${distName}/bin/node`], { stdio: "inherit" });
    await copyFile(path.join(tempDir, distName, "bin", "node"), targetNodeBin);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

if (process.platform !== "win32") {
  await chmod(targetNodeBin, 0o755);
}

const requiredPaths = [
  path.join(bundleDir, "scripts", "run-local.mjs"),
  path.join(bundleDir, ".next", "BUILD_ID"),
  path.join(bundleDir, "node_modules", "next", "dist", "bin", "next"),
  path.join(bundleDir, "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node"),
  path.join(bundleDir, "node_modules", "tsx"),
  targetNodeBin,
];

for (const checkPath of requiredPaths) {
  if (!existsSync(checkPath)) {
    throw new Error(`打包校验失败，缺少关键运行文件：${checkPath}`);
  }
}

if (process.platform === "darwin") {
  const expectedToken = targetArch === "arm64" ? "arm64" : "x86_64";
  const binariesToVerify = [
    targetNodeBin,
    path.join(bundleDir, "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node"),
  ];
  for (const binPath of binariesToVerify) {
    const fileInfo = execFileSync("/usr/bin/file", [binPath], { encoding: "utf8" }).trim();
    console.log(`[stage] Mach-O 校验: ${fileInfo}`);
    if (!fileInfo.includes(expectedToken)) {
      throw new Error(`原生二进制架构不匹配（期望包含 ${expectedToken}）：${fileInfo}`);
    }
  }
}

const nodeBytes = (await stat(targetNodeBin)).size;
console.log(`[stage] 组装完成！嵌入式 Node 大小 ${(nodeBytes / (1024 * 1024)).toFixed(1)} MB。`);
