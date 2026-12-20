import { randomBytes, timingSafeEqual } from "node:crypto";
import os from "node:os";
import type {
  InkStroke,
  PresenterSessionSnapshot,
  PresenterSyncEvent,
  SyncSender,
  SyncedPresenterQuestion,
} from "./presenter-ink";

const MAX_SESSIONS = 20;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

type Subscriber = {
  role: SyncSender;
  send: (event: PresenterSyncEvent) => void;
};

export type PresenterSession = {
  id: string;
  token: string;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
  title: string;
  questions: SyncedPresenterQuestion[];
  index: number;
  revealStep: number;
  boardTheme: "light" | "dark";
  strokesByIndex: Record<number, InkStroke[]>;
  subscribers: Set<Subscriber>;
};

declare global {
  var __JIANTI_PRESENTER_SESSIONS__: Map<string, PresenterSession> | undefined;
}

function store(): Map<string, PresenterSession> {
  if (!globalThis.__JIANTI_PRESENTER_SESSIONS__) {
    globalThis.__JIANTI_PRESENTER_SESSIONS__ = new Map();
  }
  return globalThis.__JIANTI_PRESENTER_SESSIONS__;
}

function pruneSessions() {
  const map = store();
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [id, session] of map) {
    if (session.updatedAt < cutoff) map.delete(id);
  }
  while (map.size >= MAX_SESSIONS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function tokenMatches(expected: string, supplied: string) {
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(supplied, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Detect reachable private LAN IPv4 addresses (prioritizing Wi-Fi en0/en1 and 192.168.*). */
export function detectLanIps(): string[] {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ address: string; priority: number }> = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const info of addrs) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue; // Link-local fallback
      let priority = 30;
      if (info.address.startsWith("192.168.")) priority = 0;
      else if (/^10\./.test(info.address)) priority = 10;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(info.address)) priority = 20;
      if (/^(en0|en1|wlan)/i.test(name)) priority -= 5;
      candidates.push({ address: info.address, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority || a.address.localeCompare(b.address));
  return Array.from(new Set(candidates.map((c) => c.address)));
}

function countIpads(session: PresenterSession): number {
  let count = 0;
  for (const sub of session.subscribers) if (sub.role === "ipad") count += 1;
  return count;
}

function broadcast(session: PresenterSession, event: PresenterSyncEvent) {
  for (const sub of session.subscribers) {
    try {
      sub.send(event);
    } catch {
      session.subscribers.delete(sub);
    }
  }
}

export function buildPresenterSnapshot(session: PresenterSession): PresenterSessionSnapshot {
  return {
    sessionId: session.id,
    title: session.title,
    questions: session.questions,
    index: session.index,
    revealStep: session.revealStep,
    boardTheme: session.boardTheme,
    strokesByIndex: session.strokesByIndex,
    ipadCount: countIpads(session),
  };
}

export function createPresenterSession(
  ownerId: string,
  payload: {
    title: string;
    questions: SyncedPresenterQuestion[];
    index?: number;
    revealStep?: number;
    boardTheme?: "light" | "dark";
    strokesByIndex?: Record<number, InkStroke[]>;
  },
) {
  pruneSessions();
  const id = randomBytes(4).toString("hex");
  const token = randomBytes(12).toString("base64url");
  const now = Date.now();
  const safeIndex = Math.max(0, Math.min(Math.max(0, payload.questions.length - 1), Math.floor(payload.index ?? 0)));
  const session: PresenterSession = {
    id,
    token,
    ownerId,
    createdAt: now,
    updatedAt: now,
    title: (payload.title || "课堂投屏").slice(0, 120),
    questions: payload.questions.slice(0, 120),
    index: safeIndex,
    revealStep: Math.max(0, Math.floor(payload.revealStep ?? 0)),
    boardTheme: payload.boardTheme === "dark" ? "dark" : "light",
    strokesByIndex: payload.strokesByIndex ? structuredClone(payload.strokesByIndex) : {},
    subscribers: new Set(),
  };
  store().set(id, session);
  const lanIps = detectLanIps();
  return { id, token, lanIps, snapshot: buildPresenterSnapshot(session) };
}

export function getPresenterSession(id: string, token: string): PresenterSession | null {
  pruneSessions();
  const session = store().get(id);
  if (!session || !tokenMatches(session.token, token)) return null;
  session.updatedAt = Date.now();
  return session;
}

export function subscribePresenterSession(
  id: string,
  token: string,
  role: SyncSender,
  send: (event: PresenterSyncEvent) => void,
): (() => void) | null {
  const session = getPresenterSession(id, token);
  if (!session) return null;
  const sub: Subscriber = { role, send };
  session.subscribers.add(sub);
  try {
    send({ type: "snapshot", state: buildPresenterSnapshot(session) });
  } catch {
    session.subscribers.delete(sub);
    return () => undefined;
  }
  broadcast(session, { type: "presence", ipadCount: countIpads(session) });
  return () => {
    if (!session.subscribers.has(sub)) return;
    session.subscribers.delete(sub);
    session.updatedAt = Date.now();
    broadcast(session, { type: "presence", ipadCount: countIpads(session) });
  };
}

export function applyPresenterEvent(
  id: string,
  token: string,
  event: PresenterSyncEvent,
): boolean {
  const session = getPresenterSession(id, token);
  if (!session) return false;

  switch (event.type) {
    case "stroke_start": {
      const list = session.strokesByIndex[event.questionIndex] ?? [];
      if (!list.some((s) => s.id === event.stroke.id)) {
        list.push({
          id: event.stroke.id,
          color: event.stroke.color,
          width: event.stroke.width,
          points: event.stroke.points.slice(0, 200),
        });
        session.strokesByIndex[event.questionIndex] = list;
      }
      break;
    }
    case "stroke_points": {
      const list = session.strokesByIndex[event.questionIndex];
      const stroke = list?.find((s) => s.id === event.strokeId);
      if (stroke && event.points.length) {
        for (const pt of event.points) {
          if (stroke.points.length < 4000) stroke.points.push(pt);
        }
      }
      break;
    }
    case "stroke_end":
      break;
    case "undo": {
      const list = session.strokesByIndex[event.questionIndex];
      if (list?.length) list.pop();
      break;
    }
    case "clear": {
      session.strokesByIndex[event.questionIndex] = [];
      break;
    }
    case "navigate": {
      const maxIndex = Math.max(0, session.questions.length - 1);
      session.index = Math.max(0, Math.min(maxIndex, Math.floor(event.index)));
      session.revealStep = event.revealStep !== undefined ? Math.max(0, Math.floor(event.revealStep)) : 0;
      break;
    }
    case "reveal": {
      session.revealStep = Math.max(0, Math.floor(event.revealStep));
      break;
    }
    case "theme": {
      session.boardTheme = event.boardTheme === "dark" ? "dark" : "light";
      break;
    }
    case "laser":
      break;
    default:
      return false;
  }

  broadcast(session, event);
  return true;
}
