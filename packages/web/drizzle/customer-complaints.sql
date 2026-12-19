-- Additive; existing data stays unchanged. Apply before deploying the complaint tracker.
CREATE TABLE IF NOT EXISTS customer_complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  happened_on TEXT NOT NULL,
  complaint TEXT NOT NULL,
  status TEXT DEFAULT 'new' NOT NULL,
  response TEXT,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS customer_complaints_venue_status_idx ON customer_complaints(venue_id, status);
