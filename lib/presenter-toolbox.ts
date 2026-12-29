export type CountdownPreset = {
  id: string;
  label: string;
  subtitle: string;
  seconds: number;
};

export const PRESENTER_COUNTDOWN_PRESETS: ReadonlyArray<CountdownPreset> = [
  { id: "1m", label: "1 分钟", subtitle: "快问快答", seconds: 60 },
  { id: "3m", label: "3 分钟", subtitle: "选填限时", seconds: 180 },
  { id: "5m", label: "5 分钟", subtitle: "随堂小练", seconds: 300 },
  { id: "10m", label: "10 分钟", subtitle: "解答当堂练", seconds: 600 },
  { id: "15m", label: "15 分钟", subtitle: "微专题过关", seconds: 900 },
  { id: "45m", label: "45 分钟", subtitle: "整堂测验", seconds: 2700 },
  { id: "120m", label: "120 分钟", subtitle: "标准大考", seconds: 7200 },
];

export type CountdownUrgency = "normal" | "warning" | "critical" | "finished";

export function formatCountdownClock(remainingSeconds: number): {
  hours: string;
  minutes: string;
  seconds: string;
  display: string;
} {
  const safe = Math.max(0, Math.ceil(Number.isFinite(remainingSeconds) ? remainingSeconds : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const hours = String(h).padStart(2, "0");
  const minutes = String(m).padStart(2, "0");
  const seconds = String(s).padStart(2, "0");
  const display = h > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
  return { hours, minutes, seconds, display };
}

export function getCountdownUrgency(remainingSeconds: number): CountdownUrgency {
  const safe = Math.max(0, Math.ceil(Number.isFinite(remainingSeconds) ? remainingSeconds : 0));
  if (safe <= 0) return "finished";
  if (safe <= 10) return "critical";
  if (safe <= 60) return "warning";
  return "normal";
}

export function clampCustomDurationMinutes(minutes: unknown, fallbackMinutes = 5): number {
  const n = Number(minutes);
  if (!Number.isFinite(n)) return fallbackMinutes;
  return Math.max(1, Math.min(240, Math.round(n)));
}

export type RollCallStudent = {
  id: string;
  name: string;
  studentNo?: string;
};

/**
 * 解析课堂抽签学生名单：支持换行、逗号、顿号、分号，或从 Excel 直接复制的「学号\t姓名」格式。
 * 自动去重、裁剪超长文本，最多保留 150 名学生。
 */
export function parseRollCallRosterText(raw: string): RollCallStudent[] {
  const text = String(raw ?? "").trim();
  if (!text) return [];

  const lines = text
    .split(/\r?\n|[,，、;；]+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const out: RollCallStudent[] = [];

  for (const line of lines) {
    // Support "01 张三", "202601\t李四", "12.王五" or plain "赵六"
    const tabOrSpace = /^([A-Za-z0-9_-]{1,16})[\t.、\s]+([\u4e00-\u9fa5A-Za-z0-9·•_-]{1,20})$/.exec(line);
    let studentNo: string | undefined;
    let name: string;
    if (tabOrSpace) {
      studentNo = tabOrSpace[1].trim();
      name = tabOrSpace[2].trim();
    } else {
      name = line.replace(/^\d+[.、)\）]\s*/, "").trim().slice(0, 24);
    }
    if (!name) continue;
    const dedupKey = `${studentNo ?? ""}::${name}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push({
      id: studentNo ? `${studentNo}-${name}` : `stu-${out.length + 1}-${name}`,
      name,
      studentNo,
    });
    if (out.length >= 150) break;
  }
  return out;
}

export function buildSeatNumberRoster(totalSeats: number): RollCallStudent[] {
  const n = Math.max(1, Math.min(120, Math.floor(Number(totalSeats) || 40)));
  return Array.from({ length: n }, (_, idx) => {
    const no = String(idx + 1).padStart(2, "0");
    return {
      id: `seat-${no}`,
      name: `${no} 号同学`,
      studentNo: no,
    };
  });
}

export const SAMPLE_CLASS_ROSTER_TEXT = [
  "01 林知夏", "02 陈思远", "03 周予安", "04 许清禾", "05 陆星河", "06 苏沐言",
  "07 沈怀瑾", "08 顾言蹊", "09 程景行", "10 江云舒", "11 谢嘉树", "12 唐婉清",
  "13 宋明哲", "14 叶知秋", "15 傅子衿", "16 温书瑶", "17 郑浩然", "18 韩雨桐",
  "19 梁宇轩", "20 何若溪", "21 冯泽楷", "22 孟令仪", "23 邓博文", "24 曹语嫣",
].join("\n");

/**
 * 课堂随机抽签（支持本堂课已抽学生不重复；当剩余未抽人数不足时自动重置新轮次并给出提示）。
 */
export function pickRandomStudents(
  roster: RollCallStudent[],
  alreadyPickedIds: ReadonlySet<string> | string[],
  count = 1,
  rng: () => number = Math.random,
): {
  picked: RollCallStudent[];
  nextPickedIds: string[];
  recycledPool: boolean;
} {
  if (!roster.length) {
    return { picked: [], nextPickedIds: [], recycledPool: false };
  }
  const want = Math.max(1, Math.min(roster.length, Math.min(5, Math.floor(count || 1))));
  const pickedSet = alreadyPickedIds instanceof Set ? alreadyPickedIds : new Set(alreadyPickedIds);

  const available = roster.filter((s) => !pickedSet.has(s.id));
  let recycledPool = false;
  let baseHistory = Array.from(pickedSet).filter((id) => roster.some((s) => s.id === id));

  if (available.length < want) {
    // Pool exhausted: start a fresh round while keeping any remaining unpicked students prioritized if partial
    recycledPool = pickedSet.size > 0;
    const leftoverIds = new Set(available.map((s) => s.id));
    const refillPool = roster.filter((s) => !leftoverIds.has(s.id));
    const shuffledRefill = fisherYatesCopy(refillPool, rng);
    const picked = [...available, ...shuffledRefill.slice(0, want - available.length)];
    return {
      picked,
      nextPickedIds: picked.map((s) => s.id),
      recycledPool,
    };
  }

  const shuffled = fisherYatesCopy(available, rng);
  const picked = shuffled.slice(0, want);
  baseHistory = [...baseHistory, ...picked.map((s) => s.id)];
  return {
    picked,
    nextPickedIds: baseHistory,
    recycledPool: false,
  };
}

function fisherYatesCopy<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const r = Math.max(0, Math.min(0.999999999, rng()));
    const j = Math.floor(r * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 区分课堂投屏中可写入 SQLite 错题本的真实入库题目 ID 与新课讲义内置示范题（如 `ex:` 前缀）。
 */
export function partitionMistakeQuestionIds(ids: string[]): {
  persistedIds: string[];
  transientIds: string[];
} {
  const persistedIds: string[] = [];
  const transientIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = String(raw ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (id.startsWith("ex:") || id.startsWith("inline-") || id.startsWith("demo-")) {
      transientIds.push(id);
    } else {
      persistedIds.push(id);
    }
  }
  return { persistedIds, transientIds };
}
