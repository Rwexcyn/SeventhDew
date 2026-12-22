import assert from "node:assert/strict";
import { symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { getSqlite, resetSqliteConnection } from "../../db/index.ts";
import { ensureDatabase, resetDatabaseBootstrap } from "../../db/bootstrap.ts";
import {
  createBackupSnapshot,
  deleteBackupSnapshot,
  getBackupOverview,
  resolveAllowedSnapshotPath,
  restoreBackupSnapshot,
  verifyBackupSnapshot,
} from "../../lib/backup-manager.ts";
import { getKnowledgeMapData } from "../../lib/knowledge-map-server.ts";
import { getSelfMarkedQuestions } from "../../lib/wrong-book.ts";

await ensureDatabase();

const sqlite = getSqlite();
const now = new Date().toISOString();

// Seed a real high-school math document, approved questions, tags, and wrong marks
sqlite.prepare(
  `INSERT INTO documents (id, owner_id, name, mime_type, status, page_count, subject, grade, created_at, updated_at)
   VALUES (?, 'local-demo', ?, 'application/pdf', 'completed', 1, '数学', '高三', ?, ?)`,
).run("doc-original", "期中考试原卷.pdf", now, now);

sqlite.prepare(
  `INSERT INTO questions (id, document_id, number, type, stem, answer, analysis, page_number, bbox_json, status, marked_wrong, difficulty, created_at, updated_at)
   VALUES
     ('q1', 'doc-original', '19', 'answer', '已知函数 f(x)=e^x-ax，证明切线放缩', '见解析', '求导即可', 1, '{}', 'approved', 1, 'hard', ?, ?),
     ('q2', 'doc-original', '20', 'answer', '已知椭圆焦点三角形面积最大值', '见解析', '基本不等式', 1, '{}', 'approved', 0, 'medium', ?, ?)`,
).run(now, now, now, now);

sqlite.prepare(`INSERT OR IGNORE INTO tags (id, name, created_at) VALUES ('t-deriv', '导数', ?), ('t-ell', '椭圆', ?)`).run(now, now);
sqlite.prepare(`INSERT INTO question_tags (question_id, tag_id) VALUES ('q1', 't-deriv'), ('q2', 't-ell'), ('q1', 't-ell')`).run();

// Test Knowledge Star Map SQLite aggregation
const mapData = await getKnowledgeMapData("local-demo", { subject: "数学", stage: "high" });
assert.equal(mapData.summary.litStars, 2);
const derivStar = mapData.stars.find((s) => s.name === "导数");
assert.ok(derivStar && derivStar.totalCount === 1 && derivStar.wrongCount === 1 && derivStar.hardCount === 1);
assert.ok(mapData.edges.some((e) => e.kind === "cooccurrence" && ((e.from === "导数" && e.to === "椭圆") || (e.from === "椭圆" && e.to === "导数"))));

// Test WrongBook ?tag= deep-link filtering
const wrongDeriv = await getSelfMarkedQuestions("local-demo", { scope: { subject: "数学", stage: "high" }, tag: "导数" });
assert.equal(wrongDeriv.length, 1);
assert.equal(wrongDeriv[0].id, "q1");
const wrongUnmatched = await getSelfMarkedQuestions("local-demo", { scope: { subject: "数学", stage: "high" }, tag: "立体几何" });
assert.equal(wrongUnmatched.length, 0);

// 1. Create local and iCloud snapshots
const localSnap = await createBackupSnapshot({ target: "local", note: "期中考试前存档" });
assert.equal(localSnap.location, "local");
assert.equal(localSnap.note, "期中考试前存档");
assert.equal(localSnap.manifestValid, true);
assert.ok(localSnap.fileCount >= 1);

const icloudSnap = await createBackupSnapshot({ target: "icloud", note: "云盘双备份" });
assert.equal(icloudSnap.location, "icloud");
assert.equal(icloudSnap.manifestValid, true);

// 2. Overview lists both snapshots & live stats
const overview = await getBackupOverview();
assert.equal(overview.icloudAvailable, true);
assert.equal(overview.liveStats.documentCount, 1);
assert.equal(overview.liveStats.questionCount, 2);
assert.equal(overview.snapshots.length, 2);

// 3. Path traversal / outside-root security check
const sandbox = path.dirname(process.env.JIANTI_BACKUP_DIR);
assert.throws(() => resolveAllowedSnapshotPath(path.join(sandbox, "evil")), /超出允许/);
assert.throws(() => resolveAllowedSnapshotPath(path.join(process.env.JIANTI_BACKUP_DIR, "a", "nested")), /超出允许/);

// 4. Mutate live DB AFTER backup, then live-restore back to localSnap!
sqlite.prepare(
  `INSERT INTO documents (id, owner_id, name, mime_type, status, page_count, subject, grade, created_at, updated_at)
   VALUES (?, 'local-demo', ?, 'application/pdf', 'completed', 1, '数学', '高三', ?, ?)`,
).run("doc-later", "后来误导入的试卷.pdf", now, now);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS c FROM documents").get().c, 2);

const restored = await restoreBackupSnapshot(localSnap.dirPath);
assert.ok(restored.safetySnapshot.name.startsWith("pre-restore-"));

// Live SQLite connection should seamlessly reflect the restored 1-document state!
const reopened = getSqlite();
assert.equal(reopened.prepare("SELECT COUNT(*) AS c FROM documents").get().c, 1);

// 5. Tampering with a backup file must fail SHA-256 verification
await writeFile(path.join(icloudSnap.dirPath, "data", "teacher-question-bank.sqlite3"), "corrupted-bytes");
await assert.rejects(() => verifyBackupSnapshot(icloudSnap.dirPath), /不匹配|校验失败/);

// 6. Deleting a snapshot removes only that allowed folder and rejects symlinks
const rapidA = await createBackupSnapshot({ target: "local", note: "rapid-a" });
const rapidB = await createBackupSnapshot({ target: "local", note: "rapid-b" });
assert.notEqual(rapidA.dirPath, rapidB.dirPath);
const evilLink = path.join(process.env.JIANTI_BACKUP_DIR, "symlink-escape");
await symlink(path.dirname(process.env.JIANTI_BACKUP_DIR), evilLink);
await assert.rejects(() => deleteBackupSnapshot(evilLink), /符号链接/);

await deleteBackupSnapshot(icloudSnap.dirPath);
const afterDelete = await getBackupOverview();
assert.equal(afterDelete.snapshots.some((s) => s.id === icloudSnap.id), false);
assert.equal(afterDelete.snapshots.some((s) => s.id === restored.safetySnapshot.id), true);

resetSqliteConnection();
resetDatabaseBootstrap();
