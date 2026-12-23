import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  answersLikelyMatch,
  normalizeAnswerForCompare,
  parseBlindSolveJson,
  parseScorecardJson,
  parseStudioCandidatesJson,
  validatePythonVerifyCode,
} from "../lib/question-studio.ts";

test("normalizeAnswerForCompare & answersLikelyMatch handle MCQ order, LaTeX fractions, and numeric equivalence", () => {
  assert.equal(normalizeAnswerForCompare("multiple", "c, a b"), "ABC");
  assert.equal(answersLikelyMatch("multiple", "ABC", "c b a"), true);
  assert.equal(answersLikelyMatch("multiple", "AB", "ABC"), false);
  assert.equal(answersLikelyMatch("single", "B", "b。"), true);
  assert.equal(answersLikelyMatch("fill", "$\\dfrac{1}{2}$", "0.5"), true);
  assert.equal(answersLikelyMatch("fill", "1/3", "0.333333"), true);
  assert.equal(answersLikelyMatch("fill", "2", "3"), false);
});

test("parseStudioCandidatesJson normalizes option keys and clears options for non-choice types", () => {
  const raw = JSON.stringify({
    questions: [
      {
        stem: "已知 $f(x)=x^2-2x$，则 $f(3)=$",
        type: "single",
        options: ["1", "2", "3", "4"],
        answer: "C",
        analysis: "$f(3)=9-6=3$。",
        difficulty: "基础",
        tags: ["函数", "导数", "数列", "多余标签"],
        designNote: "考查函数值计算",
        verifyCode: "assert 3**2 - 2*3 == 3",
      },
      {
        stem: "计算 $\\ln e^2$。",
        type: "fill",
        options: [{ key: "A", content: "不应保留" }],
        answer: "2",
        analysis: "值为 2。",
        difficulty: "基础",
        tags: [],
      },
    ],
  });
  const parsed = parseStudioCandidatesJson(raw, {
    type: "single",
    difficulty: "中档",
    tags: ["函数"],
    maxCount: 3,
  });
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0].options.map((o) => o.key), ["A", "B", "C", "D"]);
  assert.equal(parsed[0].tags.length, 3);
  assert.equal(parsed[0].verifyCode, "assert 3**2 - 2*3 == 3");
  assert.deepEqual(parsed[1].options, []);
  assert.deepEqual(parsed[1].tags, ["函数"]);
});

test("parseBlindSolveJson & parseScorecardJson clamp and structure fields cleanly", () => {
  const blind = parseBlindSolveJson(JSON.stringify({
    solutions: [{ index: 1, blindAnswer: "B", reasoning: "直接求导即可" }],
  }));
  assert.equal(blind.length, 1);
  assert.equal(blind[0].blindAnswer, "B");

  const card = parseScorecardJson(JSON.stringify({
    reviews: [{
      index: 1,
      blindMatch: true,
      score: 120,
      breakdown: { rigor: 35, consistency: 28, discrimination: 18, format: 19 },
      issues: ["  注意端点取等  "],
    }],
  }));
  assert.equal(card[0].score, 100);
  assert.equal(card[0].breakdown.rigor, 30);
  assert.deepEqual(card[0].issues, ["注意端点取等"]);
});

test("validatePythonVerifyCode blocks unsafe modules and dunder access", () => {
  assert.equal(validatePythonVerifyCode("import math\nassert math.isclose(math.sin(math.pi/2), 1.0)").ok, true);
  assert.equal(validatePythonVerifyCode("import os\nos.system('ls')").ok, false);
  assert.equal(validatePythonVerifyCode("open('/etc/passwd').read()").ok, false);
  assert.equal(validatePythonVerifyCode("().__class__.__subclasses__()").ok, false);
  assert.equal(validatePythonVerifyCode("eval('1+1')").ok, false);
});

test("Question Studio Python sandbox verifier & SQLite adopt workflow end-to-end", () => {
  const sandbox = mkdtempSync(path.join(os.tmpdir(), "jianti-studio-test-"));
  try {
    const result = spawnSync(
      process.execPath,
      ["--import", "./server/register.mjs", "--import", "tsx", "tests/fixtures/question-studio.mjs"],
      {
        env: {
          ...process.env,
          JIANTI_DATA_DIR: path.join(sandbox, "data"),
        },
        encoding: "utf8",
        timeout: 30000,
      },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});
