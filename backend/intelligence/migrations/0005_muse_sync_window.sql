-- Append-only: durable Muse sync window for auto-renewal. No drops or legacy rewrites.
CREATE TABLE muse_sync_window(
  id INTEGER PRIMARY KEY CHECK(id=1),
  start_at INTEGER NOT NULL,
  stop_at INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),
  updated_at INTEGER NOT NULL DEFAULT(unixepoch()),
  updated_by TEXT NOT NULL
);
