import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, mkdir, writeFile, unlink, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvironment } from "./env.mjs";
import { preparePython } from "./python-runtime.mjs";
import { buildFingerprint } from "./build-fingerprint.mjs";
import { runtimeLog, installRuntimeMonitor } from "../lib/runtime-log.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const option = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const mode = args.has("--dev") ? "dev" : "start";
loadEnvironment(root, mode === "dev" ? "development" : "production");
const webPort = Number(option("web-port", process.env.JIANTI_WEB_PORT ?? "3050"));
const apiPort = Number(option("api-port", process.env.JIANTI_API_PORT ?? "3051"));
const processorPort = Number(option("processor-port", process.env.JIANTI_PROCESSOR_PORT ?? "3052"));
if (![webPort, apiPort, processorPort].every(port => Number.isInteger(port) && port >= 1 && port <= 65535)) throw new Error("服务端口必须是 1–65535 的整数");
process.env.APP_BASE_URL ||= `http://127.0.0.1:${webPort}`;
const instanceId = crypto.randomUUID();
const runtimeRoot = process.env.JIANTI_RUNTIME_DIR ? path.resolve(process.env.JIANTI_RUNTIME_DIR) : path.join(root, ".runtime");
const dataRoot = process.env.JIANTI_DATA_DIR ? path.resolve(process.env.JIANTI_DATA_DIR) : path.join(root, "data");
process.env.JIANTI_INSTANCE_ID = instanceId;
process.env.JIANTI_PROCESS_ROLE = "supervisor";
process.env.JIANTI_RUNTIME_LOG_DIR ||= path.join(runtimeRoot, "logs", `local-${webPort}`);
installRuntimeMonitor();
const statePath = path.join(runtimeRoot, `local-${webPort}.json`);
const children = [];
let stopping = false;
const restarts = new Map();

