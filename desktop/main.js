/* eslint-disable @typescript-eslint/no-require-imports */
// 柒墨 · 桌面壳（Electron）
// 职责只有三件事：托管后端进程、启动时等待服务就绪、用独立窗口打开界面。
// 刻意不把 Next.js/NestJS 塞进 Electron 内核，避免 better-sqlite3 / sharp 的 Electron ABI 重编译问题。

const { app, BrowserWindow, shell, Menu, dialog } = require("electron");
const { spawn, execFileSync } = require("node:child_process");
const { existsSync, readdirSync, appendFileSync, mkdirSync, renameSync, readFileSync, statSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const APP_NAME = "柒墨";
const WEB_PORT = Number(process.env.JIANTI_WEB_PORT || 3050);
const APP_URL = `http://127.0.0.1:${WEB_PORT}`;
const READY_TIMEOUT_MS = 240_000;
const MAX_LOG_BYTES = 5 * 1024 * 1024;

// 旧版本把项目目录写死在代码里。保留为「迁移候选」：只要目录还在，升级后无需重新选择。
// 目录被移动/改名时会自动弹出选择框，不再直接报错退出。
const LEGACY_PROJECT_ROOTS = [path.resolve(__dirname, "..")];

let PROJECT_ROOT = "";
let IS_BUNDLED = false;

function bundledAppRoot() {
  const res = process.resourcesPath;
  if (!res) return "";
  const dir = path.join(res, "app-bundle");
  return existsSync(path.join(dir, "scripts", "run-local.mjs")) ? dir : "";
}

function bundledNodeBin() {
  const res = process.resourcesPath;
  if (!res) return "";
  const rel = process.platform === "win32" ? "node.exe" : path.join("bin", "node");
  const bin = path.join(res, "node", rel);
  return existsSync(bin) ? bin : "";
}

function bundledDataDir() {
  return path.join(app.getPath("userData"), "data");
}

function bundledRuntimeDir() {
  return path.join(app.getPath("userData"), "runtime");
}

function activeDataDir() {
  return IS_BUNDLED ? bundledDataDir() : (PROJECT_ROOT ? path.join(PROJECT_ROOT, "data") : app.getPath("userData"));
}

function windowIconPath() {
  if (process.platform === "darwin") return undefined;
  const candidate = path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png");
  return existsSync(candidate) ? candidate : undefined;
}

function logFile() {
  if (IS_BUNDLED) return path.join(bundledRuntimeDir(), "desktop.log");
  return PROJECT_ROOT ? path.join(PROJECT_ROOT, ".runtime", "desktop.log") : path.join(app.getPath("userData"), "desktop.log");
}

// 兼容模式：某些受限环境（沙盒/远程桌面）里 Chromium 起不来，可用此开关降级
if (process.env.JIANTI_DESKTOP_COMPAT === "1") {
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("in-process-gpu");
  app.commandLine.appendSwitch("disable-dev-shm-usage");
}

let mainWindow = null;
let splash = null;
let splashLoaded = false;
let pendingSplashState = null;
let splashBuilding = false;
let supervisor = null;
let quitting = false;
let windowReady = false; // 主窗口是否已经建立（防止启动阶段的零窗口触发退出）
let bootLog = []; // 最近的后台输出，启动失败时拼进提示框

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map((item) => (item instanceof Error ? item.stack : typeof item === "string" ? item : JSON.stringify(item))).join(" ")}`;
  console.log("[desktop]", ...args);
  try {
    const file = logFile();
    mkdirSync(path.dirname(file), { recursive: true });
    try { if (statSync(file).size > MAX_LOG_BYTES) renameSync(file, `${file}.1`); } catch {}
    appendFileSync(file, `${line}\n`);
  } catch {}
}

function remember(line) {
  bootLog.push(line);
  if (bootLog.length > 40) bootLog.shift();
}

/**
 * GUI 进程的 PATH 很短，node 可能不在里面，必须自己找。
 * 原生模块 better-sqlite3 绑定了 Node 22（ABI 127），若同时装了 Node 24/26，
 * 必须优先选 Node 22，否则会直接报 ERR_DLOPEN_FAILED。
 */
function resolveNode() {
  const embedded = bundledNodeBin();
  if (IS_BUNDLED && embedded) {
    return embedded;
  }
  const cachedNode = readSettings().nodeBin;
  if (typeof cachedNode === "string" && cachedNode && existsSync(cachedNode)) {
    return cachedNode;
  }
  const winCandidates = process.platform === "win32"
    ? [
        path.join(process.env.ProgramFiles || "C:\\Program Files", "nodejs", "node.exe"),
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Programs", "nodejs", "node.exe") : "",
        path.join(os.homedir(), "scoop", "apps", "nodejs-lts", "current", "node.exe"),
        path.join(os.homedir(), "scoop", "apps", "nodejs", "current", "node.exe"),
      ]
    : [
        path.join(os.homedir(), ".local/opt/node-22.23.4-6/bin/node"),
        path.join(os.homedir(), ".workbuddy/binaries/node/versions"),
        "/opt/homebrew/opt/node@22/bin/node",
        "/usr/local/opt/node@22/bin/node",
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        path.join(os.homedir(), ".local/bin/node"),
        "/usr/bin/node",
      ];
  const rawCandidates = [
    process.env.JIANTI_NODE,
    embedded,
    ...winCandidates,
  ];
  const bins = [];
  for (const candidate of rawCandidates) {
    if (!candidate) continue;
    if (candidate.endsWith("versions")) {
      try {
        const versions = readdirSync(candidate).sort().reverse();
        for (const version of versions) {
          const bin = path.join(candidate, version, "bin", "node");
          if (existsSync(bin)) bins.push(bin);
        }
      } catch {}
      continue;
    }
    if (existsSync(candidate)) bins.push(candidate);
  }
  for (const bin of bins) {
    try {
      const abi = execFileSync(bin, ["-p", "process.versions.modules"], { encoding: "utf8", timeout: 1500, windowsHide: true }).trim();
      if (abi === "127") {
        writeSettings({ nodeBin: bin });
        return bin;
      }
    } catch {}
  }
  return bins[0] || (process.platform === "win32" ? "node.exe" : "node");
}

function childEnv(nodeBin) {
  const sysDirs = process.platform === "win32" ? [] : ["/opt/homebrew/bin", "/usr/local/bin"];
  const extra = [path.dirname(nodeBin), ...sysDirs].filter(existsSync);
  // Word（.docx / .doc）导入靠 Python 文档处理服务转成分页图；没有 venv 就不开，避免整个服务起不来
  const runtimeBase = IS_BUNDLED ? bundledRuntimeDir() : path.join(PROJECT_ROOT, ".runtime");
  const pythonBin = process.platform === "win32"
    ? path.join(runtimeBase, "python", "Scripts", "python.exe")
    : path.join(runtimeBase, "python", "bin", "python");
  const pythonReady = existsSync(pythonBin);
  if (!pythonReady) log("未找到 Python 处理服务环境，Word 导入将不可用：", pythonBin);
  const fallbackPath = process.platform === "win32"
    ? (process.env.Path || process.env.PATH || "C:\\Windows\\System32;C:\\Windows")
    : (process.env.PATH || "/usr/bin:/bin");
  const bundledEnv = {};
  if (IS_BUNDLED) {
    const dataDir = bundledDataDir();
    const runtimeDir = bundledRuntimeDir();
    const backupDir = path.join(app.getPath("userData"), "backups");
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(runtimeDir, { recursive: true });
    mkdirSync(backupDir, { recursive: true });
    bundledEnv.JIANTI_DATA_DIR = dataDir;
    bundledEnv.JIANTI_RUNTIME_DIR = runtimeDir;
    bundledEnv.JIANTI_BACKUP_DIR = backupDir;
    bundledEnv.JIANTI_BUNDLED = "1";
  }
  return {
    ...process.env,
    ...bundledEnv,
    PATH: [...extra, fallbackPath].join(path.delimiter),
    JIANTI_WEB_PORT: String(WEB_PORT),
    JIANTI_WITH_PYTHON: process.env.JIANTI_WITH_PYTHON ?? (pythonReady ? "1" : "0"),
  };
}

function probe(url) {
  return new Promise((resolve) => {
    const request = http.get(url, { timeout: 2500 }, (response) => {
      let body = "";
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => resolve({ ok: response.statusCode === 200, body }));
    });
    request.on("timeout", () => { request.destroy(); resolve({ ok: false }); });
    request.on("error", () => resolve({ ok: false }));
  });
}

async function probeReady() {
  const ready = await probe(`${APP_URL}/api/ready`);
  if (ready.ok) {
    try {
      if (JSON.parse(ready.body).ok) return true;
    } catch {}
  }
  return false;
}

async function waitReady(deadline, onTick) {
  let attempt = 0;
  let useHealthFallback = false;
  while (Date.now() < deadline) {
    if (!useHealthFallback && await probeReady()) return true;
    if (useHealthFallback || attempt > 4 && attempt % 5 === 0) {
      const health = await probe(`${APP_URL}/api/health`);
      if (health.ok) {
        try {
          if (JSON.parse(health.body).ok) return true;
        } catch {}
      }
      if (attempt > 10 && !useHealthFallback) useHealthFallback = true;
    }
    attempt += 1;
    onTick?.(attempt);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

function startBackend() {
  const nodeBin = resolveNode();
  log("node:", nodeBin, "root:", PROJECT_ROOT, "bundled:", IS_BUNDLED);
  if (!existsSync(path.join(PROJECT_ROOT, "scripts/run-local.mjs"))) {
    throw new Error(`找不到项目目录：${PROJECT_ROOT}`);
  }
  const hasPrebuiltFrontend = IS_BUNDLED && existsSync(path.join(PROJECT_ROOT, ".next", "BUILD_ID"));
  const runArgs = hasPrebuiltFrontend ? ["scripts/run-local.mjs"] : ["scripts/run-local.mjs", "--build"];
  supervisor = spawn(nodeBin, runArgs, {
    cwd: PROJECT_ROOT,
    env: childEnv(nodeBin),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const relay = (stream) => stream.on("data", (chunk) => {
    const text = chunk.toString("utf8").trimEnd();
    log(text);
    remember(text);
    parseSupervisorStage(text);
  });
  relay(supervisor.stdout);
  relay(supervisor.stderr);
  supervisor.on("exit", (code, signal) => {
    log("supervisor exited", code, signal);
    // 启动阶段的失败交给 boot() 统一提示，这里只处理「用着用着服务挂了」
    if (!quitting && windowReady && code !== 0) {
      dialog.showMessageBox({
        type: "error",
        title: APP_NAME,
        message: "后台服务已退出",
        detail: `退出码 ${code ?? signal}。重新打开「${APP_NAME}」即可重启服务；需要排查时看日志：${logFile()}`,
        buttons: ["知道了"],
      });
    }
    supervisor = null;
  });
}

function stopBackend() {
  if (!supervisor) return Promise.resolve();
  const child = supervisor;
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    let killTimer = null;
    let giveUpTimer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      clearTimeout(giveUpTimer);
      resolve();
    };
    child.once("exit", finish);
    if (process.platform === "win32" && child.pid) {
      try {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        killer.once("exit", finish);
        killer.once("error", finish);
      } catch {
        finish();
        return;
      }
      killTimer = setTimeout(finish, 5000);
      giveUpTimer = setTimeout(finish, 6000);
      return;
    }
    try {
      // 让 supervisor 级联关闭 api / web / worker / processor（它内部最多等 5 秒优雅退出）
      child.kill("SIGTERM");
    } catch {
      finish();
      return;
    }
    // 给足 7.5 秒优雅退出时间，再兜底强杀，避免留下孤儿进程
    killTimer = setTimeout(() => {
      try { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); } catch {}
    }, 7500);
    giveUpTimer = setTimeout(finish, 8500);
  });
}

// ---------- 程序目录：可配置，不再写死 ----------

function isProjectRoot(dir) {
  return Boolean(dir) && existsSync(path.join(dir, "scripts", "run-local.mjs"));
}

function settingsFile() {
  return path.join(app.getPath("userData"), "config.json");
}

function readSettings() {
  try { return JSON.parse(readFileSync(settingsFile(), "utf8")); } catch { return {}; }
}

function writeSettings(patch) {
  try {
    const file = settingsFile();
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ ...readSettings(), ...patch }, null, 2)}\n`);
    return true;
  } catch (error) {
    log("写入设置失败", error);
    return false;
  }
}

