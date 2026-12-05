-- Shared across Worker instances/PoPs via D1 writes; no in-memory allowances.
CREATE TABLE intelligence_rate_limits (
 scope TEXT NOT NULL,
 subject TEXT NOT NULL,
 window_start INTEGER NOT NULL,
 hits INTEGER NOT NULL CHECK(hits > 0),
 expires_at INTEGER NOT NULL,
 PRIMARY KEY(scope,subject,window_start)
);
CREATE INDEX intelligence_rate_limits_expiry ON intelligence_rate_limits(expires_at);
