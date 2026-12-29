import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const demoDir = path.resolve("docs/demo");

test("在线体验站 2.0：全部 JS 脚本语法合法且内置完整 40 节初高中翻书式新课目录", () => {
  const jsFiles = ["data.js", "lessons-data.js", "effects.js", "features.js", "v2.js", "app.js"];
  for (const name of jsFiles) {
    const code = fs.readFileSync(path.join(demoDir, name), "utf8");
    assert.doesNotThrow(() => new vm.Script(code, { filename: name }), `${name} 存在 JS 语法错误`);
  }

  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(demoDir, "lessons-data.js"), "utf8"), sandbox);
  const lessons = sandbox.window.QIMO_DEMO_LESSONS;
  assert.ok(lessons);
  assert.equal(lessons.high.length, 22);
  assert.equal(lessons.middle.length, 18);
  assert.equal(lessons.high.length + lessons.middle.length, 40);
});

test("在线体验站 2.0：覆盖简约/炫彩双风格开关、翻书式新课讲义、原创命题工坊与新三大王牌功能", () => {
  const html = fs.readFileSync(path.join(demoDir, "index.html"), "utf8");
  const v2Js = fs.readFileSync(path.join(demoDir, "v2.js"), "utf8");
  const v2Css = fs.readFileSync(path.join(demoDir, "v2.css"), "utf8");

  assert.match(html, /data-vstyle="vivid"/);
  assert.match(html, /data-vstyle="minimal"/);
  assert.match(html, /data-view="lessons"/);
  assert.match(html, /data-view="studio"/);
  assert.match(html, /data-view="grading"/);
  assert.match(html, /btn-present-timer/);
  assert.match(html, /btn-present-roll/);
  assert.match(html, /btn-present-mistake/);

  assert.match(v2Css, /html\[data-visual-style="minimal"\]/);
  assert.match(v2Js, /renderLessons/);
  assert.match(v2Js, /renderStudio/);
  assert.match(v2Js, /renderGrading/);
  assert.match(v2Js, /assembleMaster8335/);
});

test("在线体验站 2.0 隐私红线：可见正文、JS 与 CSS 绝不暴露 SeventhDew 字样（仅允许 GitHub href 链接）", () => {
  for (const name of ["data.js", "lessons-data.js", "effects.js", "features.js", "v2.js", "app.js", "styles.css", "features.css", "v2.css"]) {
    const content = fs.readFileSync(path.join(demoDir, name), "utf8");
    assert.equal(/seventhdew/i.test(content), false, `${name} 不得出现 SeventhDew`);
  }

  const html = fs.readFileSync(path.join(demoDir, "index.html"), "utf8");
  const strippedAllowedHrefs = html.replace(/href="https:\/\/(?:github\.com\/Rwexcyn\/SeventhDew|rwexcyn\.github\.io\/SeventhDew)[^"]*"/gi, 'href="..."');
  assert.equal(/seventhdew/i.test(strippedAllowedHrefs), false, "index.html 可见正文中不得出现 SeventhDew");
});
