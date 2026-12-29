"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookMarked,
  Check,
  Clock,
  Dices,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Star,
  Users,
  X,
} from "lucide-react";
import {
  PRESENTER_COUNTDOWN_PRESETS,
  SAMPLE_CLASS_ROSTER_TEXT,
  buildSeatNumberRoster,
  clampCustomDurationMinutes,
  formatCountdownClock,
  getCountdownUrgency,
  parseRollCallRosterText,
  partitionMistakeQuestionIds,
  pickRandomStudents,
  type RollCallStudent,
} from "../lib/presenter-toolbox";
import { truncateLatexSafe } from "../lib/handwriting-grading";
import type { PresenterQuestion } from "./ClassroomPresenter";
import { MathText } from "./MathText";

const ROSTER_STORAGE_KEY = "qimo-presenter-roster-v1";

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t0 = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.6);
    });
    window.setTimeout(() => { void ctx.close().catch(() => undefined); }, 1500);
  } catch {
    // Ignore audio restrictions
  }
}

export function usePresenterCountdown() {
  const [totalSeconds, setTotalSeconds] = useState(300);
  const [remainingSeconds, setRemainingSeconds] = useState(300);
  const [running, setRunning] = useState(false);
  const [active, setActive] = useState(false);
  const [fullscreenClock, setFullscreenClock] = useState(false);
  const [clockLabel, setClockLabel] = useState("随堂限时训练 · 请独立作答");
  const endTimestampRef = useRef<number>(0);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const diff = Math.max(0, (endTimestampRef.current - Date.now()) / 1000);
      const nextSec = Math.ceil(diff);
      setRemainingSeconds(nextSec);
      if (diff <= 0) {
        setRunning(false);
        playGentleChime();
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [running]);

  const startPreset = (seconds: number, openFullscreen = false) => {
    const safe = Math.max(10, Math.round(seconds));
    setTotalSeconds(safe);
    setRemainingSeconds(safe);
    endTimestampRef.current = Date.now() + safe * 1000;
    setActive(true);
    setRunning(true);
    if (openFullscreen) setFullscreenClock(true);
  };

  const togglePause = () => {
    if (!active) {
      startPreset(totalSeconds, false);
      return;
    }
    if (running) {
      const diff = Math.max(0, Math.ceil((endTimestampRef.current - Date.now()) / 1000));
      setRemainingSeconds(diff);
      setRunning(false);
    } else {
      const base = remainingSeconds > 0 ? remainingSeconds : totalSeconds;
      setRemainingSeconds(base);
      endTimestampRef.current = Date.now() + base * 1000;
      setRunning(true);
    }
  };

  const addOneMinute = () => {
    const nextRem = remainingSeconds + 60;
    setTotalSeconds((prev) => Math.max(prev, nextRem));
    setRemainingSeconds(nextRem);
    if (running) {
      endTimestampRef.current += 60_000;
    }
  };

  const resetTimer = () => {
    setRunning(false);
    setRemainingSeconds(totalSeconds);
  };

  const stopAndHide = () => {
    setRunning(false);
    setActive(false);
    setFullscreenClock(false);
  };

  return {
    totalSeconds,
    remainingSeconds,
    running,
    active,
    fullscreenClock,
    setFullscreenClock,
    clockLabel,
    setClockLabel,
    startPreset,
    togglePause,
    addOneMinute,
    resetTimer,
    stopAndHide,
  };
}

export function PresenterTimerPopover({
  timer,
  onClose,
}: {
  timer: ReturnType<typeof usePresenterCountdown>;
  onClose: () => void;
}) {
  const [customMin, setCustomMin] = useState("8");

  return (
    <aside className="qm-pt-popover qm-pt-timer-popover" aria-label="课堂倒计时设置">
      <header className="qm-pt-pop-head">
        <span><Clock size={15} /> 随堂练 / 考试倒计时</span>
        <button type="button" onClick={onClose} aria-label="关闭计时设置"><X size={14} /></button>
      </header>

      <div className="qm-pt-preset-grid">
        {PRESENTER_COUNTDOWN_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`qm-pt-preset-btn${timer.active && timer.totalSeconds === preset.seconds ? " active" : ""}`}
            onClick={() => {
              timer.startPreset(preset.seconds, preset.seconds >= 2700);
              onClose();
            }}
          >
            <strong>{preset.label}</strong>
            <small>{preset.subtitle}</small>
          </button>
        ))}
      </div>

      <div className="qm-pt-custom-row">
        <input
          type="number"
          min={1}
          max={240}
          value={customMin}
          onChange={(e) => setCustomMin(e.target.value)}
          aria-label="自定义倒计时分钟数"
        />
        <span>分钟</span>
        <button
          type="button"
          className="presenter-btn"
          onClick={() => {
            const mins = clampCustomDurationMinutes(customMin, 8);
            timer.startPreset(mins * 60, false);
            onClose();
          }}
        >
          悬浮计时
        </button>
        <button
          type="button"
          className="presenter-btn presenter-primary"
          onClick={() => {
            const mins = clampCustomDurationMinutes(customMin, 8);
            timer.startPreset(mins * 60, true);
            onClose();
          }}
        >
          全屏考试钟
        </button>
      </div>
    </aside>
  );
}

