import test from "node:test";
import assert from "node:assert/strict";
import { generateQrMatrix, renderQrSvg } from "../lib/qr-svg.ts";
import {
  applyPresenterEvent,
  createPresenterSession,
  detectLanIps,
  getPresenterSession,
  subscribePresenterSession,
} from "../lib/presenter-sync.ts";

test("generateQrMatrix produces valid square matrices with finder patterns", () => {
  const sampleUrls = [
    "http://192.168.1.5:3050/present/a1b2c3d4?t=abc123def456",
    "http://10.0.0.12:3050/present/deadbeef?t=XyZ_0123456789ab",
  ];
  for (const url of sampleUrls) {
    const matrix = generateQrMatrix(url);
    const n = matrix.length;
    assert.ok(n >= 21 && n <= 41);
    assert.equal(n % 4, 1);
    for (const row of matrix) assert.equal(row.length, n);
    // Top-left finder pattern center 3x3 block must be dark.
    assert.equal(matrix[0][0], true);
    assert.equal(matrix[3][3], true);
    assert.equal(matrix[1][1], false);
    // Top-right & bottom-left outer corners must be dark.
    assert.equal(matrix[0][n - 1], true);
    assert.equal(matrix[n - 1][0], true);
    // Fixed dark module.
    assert.equal(matrix[n - 8][8], true);

    const svg = renderQrSvg(url, 196);
    assert.ok(svg.startsWith("<svg "));
    assert.ok(svg.includes('width="196"'));
    assert.ok(svg.endsWith("</svg>"));
  }
});

test("presenter session validates tokens and syncs strokes/controls across host and iPad", () => {
  const created = createPresenterSession("teacher-1", {
    title: "高三函数专题",
    questions: [
      { id: "q1", type: "single", stem: "已知 $f(x)=x^2$", teacherNote: "仅老师可见" },
      { id: "q2", type: "fill", stem: "求导 $g(x)=e^x$" },
    ],
    index: 0,
    revealStep: 0,
    boardTheme: "light",
  });
  assert.ok(created.id);
  assert.ok(created.token);
  assert.ok(Array.isArray(detectLanIps()));
  assert.equal(getPresenterSession(created.id, "wrong-token"), null);

  const hostEvents = [];
  const ipadEvents = [];
  const unsubHost = subscribePresenterSession(created.id, created.token, "host", (e) => hostEvents.push(e));
  assert.ok(unsubHost);
  assert.equal(hostEvents[0].type, "snapshot");
  assert.equal(hostEvents[0].state.ipadCount, 0);

  const unsubIpad = subscribePresenterSession(created.id, created.token, "ipad", (e) => ipadEvents.push(e));
  assert.ok(unsubIpad);
  assert.equal(hostEvents.at(-1).type, "presence");
  assert.equal(hostEvents.at(-1).ipadCount, 1);

  applyPresenterEvent(created.id, created.token, {
    type: "stroke_start",
    questionIndex: 0,
    stroke: { id: "s1", color: "#e53935", width: 3.5, points: [{ x: 0.1, y: 0.2, p: 0.6 }] },
    sender: "ipad",
  });
  applyPresenterEvent(created.id, created.token, {
    type: "stroke_points",
    questionIndex: 0,
    strokeId: "s1",
    points: [{ x: 0.2, y: 0.3, p: 0.8 }],
    sender: "ipad",
  });
  applyPresenterEvent(created.id, created.token, { type: "reveal", revealStep: 2, sender: "ipad" });
  applyPresenterEvent(created.id, created.token, { type: "theme", boardTheme: "dark", sender: "ipad" });
  applyPresenterEvent(created.id, created.token, { type: "navigate", index: 1, revealStep: 0, sender: "ipad" });

  const session = getPresenterSession(created.id, created.token);
  assert.equal(session.strokesByIndex[0].length, 1);
  assert.equal(session.strokesByIndex[0][0].points.length, 2);
  assert.equal(session.boardTheme, "dark");
  assert.equal(session.index, 1);
  assert.equal(session.revealStep, 0);

  applyPresenterEvent(created.id, created.token, { type: "undo", questionIndex: 0, sender: "ipad" });
  assert.equal(session.strokesByIndex[0].length, 0);

  unsubIpad();
  assert.equal(hostEvents.at(-1).type, "presence");
  assert.equal(hostEvents.at(-1).ipadCount, 0);
  unsubHost();
});
