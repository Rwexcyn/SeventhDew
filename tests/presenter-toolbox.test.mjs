import test from "node:test";
import assert from "node:assert/strict";
import {
  PRESENTER_COUNTDOWN_PRESETS,
  buildSeatNumberRoster,
  clampCustomDurationMinutes,
  formatCountdownClock,
  getCountdownUrgency,
  parseRollCallRosterText,
  partitionMistakeQuestionIds,
  pickRandomStudents,
} from "../lib/presenter-toolbox.ts";

test("倒计时格式化与紧急度阈值：0秒/10秒/60秒/跨小时精确处理", () => {
  assert.equal(formatCountdownClock(0).display, "00:00");
  assert.equal(formatCountdownClock(-5).display, "00:00");
  assert.equal(formatCountdownClock(65).display, "01:05");
  assert.equal(formatCountdownClock(7200).display, "02:00:00");

  assert.equal(getCountdownUrgency(120), "normal");
  assert.equal(getCountdownUrgency(60), "warning");
  assert.equal(getCountdownUrgency(10), "critical");
  assert.equal(getCountdownUrgency(0), "finished");

  assert.equal(clampCustomDurationMinutes(0), 1);
  assert.equal(clampCustomDurationMinutes(999), 240);
  assert.equal(clampCustomDurationMinutes("15"), 15);
  assert.ok(PRESENTER_COUNTDOWN_PRESETS.some((p) => p.seconds === 7200));
});

test("班级抽签名单解析：支持 Excel 制表符、学号前缀、逗号换行混合并自动去重", () => {
  const raw = "202601\t林知夏\n02 陈思远, 03.周予安；许清禾、02 陈思远\n";
  const roster = parseRollCallRosterText(raw);
  assert.equal(roster.length, 4);
  assert.equal(roster[0].studentNo, "202601");
  assert.equal(roster[0].name, "林知夏");
  assert.equal(roster[2].name, "周予安");
  assert.equal(roster[3].name, "许清禾");

  const seats = buildSeatNumberRoster(42);
  assert.equal(seats.length, 42);
  assert.equal(seats[0].name, "01 号同学");
});

test("不重复随机抽签：本轮未抽完前绝不重复，抽空后自动开启新轮次并标记 recycledPool", () => {
  const roster = parseRollCallRosterText("张三,李四,王五");
  const fixedRng = () => 0.42;

  const r1 = pickRandomStudents(roster, [], 2, fixedRng);
  assert.equal(r1.picked.length, 2);
  assert.equal(r1.recycledPool, false);
  assert.equal(new Set(r1.picked.map((s) => s.id)).size, 2);

  // Only 1 unpicked left; asking for 1 must pick that exact remaining student
  const r2 = pickRandomStudents(roster, r1.nextPickedIds, 1, fixedRng);
  assert.equal(r2.picked.length, 1);
  assert.equal(r2.recycledPool, false);
  assert.equal(r1.nextPickedIds.includes(r2.picked[0].id), false);
  assert.equal(r2.nextPickedIds.length, 3);

  // Pool now exhausted (3/3 picked): next draw recycles cleanly without crashing
  const r3 = pickRandomStudents(roster, r2.nextPickedIds, 2, fixedRng);
  assert.equal(r3.picked.length, 2);
  assert.equal(r3.recycledPool, true);
});

test("当堂易错题 ID 分流：区分真实题库 UUID 与新课讲义内置示范题 ID", () => {
  const { persistedIds, transientIds } = partitionMistakeQuestionIds([
    "q-uuid-1",
    "ex:hs-b1-c1-s1:root:0",
    "q-uuid-1",
    "inline-2",
    "q-uuid-2",
  ]);
  assert.deepEqual(persistedIds, ["q-uuid-1", "q-uuid-2"]);
  assert.deepEqual(transientIds, ["ex:hs-b1-c1-s1:root:0", "inline-2"]);
});
