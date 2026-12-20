import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

export async function buildFingerprint(root) {
  const files = [];
  async function walk(directory) {
    const entries = await readdir(path.join(root, directory), { withFileTypes: true }).catch(() => []);
    const subdirs = [];
    for (const entry of entries) {
      const relative = path.join(directory, entry.name);
      if (entry.isDirectory()) subdirs.push(relative);
      else if (/\.(tsx?|jsx?|mjs|css|json|svg|png|webp)$/.test(entry.name)) files.push(relative);
    }
    if (subdirs.length) await Promise.all(subdirs.map(walk));
  }
  await Promise.all(["app", "components", "lib", "db", "server", "public"].map(walk));
  files.push("package-lock.json", "next.config.ts", "tsconfig.json", "postcss.config.mjs");
  for (const entry of await readdir(root, { withFileTypes: true })) if (entry.isFile() && entry.name.startsWith(".env")) files.push(entry.name);
  files.sort();

  // Bounded parallel reads (32) while feeding the hash in exact sorted order for deterministic output.
  const contents = new Array(files.length);
  let cursor = 0;
  const workerCount = Math.min(32, files.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= files.length) return;
      contents[index] = await readFile(path.join(root, files[index])).catch(() => "");
    }
  }));

  const hash = createHash("sha256");
  hash.update(process.version);
  hash.update(process.env.NEXT_PUBLIC_APP_BASE_URL ?? "");
  for (const key of Object.keys(process.env).filter(key => key.startsWith("NEXT_PUBLIC_")).sort()) hash.update(key + "=" + process.env[key]);
  for (let i = 0; i < files.length; i += 1) {
    hash.update(files[i]);
    hash.update(contents[i]);
  }
  return hash.digest("hex");
}