function start(label, commandArgs, extraEnv = {}, executable = process.execPath) {
  const monitoredArgs = executable === process.execPath ? ["--import", "./scripts/runtime-monitor.mjs", ...commandArgs] : commandArgs;
  const child = spawn(executable, monitoredArgs, {
    cwd: root, env: { ...process.env, NODE_ENV: mode === "dev" ? "development" : "production", JIANTI_INSTANCE_ID: instanceId, JIANTI_API_PORT: String(apiPort),
      JIANTI_PROCESS_ROLE: label, JIANTI_API_URL: `http://127.0.0.1:${apiPort}`, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  runtimeLog("child_start", { label, childPid: child.pid });
  for (const stream of ["stdout", "stderr"]) child[stream].on("data", chunk => {
    runtimeLog("child_output", { label, childPid: child.pid, stream, text: chunk.toString("utf8") });
  });
  children.push(child);
  child.once("error", error => { console.error(`[local] ${label}: ${error.message}`); void stop(1); });
  child.once("exit", (code, signal) => {
    runtimeLog("child_exit", { label, childPid: child.pid, code, signal, stopping });
    const index = children.indexOf(child);
    if (index >= 0) children.splice(index, 1);
    if (stopping) return;
    if (label === "api" || label === "worker" || label === "processor") {
      const previous = restarts.get(label);
      const count = previous && Date.now() - previous.at < 60000 ? previous.count + 1 : 1;
      restarts.set(label, { count, at: Date.now() });
      if (count <= 5) {
        const delay = Math.min(8000, 500 * 2 ** (count - 1));
        runtimeLog("child_restart", { label, count, delay });
        console.error(`[local] ${label} exited (${code}); restarting in ${delay}ms`);
        setTimeout(() => { if (!stopping) start(label, commandArgs, extraEnv, executable); }, delay);
        return;
      }
    }
    console.error(`[local] ${label} exited (${code})`);
    void stop(code || 1);
  });
  return child;
}

async function waitReady(url, expectedInstance, timeout = 90000) {
  const deadline = Date.now() + timeout;
  // 遇到「端口上是别的实例」不要立刻失败：可能是上一轮被杀后还没退干净的孤儿进程。
  // 给它最多 12 秒退出窗口，期间持续探活；真的不退再报错。
  const staleDeadline = Date.now() + 12000;
  while (!stopping && Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        if (expectedInstance) {
          const body = await response.json();
          if (body.instanceId !== expectedInstance) {
            if (Date.now() > staleDeadline) throw new Error(`stale-instance:${body.instanceId}`);
            await new Promise(resolve => setTimeout(resolve, 400));
            continue;
          }
        }
        return;
      }
    } catch (error) {
      if (error.message?.startsWith("stale-instance:")) throw new Error("服务端口已被另一实例占用");
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`服务未就绪：${url}`);
}

/** 找出并杀掉占用指定端口的进程（只针对本项目自己的 node/python 进程，避免误杀）。 */
async function freePort(port, label) {
  if (process.platform === "win32") return;
  let pids = [];
  try {
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync("lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
    pids = out.split("\n").map(value => value.trim()).filter(Boolean).map(Number);
  } catch { return; }
  if (!pids.length) return;
  console.log(`[local] ${label} 端口 ${port} 被残留进程占用（PID ${pids.join(", ")}），正在清理`);
  for (const pid of pids) {
    try { process.kill(pid, "SIGKILL"); } catch {}
  }
  // 等端口真正释放，最多 5 秒
  for (let i = 0; i < 25; i += 1) {
    await new Promise(resolve => setTimeout(resolve, 200));
    try {
      const { execFileSync } = await import("node:child_process");
      execFileSync("lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch { return; }
  }
}

/**
 * 清理本项目遗留的 worker / api 进程。
 *
 * 为什么必须有这一步：worker 不监听端口，靠 freePort 抓不到。app 被强杀时
 * supervisor 来不及级联关闭子进程，旧 worker 就成了孤儿——它带着**上一轮的
 * processor token** 继续抢任务，而新 Python 处理服务只认新 token，于是每次分页
 * 都报 "Processor authentication failed"，看着像是处理服务坏了，其实是僵尸进程。
 *
 * 只杀命令行里同时含本项目路径和 server/worker.ts、server/main.ts 的进程，避免误伤。
 */
async function killOrphanWorkers() {
  if (process.platform === "win32") return;
  const { execFileSync } = await import("node:child_process");
  const run = (cmd, args) => {
    try { return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
    catch { return ""; }
  };
  // 用 pgrep 找候选（比解析 ps 输出更可靠，且不依赖 ps 的输出格式）
  const candidates = new Set();
  for (const pattern of ["server/worker\\.ts", "server/main\\.ts"]) {
    for (const line of run("pgrep", ["-f", pattern]).split("\n")) {
      const pid = Number(line.trim());
      if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) candidates.add(pid);
    }
  }
  if (!candidates.size) return;
  const victims = [];
  for (const pid of candidates) {
    // 只认工作目录是本项目的进程，避免误杀别的项目
    const cwdOut = run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]);
    const cwd = cwdOut.split("\n").find(line => line.startsWith("n"))?.slice(1) ?? "";
    if (cwd && cwd !== root) continue;
    // 父进程是不是本脚本？不是就是上一轮遗留的孤儿
    const ppidOut = run("ps", ["-p", String(pid), "-o", "ppid="]).trim();
    const ppid = Number(ppidOut);
    if (ppid === process.pid) continue;
    victims.push(pid);
  }
  if (!victims.length) return;
  console.log(`[local] 发现 ${victims.length} 个上次残留的 worker/api 进程（PID ${victims.join(", ")}），正在清理`);
  for (const pid of victims) {
    try { process.kill(pid, "SIGKILL"); } catch {}
  }
  await new Promise(resolve => setTimeout(resolve, 600));
}

async function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  try {
    const current = JSON.parse(await readFile(statePath, "utf8"));
    if (current.instanceId === instanceId) await unlink(statePath);
  } catch {}
  await Promise.all(children.reverse().map(async child => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === "win32") {
      // Only process trees created by this supervisor are targeted.
      const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      await once(killer, "exit");
    } else {
      child.kill("SIGTERM");
      await Promise.race([once(child, "exit"), new Promise(resolve => setTimeout(resolve, 5000))]);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        // 等它真的死掉再返回，否则下面的 process.exit 会打断收尾，留下孤儿进程
        await Promise.race([once(child, "exit"), new Promise(resolve => setTimeout(resolve, 2000))]);
      }
    }
  }));
  process.exit(exitCode);
}
process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());

