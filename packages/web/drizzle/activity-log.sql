-- Additive; does not backfill or modify operational data.
CREATE TABLE IF NOT EXISTS manager_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  melbourne_date TEXT NOT NULL,
  area TEXT NOT NULL,
  action TEXT NOT NULL,
  record TEXT NOT NULL,
  venue_id INTEGER
);
CREATE INDEX IF NOT EXISTS manager_activity_day_idx ON manager_activity (melbourne_date, id);
CREATE INDEX IF NOT EXISTS manager_activity_area_idx ON manager_activity (area, id);
