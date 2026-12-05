-- 仅SELECT，运维人员只在获批的隔离D1执行；输出可能含新闻，请受控保存。
SELECT name,type FROM sqlite_master WHERE name IN ('intelligence_tasks','intelligence_claims','intelligence_claim_journal','intelligence_rate_limits','news_scans','news_events','news_sources','news_dispatch_budget','news_time') ORDER BY name;
SELECT status,COUNT(*) AS count FROM intelligence_tasks GROUP BY status;
SELECT n.task_id,n.slot,t.status,t.attempts,t.max_attempts,t.created_at,t.finished_at,n.imported_at,n.ingest_error,n.input_tokens,n.output_tokens,n.estimated_cost_usd,n.cost_basis FROM news_scans n JOIN intelligence_tasks t ON t.id=n.task_id ORDER BY slot DESC LIMIT 20;
SELECT event_key,title,priority,verified,news_at,project_tags,first_scanned_at,last_scanned_at,scan_task_id FROM news_events ORDER BY last_scanned_at DESC LIMIT 100;
SELECT event_key,COUNT(*) AS sources_count FROM news_sources GROUP BY event_key;
SELECT day,used FROM news_dispatch_budget ORDER BY day DESC LIMIT 7;
