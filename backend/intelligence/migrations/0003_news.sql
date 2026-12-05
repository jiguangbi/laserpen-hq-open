CREATE TABLE news_scans(task_id TEXT PRIMARY KEY REFERENCES intelligence_tasks(id),slot INTEGER NOT NULL UNIQUE,imported_at INTEGER,ingest_error TEXT,input_tokens INTEGER,output_tokens INTEGER,estimated_cost_usd REAL,cost_basis TEXT NOT NULL DEFAULT 'unknown');
CREATE TABLE news_events(event_key TEXT PRIMARY KEY,title TEXT NOT NULL,summary_zh TEXT NOT NULL,news_at INTEGER NOT NULL,priority TEXT NOT NULL CHECK(priority IN ('P0','P1','P2')),project_tags TEXT NOT NULL,verified TEXT NOT NULL CHECK(verified IN ('confirmed','unconfirmed','disputed')),first_scanned_at INTEGER NOT NULL,last_scanned_at INTEGER NOT NULL,scan_task_id TEXT NOT NULL REFERENCES news_scans(task_id));
CREATE TABLE news_sources(event_key TEXT NOT NULL REFERENCES news_events(event_key),url TEXT NOT NULL,PRIMARY KEY(event_key,url));
CREATE INDEX news_time ON news_events(news_at DESC,event_key);
CREATE TABLE news_dispatch_budget(day TEXT PRIMARY KEY,used INTEGER NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 3));
