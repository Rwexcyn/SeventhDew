import { startHeartbeat } from "./runtime";
import { getSqlite } from "../db";
import { kickExtractionQueue } from "../lib/extraction-queue";
import { kickDocumentPreparation } from "./services/document-preparation";

process.env.JIANTI_PROCESS_ROLE = "worker";
const stopHeartbeat = await startHeartbeat("worker");
let stopping = false;
let extracting = false;
let idleStreak = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function hasPendingWork() {
  try {
    const db = getSqlite();
    const job = db.prepare("SELECT 1 FROM document_jobs WHERE status IN ('queued','processing','retry_wait') LIMIT 1").get();
    if (job) return true;
    const prep = db.prepare("SELECT 1 FROM document_preparations WHERE status IN ('queued','processing','retry_wait') LIMIT 1").get();
    return Boolean(prep);
  } catch {
    return true;
  }
}

function scheduleNext(delayMs: number) {
  if (stopping) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void tick(), delayMs);
}

async function tick() {
  if (stopping) return;
  const tasks: Array<Promise<unknown>> = [];
  if (!extracting) {
    extracting = true;
    tasks.push(
      kickExtractionQueue()
        .catch(error => console.error("[worker] queue failed", error))
        .finally(() => { extracting = false; }),
    );
  }
  tasks.push(
    kickDocumentPreparation()
      .catch(error => console.error("[worker] preparation failed", error)),
  );
  await Promise.allSettled(tasks);
  const active = hasPendingWork();
  idleStreak = active ? 0 : Math.min(idleStreak + 1, 4);
  const nextDelay = active ? 1000 : Math.min(3000, 1000 + idleStreak * 500);
  scheduleNext(nextDelay);
}

void tick();
console.log(`[worker] ready pid=${process.pid}`);
function shutdown() {
  stopping = true;
  if (timer) clearTimeout(timer);
  stopHeartbeat();
  // In-flight jobs keep their durable lease. A replacement worker resumes them
  // after lease expiry, and stale results are rejected by ownership checks.
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
