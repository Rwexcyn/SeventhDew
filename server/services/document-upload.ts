import type { EducationScope } from "../../lib/education-scope";
import { result } from "../core/result";
import { getDb, getSqlite, sqliteTransaction } from "../../db";
import { and, eq } from "drizzle-orm";
import { ensureDatabase } from "../../db/bootstrap";
import { documents } from "../../db/schema";
import { now } from "../../lib/server";
import { deleteFile, putFile } from "../../lib/file-storage";
import { findReusableDocument, resolveUploadDestination } from "../../lib/document-upload";
import { stageFromGrade } from "../../lib/education-taxonomy";
import { enqueueDocumentPreparation, processorConfigured } from "./document-preparation";
import { uploadMetadataSchema } from "../../lib/api-contracts";
import { DOC_MIME, DOCX_MIME, MAX_WORD_BYTES } from "../../lib/word-mime";
import { nameImportedDocument } from "./document-naming";
import { randomUUID } from "node:crypto";
import { classifyDocumentName, paperSetName, paperTitleKey, yearFromTitle } from "../../lib/paper-pairing";


const maxOriginalBytes = 100 * 1024 * 1024;
const acceptedExtensions = [".pdf", ".docx", ".doc"];

/**
 * 按年份找（没有则建）文件夹，返回 folder id。年份文件夹统一挂在根（parent_id IS NULL）。
 * 必须按「科目 + 学段」查找/创建：以前写死 middle，导致高中原卷落进初中的年份文件夹，
 * 高中范围下看不到文件夹、也移不进去（2026-12-09 修复）。
 */
function resolveYearFolder(ownerId: string, folderName: string, subject: string, stage: string): string {
  const existing = getSqlite().prepare(
    "SELECT id FROM paper_folders WHERE owner_id = ? AND parent_id IS NULL AND name = ? COLLATE NOCASE AND subject = ? AND stage = ? LIMIT 1",
  ).get(ownerId, folderName, subject || "数学", stage) as { id: string } | undefined;
  if (existing) return existing.id;
  const id = randomUUID();
  const timestamp = now();
  getSqlite().prepare(
    "INSERT INTO paper_folders (id, owner_id, parent_id, name, created_at, updated_at, subject, stage) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)",
  ).run(id, ownerId, folderName, timestamp, timestamp, subject || "数学", stage);
  return id;
}

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}


