CREATE TABLE researcher_handoffs(
  event_key TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  priority TEXT NOT NULL,
  day TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed','skipped_cap','skipped_no_target')),
  attempt_count INTEGER NOT NULL DEFAULT 1,
  last_attempt_at INTEGER NOT NULL,
  http_status INTEGER,
  error TEXT,
  batch_id TEXT
);
CREATE INDEX researcher_handoffs_day ON researcher_handoffs(day, status);
CREATE TABLE researcher_handoff_budget(
  day TEXT PRIMARY KEY,
  used INTEGER NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 3)
);
