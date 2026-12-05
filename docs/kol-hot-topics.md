# KOL 热点话题（Muse → 总部 → 研究员）

研究 agent 在新闻之外，可监控一份自备的 X 账号名单。同一话题在滚动 24 小时内被 **不少于阈值数量的不同名单内账号** 讨论，才上报给总部。仓库里的名单是示例（`example-v1`，16 个占位账号），正式使用前请换成自己的名单。默认阈值为 10。总部自己重新数名单内去重账号数，按 `topic_key` 去重存储，可选转交研究员，**额度与新闻转交分开**。

## 名单（总部为准）

- 数据：`backend/intelligence/data/kol-watchlist.json`（版本 `example-v1`，示例名单，请自行替换）
- 代码模块：`backend/intelligence/src/kol-watchlist.js`（由数据文件生成，测试保证一致）
- Muse 读取：`GET https://agent.your-domain.example/v1/muse/kol-watchlist`（Muse 现有 Bearer，网关放行）

## 上报接口

`POST https://agent.your-domain.example/v1/muse/kol-topics`，Muse 现有 Bearer，`Content-Type: application/json`。受现有 Muse 同步窗口、`MUSE_SYNC_KILL`、网关 `GATEWAY_SYNC_ENABLED` 和每日 600 次同步额度约束。

```json
{
  "report_id": "kol-20261111-1340-a1b2c3",
  "scanned_at": 1794426000,
  "topics": [
    {
      "topic_key": "example-protocol-airdrop-snapshot",
      "title": "Example Protocol airdrop snapshot",
      "summary": "One or two sentences on what is being discussed.",
      "distinct_kol_count": 12,
      "kol_handles": ["handle1", "handle2"],
      "post_urls": ["https://x.com/handle1/status/1900000000000000001"],
      "first_seen_at": 1794390000,
      "window_hours": 24,
      "project_tags": ["Example"]
    }
  ]
}
```

校验：

- 结构错误（未知字段、topic_key 不是小写 slug、非 x.com/twitter.com 的 status 链接、window_hours>24、时间在未来等）→ 整个请求 400，不写入。
- 同一 `report_id` 原样重发 → 200 `replayed:true`；同一 `report_id` 内容不同 → 409。
- 总部按名单重新数去重账号（大小写、@、重复都合并，名单外账号忽略并在 `ignored_handles` 返回）。不足 10 → 该话题 `rejected/below_threshold`，不存储。
- 作者不在名单内的帖子链接会被丢弃（`ignored_post_urls`）；一条名单内帖子都没有 → `rejected/no_listed_kol_posts`。
- 存储的 `distinct_kol_count` 是总部数出来的，Muse 自报的数存为 `claimed_kol_count`。
- 同一 `topic_key` 再次上报 → `updated`，刷新人数/链接/摘要，`first_seen_at` 取最早，**不会再次转交**。

管理员可 `GET /v1/muse/kol-topics` 看最近 50 条（只读，网关不放行）。

## 开关

| 变量 | 缺省 | 作用 |
|---|---|---|
| `KOL_TOPIC_INGEST_ENABLED` | `1` | 设为 `0` 时上报返回 503 `kol_topic_ingest_paused` |
| `KOL_TOPIC_HANDOFF_ENABLED` | `0` | 只有 `1` 才向研究员发送 |
| `KOL_TOPIC_DAILY_LIMIT` | `3` | 0–3，北京时间自然日，独立表 `kol_topic_handoff_budget`，与新闻 `researcher_handoff_budget` 互不占用 |

复用研究员 Secret `RESEARCHER_WEBHOOK_URL` / `RESEARCHER_WEBHOOK_TOKEN`（`Authorization: Bearer`）。投递规则与新闻一致：5 秒超时，不跟随重定向，失败不自动重试，失败不影响 Muse 的 200。

## 转交给研究员的请求体

```json
{
  "type": "laserpen.kol_hot_topic.v1",
  "kind": "kol_hot_topic",
  "topic_key": "example-protocol-airdrop-snapshot",
  "title": "...",
  "summary": "...",
  "distinct_kol_count": 12,
  "threshold_distinct_kols": 10,
  "kol_handles": ["..."],
  "post_urls": ["https://x.com/.../status/..."],
  "project_tags": ["..."],
  "first_seen_at": 1794390000,
  "window_hours": 24,
  "watchlist_version": "example-v1",
  "report_id": "...",
  "scanned_at": 1794426000
}
```

与新闻转交 `laserpen.researcher_handoff.v1` 区分：没有 `priority` / `event_key`。

## 数据表（迁移 `0007_kol_topics.sql`，纯新增）

`kol_topic_reports`、`kol_topics`、`kol_topic_handoffs`、`kol_topic_handoff_budget`。

## 关闭

- 停止转交：`KOL_TOPIC_HANDOFF_ENABLED=0`。
- 停止接收：`KOL_TOPIC_INGEST_ENABLED=0`（或现有 `MUSE_SYNC_KILL=1`，会同时停新闻）。
