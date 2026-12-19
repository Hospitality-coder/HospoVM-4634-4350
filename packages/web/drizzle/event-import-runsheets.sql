CREATE TABLE IF NOT EXISTS event_booking_status (
  event_id INTEGER PRIMARY KEY NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  status TEXT CHECK (status IN ('definite', 'tentative')),
  function_type TEXT
);
CREATE TABLE IF NOT EXISTS event_runsheets (
  id TEXT PRIMARY KEY NOT NULL,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS event_runsheets_event_idx ON event_runsheets(event_id);
CREATE TABLE IF NOT EXISTS event_runsheet_grants (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, venue_id)
);
