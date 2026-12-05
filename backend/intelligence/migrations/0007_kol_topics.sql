-- Additive: KOL hot-topic intake and its own researcher handoff ledger/budget. No existing table is touched.
CREATE TABLE kol_topic_reports(
  report_id TEXT PRIMARY KEY,
  payload_hash TEXT NOT NULL,
  scanned_at INTEGER NOT NULL,
  topic_count INTEGER NOT NULL,
  accepted_count INTEGER NOT NULL,
  received_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE kol_topics(
  topic_key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  distinct_kol_count INTEGER NOT NULL CHECK(distinct_kol_count>=10),
  claimed_kol_count INTEGER NOT NULL,
  kol_handles TEXT NOT NULL,
  post_urls TEXT NOT NULL,
  project_tags TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  window_hours INTEGER NOT NULL,
  watchlist_version TEXT NOT NULL,
  first_reported_at INTEGER NOT NULL,
  last_reported_at INTEGER NOT NULL,
  report_count INTEGER NOT NULL DEFAULT 1,
  last_report_id TEXT NOT NULL
);
CREATE INDEX kol_topics_time ON kol_topics(last_reported_at DESC);
CREATE TABLE kol_topic_handoffs(
  topic_key TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed','skipped_cap','skipped_no_target')),
  attempt_count INTEGER NOT NULL DEFAULT 1,
  last_attempt_at INTEGER NOT NULL,
  http_status INTEGER,
  error TEXT,
  report_id TEXT
);
CREATE INDEX kol_topic_handoffs_day ON kol_topic_handoffs(day, status);
CREATE TABLE kol_topic_handoff_budget(
  day TEXT PRIMARY KEY,
  used INTEGER NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 3)
);
