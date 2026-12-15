import test from "node:test";
import assert from "node:assert/strict";
import {
  UNNAMED_ASSEMBLED_PAPER,
  UNNAMED_UPLOADED_PAPER,
  isOpaquePaperTitle,
  paperDisplayFileName,
  paperDisplaySubtitle,
  paperDisplayTitle,
  paperSearchText,
  validatePaperSubtitle,
} from "../lib/paper-display.ts";

// 库里实际存在的两条脏数据样本：
const UUID_TITLE = "4d11f22e26990918d5f1e58c7aa77370";
const UUID_HYPHENATED = "4d11f22e-2699-0918-d5f1-e58c7aa77370";
const HUGE_SUBTITLE = "建议用时 1000000000 分钟";
const DB_SUBTITLE = "建议用时 100000000000 分钟";

test("UUID / 过长十六进制标题在展示层兜底，不暴露给老师", () => {
  assert.equal(paperDisplayTitle(UUID_TITLE, "assembled"), UNNAMED_ASSEMBLED_PAPER);
  assert.equal(paperDisplayTitle(UUID_TITLE, "uploaded"), UNNAMED_UPLOADED_PAPER);
  assert.equal(paperDisplayTitle(UUID_HYPHENATED, "uploaded"), UNNAMED_UPLOADED_PAPER);
  assert.equal(paperDisplayTitle(UUID_TITLE.toUpperCase(), "uploaded"), UNNAMED_UPLOADED_PAPER);
  assert.equal(paperDisplayTitle(`{${UUID_HYPHENATED}}`, "uploaded"), UNNAMED_UPLOADED_PAPER);
  // 集合名缺失时会回落到原文件名（uuid.pdf），同样要兜底。
  assert.equal(paperDisplayTitle(`${UUID_TITLE}.pdf`, "uploaded"), UNNAMED_UPLOADED_PAPER);
  // 24 位十六进制（任务里「24+ 位」的下界）也识别；23 位不算。
  assert.equal(paperDisplayTitle("0123456789abcdef01234567", "assembled"), UNNAMED_ASSEMBLED_PAPER);
  assert.equal(isOpaquePaperTitle("0123456789abcdef0123456"), false);
  assert.equal(paperDisplayTitle("0123456789abcdef0123456", "assembled"), "0123456789abcdef0123456");
});

test("正常标题、空标题与易混淆标题不被误伤", () => {
  assert.equal(paperDisplayTitle("2025年11月浙江9+1高中联盟高一期中联考", "uploaded"), "2025年11月浙江9+1高中联盟高一期中联考");
  assert.equal(paperDisplayTitle("  高中数学练习卷  ", "assembled"), "高中数学练习卷");
  assert.equal(paperDisplayTitle("", "assembled"), UNNAMED_ASSEMBLED_PAPER);
  assert.equal(paperDisplayTitle("   ", "uploaded"), UNNAMED_UPLOADED_PAPER);
  assert.equal(paperDisplayTitle(null, "assembled"), UNNAMED_ASSEMBLED_PAPER);
  // 含非十六进制字符、正常中文名或带空格的人名都不应被当成 UUID。
  assert.equal(paperDisplayTitle("4d11f22e26990918d5f1e58c7aa77370 模拟卷", "uploaded"), "4d11f22e26990918d5f1e58c7aa77370 模拟卷");
  assert.equal(paperDisplayTitle("2026年6月丽水市高一期末", "uploaded"), "2026年6月丽水市高一期末");
});

test("套内文件名只对机器生成名兜底，并保留扩展名", () => {
  assert.equal(paperDisplayFileName("4d11f22e26990918d5f1e58c7aa77370.pdf", "paper"), "未命名原卷.pdf");
  assert.equal(paperDisplayFileName("4d11f22e26990918d5f1e58c7aa77370.pdf", "answer"), "未命名解析.pdf");
  assert.equal(paperDisplayFileName(`${UUID_HYPHENATED}.docx`, "paper"), "未命名原卷.docx");
  assert.equal(paperDisplayFileName("4d11f22e26990918d5f1e58c7aa77370", "paper"), "未命名原卷");
  // 正常文件保持原样，解析文件仍保留原名。
  assert.equal(paperDisplayFileName("合并测试套原卷.pdf", "paper"), "合并测试套原卷.pdf");
  assert.equal(paperDisplayFileName("合并测试套解析.pdf", "answer"), "合并测试套解析.pdf");
  assert.equal(paperDisplayFileName("", "paper"), "未命名原卷");
});

