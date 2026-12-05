# Muse 自主成果同步（第一批，尚未生产验收）

Muse 继续负责搜索、判断、原生 Cron、持久化监控和 Telegram。总部仅接收成果；本变更没有扫描器、发信器或研究派单入口，不改变 V8 场景。Telegram 状态是经过 Muse 身份认证的自报回执，不是总部独立确认的送达证明。

## 连接器新增路径

正式域名仍为 `https://agent.your-domain.example`，复用安全存储库中的原始 Muse Bearer；请求头 `Authorization: Bearer <安全存储库引用>`、`Content-Type: application/json`。不复制凭据到本文、聊天或日志。

- `POST /v1/muse/news-batches`
- `POST /v1/muse/watch-targets/sync`
- `POST /v1/muse/heartbeat`

禁止查询参数、其他方法和任意转发。已有 `/v1/news/context` 可读去重上下文；正式任务创建、领取和报告写入仍暂停。三个接口成功均为 HTTP 200 `{ "accepted": true, "id": "...", "replayed": false }`，原样重传返回 `replayed:true`。相同 ID 不同内容为 409。ID 在这三个接口间共享命名空间，应使用不同前缀。

以下均为协议示例，不是真实新闻；运行时使用真实数据及当前 UNIX 秒时间。

### 新闻批次

```json
{
  "batch_id": "news-20261108T080000Z",
  "scanned_at": 1794124800,
  "historical": false,
  "events": [{
    "event_key": "example:official:release-example",
    "title": "协议示例：项目官方更新",
    "summary_zh": "示例内容，不得用作真实发现验收。",
    "news_at": 1794124500,
    "priority": "P1",
    "project_tags": ["Example"],
    "verified": "confirmed",
    "sources": ["https://example.com/official-update"]
  }],
  "telegram": [{
    "receipt_id": "telegram-example-123",
    "event_keys": ["example:official:release-example"],
    "status": "sent",
    "sent_at": 1794124800,
    "message_id": "123"
  }]
}
```

必填：batch_id、scanned_at、historical、events。每批 0–20 条，空扫描提交 `events:[]`，仍更新最近扫描时间。historical 必须是布尔值；超过 24 小时的扫描只能明确标记历史导入，历史导入不冒充最近工作。所有时间为 UTC UNIX 整数秒，最多允许 300 秒未来时钟偏差。

event_key 为稳定事件身份，不是媒体 URL/批次 ID；Muse 负责跨媒体语义归并。字段约束沿用现有新闻校验：标题、中文摘要、新闻时间、P0/P1/P2、项目标签、confirmed/unconfirmed/disputed、1–10 个 HTTPS 来源。只能填写已定义字段。可选 research_task_id 只能关联已由该 Muse 实际领取的现有任务，每批最多 5 个关联，不创建任务，也不改变任务状态。

D1 对 event_key 唯一保存；跨轮次更新最新内容、last_scanned_at 并合并来源。旧新闻表保持原样，联合查询按同一事件去重。较旧批次不覆盖较新内容。batch_id 重试时必须保留全部原始内容，包括时间和 Telegram 回执；若通知结果稍后才得到，用新的批次 ID 重报相同事件及新回执，不改旧批次。

telegram 可省略，最多 20 项。status 只能 sent/failed/unknown/not_sent；sent 必须有 sent_at 和 message_id。event_keys 必须属于本批次；receipt_id 本批次内唯一。不要上传 Telegram Token、聊天原文或隐私信息。

### 长期监控目标

```json
{"sync_id":"targets-example-v2","targets":[{"target_id":"example","version":2,"name":"Example","status":"paused","sources":["https://example.com/official"],"interval_seconds":1200,"last_checked_at":1794124800,"last_result":"本轮未发现经核实的重要更新"}]}
```

targets 为增量集合，每次最多 20 个、每个 Muse 最多 100 个（含删除墓碑）。全部示例字段必填，last_checked_at 可 null，last_result 可空字符串。status 为 active/paused/deleted；来源 1–10 个 HTTPS 地址；interval_seconds 为 300–2592000。每次修改（包括检查结果）必须递增 version 正整数。同版本同内容幂等；同版本不同内容、旧版本均 409，整批回滚。省略目标不会删除。删除保留墓碑，防止旧数据复活。恢复必须使用明确更高版本。总部是状态镜像，不代替 Muse 真正停掉其原生监控。

### 认证通信与活动

```json
{"heartbeat_id":"heartbeat-20261108T080000Z","observed_at":1794124800,"activity":"scanning"}
```

activity 为 idle/scanning/researching/notifying/error；可选 task_id 也必须是该 Muse 已领取任务。observed_at 不能早于 24 小时。last_authenticated_at 由服务端接收合法同步时生成，不接受客户端伪造；原样重传只刷新通信时间，不重放旧活动。30 分钟以内显示“近期有认证通信”，超时显示通信过期，不据此宣称在线或正在研究。活动明确标注 Muse 自报；正式任务/报告以原任务数据库为准。

## 错误与重试