/** 自动清理过期追踪与日志目录，防止磁盘长期膨胀。 */
async function pruneOldArtifacts() {
  const nowMs = Date.now();
  const traceCutoff = nowMs - 7 * 24 * 60 * 60 * 1000;
  const tempCutoff = nowMs - 24 * 60 * 60 * 1000;
  try {
    const traceRoot = path.join(dataRoot, "model-traces");
    for (const entry of await readdir(traceRoot, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;
      const dayMs = Date.parse(`${entry.name}T00:00:00Z`);
      if (Number.isFinite(dayMs) && dayMs < traceCutoff) {
        await rm(path.join(traceRoot, entry.name), { recursive: true, force: true }).catch(() => {});
      }
    }
    const logRoot = path.join(runtimeRoot, "logs");
    for (const dir of await readdir(logRoot, { withFileTypes: true }).catch(() => [])) {
      if (!dir.isDirectory()) continue;
      const sub = path.join(logRoot, dir.name);
      for (const file of await readdir(sub, { withFileTypes: true }).catch(() => [])) {
        if (!file.isFile() || !/\.ndjson\.\d+$/.test(file.name)) continue;
        const full = path.join(sub, file.name);
        const info = await stat(full).catch(() => null);
        if (info && info.mtimeMs < traceCutoff) await unlink(full).catch(() => {});
      }
    }
    if (process.env.JIANTI_BUNDLED !== "1") {
      for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
        if (!entry.isDirectory() || !/^\.next[-.]/.test(entry.name)) continue;
        const full = path.join(root, entry.name);
        const info = await stat(full).catch(() => null);
        if (info && info.mtimeMs < tempCutoff) {
          await rm(full, { recursive: true, force: true }).catch(() => {});
        }
      }
      const tmpRoot = path.join(root, "tmp");
      for (const entry of await readdir(tmpRoot, { withFileTypes: true }).catch(() => [])) {
        if (!/^(runtime-log-|document-index-migration-|browser-)/.test(entry.name)) continue;
        const full = path.join(tmpRoot, entry.name);
        const info = await stat(full).catch(() => null);
        if (info && info.mtimeMs < tempCutoff) {
          await rm(full, { recursive: true, force: true }).catch(() => {});
        }
      }
    }
  } catch {}
}