export function PresenterFloatingTimerBar({
  timer,
}: {
  timer: ReturnType<typeof usePresenterCountdown>;
}) {
  if (!timer.active || timer.fullscreenClock) return null;
  const formatted = formatCountdownClock(timer.remainingSeconds);
  const urgency = getCountdownUrgency(timer.remainingSeconds);
  const pct = Math.max(0, Math.min(100, (timer.remainingSeconds / Math.max(1, timer.totalSeconds)) * 100));

  return (
    <div className={`qm-pt-float-timer urgency-${urgency}`} role="timer" aria-live="off">
      <div className="qm-pt-float-ring">
        <svg viewBox="0 0 32 32" width="24" height="24">
          <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="3" />
          <circle
            cx="16"
            cy="16"
            r="13"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeDasharray={81.68}
            strokeDashoffset={81.68 * (1 - pct / 100)}
            strokeLinecap="round"
            transform="rotate(-90 16 16)"
          />
        </svg>
      </div>
      <strong className="qm-pt-float-digits">
        {urgency === "finished" ? "时间到！" : formatted.display}
      </strong>
      <div className="qm-pt-float-btns">
        <button type="button" onClick={timer.togglePause} title={timer.running ? "暂停计时" : "继续计时"}>
          {timer.running ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <button type="button" onClick={timer.addOneMinute} title="延长 1 分钟">
          +1分
        </button>
        <button type="button" onClick={() => timer.setFullscreenClock(true)} title="展开全屏大字考试钟">
          <Maximize2 size={13} />
        </button>
        <button type="button" onClick={timer.stopAndHide} title="关闭倒计时">
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

export function PresenterFullscreenExamClock({
  timer,
}: {
  timer: ReturnType<typeof usePresenterCountdown>;
}) {
  if (!timer.active || !timer.fullscreenClock) return null;
  const formatted = formatCountdownClock(timer.remainingSeconds);
  const urgency = getCountdownUrgency(timer.remainingSeconds);
  const pct = Math.max(0, Math.min(100, (timer.remainingSeconds / Math.max(1, timer.totalSeconds)) * 100));

  return (
    <div className={`qm-pt-fullclock urgency-${urgency}`} role="dialog" aria-label="全屏考试倒计时">
      <div className="qm-pt-fullclock-card">
        <input
          className="qm-pt-fullclock-title"
          value={timer.clockLabel}
          onChange={(e) => timer.setClockLabel(e.target.value)}
          aria-label="考试或随堂练提示语"
        />

        <div className="qm-pt-fullclock-digits">
          {urgency === "finished" ? "00:00 · 时间到" : formatted.display}
        </div>

        <div className="qm-pt-fullclock-bar">
          <i style={{ width: `${pct}%` }} />
        </div>

        <div className="qm-pt-fullclock-actions">
          <button type="button" className="presenter-btn presenter-primary" onClick={timer.togglePause}>
            {timer.running ? <><Pause size={16} /> 暂停计时</> : <><Play size={16} /> {timer.remainingSeconds === 0 ? "重新开始" : "继续计时"}</>}
          </button>
          <button type="button" className="presenter-btn" onClick={timer.addOneMinute}>
            <Plus size={15} /> 延长 1 分钟
          </button>
          <button type="button" className="presenter-btn" onClick={timer.resetTimer}>
            <RotateCcw size={15} /> 重置
          </button>
          <button type="button" className="presenter-btn" onClick={() => timer.setFullscreenClock(false)}>
            <Minimize2 size={15} /> 缩为顶部悬浮钟（边看题边计时）
          </button>
          <button type="button" className="presenter-btn" onClick={timer.stopAndHide}>
            <X size={15} /> 结束计时
          </button>
        </div>
      </div>
    </div>
  );
}

export function PresenterRollCallModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [rosterSource, setRosterSource] = useState<"custom" | "seats" | "class">("custom");
  const [rosterText, setRosterText] = useState<string>(() => {
    if (typeof window === "undefined") return SAMPLE_CLASS_ROSTER_TEXT;
    try {
      return window.localStorage.getItem(ROSTER_STORAGE_KEY) || SAMPLE_CLASS_ROSTER_TEXT;
    } catch {
      return SAMPLE_CLASS_ROSTER_TEXT;
    }
  });
  const [seatTotal, setSeatTotal] = useState(45);
  const [editingRoster, setEditingRoster] = useState(false);

  const [serverClasses, setServerClasses] = useState<Array<{ id: string; name: string; studentCount?: number }>>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [classStudents, setClassStudents] = useState<RollCallStudent[]>([]);

  const [pickCount, setPickCount] = useState<1 | 2 | 3>(1);
  const [avoidRepeat, setAvoidRepeat] = useState(true);
  const [pickedHistoryIds, setPickedHistoryIds] = useState<string[]>([]);
  const [rolling, setRolling] = useState(false);
  const [winners, setWinners] = useState<RollCallStudent[]>([]);
  const [rollNotice, setRollNotice] = useState("");
  const rollTimerRef = useRef<number>(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch("/api/classes", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { classes?: Array<{ id: string; name: string; studentCount?: number; archived?: boolean }> }) => {
        if (cancelled || !Array.isArray(data?.classes)) return;
        const active = data.classes.filter((c) => !c.archived);
        setServerClasses(active);
        if (active.length > 0 && !selectedClassId) {
          setSelectedClassId(active[0].id);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, selectedClassId]);

  useEffect(() => {
    if (!open || rosterSource !== "class" || !selectedClassId) return;
    let cancelled = false;
    void fetch(`/api/classes/${encodeURIComponent(selectedClassId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { teachingClass?: { students?: Array<{ id: string; name: string; studentNo?: string }> } }) => {
        if (cancelled) return;
        const list = (data.teachingClass?.students ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          studentNo: s.studentNo,
        }));
        setClassStudents(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, rosterSource, selectedClassId]);

  useEffect(() => {
    return () => {
      if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
    };
  }, []);

  const activeRoster = useMemo<RollCallStudent[]>(() => {
    if (rosterSource === "seats") return buildSeatNumberRoster(seatTotal);
    if (rosterSource === "class" && classStudents.length > 0) return classStudents;
    return parseRollCallRosterText(rosterText);
  }, [rosterSource, seatTotal, classStudents, rosterText]);

  if (!open) return null;

  const remainingUnpicked = avoidRepeat
    ? activeRoster.filter((s) => !pickedHistoryIds.includes(s.id)).length
    : activeRoster.length;

  const startRoll = () => {
    if (!activeRoster.length || rolling) return;
    setRollNotice("");
    const result = pickRandomStudents(
      activeRoster,
      avoidRepeat ? pickedHistoryIds : [],
      pickCount,
    );

    if (typeof document !== "undefined" && document.documentElement.dataset.motion === "off") {
      setWinners(result.picked);
      if (avoidRepeat) setPickedHistoryIds(result.nextPickedIds);
      if (result.recycledPool) setRollNotice("本班同学已全员轮抽一遍，已自动开启新一轮！");
      return;
    }

    setRolling(true);
    let step = 0;
    const totalSteps = 11;
    const animateStep = () => {
      step += 1;
      if (step < totalSteps) {
        const preview = pickRandomStudents(activeRoster, [], pickCount).picked;
        setWinners(preview);
        rollTimerRef.current = window.setTimeout(animateStep, 42 + step * 11);
      } else {
        setWinners(result.picked);
        if (avoidRepeat) setPickedHistoryIds(result.nextPickedIds);
        if (result.recycledPool) setRollNotice("🎉 全班已轮抽一轮，自动开启新一轮抽签！");
        setRolling(false);
      }
    };
    animateStep();
  };

  return (
    <div className="qm-pt-modal-backdrop" onClick={onClose}>
      <div
        className="qm-pt-rollcall-modal"
        role="dialog"
        aria-modal="true"
        aria-label="课堂随机抽签点名"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="qm-pt-pop-head">
          <span><Dices size={16} /> 课堂趣味随机抽签点名</span>
          <button type="button" onClick={onClose} aria-label="关闭随机抽签"><X size={15} /></button>
        </header>

        <div className="qm-pt-roll-tabs">
          <button
            type="button"
            className={rosterSource === "custom" ? "active" : ""}
            onClick={() => setRosterSource("custom")}
          >
            <Users size={13} /> 班级名单 ({parseRollCallRosterText(rosterText).length}人)
          </button>
          <button
            type="button"
            className={rosterSource === "seats" ? "active" : ""}
            onClick={() => setRosterSource("seats")}
          >
            按学号/座号 (1–{seatTotal}号)
          </button>
          {serverClasses.length > 0 && (
            <button
              type="button"
              className={rosterSource === "class" ? "active" : ""}
              onClick={() => setRosterSource("class")}
            >
              学校建档班级
            </button>
          )}
        </div>

        {rosterSource === "seats" && (
          <div className="qm-pt-roll-subbar">
            <span>班级总座号数：</span>
            <input
              type="number"
              min={5}
              max={120}
              value={seatTotal}
              onChange={(e) => setSeatTotal(Math.max(5, Math.min(120, Number(e.target.value) || 45)))}
            />
          </div>
        )}

        {rosterSource === "class" && serverClasses.length > 0 && (
          <div className="qm-pt-roll-subbar">
            <span>选择班级：</span>
            <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)}>
              {serverClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        {rosterSource === "custom" && (
          <div className="qm-pt-roll-subbar">
            <span>可直接粘贴 Excel 名单（每行或逗号分隔）</span>
            <button type="button" className="text-button" onClick={() => setEditingRoster((v) => !v)}>
              {editingRoster ? "完成编辑" : "编辑/导入本班名单"}
            </button>
          </div>
        )}

        {rosterSource === "custom" && editingRoster && (
          <div className="qm-pt-roster-editor">
            <textarea
              rows={4}
              value={rosterText}
              onChange={(e) => {
                setRosterText(e.target.value);
                try { window.localStorage.setItem(ROSTER_STORAGE_KEY, e.target.value); } catch {}
              }}
              placeholder="每行一个姓名或「学号 姓名」…"
            />
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setRosterText(SAMPLE_CLASS_ROSTER_TEXT);
                  try { window.localStorage.setItem(ROSTER_STORAGE_KEY, SAMPLE_CLASS_ROSTER_TEXT); } catch {}
                }}
              >
                恢复 24 人示例名单
              </button>
              <small>已识别 {activeRoster.length} 名同学</small>
            </div>
          </div>
        )}

        <div className={`qm-pt-roll-stage${rolling ? " is-rolling" : ""}`}>
          {winners.length === 0 ? (
            <div className="qm-pt-roll-placeholder">
              <Dices size={30} />
              <span>准备就绪（共 {activeRoster.length} 人），点击下方按钮揭晓幸运同学！</span>
            </div>
          ) : (
            <div className={`qm-pt-winner-cards count-${winners.length}`}>
              {winners.map((stu) => (
                <div key={stu.id} className="qm-pt-winner-card">
                  {stu.studentNo && <small className="qm-pt-winner-no">#{stu.studentNo}</small>}
                  <strong>{stu.name}</strong>
                </div>
              ))}
            </div>
          )}
        </div>

        {rollNotice && <p className="qm-pt-roll-notice">{rollNotice}</p>}

        <div className="qm-pt-roll-controls">
          <div className="qm-pt-pick-count" role="group" aria-label="单次抽取人数">
            {([1, 2, 3] as const).map((n) => (
              <button
                key={n}
                type="button"
                className={pickCount === n ? "active" : ""}
                onClick={() => setPickCount(n)}
              >
                抽 {n} 人
              </button>
            ))}
          </div>

          <label className="qm-pt-repeat-check">
            <input
              type="checkbox"
              checked={avoidRepeat}
              onChange={(e) => setAvoidRepeat(e.target.checked)}
            />
            <span>本堂不重复（剩 {remainingUnpicked}/{activeRoster.length}）</span>
          </label>

          {avoidRepeat && pickedHistoryIds.length > 0 && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setPickedHistoryIds([]);
                setRollNotice("已重置本堂抽签池");
              }}
            >
              重置轮次
            </button>
          )}
        </div>

        <button
          type="button"
          className="presenter-btn presenter-primary qm-pt-roll-cta"
          disabled={rolling || activeRoster.length === 0}
          onClick={startRoll}
        >
          <Dices size={16} />
          {rolling ? "正在随机抽取…" : winners.length > 0 ? "再抽一次" : `开始随机点名（抽 ${pickCount} 人）`}
        </button>
      </div>
    </div>
  );
}

const MISTAKE_GROUPS = ["课堂当堂易错", "临界生提分", "基础过关", "培优拔高"];

export function PresenterMistakeDrawer({
  open,
  onClose,
  allQuestions,
  mistakeIds,
  onToggleMistake,
  mistakeReviewMode,
  onToggleMistakeReviewMode,
  onJumpToQuestion,
}: {
  open: boolean;
  onClose: () => void;
  allQuestions: PresenterQuestion[];
  mistakeIds: string[];
  onToggleMistake: (id: string) => void;
  mistakeReviewMode: boolean;
  onToggleMistakeReviewMode: (next: boolean) => void;
  onJumpToQuestion: (questionId: string) => void;
}) {
  const [group, setGroup] = useState("课堂当堂易错");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");

  if (!open) return null;

  const checkedQuestions = allQuestions.filter((q) => mistakeIds.includes(q.id));
  const { persistedIds, transientIds } = partitionMistakeQuestionIds(mistakeIds);

  const handleSyncToWrongBook = async () => {
    if (!checkedQuestions.length || syncing) return;
    if (!persistedIds.length) {
      setSyncMessage("当前勾选为内置讲义示范题，支持直接点右侧「仅讲评当堂易错题」集中复盘！");
      return;
    }
    setSyncing(true);
    setSyncMessage("");
    try {
      const res = await fetch("/api/questions/wrong-mark", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: persistedIds, marked: true, group }),
      });
      if (!res.ok) throw new Error("汇入错题本失败");
      setSyncMessage(
        `✓ 已将 ${persistedIds.length} 道全班易错题同步汇入错题本「${group}」档案${transientIds.length ? `（另 ${transientIds.length} 道示范题已在当前投屏就绪）` : ""}！`,
      );
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : "同步失败，请稍后重试");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <aside className="qm-pt-popover qm-pt-mistake-drawer" aria-label="当堂全班易错题清单">
      <header className="qm-pt-pop-head">
        <span><Star size={15} /> 当堂全班易错题（已勾 {checkedQuestions.length} 题）</span>
        <button type="button" onClick={onClose} aria-label="关闭易错题清单"><X size={14} /></button>
      </header>

      {checkedQuestions.length === 0 ? (
        <p className="qm-pt-empty-note">
          讲课或随堂测过程中，点顶栏 <strong>「☆ 标为易错」</strong>（或按快捷键 <kbd>W</kbd>）勾选全班共性错题，即可在此一键汇入错题本或集中复盘讲评。
        </p>
      ) : (
        <>
          <div className="qm-pt-mistake-list">
            {checkedQuestions.map((q, idx) => (
              <div key={q.id} className="qm-pt-mistake-item">
                <button
                  type="button"
                  className="qm-pt-mistake-jump"
                  onClick={() => {
                    onJumpToQuestion(q.id);
                    onClose();
                  }}
                >
                  <span className="qm-pt-mistake-badge">易错 {idx + 1}</span>
                  <div className="qm-pt-mistake-stem">
                    <MathText text={truncateLatexSafe(q.stem, 72)} />
                  </div>
                </button>
                <button
                  type="button"
                  className="qm-pt-mistake-remove"
                  onClick={() => onToggleMistake(q.id)}
                  title="取消易错标记"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>

          <div className="qm-pt-mistake-group-row">
            <span>归档至错题本分组：</span>
            <select value={group} onChange={(e) => setGroup(e.target.value)}>
              {MISTAKE_GROUPS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>

          {syncMessage && (
            <p className="qm-pt-sync-msg">
              {syncMessage}{" "}
              {syncMessage.startsWith("✓") && (
                <Link href="/wrong-book" target="_blank">打开错题本 ↗</Link>
              )}
            </p>
          )}

          <div className="qm-pt-mistake-actions">
            <button
              type="button"
              className="presenter-btn"
              disabled={syncing}
              onClick={() => void handleSyncToWrongBook()}
            >
              {syncing ? <LoaderCircle size={14} className="spin" /> : <BookMarked size={14} />}
              一键汇入错题本
            </button>
            <button
              type="button"
              className="presenter-btn presenter-primary"
              onClick={() => {
                onToggleMistakeReviewMode(!mistakeReviewMode);
                onClose();
              }}
            >
              <Check size={14} />
              {mistakeReviewMode ? "恢复全部题目投屏" : `集中讲评这 ${checkedQuestions.length} 道易错题`}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
