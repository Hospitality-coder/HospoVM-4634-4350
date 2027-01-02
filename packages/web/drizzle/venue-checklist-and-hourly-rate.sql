-- Preserve existing rates, team assignments and profile data.
BEGIN IMMEDIATE;
CREATE TABLE profiles_new (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'staff', position TEXT NOT NULL DEFAULT 'Team Member',
  department TEXT NOT NULL DEFAULT 'FOH', phone TEXT, hourly_rate REAL,
  employment_type TEXT NOT NULL DEFAULT 'Casual', start_date TEXT, primary_venue_id INTEGER REFERENCES venues(id),
  avatar_color TEXT NOT NULL DEFAULT '#B8924A', active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0, created_at INTEGER,
  team TEXT CHECK (team IS NULL OR team IN ('FOH', 'BOH', 'Both'))
);
INSERT INTO profiles_new (user_id, role, position, department, phone, hourly_rate, employment_type, start_date, primary_venue_id, avatar_color, active, must_change_password, created_at, team)
SELECT user_id, role, position, department, phone, hourly_rate, employment_type, start_date, primary_venue_id, avatar_color, active, must_change_password, created_at, team FROM profiles;
DROP TABLE profiles;
ALTER TABLE profiles_new RENAME TO profiles;
-- Existing checklists infer categories from their tasks until first edited.
ALTER TABLE checklists ADD COLUMN categories TEXT;
COMMIT;
