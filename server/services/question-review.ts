import { result } from "../core/result";
import sharp from "sharp";
import { getSqlite, sqliteTransaction } from "../../db";
import { ensureDatabase } from "../../db/bootstrap";
import { deleteFile, getFile, putFile } from "../../lib/file-storage";
import { now } from "../../lib/server";
import { stageFromGrade } from "../../lib/education-taxonomy";
import { getTagCatalog } from "../../lib/tag-catalog";
import type { BoundingBox, Question } from "../../lib/types";
import { getDocumentIntegrity, integrityError, missingPositiveNumbers } from "../../lib/document-integrity";
import { isValidQuestionNumber } from "../../lib/question-number-source";
import { asManualQuestionPayload, asQuestionPatchPayload, asQuestionPayload, isTeacherNoteOnlyPatch, normalizeDifficulty, validateManualQuestionPayload, validateQuestionPatchPayload, validateQuestionPayload } from "../../lib/question-payload";
import { getApprovedQuestions } from "../../lib/question-repository";
import { extractionConfidence } from "../../lib/extraction-confidence";
import { questionReviewContentKey } from "../../lib/question-ai-review";
import { loadQuestionForAiReview, reviewExtractedQuestion } from "./question-ai-review";
import { automaticAiReviewEnabled } from "../../lib/ai-review-settings";


class QuestionIntegrityError extends Error {}

function safeBox(box: BoundingBox): BoundingBox {
  const x = Math.max(0, Math.min(99.9, Number(box.x) || 0));
  const y = Math.max(0, Math.min(99.9, Number(box.y) || 0));
  return {
    x,
    y,
    width: Math.max(0.1, Math.min(100 - x, Number(box.width) || 0.1)),
    height: Math.max(0.1, Math.min(100 - y, Number(box.height) || 0.1)),
  };
}

