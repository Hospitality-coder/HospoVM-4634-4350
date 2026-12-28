CREATE TABLE IF NOT EXISTS onboarding_stage_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  journey_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  stage_order INTEGER NOT NULL,
  started_at INTEGER,
  approved_by TEXT,
  approved_at INTEGER,
  note TEXT,
  step_snapshot TEXT NOT NULL,
  restarted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS onboarding_stage_attempt_user_idx ON onboarding_stage_attempts(user_id, journey_id, restarted_at);
CREATE TABLE IF NOT EXISTS onboarding_retry_modules (
  attempt_id TEXT NOT NULL REFERENCES onboarding_stage_attempts(id) ON DELETE CASCADE,
  module_id INTEGER NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
  score INTEGER,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (attempt_id, module_id)
);
CREATE TABLE IF NOT EXISTS checklist_run_details (
  run_id INTEGER PRIMARY KEY NOT NULL REFERENCES checklist_runs(id) ON DELETE CASCADE,
  checklist_name TEXT NOT NULL,
  items TEXT NOT NULL,
  answered_at TEXT NOT NULL,
  proof_ids TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checklist_proof_uploads (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  checklist_id INTEGER NOT NULL REFERENCES checklists(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  item_id TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS checklist_proof_created_idx ON checklist_proof_uploads(created_at);
