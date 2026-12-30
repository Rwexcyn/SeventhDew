import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { getSqlite, prepareCached } from "../../../../../db";
import { ensureDatabase } from "../../../../../db/bootstrap";
import { contentTypeForKey, getFile, resolveStorageKey, statFile } from "../../../../../lib/file-storage";
import { requestOwner } from "../../../../../lib/server";

const STREAM_THRESHOLD_BYTES = 256 * 1024;

export async function GET(request: Request, context: { params: Promise<{ key: string[] }> }) {
  const { key } = await context.params;
  if (!key.length) return new Response("Not found", { status: 404 });
  await ensureDatabase();
  const ownerId = requestOwner(request);
  const storageKey = key.join("/");
  const sqlite = getSqlite();
  let authorized = false;
  if (key[0] === "documents" && key[1]) {
    authorized = Boolean(
      prepareCached(sqlite, "SELECT 1 FROM documents WHERE id = ? AND owner_id = ? LIMIT 1").get(key[1], ownerId),
    );
  } else if (key[0] === "imports" && key[1] && key[2]) {
    authorized = Boolean(
      prepareCached(
        sqlite,
        `SELECT 1 FROM question_assets qa
          JOIN questions q ON q.id = qa.question_id
          JOIN documents d ON d.id = q.document_id
         WHERE qa.crop_key = ? AND d.owner_id = ? LIMIT 1`,
      ).get(storageKey, ownerId),
    );
  } else if (key[0] === "teaching-skills") {
    authorized = Boolean(
      prepareCached(sqlite, "SELECT 1 FROM teaching_skills WHERE sample_key = ? AND owner_id = ? LIMIT 1").get(storageKey, ownerId),
    );
  }
  if (!authorized) return new Response("Not found", { status: 404 });
  try {
    const stats = await statFile(storageKey);
    if (!stats.isFile()) return new Response("Not found", { status: 404 });
    const etag = `"${stats.size.toString(16)}-${Math.trunc(stats.mtimeMs).toString(16)}"`;
    const lastModified = stats.mtime.toUTCString();
    const isImmutable =
      key[0] === "imports" ||
      key[2] === "pages" ||
      /[0-9a-f]{8}-[0-9a-f]{4}/i.test(storageKey);
    const cacheControl = isImmutable
      ? "private, max-age=31536000, immutable"
      : "private, max-age=3600, must-revalidate";
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          etag,
          "last-modified": lastModified,
          "cache-control": cacheControl,
        },
      });
    }
    const headers = {
      "content-type": contentTypeForKey(storageKey),
      "content-length": String(stats.size),
      etag,
      "last-modified": lastModified,
      "cache-control": cacheControl,
      "x-content-type-options": "nosniff",
    };
    if (stats.size >= STREAM_THRESHOLD_BYTES) {
      const stream = Readable.toWeb(createReadStream(resolveStorageKey(storageKey))) as ReadableStream<Uint8Array>;
      return new Response(stream, { headers });
    }
    const bytes = await getFile(storageKey);
    return new Response(bytes, { headers });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return new Response("Not found", { status: 404 });
    throw error;
  }
}
