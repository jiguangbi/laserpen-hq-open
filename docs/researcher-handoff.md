# Muse P0/P1 → 研究员转交

总部不重新评分。Muse 上报的 `priority` 字段是唯一依据：只有恰好等于 `P0` 或 `P1` 的事件才会尝试转交。`P2` 不会发送。

## 开关

- `RESEARCHER_HANDOFF_ENABLED=1` 才会发送。缺省或任何其他值都关闭。生产部署保持 `0`，直到研究员侧的 webhook routine 地址已写入 Secret。
- 旧变量 `NEWS_WEBHOOK_ENABLED` 仍然必须为 `0`。打开它不会走新路径，而且会让预留的 `reserveResearchWake` 直接 503。正式发布预检也禁止把它设为 `1`。
- `RESEARCHER_HANDOFF_DAILY_LIMIT` 可选，整数 0–3，缺省 3。按北京时间（UTC+8）自然日计数。

## 目标

研究员是 Grok Bot，不能被任意 URL 叫醒，必须先在研究员 Bot 上建立一条 webhook 触发的 routine，再把面板里的 URL 和 sender key 配到总部：

- Secret `RESEARCHER_WEBHOOK_URL`：routine 的 HTTPS webhook 地址
- Secret `RESEARCHER_WEBHOOK_TOKEN`（可选）：sender key。如果配置了，请求会带 `Authorization: Bearer <token>`

没有可用的 HTTPS URL 时记 `skipped_no_target`，不占用当日名额，也不向外部发请求。

## 请求格式

```
POST {RESEARCHER_WEBHOOK_URL}
Content-Type: application/json
Authorization: Bearer {RESEARCHER_WEBHOOK_TOKEN}   # 仅当该 Secret 存在
```

```json
{
  "type": "laserpen.researcher_handoff.v1",
  "priority": "P0",
  "event_key": "stable-event-id",
  "title": "标题",
  "summary_zh": "中文摘要",
  "news_at": 1790000000,
  "verified": "confirmed",
  "project_tags": ["Example"],
  "sources": ["https://example.com/official"],
  "batch_id": "muse-batch-...",
  "scanned_at": 1790000120,
  "historical": false
}
```

`priority` 原样来自 Muse，总部不会改写。研究员 routine 应读取唤醒块 `<webhook_event>` 中的这些字段。期望 HTTP 2xx；一次超时 5 秒；不跟随重定向。

## 限制

- 只处理新接收且非回放的 `POST /v1/muse/news-batches`。历史导入（`historical=true`）不转交。
- 不会回扫 `news_events` 里旧扫描器留下的记录。
- 去重键是 Muse 的 `event_key`（同时写入 `fingerprint`）。已 `sent` 或 `failed` 的事件不再发送。
- 同一北京日最多成功或失败尝试 3 次。超出记 `skipped_cap`，可以在下一个北京日再试（因为尚未送达）。
- `skipped_no_target` 在 URL 补上之后可以再试。
- 发送失败记 `failed`，不自动连打，避免重试风暴。
- 转交失败不影响入库：Muse 仍然收到原来的 200。

## 一键停止

把 `laserpen-hq-intel-production` 的 `RESEARCHER_HANDOFF_ENABLED` 设回 `0` 并保存。无需改 Muse，也无需新的 cron。
