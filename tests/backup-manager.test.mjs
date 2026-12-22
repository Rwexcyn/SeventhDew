import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test("Backup Time Machine, Knowledge Star Map SQLite aggregation, and WrongBook tag filter", () => {
  const sandbox = mkdtempSync(path.join(os.tmpdir(), "jianti-tm-test-"));
  try {
    const result = spawnSync(
      process.execPath,
      ["--import", "./server/register.mjs", "--import", "tsx", "tests/fixtures/backup-and-map.mjs"],
      {
        env: {
          ...process.env,
          JIANTI_DATA_DIR: path.join(sandbox, "data"),
          JIANTI_BACKUP_DIR: path.join(sandbox, "backups-local"),
          JIANTI_ICLOUD_BACKUP_DIR: path.join(sandbox, "backups-icloud"),
        },
        encoding: "utf8",
        timeout: 30000,
      },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});
