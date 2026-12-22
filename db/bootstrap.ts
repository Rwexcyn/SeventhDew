import { migrateEducationScopes } from "./education-scope-migration";
import { teachingSkillSchemaSql } from "../lib/teaching-skill-store";
import { stageFromGrade } from "../lib/education-taxonomy";
import { getSqlite } from ".";
import { createHash, randomUUID } from "node:crypto";
import { runMigrations } from "./migrations";
import {
  installDatabaseInvariants,
  repairApprovedQuestionReviewFlags,
  repairFailedDocumentApprovals,
} from "../lib/database-invariants";

const schemaSql = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', name TEXT NOT NULL,
  mime_type TEXT NOT NULL, original_key TEXT, status TEXT NOT NULL DEFAULT 'uploading', page_count INTEGER NOT NULL DEFAULT 0,
  subject TEXT, grade TEXT, source_year INTEGER, source_exam_type TEXT, source_region TEXT, source_textbook TEXT, source_school TEXT,
  checksum TEXT, error TEXT, source_removed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_owner_created_idx ON documents(owner_id, created_at);
CREATE INDEX IF NOT EXISTS documents_status_idx ON documents(status);
CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY NOT NULL, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL, storage_key TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready', checksum TEXT, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS pages_document_number_idx ON pages(document_id, page_number);
CREATE TABLE IF NOT EXISTS extraction_runs (
  id TEXT PRIMARY KEY NOT NULL, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_id TEXT REFERENCES pages(id) ON DELETE SET NULL, page_number INTEGER, model_profile_id TEXT,
  provider TEXT NOT NULL, model TEXT NOT NULL, status TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 1,
  idempotency_key TEXT, raw_json TEXT, error TEXT, error_code TEXT, next_attempt_at TEXT,
  lease_owner TEXT, lease_expires_at TEXT, created_at TEXT NOT NULL, finished_at TEXT
);
CREATE INDEX IF NOT EXISTS runs_document_idx ON extraction_runs(document_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS runs_idempotency_idx ON extraction_runs(idempotency_key);
CREATE TABLE IF NOT EXISTS question_folders (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', parent_id TEXT REFERENCES question_folders(id) ON DELETE RESTRICT,
  name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS question_folders_owner_parent_idx ON question_folders(owner_id, parent_id);
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY NOT NULL, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  number TEXT NOT NULL, type TEXT NOT NULL, stem TEXT NOT NULL, options_json TEXT, answer TEXT NOT NULL DEFAULT '',
  analysis TEXT NOT NULL DEFAULT '', page_number INTEGER NOT NULL, bbox_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', needs_human_review INTEGER, confidence REAL NOT NULL DEFAULT 0, score INTEGER NOT NULL DEFAULT 0,
  folder_id TEXT REFERENCES question_folders(id) ON DELETE SET NULL, parent_question_id TEXT, parent_external_id TEXT, variation_kind TEXT,
  variation_review_status TEXT, variation_review_json TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS questions_document_page_idx ON questions(document_id, page_number);
CREATE INDEX IF NOT EXISTS questions_type_status_idx ON questions(type, status);
CREATE TABLE IF NOT EXISTS variation_runs (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo',
  source_question_id TEXT REFERENCES questions(id) ON DELETE SET NULL, source_snapshot_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL, quality_mode TEXT NOT NULL DEFAULT 'reviewed', requested_count INTEGER NOT NULL,
  difficulty TEXT NOT NULL, focus TEXT NOT NULL DEFAULT '', instructions TEXT NOT NULL DEFAULT '',
  generator_profile_id TEXT, reviewer_profile_id TEXT, status TEXT NOT NULL DEFAULT 'generating', result_json TEXT, error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS variation_runs_owner_idempotency_idx ON variation_runs(owner_id, idempotency_key);
CREATE INDEX IF NOT EXISTS variation_runs_owner_created_idx ON variation_runs(owner_id, created_at);
CREATE INDEX IF NOT EXISTS variation_runs_source_idx ON variation_runs(source_question_id, created_at);
CREATE TABLE IF NOT EXISTS variation_candidates (
  id TEXT PRIMARY KEY NOT NULL, run_id TEXT NOT NULL REFERENCES variation_runs(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL, content_json TEXT NOT NULL, review_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_teacher', promoted_question_id TEXT REFERENCES questions(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS variation_candidates_run_ordinal_idx ON variation_candidates(run_id, ordinal);
CREATE INDEX IF NOT EXISTS variation_candidates_run_status_idx ON variation_candidates(run_id, status);
CREATE TABLE IF NOT EXISTS question_regions (
  id TEXT PRIMARY KEY NOT NULL, question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  page_id TEXT REFERENCES pages(id) ON DELETE SET NULL, page_number INTEGER NOT NULL,
  bbox_json TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS question_regions_question_page_idx ON question_regions(question_id, page_number);
CREATE INDEX IF NOT EXISTS question_regions_page_idx ON question_regions(page_id);
CREATE TABLE IF NOT EXISTS question_assets (
  id TEXT PRIMARY KEY NOT NULL, question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  page_id TEXT REFERENCES pages(id) ON DELETE SET NULL, kind TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'question', label TEXT NOT NULL DEFAULT '题图',
  source_key TEXT, crop_key TEXT, bbox_json TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assets_question_idx ON question_assets(question_id);
CREATE TABLE IF NOT EXISTS tags (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS tags_name_idx ON tags(name);
CREATE TABLE IF NOT EXISTS tag_catalog (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', subject TEXT NOT NULL,
  stage TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS tag_catalog_scope_name_idx ON tag_catalog(owner_id, subject, stage, name);
CREATE INDEX IF NOT EXISTS tag_catalog_scope_idx ON tag_catalog(owner_id, subject, stage);
CREATE TABLE IF NOT EXISTS question_tags (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY(question_id, tag_id)
);
CREATE INDEX IF NOT EXISTS question_tags_tag_idx ON question_tags(tag_id);
CREATE TABLE IF NOT EXISTS bank_imports (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', source_name TEXT NOT NULL,
  package_id TEXT, question_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'processing',
  error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bank_imports_owner_created_idx ON bank_imports(owner_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS bank_imports_active_package_idx ON bank_imports(owner_id, package_id)
  WHERE status IN ('processing', 'complete');
CREATE TABLE IF NOT EXISTS paper_folders (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', parent_id TEXT REFERENCES paper_folders(id) ON DELETE RESTRICT,
  name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS paper_folders_owner_parent_idx ON paper_folders(owner_id, parent_id);
CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', title TEXT NOT NULL, subtitle TEXT,
  folder_id TEXT REFERENCES paper_folders(id) ON DELETE SET NULL,
  settings_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS papers_owner_created_idx ON papers(owner_id, created_at);
CREATE TABLE IF NOT EXISTS paper_templates (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', name TEXT NOT NULL,
  subject TEXT NOT NULL, stage TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'custom', description TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS paper_templates_owner_scope_idx ON paper_templates(owner_id, subject, stage);
CREATE UNIQUE INDEX IF NOT EXISTS paper_templates_owner_name_idx ON paper_templates(owner_id, name);
CREATE TABLE IF NOT EXISTS answer_imports (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo',
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, source_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing', result_json TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS answer_imports_document_idx ON answer_imports(document_id, created_at);
CREATE TABLE IF NOT EXISTS paper_items (
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL, score INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(paper_id, question_id)
);
CREATE INDEX IF NOT EXISTS paper_items_position_idx ON paper_items(paper_id, position);
CREATE TABLE IF NOT EXISTS teaching_classes (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', name TEXT NOT NULL,
  grade TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '数学', school_year TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS teaching_classes_owner_year_name_idx ON teaching_classes(owner_id, school_year, name);
CREATE INDEX IF NOT EXISTS teaching_classes_owner_archived_idx ON teaching_classes(owner_id, archived, updated_at);
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', student_no TEXT NOT NULL,
  name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS students_owner_number_idx ON students(owner_id, student_no);
CREATE INDEX IF NOT EXISTS students_owner_name_idx ON students(owner_id, name);
CREATE TABLE IF NOT EXISTS class_students (
  class_id TEXT NOT NULL REFERENCES teaching_classes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  seat_number TEXT, joined_at TEXT NOT NULL, PRIMARY KEY(class_id, student_id)
);
CREATE INDEX IF NOT EXISTS class_students_student_idx ON class_students(student_id, class_id);
CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo',
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE RESTRICT, title TEXT NOT NULL,
  assignment_code TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', due_at TEXT,
  total_score REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS assignments_code_idx ON assignments(assignment_code);
CREATE INDEX IF NOT EXISTS assignments_owner_status_idx ON assignments(owner_id, status, updated_at);
CREATE INDEX IF NOT EXISTS assignments_paper_idx ON assignments(paper_id, created_at);
CREATE TABLE IF NOT EXISTS assignment_classes (
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES teaching_classes(id) ON DELETE RESTRICT,
  PRIMARY KEY(assignment_id, class_id)
);
CREATE INDEX IF NOT EXISTS assignment_classes_class_idx ON assignment_classes(class_id, assignment_id);
CREATE TABLE IF NOT EXISTS assignment_items (
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL, max_score REAL NOT NULL DEFAULT 0, snapshot_json TEXT NOT NULL,
  PRIMARY KEY(assignment_id, question_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS assignment_items_position_idx ON assignment_items(assignment_id, position);
CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY NOT NULL, assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES teaching_classes(id) ON DELETE RESTRICT,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'assigned', total_score REAL, teacher_comment TEXT NOT NULL DEFAULT '',
  submitted_at TEXT, graded_at TEXT, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS submissions_assignment_class_student_idx ON submissions(assignment_id, class_id, student_id);
CREATE INDEX IF NOT EXISTS submissions_assignment_status_idx ON submissions(assignment_id, status, updated_at);
CREATE INDEX IF NOT EXISTS submissions_student_idx ON submissions(student_id, updated_at);
CREATE TABLE IF NOT EXISTS submission_scores (
  submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  score REAL NOT NULL DEFAULT 0, comment TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL,
  PRIMARY KEY(submission_id, question_id)
);
CREATE INDEX IF NOT EXISTS submission_scores_question_idx ON submission_scores(question_id, submission_id);
CREATE TABLE IF NOT EXISTS model_profiles (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', display_name TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'openai-compatible', base_url TEXT NOT NULL, model TEXT NOT NULL,
  api_key_ciphertext TEXT, api_key_iv TEXT, api_key_mask TEXT, is_managed INTEGER NOT NULL DEFAULT 0,
  is_multimodal INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1, timeout_ms INTEGER NOT NULL DEFAULT 90000,
  input_price_per_million REAL, output_price_per_million REAL, cache_price_per_million REAL,
  cached_output_price_per_million REAL,
  last_test_status TEXT, last_test_message TEXT, last_tested_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS model_profiles_owner_idx ON model_profiles(owner_id, enabled);
CREATE UNIQUE INDEX IF NOT EXISTS model_profiles_owner_name_idx ON model_profiles(owner_id, display_name);
CREATE TABLE IF NOT EXISTS model_usage_events (
  id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL DEFAULT 'local-demo', model_profile_id TEXT,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL, page_number INTEGER,
  page_count INTEGER NOT NULL DEFAULT 1, purpose TEXT NOT NULL,
  provider TEXT NOT NULL, model TEXT NOT NULL, input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0, cached_input_tokens INTEGER NOT NULL DEFAULT 0,
  cached_output_tokens INTEGER NOT NULL DEFAULT 0,
  input_price_per_million REAL, output_price_per_million REAL, cache_price_per_million REAL,
  cached_output_price_per_million REAL, cost_cny REAL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS model_usage_owner_created_idx ON model_usage_events(owner_id, created_at);
CREATE INDEX IF NOT EXISTS model_usage_profile_created_idx ON model_usage_events(model_profile_id, created_at);
CREATE INDEX IF NOT EXISTS model_usage_document_idx ON model_usage_events(document_id);
CREATE TABLE IF NOT EXISTS app_settings (
  owner_id TEXT PRIMARY KEY NOT NULL, teacher_mode TEXT NOT NULL DEFAULT 'personal', selected_model_profile_id TEXT,
  extraction_concurrency INTEGER NOT NULL DEFAULT 2, extraction_paused INTEGER NOT NULL DEFAULT 0,
  extraction_pause_reason TEXT, extraction_paused_at TEXT,
  extraction_failure_streak INTEGER NOT NULL DEFAULT 0, preferred_region TEXT, preferred_textbook TEXT,
  preferred_grades_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS document_jobs (
  document_id TEXT PRIMARY KEY NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL DEFAULT 'local-demo', profile_id TEXT, status TEXT NOT NULL DEFAULT 'queued',
  priority INTEGER NOT NULL DEFAULT 0, attempt INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT,
  lease_owner TEXT, lease_expires_at TEXT, last_error TEXT,
  question_total INTEGER, completed_question_numbers_json TEXT NOT NULL DEFAULT '[]',
  stream_phase TEXT NOT NULL DEFAULT 'queued', last_stream_event_at TEXT, stream_message TEXT,
  queued_at TEXT NOT NULL,
  started_at TEXT, finished_at TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS document_jobs_queue_idx ON document_jobs(status, next_attempt_at, queued_at);
CREATE INDEX IF NOT EXISTS document_jobs_owner_idx ON document_jobs(owner_id, status);
`;

const upgrades: Record<string, Record<string, string>> = {
  documents: {
    owner_id: "TEXT NOT NULL DEFAULT 'local-demo'",
    original_key: "TEXT",
    page_count: "INTEGER NOT NULL DEFAULT 0",
    subject: "TEXT",
    grade: "TEXT",
    source_year: "INTEGER",
    source_exam_type: "TEXT",
    source_region: "TEXT",
    source_textbook: "TEXT",
    source_school: "TEXT",
    checksum: "TEXT",
    error: "TEXT",
    source_removed_at: "TEXT",
  },
  pages: { status: "TEXT NOT NULL DEFAULT 'ready'", checksum: "TEXT" },
  extraction_runs: {
    page_id: "TEXT",
    page_number: "INTEGER",
    model_profile_id: "TEXT",
    attempt: "INTEGER NOT NULL DEFAULT 1",
    idempotency_key: "TEXT",
    error_code: "TEXT",
    next_attempt_at: "TEXT",
    lease_owner: "TEXT",
    lease_expires_at: "TEXT",
    finished_at: "TEXT",
  },
  questions: {
    confidence: "REAL NOT NULL DEFAULT 0",
    needs_human_review: "INTEGER",
    score: "INTEGER NOT NULL DEFAULT 0",
    folder_id: "TEXT REFERENCES question_folders(id) ON DELETE SET NULL",
    parent_question_id: "TEXT",
    parent_external_id: "TEXT",
    variation_kind: "TEXT",
    variation_review_status: "TEXT",
    variation_review_json: "TEXT",
    missing_images_json: "TEXT NOT NULL DEFAULT '[]'",
  },
  question_assets: {
    page_id: "TEXT",
    role: "TEXT NOT NULL DEFAULT 'question'",
    source_key: "TEXT",
    crop_key: "TEXT",
    position: "INTEGER NOT NULL DEFAULT 0",
  },
  papers: {
    owner_id: "TEXT NOT NULL DEFAULT 'local-demo'",
    folder_id: "TEXT REFERENCES paper_folders(id) ON DELETE SET NULL",
    subtitle: "TEXT",
    settings_json: "TEXT NOT NULL DEFAULT '{}'",
  },
  model_profiles: {
    input_price_per_million: "REAL",
    output_price_per_million: "REAL",
    cache_price_per_million: "REAL",
    cached_output_price_per_million: "REAL",
  },
  model_usage_events: {
    page_count: "INTEGER NOT NULL DEFAULT 1",
    cached_output_tokens: "INTEGER NOT NULL DEFAULT 0",
    cached_output_price_per_million: "REAL",
    cost_cny: "REAL",
  },
  app_settings: {
    teacher_mode: "TEXT NOT NULL DEFAULT 'personal'",
    extraction_concurrency: "INTEGER NOT NULL DEFAULT 2",
    extraction_paused: "INTEGER NOT NULL DEFAULT 0",
    extraction_pause_reason: "TEXT",
    extraction_paused_at: "TEXT",
    extraction_failure_streak: "INTEGER NOT NULL DEFAULT 0",
    preferred_region: "TEXT",
    preferred_textbook: "TEXT",
    preferred_grades_json: "TEXT NOT NULL DEFAULT '[]'",
  },
  document_jobs: {
    question_total: "INTEGER",
    completed_question_numbers_json: "TEXT NOT NULL DEFAULT '[]'",
    stream_phase: "TEXT NOT NULL DEFAULT 'queued'",
    last_stream_event_at: "TEXT",
    stream_message: "TEXT",
  },
};

let initialized = false;

function installBaseline(sqlite: ReturnType<typeof getSqlite>) {
  sqlite.exec(schemaSql);
  sqlite.exec(teachingSkillSchemaSql);
  for (const [table, columns] of Object.entries(upgrades)) {
    const info = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    const existing = new Set(info.map((column) => column.name));
    for (const [name, definition] of Object.entries(columns)) {
      if (!existing.has(name)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
  const usageColumns = new Set(
    (sqlite.prepare("PRAGMA table_info(model_usage_events)").all() as Array<{ name: string }>).map((column) => column.name),
  );
  if (usageColumns.has("cost_usd") && usageColumns.has("cost_cny")) {
    sqlite.exec("UPDATE model_usage_events SET cost_cny = cost_usd WHERE cost_cny IS NULL AND cost_usd IS NOT NULL");
  }
  sqlite.exec(
    `UPDATE app_settings SET selected_model_profile_id = NULL
       WHERE selected_model_profile_id IN (SELECT id FROM model_profiles WHERE is_managed = 1);
     UPDATE document_jobs SET profile_id = NULL
       WHERE profile_id IN (SELECT id FROM model_profiles WHERE is_managed = 1);
     DELETE FROM model_profiles WHERE is_managed = 1;`,
  );
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS runs_idempotency_idx ON extraction_runs(idempotency_key)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS runs_queue_idx ON extraction_runs(status, next_attempt_at)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS document_jobs_queue_idx ON document_jobs(status, next_attempt_at, queued_at)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS document_jobs_owner_idx ON document_jobs(owner_id, status)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS documents_visible_created_idx ON documents(owner_id, created_at, id) WHERE source_removed_at IS NULL");
  sqlite.exec("CREATE INDEX IF NOT EXISTS documents_visible_name_idx ON documents(owner_id, name, id) WHERE source_removed_at IS NULL");
  sqlite.exec("CREATE INDEX IF NOT EXISTS runs_document_status_page_idx ON extraction_runs(document_id, status, page_number)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS questions_document_status_idx ON questions(document_id, status)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS paper_folders_owner_parent_idx ON paper_folders(owner_id, parent_id)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS papers_owner_folder_idx ON papers(owner_id, folder_id, updated_at)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS question_folders_owner_parent_idx ON question_folders(owner_id, parent_id)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS questions_folder_idx ON questions(folder_id, updated_at)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS questions_parent_idx ON questions(parent_question_id)");
  sqlite.exec("CREATE INDEX IF NOT EXISTS bank_imports_owner_created_idx ON bank_imports(owner_id, created_at)");
  sqlite.exec(`CREATE UNIQUE INDEX IF NOT EXISTS bank_imports_active_package_idx ON bank_imports(owner_id, package_id)
    WHERE status IN ('processing', 'complete')`);
  installDatabaseInvariants(sqlite);
  const migrationTime = new Date().toISOString();
  repairApprovedQuestionReviewFlags(sqlite);
  sqlite.prepare(
    `INSERT INTO app_settings
       (owner_id, extraction_paused, extraction_pause_reason, extraction_paused_at, extraction_failure_streak, updated_at)
     SELECT owner_id, 1,
       '检测到多份试卷同时处于退避状态，已暂停全部识别。请检查网络或模型 API 后点击“全部开始”。',
       ?, 3, ?
     FROM document_jobs j WHERE status = 'retry_wait'
       AND NOT EXISTS (SELECT 1 FROM extraction_runs r WHERE r.document_id=j.document_id AND r.error_code='incomplete_extraction')
     GROUP BY owner_id HAVING COUNT(*) >= 3
     ON CONFLICT(owner_id) DO UPDATE SET
       extraction_paused = 1,
       extraction_pause_reason = excluded.extraction_pause_reason,
       extraction_paused_at = excluded.extraction_paused_at,
       extraction_failure_streak = MAX(app_settings.extraction_failure_streak, 3),
       updated_at = excluded.updated_at`,
  ).run(migrationTime, migrationTime);
  sqlite.prepare(
    `UPDATE document_jobs SET status = 'paused', next_attempt_at = NULL, lease_owner = NULL,
       lease_expires_at = NULL, finished_at = NULL, updated_at = ?
     WHERE status IN ('queued', 'retry_wait', 'failed') AND owner_id IN (
       SELECT owner_id FROM app_settings WHERE extraction_paused = 1
     )`,
  ).run(migrationTime);
  sqlite.prepare(
    `UPDATE extraction_runs SET status = 'paused', next_attempt_at = NULL,
       lease_owner = NULL, lease_expires_at = NULL, finished_at = NULL
     WHERE status <> 'complete' AND status <> 'running' AND document_id IN (
       SELECT document_id FROM document_jobs WHERE status = 'paused'
     )`,
  ).run();
  sqlite.prepare(
    `UPDATE answer_imports SET status = 'failed', error = '服务重启中断了答案识别，请重新导入未完成页面', updated_at = ?
      WHERE status = 'processing'`,
  ).run(migrationTime);
  sqlite.prepare(
    `UPDATE document_jobs SET status = 'failed', next_attempt_at = NULL, lease_owner = NULL,
       lease_expires_at = NULL, finished_at = COALESCE(finished_at, ?), updated_at = ?,
       last_error = (SELECT '原卷页面不完整：已保存 ' || COUNT(p.id) || '/' || d.page_count || ' 页，请重新上传同一 PDF 补齐'
                       FROM documents d LEFT JOIN pages p ON p.document_id = d.id
                      WHERE d.id = document_jobs.document_id GROUP BY d.id)
     WHERE status = 'complete' AND EXISTS (
       SELECT 1 FROM documents d WHERE d.id = document_jobs.document_id
         AND d.page_count <> (SELECT COUNT(*) FROM pages p WHERE p.document_id = d.id)
     )`,
  ).run(migrationTime, migrationTime);
  sqlite.prepare(
    `UPDATE documents SET status = 'failed',
       error = '原卷页面不完整：已保存 ' || (SELECT COUNT(*) FROM pages p WHERE p.document_id = documents.id)
         || '/' || page_count || ' 页，请重新上传同一 PDF 补齐', updated_at = ?
     WHERE status IN ('reviewing', 'complete')
       AND page_count <> (SELECT COUNT(*) FROM pages p WHERE p.document_id = documents.id)`,
  ).run(migrationTime);
  repairFailedDocumentApprovals(sqlite, migrationTime);
  sqlite.prepare(
    `UPDATE extraction_runs SET status = 'queued', attempt = 0, error = NULL, error_code = NULL,
       next_attempt_at = NULL, lease_owner = NULL, lease_expires_at = NULL, finished_at = NULL
     WHERE status = 'failed' AND document_id IN (
       SELECT d.id FROM documents d LEFT JOIN document_jobs j ON j.document_id = d.id
       WHERE j.document_id IS NULL AND d.status IN ('extracting', 'failed')
     )`,
  ).run();
  sqlite.prepare(
    `INSERT OR IGNORE INTO document_jobs
      (document_id, owner_id, profile_id, status, priority, attempt, queued_at, updated_at)
     SELECT d.id, d.owner_id, NULL, 'queued', 0, 0, ?, ? FROM documents d
     WHERE d.status IN ('extracting', 'failed')
       AND d.page_count > 0
       AND (SELECT COUNT(*) FROM pages p WHERE p.document_id = d.id) = d.page_count
       AND (SELECT MIN(p.page_number) FROM pages p WHERE p.document_id = d.id) = 1
       AND (SELECT MAX(p.page_number) FROM pages p WHERE p.document_id = d.id) = d.page_count
       AND EXISTS (SELECT 1 FROM pages p WHERE p.document_id = d.id)
       AND EXISTS (SELECT 1 FROM extraction_runs r WHERE r.document_id = d.id AND r.status <> 'complete')`,
  ).run(migrationTime, migrationTime);
  sqlite.prepare(
    `UPDATE documents SET status = 'extracting', error = '历史任务已迁移到可靠队列，将从未完成页面继续', updated_at = ?
     WHERE id IN (SELECT document_id FROM document_jobs WHERE status = 'queued' AND queued_at = ?)`,
  ).run(migrationTime, migrationTime);
  sqlite.prepare(
    `UPDATE extraction_runs SET error = NULL, error_code = NULL, next_attempt_at = NULL,
       lease_owner = NULL, lease_expires_at = NULL
     WHERE status = 'complete' AND (error IS NOT NULL OR error_code IS NOT NULL OR next_attempt_at IS NOT NULL
       OR lease_owner IS NOT NULL OR lease_expires_at IS NOT NULL)`,
  ).run();
  const hasDuplicateQuestions = sqlite.prepare(
    "SELECT 1 FROM questions GROUP BY document_id, number HAVING COUNT(*) > 1 LIMIT 1",
  ).get();
  if (hasDuplicateQuestions) {
    sqlite.exec("DROP TABLE IF EXISTS temp._question_dedup");
    sqlite.exec(
    `CREATE TEMP TABLE _question_dedup AS
     SELECT id,
       FIRST_VALUE(id) OVER (
         PARTITION BY document_id, number
         ORDER BY
           CASE WHEN bbox_json <> '{"x":0,"y":0,"width":10,"height":10}' THEN 0 ELSE 1 END,
           CASE status WHEN 'approved' THEN 0 WHEN 'needs_attention' THEN 1 ELSE 2 END,
           CASE WHEN bbox_json <> '{"x":0,"y":0,"width":10,"height":10}' THEN page_number ELSE -page_number END,
           confidence DESC, created_at
       ) AS keep_id
     FROM questions`,
  );
    sqlite.exec(
    `UPDATE questions AS keep SET
       answer = CASE WHEN keep.answer = '' THEN COALESCE((
         SELECT duplicate.answer FROM _question_dedup map
         JOIN questions duplicate ON duplicate.id = map.id
         WHERE map.keep_id = keep.id AND map.id <> map.keep_id AND duplicate.answer <> ''
         ORDER BY LENGTH(duplicate.answer) DESC LIMIT 1
       ), keep.answer) ELSE keep.answer END,
       analysis = CASE WHEN keep.analysis = '' THEN COALESCE((
         SELECT duplicate.analysis FROM _question_dedup map
         JOIN questions duplicate ON duplicate.id = map.id
         WHERE map.keep_id = keep.id AND map.id <> map.keep_id AND duplicate.analysis <> ''
         ORDER BY LENGTH(duplicate.analysis) DESC LIMIT 1
       ), keep.analysis) ELSE keep.analysis END,
       score = MAX(keep.score, COALESCE((
         SELECT MAX(duplicate.score) FROM _question_dedup map
         JOIN questions duplicate ON duplicate.id = map.id
         WHERE map.keep_id = keep.id
       ), keep.score))
     WHERE keep.id IN (SELECT keep_id FROM _question_dedup WHERE id <> keep_id)`,
  );
    sqlite.exec(
    `INSERT OR IGNORE INTO question_tags(question_id, tag_id)
     SELECT map.keep_id, qt.tag_id FROM _question_dedup map
     JOIN question_tags qt ON qt.question_id = map.id
     WHERE map.id <> map.keep_id`,
  );
    sqlite.exec("DELETE FROM questions WHERE id IN (SELECT id FROM _question_dedup WHERE id <> keep_id)");
    sqlite.exec("DROP TABLE temp._question_dedup");
  }
  sqlite.prepare(
    `UPDATE questions SET status = 'needs_attention', needs_human_review = 1, updated_at = ?
      WHERE number = '' OR number GLOB '*[^0-9]*' OR CAST(number AS INTEGER) < 1
         OR CAST(CAST(number AS INTEGER) AS TEXT) <> number`,
  ).run(migrationTime);
  sqlite.prepare(
    `UPDATE documents SET status = 'reviewing', updated_at = ?
      WHERE status = 'complete' AND EXISTS (
        SELECT 1 FROM questions q WHERE q.document_id = documents.id
          AND (q.number = '' OR q.number GLOB '*[^0-9]*' OR CAST(q.number AS INTEGER) < 1
               OR CAST(CAST(q.number AS INTEGER) AS TEXT) <> q.number)
      )`,
  ).run(migrationTime);
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS questions_document_number_idx ON questions(document_id, number)");
  sqlite.exec("UPDATE question_assets SET role = 'question' WHERE role IS NULL OR role NOT IN ('question', 'answer')");
  sqlite.exec(
    `DELETE FROM question_assets WHERE id IN (
       SELECT id FROM (
         SELECT id, ROW_NUMBER() OVER (
           PARTITION BY question_id, page_id, kind, label, bbox_json ORDER BY created_at, id
         ) AS duplicate_position
         FROM question_assets WHERE crop_key IS NULL
       ) WHERE duplicate_position > 1
     )`,
  );
}

export const DATABASE_VERSION = 11;

function initialize() {
  runMigrations(getSqlite(), [
    {
      version: 1,
      name: "existing-schema-and-integrity-baseline",
      checksum: createHash("sha256").update(schemaSql + teachingSkillSchemaSql + JSON.stringify(upgrades)).digest("hex"),
      up: installBaseline,
    },
    {
      version: 2,
      name: "independent-runtime-heartbeats",
      checksum: "runtime-processes-v1",
      up: sqlite => sqlite.exec(`CREATE TABLE runtime_processes (
        id TEXT PRIMARY KEY, role TEXT NOT NULL, pid INTEGER NOT NULL,
        started_at TEXT NOT NULL, heartbeat_at TEXT NOT NULL, expires_at TEXT NOT NULL
      ); CREATE INDEX runtime_processes_role_expiry_idx ON runtime_processes(role, expires_at)`),
    },
    {
      version: 3,
      name: "durable-pdf-preparation",
      checksum: "document-preparations-v1",
      up: sqlite => sqlite.exec(`CREATE TABLE document_preparations (
        document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL, profile_id TEXT,
        status TEXT NOT NULL CHECK(status IN ('queued','processing','retry_wait','complete','failed')),
        attempt INTEGER NOT NULL DEFAULT 0, completed_pages INTEGER NOT NULL DEFAULT 0,
        lease_owner TEXT, lease_expires_at TEXT, next_attempt_at TEXT, last_error TEXT,
        updated_at TEXT NOT NULL
      ); CREATE INDEX document_preparations_claim_idx ON document_preparations(status, next_attempt_at, lease_expires_at)`),
    },
    {
      version: 4,
      name: "explicit-document-origin-and-paper-folders",
      checksum: "document-origin-paper-folders-v1",
      up: sqlite => sqlite.exec(`
        ALTER TABLE documents ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'uploaded' CHECK(source_kind IN ('uploaded','imported','generated'));
        ALTER TABLE documents ADD COLUMN paper_folder_id TEXT REFERENCES paper_folders(id) ON DELETE SET NULL;
        UPDATE documents SET source_kind = 'imported' WHERE mime_type = 'application/x-jianti-import';
        UPDATE documents SET source_kind = 'generated' WHERE mime_type = 'application/x-jianti-generated';
        CREATE INDEX documents_paper_library_idx ON documents(owner_id, source_kind, paper_folder_id);
      `),
    },
    {
      version: 5,
      name: "question-extraction-issues",
      checksum: "question-extraction-issues-v1",
      up: sqlite => sqlite.exec("ALTER TABLE questions ADD COLUMN extraction_issues_json TEXT NOT NULL DEFAULT '[]'"),
    },
    {
      version: 6,
      name: "independent-question-ai-review",
      checksum: "question-ai-review-v1",
      up: sqlite => sqlite.exec("ALTER TABLE questions ADD COLUMN ai_review_json TEXT"),
    },
    {
      version: 7,
      name: "model-service-selection",
      checksum: "model-service-selection-v1",
      up: sqlite => sqlite.exec("ALTER TABLE model_profiles ADD COLUMN service TEXT CHECK(service IN ('opencode','openrouter','custom'))"),
    },
    {
      version: 8,
      name: "opencode-go-service",
      checksum: "opencode-go-service-v1",
      up: sqlite => sqlite.exec(`
        ALTER TABLE model_profiles ADD COLUMN service_next TEXT CHECK(service_next IN ('opencode','opencode-go','openrouter','custom'));
        UPDATE model_profiles SET service_next = service;
        ALTER TABLE model_profiles DROP COLUMN service;
        ALTER TABLE model_profiles RENAME COLUMN service_next TO service;
      `),
    },
    {
      version: 9,
      name: "optional-automatic-ai-review",
      checksum: "optional-automatic-ai-review-v1",
      up: sqlite => sqlite.exec(`
        ALTER TABLE app_settings ADD COLUMN automatic_ai_review_enabled INTEGER NOT NULL DEFAULT 0 CHECK(automatic_ai_review_enabled IN (0,1));
        ALTER TABLE document_jobs ADD COLUMN ai_review_enabled INTEGER NOT NULL DEFAULT 0 CHECK(ai_review_enabled IN (0,1));
        UPDATE document_jobs SET ai_review_enabled = 1 WHERE EXISTS (
          SELECT 1 FROM questions q WHERE q.document_id = document_jobs.document_id AND q.ai_review_json IS NOT NULL AND q.ai_review_json <> 'null'
        );
      `),
    },
    {
      version: 10,
      name: "document-list-query-indexes",
      checksum: "document-list-query-indexes-v1",
      // Existing databases have already applied installBaseline. Adding indexes
      // there alone leaves their list queries scanning all completed runs.
      up: sqlite => sqlite.exec(`
        CREATE INDEX IF NOT EXISTS documents_visible_created_idx ON documents(owner_id, created_at, id) WHERE source_removed_at IS NULL;
        CREATE INDEX IF NOT EXISTS documents_visible_name_idx ON documents(owner_id, name, id) WHERE source_removed_at IS NULL;
        CREATE INDEX IF NOT EXISTS runs_document_status_page_idx ON extraction_runs(document_id, status, page_number);
        CREATE INDEX IF NOT EXISTS questions_document_status_idx ON questions(document_id, status);
      `),
    },
    { version: 11, name: "education-scope-isolation", checksum: "education-scope-isolation-v1", up: migrateEducationScopes },
    {
      version: 12,
      name: "dedup-and-wrong-book",
      checksum: "dedup-and-wrong-book-v1",
      up: sqlite => sqlite.exec(`
        ALTER TABLE questions ADD COLUMN content_hash TEXT;
        ALTER TABLE questions ADD COLUMN similar_group_id TEXT;
        ALTER TABLE questions ADD COLUMN marked_wrong INTEGER NOT NULL DEFAULT 0 CHECK(marked_wrong IN (0,1));
        CREATE INDEX IF NOT EXISTS questions_content_hash_idx ON questions(content_hash);
        CREATE INDEX IF NOT EXISTS questions_marked_wrong_idx ON questions(marked_wrong);
      `),
    },
    {
      version: 13,
      name: "figure-vector-redraw",
      checksum: "figure-vector-redraw-v1",
      // 题图原本只是原页裁切图。这里给每张图加一列「参数化重绘」描述，
      // 让几何图形可以像公式一样按语义编辑，而不是永远定格成像素。
      up: sqlite => sqlite.exec(`
        ALTER TABLE question_assets ADD COLUMN vector_json TEXT;
        ALTER TABLE question_assets ADD COLUMN vector_status TEXT NOT NULL DEFAULT 'none' CHECK(vector_status IN ('none','ready','failed'));
        ALTER TABLE question_assets ADD COLUMN vector_updated_at TEXT;
      `),
    },
    {
      version: 14,
      name: "paper-answer-pairing",
      checksum: "paper-answer-pairing-v1",
      // 解析类文档常常只有答案没有题，识别题目必然失败。
      // 这里给文档加「卷 / 答案」角色和配对关系，让答案挂到原卷上。
      up: sqlite => sqlite.exec(`
        ALTER TABLE documents ADD COLUMN source_role TEXT NOT NULL DEFAULT 'paper' CHECK(source_role IN ('paper','answer'));
        ALTER TABLE documents ADD COLUMN paired_document_id TEXT;
      `),
    },
    {
      version: 15,
      name: "paper-sets",
      checksum: "paper-sets-v1",
      // 一套卷 = 1 份原卷 + N 份解析。之前只用 documents.paired_document_id 表达，
      // 存在"文件级"字段里；这里升级成显式的"套"，后续导入组队、按套识别都以它为准。
      up: sqlite => sqlite.exec(`
        CREATE TABLE IF NOT EXISTS paper_sets (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          name TEXT NOT NULL,
          subject TEXT,
          grade TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS paper_sets_owner_idx ON paper_sets(owner_id, created_at);
        ALTER TABLE documents ADD COLUMN paper_set_id TEXT;
      `),
    },
    {
      version: 16,
      name: "paper-set-folders",
      checksum: "paper-set-folders-v1",
      // 套要能按年份/地区落到文件夹里（folder → set → 文件 三层），
      // 复用已有的 paper_folders（自带 parent_id，可再分层）。
      up: sqlite => sqlite.exec(`
        ALTER TABLE paper_sets ADD COLUMN folder_id TEXT;
      `),
    },
    {
      version: 17,
      name: "question-reference-analysis",
      checksum: "question-reference-analysis-v1",
      // 解析类文档对齐完就删，但审核时还需要原始解析做对照参考。
      // 这里给每道题存一份「原始解析快照」（来自解析文档原文），
      // 审核时 AI 用它对比，让答案/解析更完善。
      up: sqlite => sqlite.exec(`
        ALTER TABLE questions ADD COLUMN reference_answer TEXT NOT NULL DEFAULT '';
        ALTER TABLE questions ADD COLUMN reference_analysis TEXT NOT NULL DEFAULT '';
      `),
    },
    {
      version: 18,
      name: "custom-branding",
      checksum: "custom-branding-v1",
      // 品牌区文案（左上角标题/副标题）和左下角签名允许用户自定义。
      up: sqlite => sqlite.exec(`
        ALTER TABLE app_settings ADD COLUMN brand_title TEXT NOT NULL DEFAULT '';
        ALTER TABLE app_settings ADD COLUMN brand_subtitle TEXT NOT NULL DEFAULT '';
        ALTER TABLE app_settings ADD COLUMN sidebar_footnote TEXT NOT NULL DEFAULT '';
      `),
    },
    {
      version: 19,
      name: "duplicate-ignores",
      checksum: "duplicate-ignores-v1",
      // 查重时老师可以判定「这两道其实不是重复」；记住这个判断，下次别再烦他。
      // 用归一化后的题对 key 存，题目增删不影响已忽略的判定。
      up: sqlite => sqlite.exec(`
        CREATE TABLE IF NOT EXISTS duplicate_ignores (
          owner_id TEXT NOT NULL,
          pair_key TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (owner_id, pair_key)
        );
      `),
    },
    {
      version: 20,
      name: "paper-set-folder-scope",
      checksum: "paper-set-folder-scope-v1",
      // 年份文件夹以前用 resolveYearFolder 无条件建在「初中·数学」范围，
      // 但套里的原卷大多是高中 → 高中范围下文件夹不可见，套也移不进去。
      // 这里按套内原卷的年级把文件夹归到正确学段；同一文件夹里混了多个学段时，
      // 复制出对应学段的文件夹并把套挪过去，原文件夹保留给原学段。
      up: sqlite => {
        type Folder = { id: string; owner_id: string; parent_id: string | null; name: string; subject: string; stage: string; created_at: string; updated_at: string };
        type SetRow = { setId: string; folderId: string; subject: string; grade: string | null };
        const folders = sqlite.prepare("SELECT * FROM paper_folders").all() as Folder[];
        if (!folders.length) return;
        const sets = sqlite.prepare(`
          SELECT ps.id AS setId, ps.folder_id AS folderId, COALESCE(ps.subject, '数学') AS subject,
                 (SELECT d.grade FROM documents d
                   WHERE d.paper_set_id = ps.id AND COALESCE(d.source_role, 'paper') = 'paper'
                     AND d.source_removed_at IS NULL
                   ORDER BY d.created_at LIMIT 1) AS grade
            FROM paper_sets ps WHERE ps.folder_id IS NOT NULL
        `).all() as SetRow[];
        const groups = new Map<string, Map<string, { subject: string; stage: string; setIds: string[] }>>();
        for (const set of sets) {
          const stage = stageFromGrade(set.grade);
          const key = JSON.stringify([set.subject, stage]);
          const folderGroups = groups.get(set.folderId) ?? new Map();
          const group = folderGroups.get(key) ?? { subject: set.subject, stage, setIds: [] };
          group.setIds.push(set.setId);
          folderGroups.set(key, group);
          groups.set(set.folderId, folderGroups);
        }
        const findTwin = (folder: Folder, subject: string, stage: string) => sqlite.prepare(
          "SELECT id FROM paper_folders WHERE owner_id = ? AND parent_id IS ? AND name = ? COLLATE NOCASE AND subject = ? AND stage = ?",
        ).get(folder.owner_id, folder.parent_id, folder.name, subject, stage) as { id: string } | undefined;
        const createTwin = (folder: Folder, subject: string, stage: string) => {
          const id = randomUUID();
          sqlite.prepare("INSERT INTO paper_folders (id, owner_id, parent_id, name, created_at, updated_at, subject, stage) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .run(id, folder.owner_id, folder.parent_id, folder.name, folder.created_at, folder.updated_at, subject, stage);
          return id;
        };
        const moveSets = (setIds: string[], folderId: string) => {
          for (const setId of setIds) sqlite.prepare("UPDATE paper_sets SET folder_id = ? WHERE id = ?").run(folderId, setId);
        };
        for (const folder of folders) {
          const folderGroups = groups.get(folder.id);
          if (!folderGroups?.size) continue;
          const entries = [...folderGroups.values()];
          const ownKey = JSON.stringify([folder.subject, folder.stage]);
          const own = folderGroups.get(ownKey) ?? entries[0];
          // 单个学段：直接把文件夹改到正确学段（同名同范围的文件夹已存在则合并过去）。
          if (entries.length === 1) {
            if (own.subject !== folder.subject || own.stage !== folder.stage) {
              const twin = findTwin(folder, own.subject, own.stage);
              if (twin && twin.id !== folder.id) moveSets(own.setIds, twin.id);
              else sqlite.prepare("UPDATE paper_folders SET subject = ?, stage = ? WHERE id = ?").run(own.subject, own.stage, folder.id);
            }
            continue;
          }
          // 混了多个学段：原文件夹留给优先学段，其余学段各用同名文件夹。
          if (own.subject !== folder.subject || own.stage !== folder.stage) {
            const twin = findTwin(folder, own.subject, own.stage);
            if (twin && twin.id !== folder.id) {
              moveSets(own.setIds, twin.id);
            } else {
              sqlite.prepare("UPDATE paper_folders SET subject = ?, stage = ? WHERE id = ?").run(own.subject, own.stage, folder.id);
            }
          }
          for (const group of entries) {
            if (group === own) continue;
            const twin = findTwin(folder, group.subject, group.stage);
            moveSets(group.setIds, twin?.id ?? createTwin(folder, group.subject, group.stage));
          }
        }
      },
    },
    {
      version: 21,
      name: "folder-import-mode",
      checksum: "folder-import-mode-v1",
      // 文件夹导入时，「选中的文件夹 / 每个子文件夹」就是一套。
      // 记下来源，自动对齐时才能对「还没有解析角色」的套也按内容判角色。
      up: sqlite => sqlite.exec(`
        ALTER TABLE paper_sets ADD COLUMN import_mode TEXT NOT NULL DEFAULT 'auto';
      `),
    },
    {
      version: 22,
      name: "sculta-figure-script",
      checksum: "sculta-figure-script-v1",
      // 3D 图形由 Sculta-Pipe 脚本生成；保留脚本，老师可回来改参数重渲染。
      up: sqlite => sqlite.exec(`
        ALTER TABLE question_assets ADD COLUMN sculta_script TEXT;
      `),
    },
    {
      version: 23,
      name: "generated-figure-kind",
      checksum: "generated-figure-kind-v1",
      // 区分 AI 生成图：vector（带字母的矢量标注图）/ crop（原卷裁剪图）/ jsxgraph（平面图）。
      // 生成图不是原卷裁切图，保存题目时必须原样保留。
      up: sqlite => sqlite.exec(`
        ALTER TABLE question_assets ADD COLUMN generated_kind TEXT;
        UPDATE question_assets SET generated_kind = 'sculta' WHERE sculta_script IS NOT NULL;
      `),
    },
    {
      version: 24,
      name: "remove-sculta-column",
      checksum: "remove-sculta-column-v1",
      // Sculta 已从拣题移除；旧字段不再使用。旧资产保留为 generated_kind='sculta' 显示。
      up: sqlite => {
        const columns = sqlite.prepare("PRAGMA table_info(question_assets)").all() as Array<{ name: string }>;
        if (columns.some((column) => column.name === "sculta_script")) {
          sqlite.exec("ALTER TABLE question_assets DROP COLUMN sculta_script;");
        }
      },
    },
    {
      version: 25,
      name: "clear-stale-extraction-issues",
      checksum: "clear-stale-extraction-issues-v1",
      // Word 导入早期给很多题打了「缺答案/缺解析」；后来答案/解析已经补齐，
      // 这些旧标记还留着，审核页就会出现「已入库 + 识别异常」的矛盾。
      // 只清理对应字段已经有内容的 transcription_absent，不碰其他异常。
      up: sqlite => {
        const rows = sqlite.prepare(
          `SELECT id, extraction_issues_json AS issues, stem, options_json AS optionsJson, answer, analysis
             FROM questions
            WHERE extraction_issues_json IS NOT NULL AND extraction_issues_json <> '[]'`,
        ).all() as Array<{ id: string; issues: string; stem: string; optionsJson: string | null; answer: string | null; analysis: string | null }>;
        const update = sqlite.prepare("UPDATE questions SET extraction_issues_json = ? WHERE id = ?");
        for (const row of rows) {
          let issues: Array<{ code?: string; field?: string }>;
          try { issues = JSON.parse(row.issues) as Array<{ code?: string; field?: string }>; } catch { continue; }
          if (!Array.isArray(issues) || !issues.length) continue;
          let options: Array<{ key?: string; content?: string }> = [];
          try { options = JSON.parse(row.optionsJson ?? "[]") as Array<{ key?: string; content?: string }>; } catch { options = []; }
          const valueFor = (field?: string) => {
            if (field === "stem") return row.stem;
            if (field === "answer") return row.answer;
            if (field === "analysis") return row.analysis;
            if (field === "options") return options.some((option) => String(option.content ?? "").trim()) ? "present" : "";
            if (field?.startsWith("options.")) {
              const key = field.slice("options.".length);
              return options.find((option) => String(option.key ?? "") === key)?.content ?? "";
            }
            return "";
          };
          const filtered = issues.filter((issue) => {
            if (issue.code !== "transcription_absent") return true;
            return !String(valueFor(issue.field) ?? "").trim();
          });
          if (filtered.length !== issues.length) update.run(JSON.stringify(filtered), row.id);
        }
      },
    },
    {
      version: 26,
      name: "question-difficulty-and-tag-merge",
      checksum: "question-difficulty-and-tag-merge-v1",
      // 1) 为题目增加难度字段（easy/medium/hard/challenge），支持按难度筛选与标注；
      // 2) 归并同义重复标签「概率统计」→「统计与概率」，让题库知识点树更整洁。
      up: sqlite => {
        const columns = sqlite.prepare("PRAGMA table_info(questions)").all() as Array<{ name: string }>;
        if (!columns.some((column) => column.name === "difficulty")) {
          sqlite.exec("ALTER TABLE questions ADD COLUMN difficulty TEXT;");
        }
        const legacy = sqlite.prepare("SELECT id FROM tags WHERE name = '概率统计'").get() as { id: string } | undefined;
        if (legacy) {
          let canonical = sqlite.prepare("SELECT id FROM tags WHERE name = '统计与概率'").get() as { id: string } | undefined;
          if (!canonical) {
            const newId = randomUUID();
            sqlite.prepare("INSERT INTO tags (id, name, created_at) VALUES (?, '统计与概率', ?)").run(newId, new Date().toISOString());
            canonical = { id: newId };
          }
          sqlite.prepare("INSERT OR IGNORE INTO question_tags (question_id, tag_id) SELECT question_id, ? FROM question_tags WHERE tag_id = ?")
            .run(canonical.id, legacy.id);
          sqlite.prepare("DELETE FROM question_tags WHERE tag_id = ?").run(legacy.id);
          sqlite.prepare("DELETE FROM tags WHERE id = ?").run(legacy.id);
        }
        sqlite.prepare("DELETE FROM tag_catalog WHERE name = '概率统计'").run();
      },
    },
    {
      version: 27,
      name: "teacher-workbench-extensions",
      checksum: "teacher-workbench-extensions-v1",
      // 1) 老师专属私房教学批注（teacher_note）与错题本分层/学生分组（wrong_group）；
      // 2) 课堂投屏讲评使用履历（question_presentations），并入防撞题查询；
      // 3) 试卷考后高频错题登记（paper_wrong_marks），同时支持组卷作品与已上传试卷。
      up: sqlite => {
        const qCols = sqlite.prepare("PRAGMA table_info(questions)").all() as Array<{ name: string }>;
        if (!qCols.some((column) => column.name === "teacher_note")) {
          sqlite.exec("ALTER TABLE questions ADD COLUMN teacher_note TEXT NOT NULL DEFAULT '';");
        }
        if (!qCols.some((column) => column.name === "wrong_group")) {
          sqlite.exec("ALTER TABLE questions ADD COLUMN wrong_group TEXT NOT NULL DEFAULT '';");
        }
        sqlite.exec(`
          CREATE TABLE IF NOT EXISTS question_presentations (
            id TEXT PRIMARY KEY NOT NULL,
            owner_id TEXT NOT NULL DEFAULT 'local-demo',
            question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
            title TEXT NOT NULL DEFAULT '',
            class_name TEXT,
            presented_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS question_presentations_owner_q_idx
            ON question_presentations(owner_id, question_id, presented_at);

          CREATE TABLE IF NOT EXISTS paper_wrong_marks (
            owner_id TEXT NOT NULL DEFAULT 'local-demo',
            source_id TEXT NOT NULL,
            source_kind TEXT NOT NULL DEFAULT 'assembled',
            question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
            wrong_count INTEGER NOT NULL DEFAULT 1,
            total_count INTEGER NOT NULL DEFAULT 0,
            note TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL,
            PRIMARY KEY (owner_id, source_id, question_id)
          );
          CREATE INDEX IF NOT EXISTS paper_wrong_marks_source_idx
            ON paper_wrong_marks(owner_id, source_id, wrong_count DESC);
        `);
      },
    },
    {
      version: 28,
      name: "performance-indexes",
      checksum: "performance-indexes-v1",
      // 补齐高频查询外键与复合索引，消除全表扫描。
      up: sqlite => {
        sqlite.exec(`
          CREATE INDEX IF NOT EXISTS paper_items_question_idx
            ON paper_items(question_id, paper_id);
          CREATE INDEX IF NOT EXISTS assignment_items_question_idx
            ON assignment_items(question_id, assignment_id);
          CREATE INDEX IF NOT EXISTS documents_paper_set_idx
            ON documents(paper_set_id);
          CREATE INDEX IF NOT EXISTS question_assets_crop_key_idx
            ON question_assets(crop_key);
          CREATE INDEX IF NOT EXISTS questions_status_doc_idx
            ON questions(status, document_id);
          CREATE INDEX IF NOT EXISTS questions_wrong_status_updated_idx
            ON questions(marked_wrong, status, updated_at DESC);
          CREATE INDEX IF NOT EXISTS extraction_runs_doc_page_created_idx
            ON extraction_runs(document_id, page_number, created_at DESC);
          CREATE INDEX IF NOT EXISTS document_jobs_status_lease_idx
            ON document_jobs(status, lease_expires_at);
          CREATE INDEX IF NOT EXISTS document_jobs_owner_updated_idx
            ON document_jobs(owner_id, updated_at DESC);
          ANALYZE;
        `);
      },
    },
  ]);
  initialized = true;
}

export async function ensureDatabase() {
  if (!initialized) initialize();
}

export function resetDatabaseBootstrap() {
  initialized = false;
}