function findProjectRoot() {
  const embedded = bundledAppRoot();
  if (embedded) {
    IS_BUNDLED = true;
    return embedded;
  }
  IS_BUNDLED = false;
  const configured = readSettings().projectRoot;
  for (const candidate of [process.env.JIANTI_PROJECT_ROOT, configured, ...LEGACY_PROJECT_ROOTS]) {
    if (isProjectRoot(candidate)) return candidate;
  }
  return "";
}

/** 找不到程序目录时让老师自己选一次，选完记进设置文件。 */
async function chooseProjectRoot() {
  while (true) {
    const result = await dialog.showOpenDialog({
      title: `选择「${APP_NAME}」程序文件夹`,
      message: `请选择包含 app、server、scripts 等文件夹的程序目录（TeacherDB）`,
      buttonLabel: "使用这个文件夹",
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return "";
    const dir = result.filePaths[0];
    if (isProjectRoot(dir)) {
      writeSettings({ projectRoot: dir });
      return dir;
    }
    const retry = await dialog.showMessageBox({
      type: "warning",
      title: APP_NAME,
      message: "这个文件夹里没有 scripts/run-local.mjs",
      detail: `选中的是：${dir}\n\n请重新选择 TeacherDB 主文件夹（里面能看到 app、server、scripts、package.json）。`,
      buttons: ["重新选择", "退出"],
      defaultId: 0,
      cancelId: 1,
    });
    if (retry.response !== 0) return "";
  }
}

async function ensureProjectRoot() {
  const found = findProjectRoot();
  if (found) return found;
  return chooseProjectRoot();
}

function flushSplashState() {
  if (!splash || splash.isDestroyed() || !splashLoaded || !pendingSplashState) return;
  const payload = pendingSplashState;
  pendingSplashState = null;
  splash.webContents
    .executeJavaScript(`window.__setSplashState && window.__setSplashState(${JSON.stringify(payload)})`)
    .catch(() => {});
}

function updateSplash(patch) {
  if (!patch || typeof patch !== "object") return;
  pendingSplashState = { ...(pendingSplashState || {}), ...patch };
  flushSplashState();
}

function parseSupervisorStage(text) {
  if (/正在清理/.test(text)) {
    updateSplash({ progress: 28, stage: "正在清理残留进程…", detail: "释放上次占用的本地服务端口" });
    return;
  }
  if (/building production frontend/i.test(text)) {
    splashBuilding = true;
    updateSplash({ progress: 42, stage: "检测到更新，正在构建界面…", detail: "首次或更新后构建需十几秒，请稍候" });
    return;
  }
  if (/检测到另一个构建正在进行/.test(text)) {
    splashBuilding = true;
    updateSplash({ progress: 50, stage: "正在等待前端构建完成…", detail: "完成后将自动进入工作台" });
    return;
  }
  if (/using existing frontend build/i.test(text)) {
    splashBuilding = false;
    updateSplash({ progress: 52, stage: "正在唤醒本地引擎…", detail: "前端构建已就绪，正在并行拉起服务" });
    return;
  }
  if (/already running|\[local\] ready/i.test(text)) {
    splashBuilding = false;
    updateSplash({ progress: 92, stage: "本地服务已就绪", detail: "正在渲染工作台界面…" });
  }
}

function fallbackSplashUrl() {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<style>
  html,body{margin:0;height:100%;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
    display:flex;align-items:center;justify-content:center;background:#edf5fc;color:#17324d;-webkit-user-select:none}
  .box{text-align:center}
  h1{font-size:18px;font-weight:600;margin:0 0 8px}
  p{font-size:12.5px;color:#58728c;margin:0}
</style></head><body><div class="box">
  <h1>正在启动柒墨</h1>
  <p>正在准备本地工作台…</p>
</div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createSplash() {
  const compat = process.env.JIANTI_DESKTOP_COMPAT === "1" || process.platform !== "darwin";
  splashLoaded = false;
  pendingSplashState = null;
  splashBuilding = false;
  const icon = windowIconPath();
  splash = new BrowserWindow({
    width: compat ? 500 : 548,
    height: compat ? 308 : 356,
    resizable: false,
    frame: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    transparent: !compat,
    hasShadow: compat,
    backgroundColor: compat ? "#edf5fc" : "#00000000",
    ...(icon ? { icon } : {}),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const splashRef = splash;
  splashRef.once("ready-to-show", () => {
    if (splashRef && !splashRef.isDestroyed()) splashRef.show();
  });
  splashRef.webContents.once("did-finish-load", () => {
    if (splash !== splashRef) return;
    splashLoaded = true;
    flushSplashState();
  });
  splashRef.on("closed", () => {
    if (splash === splashRef) {
      splash = null;
      splashLoaded = false;
      pendingSplashState = null;
    }
  });
  const splashFile = path.join(__dirname, "splash.html");
  if (existsSync(splashFile)) {
    splashRef.loadFile(splashFile, compat ? { query: { compat: "1" } } : undefined).catch(() => {
      if (!splashRef.isDestroyed()) splashRef.loadURL(fallbackSplashUrl());
    });
  } else {
    splashRef.loadURL(fallbackSplashUrl());
  }
}

function createMainWindow() {
  const icon = windowIconPath();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    title: APP_NAME,
    backgroundColor: "#f5f8fb",
    show: false,
    autoHideMenuBar: process.platform !== "darwin",
    ...(icon ? { icon } : {}),
    webPreferences: { contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  mainWindow.once("ready-to-show", () => {
    windowReady = true;
    bootLog = [];
    // 主窗口先就位再淡出销毁启动画面，否则中间会出现「零窗口」瞬间
    updateSplash({ progress: 100, stage: "已就绪，欢迎回来", detail: "正在展开工作台…", ready: true });
    mainWindow.show();
    mainWindow.focus();
    const closingSplash = splash;
    splash = null;
    splashLoaded = false;
    pendingSplashState = null;
    if (closingSplash && !closingSplash.isDestroyed()) {
      try { closingSplash.setIgnoreMouseEvents(true); } catch {}
      setTimeout(() => {
        if (!closingSplash.isDestroyed()) closingSplash.destroy();
      }, 220);
    }
    log("main window shown");
  });
  mainWindow.loadURL(APP_URL);
  // 禁止 Chromium 整窗视觉捏合缩放，让审校原卷区的触控板双指缩放只缩放原卷本身
  mainWindow.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  // 站内链接留在窗口里，外链交给系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(APP_URL)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

function buildMenu() {
  const openDataItem = {
    label: "打开题库数据目录",
    click: () => {
      const dir = activeDataDir();
      try { mkdirSync(dir, { recursive: true }); } catch {}
      void shell.openPath(dir);
    },
  };
  const firstMenu = process.platform === "darwin"
    ? {
        role: "appMenu",
        submenu: [
          { role: "about", label: `关于${APP_NAME}` },
          { type: "separator" },
          openDataItem,
          { type: "separator" },
          { role: "hide", label: `隐藏${APP_NAME}` },
          { role: "quit", label: `退出${APP_NAME}` },
        ],
      }
    : {
        label: "文件",
        submenu: [
          openDataItem,
          { type: "separator" },
          { role: "quit", label: `退出${APP_NAME}` },
        ],
      };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    firstMenu,
    { role: "editMenu", label: "编辑" },
    {
      label: "视图",
      submenu: [
        { role: "reload", label: "刷新界面" },
        { role: "forceReload", label: "强制刷新" },
        { type: "separator" },
        { role: "resetZoom", label: "实际大小" },
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { type: "separator" },
        { role: "toggleDevTools", label: "开发者工具" },
        { role: "togglefullscreen", label: "全屏" },
      ],
    },
  ]));
}

// ---------- 启动流程：一次失败可以点「重试」，不再只能看到「退出码 1」 ----------

function failureHint(output) {
  if (/Another next build process is already running/i.test(output)) {
    return "另一次启动正在构建界面（通常 30 秒左右）。等一会儿点「重试」即可，不用反复双击图标。";
  }
  if (/EADDRINUSE|已被另一实例占用|被残留进程占用/i.test(output)) {
    return "端口被占用。点「重试」会自动清理残留进程；一直失败请重启电脑或看日志。";
  }
  if (/找不到项目目录|ENOENT/i.test(output)) {
    return "程序目录不可用，可能被移动或改名。可在提示里重新选择文件夹。";
  }
  if (/前端构建失败|next build/i.test(output)) {
    return "前端构建失败，通常是源码有语法/类型错误。看下面最后几行日志能定位到文件和行号。";
  }
  return "点「重试」会重新拉起服务；一直失败请按下面日志排查。";
}

async function bootOnce() {
  if (!splash) createSplash();
  updateSplash({ progress: 14, stage: "正在检查本地运行环境…", detail: "定位题库目录与运行服务" });
  const alreadyUp = await probeReady();
  if (alreadyUp) {
    log("服务已在运行，跳过启动");
    updateSplash({ progress: 90, stage: "服务已在运行", detail: "正在打开工作台窗口…" });
  } else {
    updateSplash({ progress: 24, stage: "正在启动本地服务…", detail: "并行拉起题库 API、Web 与文档引擎" });
    startBackend();
  }
  const ready = await waitReady(Date.now() + READY_TIMEOUT_MS, (attempt) => {
    const smoothProgress = Math.min(88, 24 + 64 * (1 - Math.exp(-attempt / 16)));
    const patch = { progress: smoothProgress };
    if (!alreadyUp && !splashBuilding) {
      if (attempt === 10) {
        patch.stage = "正在启动题库数据库与 API…";
        patch.detail = "并行初始化本地 SQLite 与接口服务";
      } else if (attempt === 25) {
        patch.stage = "正在加载文档解析与工作台…";
        patch.detail = "就绪后将自动展开主界面";
      } else if (attempt === 55) {
        patch.stage = "仍在准备本地服务，请稍候…";
        patch.detail = "首次启动或系统繁忙时可能需要十几秒";
      }
    }
    updateSplash(patch);
  });
  if (ready) {
    updateSplash({ progress: 94, stage: "本地服务已就绪", detail: "正在渲染工作台界面…" });
  }
  log("waitReady", { ready });
  return ready;
}

async function boot() {
  const root = await ensureProjectRoot();
  if (!root) {
    log("没有可用的程序目录，退出");
    app.quit();
    return;
  }
  PROJECT_ROOT = root;
  if (!IS_BUNDLED) {
    writeSettings({ projectRoot: root });
  }
  log("desktop shell booting", { root, bundled: IS_BUNDLED, port: WEB_PORT, electron: process.versions.electron, argv: process.argv.slice(1) });

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let ready = false;
    let error = null;
    try {
      ready = await bootOnce();
    } catch (caught) {
      error = caught;
      log("startup failed", caught);
    }
    if (ready) {
      try {
        createMainWindow();
      } catch (caught) {
        log("createMainWindow failed", caught);
        await dialog.showMessageBox({ type: "error", title: APP_NAME, message: "窗口创建失败", detail: String(caught?.message ?? caught), buttons: ["好"] });
        app.quit();
      }
      return;
    }

    if (splash && !splash.isDestroyed()) { splash.destroy(); }
    splash = null;
    splashLoaded = false;
    pendingSplashState = null;
    await stopBackend();
    const output = bootLog.slice(-12).join("\n");
    log("service not ready", { attempt, error: error?.message, output });
    while (true) {
      const choice = await dialog.showMessageBox({
        type: "error",
        title: APP_NAME,
        message: "后台服务没有启动起来",
        detail: `${failureHint(output)}\n\n日志：${logFile()}\n\n${error?.message ? `错误：${error.message}\n\n` : ""}${output}`,
        buttons: ["重试", "打开日志", "退出"],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      });
      if (choice.response === 1) {
        const opened = await shell.openPath(logFile()).catch(() => "");
        if (opened) shell.showItemInFolder(logFile());
        continue;
      }
      if (choice.response !== 0) { app.quit(); return; }
      break;
    }
    bootLog = [];
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  process.on("uncaughtException", (error) => log("uncaughtException", error));
  process.on("unhandledRejection", (error) => log("unhandledRejection", error));
  app.on("render-process-gone", (_event, _contents, details) => log("render-process-gone", details));
  app.on("child-process-gone", (_event, details) => log("child-process-gone", details));

  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setAboutPanelOptions({
      applicationName: APP_NAME,
      applicationVersion: app.getVersion(),
      credits: "本地优先的教师题库工作台",
    });
    buildMenu();
    log("app ready", { userData: app.getPath("userData") });
    await boot();
  });

  let backendStopped = false;
  app.on("window-all-closed", () => {
    // 启动阶段（关掉启动画面、主窗口还没建好）会出现零窗口，此时绝不能退出
    if (!windowReady) {
      log("window-all-closed during startup, ignored");
      return;
    }
    log("window-all-closed");
    quitting = true;
    app.quit();
  });

  app.on("before-quit", (event) => {
    log("before-quit", { backendStopped, hasSupervisor: Boolean(supervisor) });
    quitting = true;
    if (backendStopped || !supervisor) return;
    event.preventDefault();
    void stopBackend().finally(() => {
      backendStopped = true;
      app.quit();
    });
  });
}