export async function uploadDocument(ownerId: string, form: FormData, targetScope?: EducationScope) {
  await ensureDatabase();
  const raw = form.get("file");
  if (!(raw instanceof File)) return result({ error: "缺少文件" }, { status: 400 });
  // 浏览器「选择文件夹」上传时，文件名可能带着目录前缀（形如「文件夹/试卷.docx」）。
  // 这里统一剥成纯文件名：否则会存成奇怪的名字、扩展名也可能被截坏，
  // 后面的卷名归一化、原卷/解析配对都会跟着出错。
  const baseName = raw.name.split(/[\\/]/).pop()?.trim() || raw.name;
  const file = baseName === raw.name ? raw : new File([raw], baseName, { type: raw.type, lastModified: raw.lastModified });
  const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!acceptedExtensions.includes(extension)) return result({ error: "请选择 PDF 或 Word（.docx / .doc）试卷" }, { status: 415 });
  const isLegacyWord = extension === ".doc";
  const isWord = extension === ".docx" || isLegacyWord;
  if (isWord && file.size > MAX_WORD_BYTES) return result({ error: "单份 Word 文件不能超过 60 MB" }, { status: 413 });
  if (file.size > maxOriginalBytes) return result({ error: "原卷不能超过 100 MB" }, { status: 413 });
  if (file.name.length > 180) return result({ error: "文件名不能超过 180 字符" }, { status: 400 });
  const metadata: Record<string, unknown> = {};
  for (const key of ["subject", "grade", "sourceExamType", "sourceRegion", "sourceTextbook", "sourceSchool"]) metadata[key] = form.get(key) ?? "";
  const year = form.get("sourceYear");
  metadata.sourceYear = year === null || year === "" ? null : typeof year === "string" ? Number(year) : year;
  if (!uploadMetadataSchema.safeParse(metadata).success) return result({ error: "试卷信息格式无效或字段过长" }, { status: 400 });
  if (targetScope) {
    try {
      const destination = resolveUploadDestination(targetScope, { subject: metadata.subject, grade: metadata.grade });
      form.set("subject", destination.subject);
      form.set("grade", destination.grade);
    } catch (error) {
      return result({ error: error instanceof Error ? error.message : "导入目标无效" }, { status: 409 });
    }
  }
  const id = crypto.randomUUID();
  const createdAt = now();
  const originalKey = "documents/" + id + "/original/" + file.name.replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
  const pageCount = Number(form.get("pageCount") ?? 0);
  // Word papers are always read and typeset on the server.
  if (isWord && pageCount !== 0) return result({ error: "Word 试卷由服务器读取，不能附带浏览器分页" }, { status: 400 });
  if (isWord && !processorConfigured()) return result({ error: "导入 Word 需要后台文档处理服务，请使用 npm run local:python 启动", code: "processor_unavailable" }, { status: 503 });
  const prepare = processorConfigured() && pageCount === 0;
  const profileId = form.get("profileId");
  if (profileId !== null && (typeof profileId !== "string" || profileId.length > 100)) return result({ error: "模型编号格式无效" }, { status: 400 });
  const prepareExisting = async (documentId: string, status: string) => prepare && status !== "complete"
    ? enqueueDocumentPreparation(ownerId, documentId, profileId || undefined) : null;
  if (!Number.isInteger(pageCount) || pageCount < 0 || pageCount > 250) {
    return result({ error: "页数必须在 0 到 250 之间" }, { status: 400 });
  }
  const bytes = await file.arrayBuffer();
  const magic = new TextDecoder("latin1").decode(bytes.slice(0, 8));
  const validMagic = isLegacyWord ? magic === "\u00d0\u00cf\u0011\u00e0\u00a1\u00b1\u001a\u00e1"
    : isWord ? magic.startsWith("PK\u0003\u0004") : magic.startsWith("%PDF-");
  if (!validMagic) {
    return result({ error: isWord ? `文件扩展名是 ${extension}，但内容不是有效的 Word 文件` : "文件扩展名是 PDF，但内容不是有效的 PDF 文件" }, { status: 415 });
  }
  const checksum = hex(await crypto.subtle.digest("SHA-256", bytes));
  const scope = { subject: String(form.get("subject") ?? "") || "数学", stage: stageFromGrade(String(form.get("grade") ?? "")) };
  // A source-only deletion intentionally preserves its questions and checksum.
  // It must not hijack a later upload of the same PDF; that upload gets a new document.
  const existing = findReusableDocument(getSqlite(), ownerId, checksum, scope);
  if (existing) {
    // 内容相同就复用已有文档（不重复消耗识别算力）。套名/归入套仍按本次意愿更新；
    // 角色不再由上传界面指定，统一等套内识别完成后按内容判断。
    const reuseSetLabel = String(form.get("paperSetName") ?? "").trim().slice(0, 120);
    const reuseSetId = reuseSetLabel
      ? (getSqlite().prepare("SELECT id FROM paper_sets WHERE owner_id = ? AND name = ? LIMIT 1").get(ownerId, reuseSetLabel) as { id: string } | undefined)?.id ?? null
      : null;
    if (reuseSetId) {
      getSqlite().prepare(
        "UPDATE documents SET paper_set_id = COALESCE(?, paper_set_id), updated_at = ? WHERE id = ? AND owner_id = ?",
      ).run(reuseSetId, now(), existing.id, ownerId);
    }
    if (pageCount === 0) {
      const preparation = await prepareExisting(existing.id, existing.status);
      if (preparation && preparation.status >= 400) return preparation;
      return result({ id: existing.id, originalKey: existing.originalKey, pageCount: existing.pageCount, duplicate: true, resumed: existing.status !== "complete", status: existing.status, preparationQueued: Boolean(preparation) });
    }
    if (existing.status !== "complete") {
      await getDb().update(documents).set({
        pageCount,
        status: "extracting",
        subject: String(form.get("subject") ?? "") || null,
        grade: String(form.get("grade") ?? "") || null,
        sourceYear: Number(form.get("sourceYear")) || null,
        sourceExamType: String(form.get("sourceExamType") ?? "") || null,
        sourceRegion: String(form.get("sourceRegion") ?? "") || null,
        sourceTextbook: String(form.get("sourceTextbook") ?? "") || null,
        sourceSchool: String(form.get("sourceSchool") ?? "") || null,
        updatedAt: createdAt,
      }).where(and(eq(documents.id, existing.id), eq(documents.ownerId, ownerId)));
      return result({ id: existing.id, originalKey: existing.originalKey, pageCount, duplicate: true, resumed: true });
    }
    return result({ id: existing.id, originalKey: existing.originalKey, pageCount: existing.pageCount, duplicate: true, resumed: false });
  }
  await putFile(originalKey, bytes);
  try {
    const outcome = sqliteTransaction((transaction) => {
      const racedExisting = findReusableDocument(transaction, ownerId, checksum, scope);
      if (racedExisting) return { existing: racedExisting } as const;
      transaction.prepare(
        `INSERT INTO documents
          (id, owner_id, name, mime_type, original_key, status, page_count, subject, grade,
           source_year, source_exam_type, source_region, source_textbook, source_school, checksum, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id, ownerId, file.name, isLegacyWord ? DOC_MIME : isWord ? DOCX_MIME : "application/pdf", originalKey,
        pageCount > 0 ? "extracting" : "uploading", pageCount,
        String(form.get("subject") ?? "") || null,
        String(form.get("grade") ?? "") || null,
        Number(form.get("sourceYear")) || null,
        String(form.get("sourceExamType") ?? "") || null,
        String(form.get("sourceRegion") ?? "") || null,
        String(form.get("sourceTextbook") ?? "") || null,
        String(form.get("sourceSchool") ?? "") || null,
        checksum, createdAt, createdAt,
      );
      return { existing: null } as const;
    });
    if (outcome.existing) {
      await deleteFile(originalKey).catch(() => undefined);
      const preparation = await prepareExisting(outcome.existing.id, outcome.existing.status);
      if (preparation && preparation.status >= 400) return preparation;
      return result({
        id: outcome.existing.id,
        originalKey: outcome.existing.originalKey,
        pageCount: outcome.existing.pageCount,
        duplicate: true,
        resumed: outcome.existing.status !== "complete",
        status: outcome.existing.status,
        preparationQueued: Boolean(preparation),
      });
    }
  } catch (error) {
    await deleteFile(originalKey).catch(() => undefined);
    throw error;
  }
  const naming = await nameImportedDocument(ownerId, id, file.name);
  // 角色不再按文件名判断。
  //
  // 以前靠文件名里的「答案/解析」字样决定谁是原卷、谁是解析，问题是：
  //   · 文件名叫「XX全解析」但其实有完整题目，识别出来反而没被当原卷；
  //   · 「答案」「参考答案」「小题解析」写法五花八门，词典永远不全；
  //   · 名字写错一次，整条链路都跟着错。
  // 现在一律先当「未定」，等套内所有文件都识别完，再用「答案密度」判断
  // 哪份最适合提供答案（见 lib/set-recognition.ts 的 answernessOfDocument）。
  //
  // 上传阶段不再判角色：所有文档一律先当原卷，等套内识别完成后由 set-recognition
  // 按「答案密度」决定谁是解析。两种导入方式（手动组队 / 文件夹）都走这条链路。
  const setLabel = String(form.get("paperSetName") ?? "").trim().slice(0, 120);
  const rawSetMode = String(form.get("paperSetMode") ?? "").trim();
  const importMode = (rawSetMode === "folder" || rawSetMode === "declared") ? "folder" : null;
  // 组队信息落库：同名的套复用，否则新建；再把这份文档挂进套里
  let paperSetId: string | null = null;
  // 直接用选定的套（"归入已有套"），优先级高于按套名新建
  const chosenSetId = String(form.get("paperSetId") ?? "").trim();
  if (chosenSetId) {
    const owned = getSqlite().prepare("SELECT id FROM paper_sets WHERE id = ? AND owner_id = ? LIMIT 1").get(chosenSetId, ownerId) as { id: string } | undefined;
    if (owned) {
      paperSetId = owned.id;
      if (importMode === "folder") {
        getSqlite().prepare("UPDATE paper_sets SET import_mode = 'folder', updated_at = ? WHERE id = ? AND owner_id = ?").run(now(), owned.id, ownerId);
      }
    }
  }
  if (!paperSetId && setLabel) {
    const existing = getSqlite().prepare(
      "SELECT id FROM paper_sets WHERE owner_id = ? AND name = ? LIMIT 1",
    ).get(ownerId, setLabel) as { id: string } | undefined;
    paperSetId = existing?.id ?? randomUUID();
    // 即使套名是用户手填/前端预填的，也要按年份落到文件夹里（无年份归「未分年份」）
    const labelYear = yearFromTitle(setLabel) ?? yearFromTitle(naming.name || file.name);
    const labelFolder = resolveYearFolder(ownerId, labelYear ?? "未分年份", metadata.subject as string, stageFromGrade(metadata.grade as string));
    if (!existing) {
      getSqlite().prepare(
        "INSERT INTO paper_sets (id, owner_id, name, subject, grade, folder_id, import_mode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
      ).run(paperSetId, ownerId, setLabel, (metadata.subject as string) || null, (metadata.grade as string) || null, labelFolder, importMode ?? "auto", now(), now());
    } else {
      getSqlite().prepare(
        "UPDATE paper_sets SET folder_id = COALESCE(folder_id, ?), import_mode = CASE WHEN ? = 'folder' THEN 'folder' ELSE import_mode END, updated_at = ? WHERE id = ? AND owner_id = ?",
      ).run(labelFolder, importMode, now(), existing.id, ownerId);
    }
  }
  // 标题自动分组：没手动指定套时，按标题归一化 key 自动挂到同名套（或新建套）。
  // 这样「原卷」和「解析」即使分开导入，也会落到同一个套里。
  // 同时按标题年份自动分文件夹（如「2026」→ 2026 文件夹；无年份 → 未分年份）。
  if (!paperSetId) {
    const autoSetName = paperSetName(naming.name || file.name);
    const autoKey = paperTitleKey(naming.name || file.name);
    const candidates = getSqlite().prepare(
      "SELECT id, name FROM paper_sets WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200",
    ).all(ownerId) as Array<{ id: string; name: string }>;
    const matched = candidates.find((set) => paperTitleKey(set.name) === autoKey);
    // 按年份找/建文件夹
    const year = yearFromTitle(naming.name || file.name);
    const folderName = year ?? "未分年份";
    const folder = resolveYearFolder(ownerId, folderName, metadata.subject as string, stageFromGrade(metadata.grade as string));
    if (matched) {
      paperSetId = matched.id;
      // 补 folder_id（历史套可能没分文件夹）
      getSqlite().prepare("UPDATE paper_sets SET folder_id = COALESCE(folder_id, ?) WHERE id = ? AND owner_id = ?").run(folder, matched.id, ownerId);
    } else {
      paperSetId = randomUUID();
      getSqlite().prepare(
        "INSERT INTO paper_sets (id, owner_id, name, subject, grade, folder_id, import_mode, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
      ).run(paperSetId, ownerId, autoSetName.slice(0, 120), (metadata.subject as string) || null, (metadata.grade as string) || null, folder, importMode ?? "auto", now(), now());
    }
  }

  const rawExplicitRole = String(form.get("sourceRole") ?? "").trim();
  // 显式指定优先；自动模式下，明确的纯参考解答/参考答案直接标为「解析」，
  // 而「全解析 / 试题及参考解答」等合订版仍先按原卷落库（独立上传可出题，同套有配套纯原卷时再自动配对为解析）。
  const initialSourceRole = rawExplicitRole === "answer"
    ? "answer"
    : rawExplicitRole === "paper"
      ? "paper"
      : classifyDocumentName(naming.name || file.name) === "pure_answer"
        ? "answer"
        : "paper";
  getSqlite().prepare("UPDATE documents SET source_role = ?, paired_document_id = NULL, paper_set_id = COALESCE(?, paper_set_id) WHERE id = ? AND owner_id = ?")
    .run(initialSourceRole, paperSetId, id, ownerId);

  // 不再做「新原卷认领旧解析」：角色不再由文件名决定，谁是原卷要等套内全部识别完
  // 由 answerness 评分给出。配对关系统一由「按套识别」建立。
  getSqlite().prepare("UPDATE documents SET name=?,updated_at=? WHERE id=? AND owner_id=? AND name=?")
    .run(naming.name, now(), id, ownerId, file.name);
  const preparation = await prepareExisting(id, "uploading");
  if (preparation && preparation.status >= 400) return preparation;
  return result({ id, originalKey, pageCount, checksum, duplicate: false, preparationQueued: Boolean(preparation), name: naming.name, namingWarning: naming.namingWarning }, { status: 201 });
}
