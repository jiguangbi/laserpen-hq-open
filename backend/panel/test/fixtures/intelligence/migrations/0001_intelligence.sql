CREATE TABLE intelligence_tasks (
 id TEXT PRIMARY KEY NOT NULL,
 title TEXT NOT NULL,
 prompt TEXT NOT NULL,
 assigned_agent_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','completed','failed')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0 AND attempts <= max_attempts),
 max_attempts INTEGER NOT NULL CHECK(max_attempts BETWEEN 1 AND 5),
 lease_seconds INTEGER NOT NULL CHECK(lease_seconds BETWEEN 30 AND 3600),
 claim_id TEXT,
 lease_expires_at INTEGER,
 result_json TEXT,
 result_hash TEXT,
 failure_reason TEXT,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
 finished_at INTEGER,
 UNIQUE(assigned_agent_id, claim_id),
 CHECK(status <> 'running' OR (claim_id IS NOT NULL AND lease_expires_at IS NOT NULL)),
 CHECK(status <> 'completed' OR result_json IS NOT NULL)
);
CREATE INDEX intelligence_tasks_queue ON intelligence_tasks(assigned_agent_id,status,created_at,id);
CREATE INDEX intelligence_tasks_expiry ON intelligence_tasks(status,lease_expires_at);
CREATE TABLE intelligence_claims (
 agent_id TEXT NOT NULL,
 claim_id TEXT NOT NULL,
 task_id TEXT NOT NULL REFERENCES intelligence_tasks(id),
 attempt INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(agent_id,claim_id)
);
-- The lease journal is inserted in the same SQLite statement/transaction as the claim.
-- Reusing a claim request ID can never silently take a different task.
CREATE TRIGGER intelligence_claim_journal
AFTER UPDATE OF claim_id ON intelligence_tasks
WHEN NEW.status='running' AND NEW.claim_id IS NOT NULL AND (OLD.claim_id IS NULL OR NEW.claim_id<>OLD.claim_id)
BEGIN
 INSERT INTO intelligence_claims(agent_id,claim_id,task_id,attempt,expires_at)
 VALUES(NEW.assigned_agent_id,NEW.claim_id,NEW.id,NEW.attempts,NEW.lease_expires_at);
END;