400/403 修正数据或权限，不循环重试；401 停止并报告连接器凭据问题；409 停止冲突批次并核对本地版本，不自动提高版本覆盖暂停；429 遵守 Retry-After 并加入随机退避，单批最多 3 次；503 记录错误码后本轮跳过，不要用新 ID 狂重试：`muse_sync_killed` 表示一键停止，`muse_sync_window_closed` 表示窗口关闭或过期，`muse_sync_paused` / `gateway_sync_paused` / `gateway_paused` 表示开关关闭，`muse_sync_requires_tasks_paused` 表示总部任务/扫描开关不符合同步条件。总部恢复接收后，下一轮用原协议继续发送即可。网络结果不确定时重传原始 ID 和原始内容，不生成新 ID。Muse 应持久化待确认批次，避免重启丢失或无限积压。不要在本地写死总部窗口截止时间。

## 独立控制及成本边界

默认关闭。Intel 必须 `MUSE_SYNC_ENABLED=1` 且未设置 `MUSE_SYNC_KILL=1`，并且 D1 `muse_sync_window` 为有效窗口（`enabled=1`，`start_at`/`stop_at` 为有效 UNIX 秒，单窗口不超过 7 天）；缺失、未开始、到期、超长、已停用均拒绝，返回 `muse_sync_window_closed`。杀死开关返回 `muse_sync_killed`。表为空时用环境变量 `MUSE_SYNC_START_AT`/`MUSE_SYNC_STOP_AT` 播种。剩余不足 48 小时且窗口仍有效时，Intel 定时任务会把截止时间延长到当前时间起最多 7 天；已过期或已杀死的窗口不会被自动重开。并且必须 TASK_INTAKE_PAUSED=1、TASK_WRITES_PAUSED=1、NEWS_SCAN_ENABLED=0。Gateway 还需 GATEWAY_ENABLED=1、GATEWAY_SYNC_ENABLED=1。`GATEWAY_WINDOW_MODE=auto` 时 Gateway 不再用 `GATEWAY_STOP_AT` 截止，是否接收以 Intel 为准；该模式未开启时仍按 `GATEWAY_STOP_AT` 到期停止。详见 `docs/muse-sync-auto-renew.md`。

保留节点近似入口限流及 D1 全局限流；sync 默认每分钟 12 次（另受全局限制），D1 同步预算每 UTC 日最多 600 次，重试和验证失败也计数。请求体上限 131072 字节；单条标题最多 200 字符、摘要 4000 字符、项目标签最多 10 个且每个 60 字符。建议每 20 分钟 1 个批次、1 个心跳，目标变化时才同步：每日约 144 次加目标变更，最多三次重试仍受 600 次硬限制。此上限不限制网络攻击在入口产生的请求、不包含其他服务共享用量，也不等于绝对零账单；不创建任何付费资源。历史导入分批并受相同预算。到期停同步不影响 Muse 自身研究/Telegram。

## 待批准的单次生产升级顺序

1. 审核合并本 PR，保留同步和原任务暂停、旧扫描关闭。记录现有 Worker/Pages 版本、绑定及截止时间；只检查凭据名称，不读取/轮换值。
2. 导出现有正式 D1 备份并记录可恢复时间点。先在副本应用 0004，核对旧表行数及报告哈希；正式只追加 0004_muse_sync.sql（0001–0003 已存在时不可重复初始化）。由 D1 迁移机制记录版本，失败停止，不继续发布。迁移不在当前 PR 自动执行。
3. 受控发布 Intel、管理代理和现有面板，再更新现有 Gateway 白名单。Gateway 更新保留已有 Secret（不得用过时 Bootstrap 凭据覆盖已轮换摘要）。不公开 Intel、不改 Access、不启动 Cron。现有暂停部署流程继续关闭同步；启用窗口为单独授权操作。
4. 配置最多 24 小时同步窗口，两个任务暂停保持 1，NEWS_SCAN_ENABLED 保持 0；用错误凭据验证拒绝、正确凭据验证三个接口。禁止测试领取任务。
5. Muse 下一轮真实结果上报：核对真实来源、批次重复不增记录、空扫描更新时间、暂停版本不能复活、Telegram 自报回执关联、网页及 iPhone 展示；核对历史任务与报告不变。当前本地合成测试不替代此项验收。

紧急停止：把 Intel `MUSE_SYNC_KILL` 设为 `1`（推荐，立即拒绝同步并阻止自动续期）；或 `MUSE_SYNC_ENABLED=0`；或 Gateway `GATEWAY_SYNC_ENABLED=0`；必要时 `GATEWAY_ENABLED=0`。代码回滚到记录版本时保留追加表及数据，不删除迁移、不恢复旧库覆盖新数据。旧版查询不认识新表但历史任务继续可读。先暂停再回滚；回滚后重新核对所有暂停开关与 Service Binding。无凭据变更。

管理员面板通过原 Access 认证代理 GET `/api/intelligence/muse/status`（内部 `/v1/muse/status`），只有管理员可读。新闻原 GET 路由保持兼容并附加 origin/historical/research_task_ids；页面继续通过原任务详情读取报告，无浏览器管理员 Bearer。
