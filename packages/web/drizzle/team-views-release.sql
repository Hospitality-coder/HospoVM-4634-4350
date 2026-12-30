-- Add only. Existing department, venues, shifts and requests remain unchanged.
ALTER TABLE profiles ADD COLUMN team TEXT CHECK (team IS NULL OR team IN ('FOH', 'BOH', 'Both'));
CREATE TABLE IF NOT EXISTS roster_pdfs (
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  team TEXT NOT NULL CHECK (team IN ('FOH', 'BOH')),
  object_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  size INTEGER NOT NULL,
  posted_at INTEGER NOT NULL,
  PRIMARY KEY (venue_id, week_start, team)
);
