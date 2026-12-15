import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { reconcileAiReview, staleAiReviewSql } from '../lib/question-ai-review.ts';

const review = (categories) => ({ status: 'issues', categories, token: 't', sourcePages: [1], answerPages: [] });

test('答案已经补上时，旧的「缺答案」结论不再显示', () => {
  assert.deepEqual(reconcileAiReview(review(['缺答案']), { answer: 'D' }), { ...review(['缺答案']), status: 'stale', categories: [] });
  assert.deepEqual(reconcileAiReview(review(['缺答案']), { answer: '' }).categories, ['缺答案']);
  assert.deepEqual(reconcileAiReview(review(['缺答案', '解析错误']), { answer: 'D' }).categories, ['解析错误']);
  assert.equal(reconcileAiReview({ ...review([]), status: 'passed' }, { answer: 'D' }).status, 'passed');
});

test('写入答案后旧 AI 结论被标记为 stale，且不影响 NULL', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE questions (ai_review_json TEXT)');
  db.prepare('INSERT INTO questions VALUES (?)').run(JSON.stringify(review(['缺答案', '解析错误'])));
  db.prepare('INSERT INTO questions VALUES (?)').run(null);
  db.exec(`UPDATE questions SET ${staleAiReviewSql()}`);
  const rows = db.prepare('SELECT ai_review_json AS j FROM questions ORDER BY rowid').all();
  assert.deepEqual(JSON.parse(rows[0].j), { ...review(['缺答案', '解析错误']), status: 'stale', categories: [] });
  assert.equal(rows[1].j, null);
  db.close();
});