try {
  await pruneOldArtifacts();
  let existing;
  try {
    const state = JSON.parse(await readFile(statePath, "utf8"));
    if (state.project === root) {
      const response = await fetch(`http://127.0.0.1:${state.apiPort}/api/ready`, { signal: AbortSignal.timeout(1500) });
      const ready = await response.json();
      if (ready.instanceId === state.instanceId) existing = state;
    }
  } catch {}
  if (existing) {
    console.log(`[local] already running http://localhost:${webPort}`);
    if (args.has("--open") && process.platform === "win32") spawn("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", `Start-Process 'http://localhost:${webPort}'`], { windowsHide: true, stdio: "ignore" });
    process.exit(0);
  }
  // 走到这里说明没有真正可用的实例。此时若端口仍被上一轮残留进程占着（app 被强杀会产生孤儿进程），
  // 先清掉它们，否则下面 waitReady 会把旧 instanceId 误判成「端口被另一实例占用」而启动失败。
  // 先按进程清一遍残留 worker（它们不占端口，freePort 抓不到），再清端口。
  await killOrphanWorkers();
  await freePort(webPort, "web");
  await freePort(apiPort, "api");
  await freePort(processorPort, "processor");
  await unlink(statePath).catch(() => {});
  if (args.has("--build")) {
    const fingerprint = await buildFingerprint(root);
    const stamp = path.join(root, ".next", "local-build.sha256");
    const previous = await readFile(stamp, "utf8").catch(() => "");
    const built = await readFile(path.join(root, ".next", "BUILD_ID"), "utf8").catch(() => "");
    if (fingerprint !== previous || !built) {
      console.log("[local] building production frontend");
      const build = spawn(process.execPath, ["node_modules/next/dist/bin/next", "build"], { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: process.env, windowsHide: true });
      let buildOutput = "";
      const collect = (chunk) => { buildOutput += chunk.toString("utf8"); process.stdout.write(chunk); };
      build.stdout?.on("data", collect);
      build.stderr?.on("data", collect);
      const [code] = await once(build, "exit");
      if (code !== 0) {
        // 另一种 build 正在跑（比如用户自己在终端里构建，或上一个进程没退干净）。
        // 这时不该直接失败：等它把产物写出来，只要 BUILD_ID 生成了就能继续用。
        if (/Another next build process is already running/i.test(buildOutput)) {
          console.log("[local] 检测到另一个构建正在进行，等待其完成");
          let waited = 0;
          while (waited < 180000) {
            const id = await readFile(path.join(root, ".next", "BUILD_ID"), "utf8").catch(() => "");
            if (id) break;
            await new Promise(resolve => setTimeout(resolve, 3000));
            waited += 3000;
          }
          const id = await readFile(path.join(root, ".next", "BUILD_ID"), "utf8").catch(() => "");
          if (!id) throw new Error("前端构建失败：等待其他构建超时");
          console.log("[local] 已有构建产物可用，跳过本次构建");
          await writeFile(stamp, fingerprint);
        } else {
          throw new Error("前端构建失败");
        }
      } else {
        await writeFile(stamp, fingerprint);
      }
    } else console.log("[local] using existing frontend build");
  }
  const bootTasks = [];
  if (args.has("--with-python") || process.env.JIANTI_WITH_PYTHON === "1") {
    const python = await preparePython(root);
    process.env.JIANTI_PROCESSOR_TOKEN ||= crypto.randomUUID() + crypto.randomUUID();
    process.env.JIANTI_DOCUMENT_PROCESSOR_URL = `http://127.0.0.1:${processorPort}`;
    start("processor", ["-m", "uvicorn", "processor.main:app", "--host", "127.0.0.1", "--port", String(processorPort)], {}, python);
    bootTasks.push(waitReady(`http://127.0.0.1:${processorPort}/ready`, instanceId));
  }
  // Launch API + Web + Python concurrently so cold-start latency is max(...) rather than sum(...).
  start("api", ["--import", "./server/register.mjs", "--import", "tsx", "server/main.ts"]);
  const apiReadyPromise = waitReady(`http://127.0.0.1:${apiPort}/api/ready`, instanceId).then(async () => {
    start("worker", ["--import", "./server/register.mjs", "--import", "tsx", "server/worker.ts"]);
    await waitReady(`http://127.0.0.1:${apiPort}/api/ready?dependencies=1`, instanceId);
  });
  bootTasks.push(apiReadyPromise);
  start("web", ["node_modules/next/dist/bin/next", mode, "-H", process.env.JIANTI_WEB_HOST ?? "127.0.0.1", "-p", String(webPort)]);
  bootTasks.push(waitReady(`http://127.0.0.1:${webPort}/api/ready`));
  await Promise.all(bootTasks);
  await mkdir(path.dirname(statePath), { recursive: true });
  await writeFile(statePath, JSON.stringify({ project: root, supervisorPid: process.pid, instanceId, webPort, apiPort, startedAt: new Date().toISOString() }, null, 2));
  console.log(`[local] ready http://localhost:${webPort} (NestJS + independent worker${process.env.JIANTI_DOCUMENT_PROCESSOR_URL ? " + FastAPI PDF" : ""})`);
  console.log(`[local] runtime logs: ${process.env.JIANTI_RUNTIME_LOG_DIR}`);
  runtimeLog("services_ready", { webPort, apiPort });
  let probing = false;
  setInterval(async () => {
    if (stopping || probing) return;
    probing = true;
    try {
      for (const port of [apiPort, webPort]) {
        const started = Date.now();
        try {
          const response = await fetch(`http://127.0.0.1:${port}/api/ready?dependencies=1`, { signal: AbortSignal.timeout(3000) });
          const ready = await response.json();
          runtimeLog("health_sample", { port, status: response.status, durationMs: Date.now() - started, workerReady: ready.workerReady });
        } catch (error) { runtimeLog("health_failed", { port, durationMs: Date.now() - started, error }); }
      }
    } finally { probing = false; }
  }, 15000).unref();
  if (args.has("--open") && process.platform === "win32") {
    spawn("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", `Start-Process 'http://localhost:${webPort}'`], { windowsHide: true, stdio: "ignore" });
  }
} catch (error) {
  console.error(`[local] ${error.message}`);
  await stop(1);
}
