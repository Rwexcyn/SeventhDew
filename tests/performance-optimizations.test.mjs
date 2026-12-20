import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildFingerprint } from "../scripts/build-fingerprint.mjs";
import { latexToOmml, serializeXml } from "../lib/word-math.ts";

test("buildFingerprint is deterministic with parallel bounded reads", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "jianti-fp-"));
  try {
    mkdirSync(path.join(dir, "app"), { recursive: true });
    mkdirSync(path.join(dir, "lib"), { recursive: true });
    writeFileSync(path.join(dir, "app", "page.tsx"), "export default () => <div>hi</div>;\n");
    writeFileSync(path.join(dir, "lib", "a.ts"), "export const a = 1;\n");
    writeFileSync(path.join(dir, "next.config.ts"), "export default {};\n");
    const first = await buildFingerprint(dir);
    const second = await buildFingerprint(dir);
    assert.equal(first, second);
    assert.match(first, /^[0-9a-f]{64}$/);
    writeFileSync(path.join(dir, "lib", "a.ts"), "export const a = 2;\n");
    const changed = await buildFingerprint(dir);
    assert.notEqual(changed, first);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("latexToOmml cache returns identical isolated XmlNode trees", () => {
  const first = latexToOmml("\\frac{x+1}{2}", false, 10.5);
  assert.ok(first);
  const xml1 = serializeXml(first);
  // Mutate returned tree to prove cache isolation.
  first.children.push("MUTATED");
  const second = latexToOmml("\\frac{x+1}{2}", false, 10.5);
  assert.ok(second);
  const xml2 = serializeXml(second);
  assert.equal(xml2, xml1);
  assert.equal(latexToOmml("\\invalidcmd{", false, 10.5), null);
  assert.equal(latexToOmml("\\invalidcmd{", false, 10.5), null);
});

test("performance indexes cover hot foreign-key and lookup query plans", () => {
  const db = new Database(":memory:");
  try {
    db.exec(`
      CREATE TABLE paper_items (paper_id TEXT, question_id TEXT, position INTEGER, PRIMARY KEY (paper_id, question_id));
      CREATE TABLE assignment_items (assignment_id TEXT, question_id TEXT, position INTEGER, PRIMARY KEY (assignment_id, question_id));
      CREATE TABLE documents (id TEXT PRIMARY KEY, owner_id TEXT, paper_set_id TEXT);
      CREATE TABLE question_assets (id TEXT PRIMARY KEY, question_id TEXT, crop_key TEXT);
      CREATE INDEX paper_items_question_idx ON paper_items(question_id, paper_id);
      CREATE INDEX assignment_items_question_idx ON assignment_items(question_id, assignment_id);
      CREATE INDEX documents_paper_set_idx ON documents(paper_set_id);
      CREATE INDEX question_assets_crop_key_idx ON question_assets(crop_key);
    `);
    const plan1 = db.prepare("EXPLAIN QUERY PLAN SELECT paper_id FROM paper_items WHERE question_id = ?").all("q1");
    assert.ok(plan1.some((row) => String(row.detail).includes("paper_items_question_idx")));
    const plan2 = db.prepare("EXPLAIN QUERY PLAN SELECT assignment_id FROM assignment_items WHERE question_id = ?").all("q1");
    assert.ok(plan2.some((row) => String(row.detail).includes("assignment_items_question_idx")));
    const plan3 = db.prepare("EXPLAIN QUERY PLAN SELECT id FROM documents WHERE paper_set_id = ?").all("s1");
    assert.ok(plan3.some((row) => String(row.detail).includes("documents_paper_set_idx")));
    const plan4 = db.prepare("EXPLAIN QUERY PLAN SELECT question_id FROM question_assets WHERE crop_key = ?").all("imports/a/b.jpg");
    assert.ok(plan4.some((row) => String(row.detail).includes("question_assets_crop_key_idx")));
  } finally {
    db.close();
  }
});
