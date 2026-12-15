import assert from "node:assert/strict";
import { ensureDatabase } from "../../db/bootstrap.ts";
import { getSqlite } from "../../db/index.ts";
import { GET, POST } from "../../server/http/handlers/questions/route.ts";
import { PATCH } from "../../server/http/handlers/questions/[questionId]/route.ts";
import { getBankData } from "../../lib/question-repository.ts";

await ensureDatabase();
const sqlite = getSqlite();

// 1x1 valid PNG data URL
const TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN9cAAAAASUVORK5CYII=";

// 1. 随手录单题（带难度、带截图题图、带自定义新标签）
const createRes = await POST(
  new Request("http://localhost/api/questions", {
    method: "POST",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher-ux" },
    body: JSON.stringify({
      type: "single",
      stem: "已知 $f(x) = x^2 - 2x + 3$，则最小值为（）",
      options: [
        { key: "A", content: "1" },
        { key: "B", content: "2" },
        { key: "C", content: "3" },
        { key: "D", content: "4" },
      ],
      answer: "B",
      analysis: "$f(x)=(x-1)^2+2 \\ge 2$",
      difficulty: "hard",
      tags: ["函数", "二次函数最值"],
      subject: "数学",
      grade: "高一",
      sourceLabel: "教研群好题",
      imageDataUrl: TINY_PNG,
      imageLabel: "函数示意图",
    }),
  }),
);
assert.equal(createRes.status, 201, await createRes.clone().text());
const createdBody = await createRes.json();
assert.equal(createdBody.created, true);
assert.equal(createdBody.question.difficulty, "hard");
assert.equal(createdBody.question.source.origin, "manual");
assert.equal(createdBody.question.source.documentName, "教研群好题");
assert.equal(createdBody.question.assets.length, 1);
assert.ok(createdBody.question.assets[0].url);
assert.deepEqual(createdBody.question.tags.sort(), ["二次函数最值", "函数"].sort());

// 2. 按难度筛选 & 按 manual 来源筛选
const hardListRes = await GET(
  new Request("http://localhost/api/questions?subject=%E6%95%B0%E5%AD%A6&stage=high&difficulty=hard&sourceKind=manual", {
    headers: { "oai-authenticated-user-id": "teacher-ux" },
  }),
);
assert.equal(hardListRes.status, 200);
const hardList = await hardListRes.json();
assert.equal(hardList.questions.length, 1);
assert.equal(hardList.questions[0].id, createdBody.question.id);

const easyListRes = await GET(
  new Request("http://localhost/api/questions?subject=%E6%95%B0%E5%AD%A6&stage=high&difficulty=easy", {
    headers: { "oai-authenticated-user-id": "teacher-ux" },
  }),
);
assert.equal((await easyListRes.json()).questions.length, 0);

// 3. PATCH 修改难度为 challenge（压轴）
const patchRes = await PATCH(
  new Request(`http://localhost/api/questions/${createdBody.question.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "oai-authenticated-user-id": "teacher-ux" },
    body: JSON.stringify({
      type: "single",
      difficulty: "challenge",
      stem: createdBody.question.stem,
      options: createdBody.question.options,
      answer: "B",
      analysis: createdBody.question.analysis,
      tags: ["函数"],
    }),
  }),
  { params: Promise.resolve({ questionId: createdBody.question.id }) },
);
assert.equal(patchRes.status, 200);
assert.equal((await patchRes.json()).question.difficulty, "challenge");

// 4. getBankData 返回准确的 tagCounts
const bankData = await getBankData("teacher-ux", { subject: "数学", stage: "high" });
assert.equal(bankData.tagCounts["函数"], 1);
assert.equal(bankData.stats.approved, 1);

// 5. 验证 questions 表确实存在 difficulty 列
const cols = sqlite.prepare("PRAGMA table_info(questions)").all().map((c) => c.name);
assert.ok(cols.includes("difficulty"));

console.log("teacher-ux-upgrades verified");