test("建议用时 5–600 分钟为合法区间，边界值与普通文案放行", () => {
  assert.equal(validatePaperSubtitle("建议用时 5 分钟"), null);
  assert.equal(validatePaperSubtitle("建议用时 600 分钟"), null);
  assert.equal(validatePaperSubtitle("建议用时 90 分钟"), null);
  assert.equal(validatePaperSubtitle("建议用时：45 分钟"), null);
  assert.equal(validatePaperSubtitle("建议用时:45分钟"), null);
  assert.equal(validatePaperSubtitle("2026 年期末考试 · 闭卷"), null);
  assert.equal(validatePaperSubtitle(""), null);
  assert.equal(validatePaperSubtitle(null), null);
});

test("建议用时越界（>600 / <5）给出明确错误并阻止保存", () => {
  for (const bad of ["建议用时 4 分钟", "建议用时 0 分钟", "建议用时 -10 分钟", "建议用时 601 分钟", HUGE_SUBTITLE, DB_SUBTITLE]) {
    const message = validatePaperSubtitle(bad);
    assert.ok(message, `${bad} 应被拦截`);
    assert.match(message, /建议用时/);
    assert.match(message, /5–600 分钟/);
    assert.match(message, /请修改后再保存/);
  }
  assert.match(validatePaperSubtitle(HUGE_SUBTITLE), /1000000000/);
  assert.match(validatePaperSubtitle(DB_SUBTITLE), /100000000000/);
  // 小于 5 的边界（4.9）和大于 600 的边界（600.1）同样拦截，5–600 之间的小数放行。
  assert.ok(validatePaperSubtitle("建议用时 4.9 分钟"));
  assert.ok(validatePaperSubtitle("建议用时 600.1 分钟"));
  assert.equal(validatePaperSubtitle("建议用时 5.5 分钟"), null);
});

test("多个建议用时逐个检查，只要一个越界就拦截", () => {
  assert.equal(validatePaperSubtitle("建议用时 90 分钟 · 建议用时 120 分钟"), null);
  const message = validatePaperSubtitle("建议用时 90 分钟 · 建议用时 999 分钟");
  assert.ok(message);
  assert.match(message, /999/);
});

test("试卷库展示层把异常建议用时替换为「建议用时异常」，其余文本保留", () => {
  assert.equal(paperDisplaySubtitle(HUGE_SUBTITLE), "建议用时异常");
  assert.equal(paperDisplaySubtitle(DB_SUBTITLE), "建议用时异常");
  assert.equal(paperDisplaySubtitle("建议用时 4 分钟"), "建议用时异常");
  assert.equal(paperDisplaySubtitle("2026 期末 · 建议用时 1000000000 分钟 · 闭卷"), "2026 期末 · 建议用时异常 · 闭卷");
  assert.equal(paperDisplaySubtitle("建议用时 90 分钟"), "建议用时 90 分钟");
  assert.equal(paperDisplaySubtitle("建议用时 5 分钟"), "建议用时 5 分钟");
  assert.equal(paperDisplaySubtitle("建议用时 600 分钟"), "建议用时 600 分钟");
  assert.equal(paperDisplaySubtitle("可继续编排与导出"), "可继续编排与导出");
  assert.equal(paperDisplaySubtitle(""), "");
  assert.equal(paperDisplaySubtitle(null), "");
});

test("搜索使用兜底标题与展示副标题，不按原始 UUID / 离谱数字匹配", () => {
  const uuidSet = {
    kind: "uploaded",
    title: UUID_TITLE,
    subtitle: "",
    subject: "数学",
    grade: "高三",
  };
  const search = paperSearchText(uuidSet);
  assert.match(search, /未命名原卷/);
  assert.doesNotMatch(search, /4d11f22e/);
  assert.match(search, /数学/);
  assert.match(search, /高三/);

  assert.match(paperSearchText({ ...uuidSet, kind: "assembled" }), /未命名组卷/);

  const dirtyPaper = {
    kind: "assembled",
    title: "高中数学练习卷",
    subtitle: HUGE_SUBTITLE,
    subject: "数学",
    grade: "高一",
  };
  const dirtySearch = paperSearchText(dirtyPaper);
  assert.match(dirtySearch, /建议用时异常/);
  assert.doesNotMatch(dirtySearch, /1000000000/);
  // 合法建议用时仍可被搜索到。
  assert.match(paperSearchText({ ...dirtyPaper, subtitle: "建议用时 90 分钟" }), /建议用时 90 分钟/);
});
