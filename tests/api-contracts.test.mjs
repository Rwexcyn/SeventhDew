import test from "node:test";
import assert from "node:assert/strict";
import { extractionInputSchema, uploadResponseSchema, progressResponseSchema, uploadMetadataSchema } from "../lib/api-contracts.ts";
import { MAX_IMPORT_BATCH_SIZE, parseProgressResponse, parseUploadResponse } from "../lib/client-contracts.ts";
import { MAX_IMPORT_BATCH_SIZE as SERVER_BATCH_SIZE } from "../lib/import-paper-name.ts";

test("API contracts reject missing IDs, owner spoofing fields, and invalid progress shape", () => {
  assert.equal(extractionInputSchema.safeParse({ documentId: "", ownerId: "someone" }).success, false);
  assert.equal(extractionInputSchema.safeParse({ documentId: "id", ownerId: "someone" }).success, false);
  assert.equal(uploadResponseSchema.safeParse({ id: 42 }).success, false);
  assert.equal(progressResponseSchema.safeParse({ document: null, pages: null }).success, false);
  assert.equal(uploadMetadataSchema.safeParse({ subject: {}, grade: "", sourceExamType: "", sourceRegion: "", sourceTextbook: "", sourceSchool: "", sourceYear: NaN }).success, false);
});

test("zero-dependency client contracts match server Zod contracts on valid and invalid payloads", () => {
  assert.equal(MAX_IMPORT_BATCH_SIZE, SERVER_BATCH_SIZE);

  const validUpload = { id: "doc-1", status: "uploading", pageCount: 6, preparationQueued: true, extraField: 123 };
  assert.deepEqual(parseUploadResponse(validUpload), uploadResponseSchema.parse(validUpload));
  assert.throws(() => parseUploadResponse({ id: 42 }));
  assert.throws(() => parseUploadResponse({ id: "" }));
  assert.throws(() => parseUploadResponse({ id: "doc-1", pageCount: 999 }));

  const validProgress = {
    document: { id: "doc-1", status: "extracting", pageCount: 4, error: null, custom: "kept" },
    job: { status: "processing", nextAttemptAt: null, lastError: null },
    recognition: {
      questionTotal: 20,
      completedQuestionNumbers: ["1", "2", "15"],
      completedQuestionCount: 3,
      percent: 15,
      phase: "extracting",
      lastEventAt: "2026-12-26T00:00:00.000Z",
      message: "识别中",
    },
    pages: [
      {
        pageId: "p-1",
        pageNumber: 1,
        imageUrl: "/api/files/p1.jpg",
        width: 1200,
        height: 1600,
        status: "complete",
        attempt: 1,
        error: null,
      },
    ],
    processorAvailable: true,
    preparation: { status: "complete", completedPages: 4, lastError: null, nextAttemptAt: null },
  };
  assert.deepEqual(parseProgressResponse(validProgress), progressResponseSchema.parse(validProgress));
  assert.throws(() => parseProgressResponse({ document: null, pages: null }));
  assert.throws(() => parseProgressResponse({ ...validProgress, recognition: { ...validProgress.recognition, completedQuestionNumbers: ["0"] } }));
});