export async function saveQuestion(ownerId: string, questionId: string, value: Record<string, unknown>) {
  await ensureDatabase();
  const validationError = validateQuestionPayload(value);
  if (validationError) return result({ error: validationError }, { status: 400 });
  const payload = asQuestionPayload(value);
  const sqlite = getSqlite();
  const ownedQuestion = sqlite.prepare(
    `SELECT q.document_id AS documentId, d.subject, d.grade, d.source_removed_at AS sourceRemovedAt FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE q.id = ? AND d.owner_id = ?`,
  ).get(questionId, ownerId) as { documentId: string; subject: string | null; grade: string | null; sourceRemovedAt: string | null } | undefined;
  if (!ownedQuestion) return result({ error: "题目不存在" }, { status: 404 });
  if (ownedQuestion.sourceRemovedAt) {
    return result({ error: "原试卷已删除，保留的题目只能查看和导出，无法继续修改" }, { status: 409 });
  }
  if (!new Set(["pending", "approved", "needs_attention"]).has(payload.status)) {
    return result({ error: "非法审核状态" }, { status: 400 });
  }
  if (!isValidQuestionNumber(payload.number)) {
    return result({ error: "题号必须是从 1 开始、不带前导零的阿拉伯数字" }, { status: 400 });
  }
  if (payload.status === "approved") {
    const integrity = getDocumentIntegrity(sqlite, ownedQuestion.documentId)!;
    const emptyQuestionNumbers = (sqlite.prepare("SELECT id, number, stem FROM questions WHERE document_id = ?").all(ownedQuestion.documentId) as Array<{ id: string; number: string; stem: string }>)
      .filter(question => !(question.id === questionId ? payload.stem : question.stem).trim()).map(question => question.id === questionId ? payload.number : question.number);
    const nextNumbers = (sqlite.prepare("SELECT id, number, stem FROM questions WHERE document_id = ?").all(ownedQuestion.documentId) as Array<{ id: string; number: string; stem: string }>)
      .map((question) => question.id === questionId ? payload.number : question.number);
    const missingQuestionNumbers = missingPositiveNumbers(nextNumbers);
    const invalidQuestionNumbers = nextNumbers.filter((number) => !isValidQuestionNumber(number));
    const reviewIntegrity = { ...integrity, missingQuestionNumbers, invalidQuestionNumbers, emptyQuestionNumbers, questionsComplete: nextNumbers.length > 0 && missingQuestionNumbers.length === 0 && invalidQuestionNumbers.length === 0 && emptyQuestionNumbers.length === 0 };
    reviewIntegrity.reviewReady = reviewIntegrity.pagesComplete && reviewIntegrity.questionsComplete;
    if (!reviewIntegrity.reviewReady) return result({ error: integrityError(reviewIntegrity) }, { status: 409 });
  }
  const tagNames = Array.from(new Set(payload.tags.map((tag) => tag.trim()).filter(Boolean)));
  const allowedTags = new Set((await getTagCatalog(ownerId, ownedQuestion.subject || "数学", stageFromGrade(ownedQuestion.grade))).map((item) => item.name));
  const unknownTags = tagNames.filter((tag) => !allowedTags.has(tag));
  if (unknownTags.length) return result({ error: `请先把标签加入当前学科标签库：${unknownTags.join("、")}` }, { status: 400 });
  const requestedRegions = payload.regions ?? [];
  const preparedRegions: Array<{ page: number; pageId: string; bbox: BoundingBox; position: number }> = [];
  try {
    for (const region of requestedRegions) {
      if (preparedRegions.some((candidate) => candidate.page === region.page)) continue;
      const page = sqlite.prepare(
        "SELECT id FROM pages WHERE document_id = ? AND page_number = ?",
      ).get(ownedQuestion.documentId, region.page) as { id: string } | undefined;
      if (!page) throw new Error(`找不到题目范围对应的第 ${region.page} 页原图`);
      preparedRegions.push({ page: region.page, pageId: page.id, bbox: safeBox(region.bbox), position: preparedRegions.length });
    }
  } catch (error) {
    return result({ error: error instanceof Error ? error.message : "题目页面范围无效" }, { status: 422 });
  }
  const primaryRegion = preparedRegions[0] ?? { page: payload.page, bbox: safeBox(payload.bbox) };
  const previousAssets = sqlite.prepare(
    `SELECT id, page_id AS pageId, source_key AS sourceKey, crop_key AS cropKey,
            generated_kind AS generatedKind
       FROM question_assets WHERE question_id = ?`,
  ).all(questionId) as Array<{ id: string; pageId: string | null; sourceKey: string | null; cropKey: string | null; generatedKind: string | null }>;

  const preparedAssets: Array<{
    asset: Question["assets"][number];
    box: BoundingBox;
    pageId: string | null;
    sourceKey: string;
    cropKey: string;
    position: number;
    generatedKind?: string | null;
  }> = [];
  try {
    for (const [position, asset] of payload.assets.entries()) {
      const box = safeBox(asset.bbox);
      // 3D 生成图不是原卷裁切：保留已生成的 PNG 与脚本，不能按页码重新裁。
      const generated = previousAssets.find((candidate) => candidate.id === asset.id && candidate.generatedKind);
      if (generated?.cropKey) {
        preparedAssets.push({ asset, box, pageId: null, sourceKey: generated.sourceKey ?? generated.cropKey,
          cropKey: generated.cropKey, position, generatedKind: generated.generatedKind });
        continue;
      }
      const page = sqlite.prepare(
        `SELECT id, storage_key AS storageKey FROM pages WHERE document_id = ? AND page_number = ?`,
      ).get(ownedQuestion.documentId, asset.page) as { id: string; storageKey: string } | undefined;
      if (!page) throw new Error(`找不到${asset.role === "answer" ? "答案图" : "题图"}对应的第 ${asset.page} 页原图`);
      const sourceBytes = await getFile(page.storageKey);
      const image = sharp(sourceBytes, { failOn: "error" });
      const metadata = await image.metadata();
      if (!metadata.width || !metadata.height) throw new Error(`无法读取第 ${asset.page} 页图像尺寸`);
      const left = Math.min(metadata.width - 1, Math.max(0, Math.floor(metadata.width * box.x / 100)));
      const top = Math.min(metadata.height - 1, Math.max(0, Math.floor(metadata.height * box.y / 100)));
      const width = Math.max(1, Math.min(metadata.width - left, Math.round(metadata.width * box.width / 100)));
      const height = Math.max(1, Math.min(metadata.height - top, Math.round(metadata.height * box.height / 100)));
      const cropBytes = await image.extract({ left, top, width, height }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
      const cropKey = `documents/${ownedQuestion.documentId}/crops/${questionId}/${asset.id}-${crypto.randomUUID()}.jpg`;
      await putFile(cropKey, cropBytes);
      preparedAssets.push({ asset, box, pageId: page.id, sourceKey: page.storageKey, cropKey, position, generatedKind: null });
    }
  } catch (error) {
    await Promise.allSettled(preparedAssets.map((prepared) => deleteFile(prepared.cropKey)));
    return result({ error: error instanceof Error ? error.message : "题图裁剪失败" }, { status: 422 });
  }

  const timestamp = now();
  let reviewAfterSave = false;
  try {
    sqliteTransaction((transaction) => {
      const currentDocument = transaction.prepare(
        `SELECT d.source_removed_at AS sourceRemovedAt FROM questions q
          JOIN documents d ON d.id = q.document_id WHERE q.id = ? AND d.owner_id = ?`,
      ).get(questionId, ownerId) as { sourceRemovedAt: string | null } | undefined;
      if (!currentDocument || currentDocument.sourceRemovedAt) {
        throw new QuestionIntegrityError("原试卷已删除或题目已不存在，不能保存本次修改");
      }
      const before = loadQuestionForAiReview(ownerId, questionId)?.question;
      const reviewEnabled = automaticAiReviewEnabled(ownerId);
      if (!reviewEnabled) {
        payload.needsHumanReview = false;
        if (payload.status !== "approved") payload.status = "pending";
      }
      // The client cannot author an AI verdict. Invalidate only when audited content changes.
      if (before?.aiReview && questionReviewContentKey(before) !== questionReviewContentKey({ ...payload,
        page: primaryRegion.page, assets: preparedAssets.map(({ asset, box }) => ({ ...asset, bbox: box })) })) {
        reviewAfterSave = payload.status !== "approved" && reviewEnabled;
        const nextReview = { ...before.aiReview, mode: "saved_content_v1", categories: [], status: reviewAfterSave ? "pending" : "stale",
          token: crypto.randomUUID(), startedAt: new Date().toISOString(), reviewedAt: undefined, traceId: undefined, error: undefined };
        transaction.prepare("UPDATE questions SET ai_review_json=? WHERE id=?").run(JSON.stringify(nextReview), questionId);
      }
      const issues = transaction.prepare("SELECT status AS currentStatus, missing_images_json AS issues, extraction_issues_json AS extractionIssues, confidence, needs_human_review AS needsHumanReview FROM questions WHERE id=?").get(questionId) as { currentStatus: string; issues: string; extractionIssues: string; confidence: number; needsHumanReview: number };
      const alreadyApproved = issues.currentStatus === "approved" && payload.status === "approved";
      if (reviewEnabled && !alreadyApproved && issues.extractionIssues !== "[]" && payload.extractionIssuesResolved !== true) {
        if (payload.status === "approved") throw new QuestionIntegrityError("本题仍有识别异常，请对照原卷修正并标记已核对后再入库");
        payload.needsHumanReview = true;
        payload.status = "needs_attention";
      }
      if (payload.extractionIssuesResolved === true) transaction.prepare("UPDATE questions SET extraction_issues_json='[]' WHERE id=?").run(questionId);
      if (reviewEnabled && issues.needsHumanReview && payload.status !== "approved") {
        payload.needsHumanReview = true;
        payload.status = "needs_attention";
      }
      if (reviewAfterSave) {
        payload.needsHumanReview = true;
        payload.status = "needs_attention";
      }
      // A stale open editor must not restore a score already lowered by an AI defect report.
      payload.confidence = extractionConfidence(issues.needsHumanReview ? Math.min(payload.confidence, issues.confidence) : payload.confidence,
        { needsHumanReview: payload.needsHumanReview, missingImages: issues.issues !== "[]" && payload.imageIssuesResolved !== true });
      if (reviewEnabled && !alreadyApproved && issues.issues !== "[]" && payload.imageIssuesResolved !== true) {
        if (payload.status === "approved") throw new QuestionIntegrityError("本题仍有缺图反馈，请补图或确认无需图片后标记已处理，再审核通过");
        payload.needsHumanReview = true;
        payload.status = "needs_attention";
      }
      if (payload.imageIssuesResolved === true) transaction.prepare("UPDATE questions SET missing_images_json='[]' WHERE id=?").run(questionId);
      if (payload.status === "approved") {
        const integrity = getDocumentIntegrity(transaction, ownedQuestion.documentId)!;
        const emptyQuestionNumbers = (transaction.prepare("SELECT id, number, stem FROM questions WHERE document_id = ?").all(ownedQuestion.documentId) as Array<{ id: string; number: string; stem: string }>)
          .filter(question => !(question.id === questionId ? payload.stem : question.stem).trim()).map(question => question.id === questionId ? payload.number : question.number);
        const nextNumbers = (transaction.prepare(
          "SELECT id, number, stem FROM questions WHERE document_id = ?",
        ).all(ownedQuestion.documentId) as Array<{ id: string; number: string; stem: string }>)
          .map((question) => question.id === questionId ? payload.number : question.number);
        const missingQuestionNumbers = missingPositiveNumbers(nextNumbers);
        const invalidQuestionNumbers = nextNumbers.filter((number) => !isValidQuestionNumber(number));
        const reviewIntegrity = {
          ...integrity,
          missingQuestionNumbers,
          invalidQuestionNumbers,
          emptyQuestionNumbers, questionsComplete: nextNumbers.length > 0 && missingQuestionNumbers.length === 0 && invalidQuestionNumbers.length === 0 && emptyQuestionNumbers.length === 0,
        };
        reviewIntegrity.reviewReady = reviewIntegrity.pagesComplete && reviewIntegrity.questionsComplete;
        if (!reviewIntegrity.reviewReady) throw new QuestionIntegrityError(integrityError(reviewIntegrity));
      }
      const difficultyToSave = Object.prototype.hasOwnProperty.call(value, "difficulty") ? normalizeDifficulty(value.difficulty) : undefined;
      if (difficultyToSave !== undefined) {
        transaction.prepare(
          `UPDATE questions SET number = ?, type = ?, stem = ?, options_json = ?, answer = ?, analysis = ?,
             difficulty = ?, page_number = ?, bbox_json = ?, status = ?, needs_human_review = ?, confidence = ?, score = ?, content_hash = NULL, updated_at = ? WHERE id = ?`,
        ).run(
          payload.number, payload.type, payload.stem, JSON.stringify(payload.options ?? []), payload.answer,
          payload.analysis, difficultyToSave, primaryRegion.page, JSON.stringify(primaryRegion.bbox), payload.status,
          payload.status === "approved" || payload.needsHumanReview === false ? 0 : 1,
          payload.confidence, 0, timestamp, questionId,
        );
      } else {
        transaction.prepare(
          `UPDATE questions SET number = ?, type = ?, stem = ?, options_json = ?, answer = ?, analysis = ?,
             page_number = ?, bbox_json = ?, status = ?, needs_human_review = ?, confidence = ?, score = ?, content_hash = NULL, updated_at = ? WHERE id = ?`,
        ).run(
          payload.number, payload.type, payload.stem, JSON.stringify(payload.options ?? []), payload.answer,
          payload.analysis, primaryRegion.page, JSON.stringify(primaryRegion.bbox), payload.status,
          payload.status === "approved" || payload.needsHumanReview === false ? 0 : 1,
          payload.confidence, 0, timestamp, questionId,
        );
      }
      transaction.prepare("DELETE FROM question_regions WHERE question_id = ?").run(questionId);
      for (const region of preparedRegions) {
        transaction.prepare(
          `INSERT INTO question_regions (id, question_id, page_id, page_number, bbox_json, position, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(crypto.randomUUID(), questionId, region.pageId, region.page, JSON.stringify(region.bbox), region.position, timestamp);
      }
      for (const prepared of preparedAssets) {
        transaction.prepare(
          `INSERT INTO question_assets
            (id, question_id, page_id, kind, role, label, source_key, crop_key, bbox_json, position, created_at, generated_kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET page_id = excluded.page_id, kind = excluded.kind,
             role = excluded.role, label = excluded.label, source_key = excluded.source_key, crop_key = excluded.crop_key,
             bbox_json = excluded.bbox_json, position = excluded.position, generated_kind = excluded.generated_kind`,
        ).run(
          prepared.asset.id, questionId, prepared.pageId, prepared.asset.kind,
          prepared.asset.role === "answer" ? "answer" : "question", prepared.asset.label,
          prepared.sourceKey, prepared.cropKey, JSON.stringify(prepared.box), prepared.position, timestamp,
          prepared.generatedKind ?? null,
        );
      }
      if (preparedAssets.length) {
        transaction.prepare(
          `DELETE FROM question_assets WHERE question_id = ? AND id NOT IN (${preparedAssets.map(() => "?").join(",")})`,
        ).run(questionId, ...preparedAssets.map((prepared) => prepared.asset.id));
      } else {
        transaction.prepare("DELETE FROM question_assets WHERE question_id = ?").run(questionId);
      }
      transaction.prepare("DELETE FROM question_tags WHERE question_id = ?").run(questionId);
      for (const name of tagNames) {
        transaction.prepare("INSERT OR IGNORE INTO tags (id, name, created_at) VALUES (?, ?, ?)").run(crypto.randomUUID(), name, timestamp);
        transaction.prepare(
          "INSERT OR IGNORE INTO question_tags (question_id, tag_id) SELECT ?, id FROM tags WHERE name = ?",
        ).run(questionId, name);
      }
      transaction.prepare(
        `UPDATE documents SET status = CASE
           WHEN page_count > 0
             AND (SELECT COUNT(*) FROM extraction_runs WHERE document_id = documents.id AND status = 'complete') >= page_count
             AND EXISTS (SELECT 1 FROM questions WHERE document_id = documents.id)
             AND NOT EXISTS (SELECT 1 FROM questions WHERE document_id = documents.id AND status <> 'approved')
           THEN 'complete'
           WHEN (SELECT COUNT(*) FROM extraction_runs WHERE document_id = documents.id AND status = 'complete') >= page_count
           THEN 'reviewing'
           ELSE 'extracting'
         END, updated_at = ? WHERE id = ?`,
      ).run(timestamp, ownedQuestion.documentId);
    });
  } catch (error) {
    await Promise.allSettled(preparedAssets.map((prepared) => deleteFile(prepared.cropKey)));
    const duplicateNumber = typeof error === "object" && error !== null && "code" in error
      && String(error.code).includes("SQLITE_CONSTRAINT_UNIQUE");
    const integrityConflict = error instanceof QuestionIntegrityError;
    return result(
      { error: duplicateNumber ? `题号 ${payload.number} 已存在，请使用唯一题号` : error instanceof Error ? error.message : "题目保存失败" },
      { status: duplicateNumber || integrityConflict ? 409 : 500 },
    );
  }
  const retainedCropKeys = new Set(preparedAssets.map((prepared) => prepared.cropKey));
  await Promise.allSettled(previousAssets.filter((asset) => asset.cropKey && !retainedCropKeys.has(asset.cropKey)).map((asset) => deleteFile(asset.cropKey!)));

  if (reviewAfterSave) {
    const saved = loadQuestionForAiReview(ownerId, questionId);
    if (saved && !saved.sourceRemovedAt) await reviewExtractedQuestion({ ownerId, documentId: saved.documentId, question: saved.question });
  }
  const savedReview = loadQuestionForAiReview(ownerId, questionId)?.question;

  return result({
    question: {
      ...payload,
      aiReview: savedReview?.aiReview ?? null,
      status: savedReview?.status ?? payload.status,
      imageIssuesResolved: false,
      extractionIssuesResolved: false,
      extractionIssues: JSON.parse((sqlite.prepare("SELECT extraction_issues_json AS issues FROM questions WHERE id=?").get(questionId) as { issues: string }).issues),
      missingImages: JSON.parse((sqlite.prepare("SELECT missing_images_json AS issues FROM questions WHERE id=?").get(questionId) as { issues: string }).issues),
      needsHumanReview: savedReview?.needsHumanReview ?? (payload.status === "approved" ? false : payload.needsHumanReview),
      page: primaryRegion.page,
      bbox: primaryRegion.bbox,
      regions: preparedRegions.map((region) => ({ page: region.page, bbox: region.bbox })),
      assets: preparedAssets.map(({ asset, box, sourceKey, cropKey }) => ({
        ...asset,
        bbox: box,
        sourceKey,
        cropKey,
        url: "/api/files/" + cropKey.split("/").map(encodeURIComponent).join("/"),
      })),
    },
    saved: true,
  });
}

/**
 * 题库内轻量编辑：仅更新题型、题干、选项、答案、解析与标签，不依赖原卷文件或页码裁图。
 * 适用于原卷已删除的保留题目、AI 变式题、共享包导入题，以及题库内快速订正。
 */
export async function patchQuestion(ownerId: string, questionId: string, value: Record<string, unknown>) {
  await ensureDatabase();
  const validationError = validateQuestionPatchPayload(value);
  if (validationError) return result({ error: validationError }, { status: 400 });
  const sqlite = getSqlite();

  if (isTeacherNoteOnlyPatch(value)) {
    const owned = sqlite.prepare(
      `SELECT q.id FROM questions q JOIN documents d ON d.id = q.document_id WHERE q.id = ? AND d.owner_id = ?`,
    ).get(questionId, ownerId) as { id: string } | undefined;
    if (!owned) return result({ error: "题目不存在" }, { status: 404 });
    const teacherNote = typeof value.teacherNote === "string" ? value.teacherNote.trim() : "";
    sqlite.prepare("UPDATE questions SET teacher_note = ?, updated_at = ? WHERE id = ?").run(teacherNote, now(), questionId);
    return result({ question: { id: questionId, teacherNote }, saved: true });
  }

  const payload = asQuestionPatchPayload(value);
  const ownedQuestion = sqlite.prepare(
    `SELECT q.id, q.document_id AS documentId, q.options_json AS optionsJson, q.difficulty, COALESCE(q.teacher_note, '') AS teacherNote, d.subject, d.grade
       FROM questions q
       JOIN documents d ON d.id = q.document_id
      WHERE q.id = ? AND d.owner_id = ?`,
  ).get(questionId, ownerId) as { id: string; documentId: string; optionsJson: string; difficulty: string | null; teacherNote: string; subject: string | null; grade: string | null } | undefined;
  if (!ownedQuestion) return result({ error: "题目不存在" }, { status: 404 });

  let nextTags: string[] | null = null;
  if (payload.tags !== undefined) {
    const tagNames = Array.from(new Set(payload.tags.map((tag) => tag.trim()).filter(Boolean)));
    const existingTags = (sqlite.prepare(
      "SELECT t.name FROM question_tags qt JOIN tags t ON t.id = qt.tag_id WHERE qt.question_id = ?",
    ).all(questionId) as Array<{ name: string }>).map((row) => row.name);
    const catalogTags = (await getTagCatalog(ownerId, ownedQuestion.subject || "数学", stageFromGrade(ownedQuestion.grade))).map((item) => item.name);
    const allowedTags = new Set([...catalogTags, ...existingTags]);
    const unknownTags = tagNames.filter((tag) => !allowedTags.has(tag));
    if (unknownTags.length) return result({ error: `请先把标签加入当前学科标签库：${unknownTags.join("、")}` }, { status: 400 });
    nextTags = tagNames;
  }

  let nextOptions: Array<{ key: string; content: string }>;
  if (payload.options !== undefined) {
    nextOptions = payload.options;
  } else {
    try {
      const parsed = JSON.parse(ownedQuestion.optionsJson);
      nextOptions = Array.isArray(parsed) ? parsed : [];
    } catch {
      nextOptions = [];
    }
  }

  const nextDifficulty = payload.hasDifficulty ? (payload.difficulty ?? null) : normalizeDifficulty(ownedQuestion.difficulty);
  const nextTeacherNote = payload.hasTeacherNote ? (payload.teacherNote ?? "") : ownedQuestion.teacherNote;

  const timestamp = now();
  try {
    sqliteTransaction((transaction) => {
      const stillExists = transaction.prepare(
        "SELECT q.id FROM questions q JOIN documents d ON d.id = q.document_id WHERE q.id = ? AND d.owner_id = ?",
      ).get(questionId, ownerId);
      if (!stillExists) throw new QuestionIntegrityError("题目已不存在");
      transaction.prepare(
        `UPDATE questions
            SET type = ?, stem = ?, options_json = ?, answer = ?, analysis = ?, difficulty = ?, teacher_note = ?, content_hash = NULL, updated_at = ?
          WHERE id = ?`,
      ).run(payload.type, payload.stem, JSON.stringify(nextOptions), payload.answer, payload.analysis, nextDifficulty, nextTeacherNote, timestamp, questionId);

      if (nextTags !== null) {
        transaction.prepare("DELETE FROM question_tags WHERE question_id = ?").run(questionId);
        for (const name of nextTags) {
          transaction.prepare("INSERT OR IGNORE INTO tags (id, name, created_at) VALUES (?, ?, ?)").run(crypto.randomUUID(), name, timestamp);
          transaction.prepare(
            "INSERT OR IGNORE INTO question_tags (question_id, tag_id) SELECT ?, id FROM tags WHERE name = ?",
          ).run(questionId, name);
        }
      }
    });
  } catch (error) {
    const status = error instanceof QuestionIntegrityError ? 404 : 500;
    return result({ error: error instanceof Error ? error.message : "题目保存失败" }, { status });
  }

  const savedTags = nextTags ?? (sqlite.prepare(
    "SELECT t.name FROM question_tags qt JOIN tags t ON t.id = qt.tag_id WHERE qt.question_id = ? ORDER BY t.name",
  ).all(questionId) as Array<{ name: string }>).map((row) => row.name);

  return result({
    question: {
      id: questionId,
      type: payload.type,
      stem: payload.stem,
      options: nextOptions,
      answer: payload.answer,
      analysis: payload.analysis,
      difficulty: nextDifficulty,
      teacherNote: nextTeacherNote,
      tags: savedTags,
    },
    saved: true,
  });
}

/**
 * 随手录单题：不走整卷上传，支持手打或粘贴截图直接入库。
 * 自动归入同 (ownerId, subject, grade, sourceLabel) 的 manual 来源文档，不污染工作台与试卷库。
 */
export async function createManualQuestion(ownerId: string, value: Record<string, unknown>) {
  await ensureDatabase();
  const validationError = validateManualQuestionPayload(value);
  if (validationError) return result({ error: validationError }, { status: 400 });
  const payload = asManualQuestionPayload(value);
  const sqlite = getSqlite();

  const tagNames = Array.from(new Set(payload.tags.map((tag) => tag.trim()).filter(Boolean)));
  const stage = stageFromGrade(payload.grade);
  const allowedTags = new Set((await getTagCatalog(ownerId, payload.subject, stage)).map((item) => item.name));
  const unknownTags = tagNames.filter((tag) => !allowedTags.has(tag));
  if (unknownTags.length) {
    // 随手录单题时如含新标签，自动加入当前学科自定义标签库，避免打断老师录题
    const ts = now();
    for (const tag of unknownTags) {
      sqlite.prepare(
        "INSERT OR IGNORE INTO tag_catalog (id, owner_id, subject, stage, name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(crypto.randomUUID(), ownerId, payload.subject, stage, tag, ts);
    }
  }

  const docName = payload.sourceLabel || `随手录单题 · ${payload.grade}`;
  let uploadedImageKey: string | null = null;
  let assetId: string | null = null;
  const questionId = crypto.randomUUID();
  const timestamp = now();

  try {
    if (payload.imageDataUrl) {
      const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(payload.imageDataUrl);
      if (!match) return result({ error: "题图数据格式无效" }, { status: 400 });
      const rawBytes = Buffer.from(match[2], "base64");
      const pngBytes = await sharp(rawBytes, { failOn: "error" }).rotate().png({ compressionLevel: 8 }).toBuffer();
      assetId = crypto.randomUUID();
      uploadedImageKey = `manual-questions/${ownerId}/${questionId}/${assetId}.png`;
      await putFile(uploadedImageKey, pngBytes);
    }

    const docId = sqliteTransaction((transaction) => {
      const existing = transaction.prepare(
        `SELECT id FROM documents
          WHERE owner_id = ? AND source_kind = 'imported' AND mime_type = 'application/x-jianti-manual' AND name = ?
            AND COALESCE(subject, '数学') = ? AND COALESCE(grade, '') = ?
            AND source_removed_at IS NULL
          ORDER BY created_at DESC LIMIT 1`,
      ).get(ownerId, docName, payload.subject, payload.grade) as { id: string } | undefined;

      let targetDocId = existing?.id;
      if (!targetDocId) {
        targetDocId = crypto.randomUUID();
        transaction.prepare(
          `INSERT INTO documents
             (id, owner_id, name, source_kind, mime_type, status, page_count, subject, grade, source_role, created_at, updated_at)
           VALUES (?, ?, ?, 'imported', 'application/x-jianti-manual', 'complete', 0, ?, ?, 'paper', ?, ?)`,
        ).run(targetDocId, ownerId, docName, payload.subject, payload.grade, timestamp, timestamp);
      } else {
        transaction.prepare("UPDATE documents SET updated_at = ? WHERE id = ?").run(timestamp, targetDocId);
      }

      const maxNumRow = transaction.prepare(
        "SELECT COALESCE(MAX(CAST(number AS INTEGER)), 0) AS maxNum FROM questions WHERE document_id = ?",
      ).get(targetDocId) as { maxNum: number };
      const nextNumber = String((maxNumRow?.maxNum ?? 0) + 1);

      transaction.prepare(
        `INSERT INTO questions
           (id, document_id, number, type, stem, options_json, answer, analysis, difficulty, teacher_note, page_number, bbox_json,
            status, needs_human_review, confidence, score, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '{"x":0,"y":0,"width":100,"height":100}', 'approved', 0, 1, 0, ?, ?)`,
      ).run(
        questionId, targetDocId, nextNumber, payload.type, payload.stem,
        JSON.stringify(payload.options), payload.answer, payload.analysis, payload.difficulty, payload.teacherNote,
        timestamp, timestamp,
      );

      if (uploadedImageKey && assetId) {
        transaction.prepare(
          `INSERT INTO question_assets
             (id, question_id, page_id, kind, role, label, source_key, crop_key, bbox_json, position, created_at, generated_kind)
           VALUES (?, ?, NULL, 'figure', 'question', ?, ?, ?, '{"x":0,"y":0,"width":100,"height":100}', 0, ?, 'crop')`,
        ).run(assetId, questionId, payload.imageLabel || "粘贴题图", uploadedImageKey, uploadedImageKey, timestamp);
      }

      for (const name of tagNames) {
        transaction.prepare("INSERT OR IGNORE INTO tags (id, name, created_at) VALUES (?, ?, ?)").run(crypto.randomUUID(), name, timestamp);
        transaction.prepare(
          "INSERT OR IGNORE INTO question_tags (question_id, tag_id) SELECT ?, id FROM tags WHERE name = ?",
        ).run(questionId, name);
      }
      return targetDocId;
    });

    const [created] = await getApprovedQuestions(ownerId, [questionId]);
    return result({ question: created, documentId: docId, created: true }, { status: 201 });
  } catch (error) {
    if (uploadedImageKey) await deleteFile(uploadedImageKey).catch(() => undefined);
    return result({ error: error instanceof Error ? error.message : "单题录入失败" }, { status: 500 });
  }
}
