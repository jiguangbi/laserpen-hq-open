# 情报研究任务 API v1

本阶段仅为独立 Worker + D1 后端。尚未连接真实 Muse，尚未部署到云端；V8前端/成员本地数据/旧Python状态接口均不改动。未来使用 运维人员 分配的独立 HTTPS API 域名，不使用或重写现有主站路由。

## 认证与最小权限

所有接口需 `Authorization: Bearer <服务端凭据>`，不能用查询参数或Cookie。未配置或角色凭据配置错误时503；凭据缺失/错误401；角色越权403。管理员凭据仅存管理员服务/安全命令行环境，Muse凭据仅配置到Muse安全存储；都不进入浏览器、localStorage、仓库、任务正文或日志。

Worker只保存两份凭据的SHA256摘要（ADMIN_TOKEN_SHA256、MUSE_TOKEN_SHA256）；运维人员 生成两个不同的至少32随机字节凭据并安全交付相应主体。摘要也用Worker Secret保存。摘要不是GitHub/Cloudflare Token，调用方不需要平台权限。另需RATE_LIMIT_HMAC_KEY和ALLOWED_API_HOSTS，详见[安全加固](SECURITY.md)。Worker需独立随机LEASE_SIGNING_KEY用于每个领取租约的HMAC令牌，不能与角色凭据相同或交付客户端。比较时固定长度摘要参与恒定工作量比较。

| 接口 | 管理员 | Muse |
|---|---|---|
| POST /v1/tasks | 创建研究任务 | 禁止 |
| GET /v1/tasks?status=&limit=&after= | 分页查任务与报告 | 禁止 |
| GET /v1/tasks/:id | 查询任一任务/报告 | 仅查询本Agent已领取过的任务；其他404 |
| POST /v1/tasks/claim | 禁止 | 领取固定MUSE_AGENT_ID研究队列 |
| POST /v1/tasks/:id/result | 禁止 | 仅当前租约可提交结果，需附租约令牌 |
| POST /v1/tasks/expire | 清理过期租约 | 禁止 |

没有删除、任意SQL、跨部门/其他Agent控制、用户角色管理或浏览器凭据接口。CORS不开放，HTTPS默认强制；local配置仅为loopback HTTP调试提供显式LOCAL_TESTING开关，运维人员的远端配置不得设置该开关。

## 创建：POST /v1/tasks（管理员）

请求Content-Type为application/json；未知字段拒绝。

```json
{"id":"research-20261104-001","title":"合成研究任务","prompt":"整理指定研究问题并给出引用来源。","max_attempts":3,"lease_seconds":300}
```

id由管理员提供，1–96位字母/数字/`_.-`，首位须字母/数字；title 1–200字符，prompt 1–20000字符。max_attempts整数1–5，默认3；lease_seconds整数30–3600秒，默认300。所有任务固定分配至服务器配置的Muse研究队列，不能由请求指定其他身份。

首次201，`{"task":{...},"replayed":false}`。同id且相同规范化请求200/replayed=true；字段顺序不影响幂等，文本或设置不同则409/task_id_conflict，不覆盖原任务。已完成任务的相同创建请求也不会重启它。

## 领取：POST /v1/tasks/claim（Muse）

```json
{"claim_id":"muse-run-unique-id-001"}
```

claim_id格式与任务id相同；Muse每次新领取生成唯一值，同一次请求网络重试复用原值。服务在单条SQL条件UPDATE内从pending队列选最早的任务，更新running/attempts/lease；触发器在同一事务写入不可复用的领取记录。不能先GET任务再自行声明领取。

成功200：
```json
{"task":{"id":"research-20261104-001","status":"running","claim_id":"muse-run-unique-id-001","attempts":1,"lease_expires_at":1793836800},"lease_token":"本次领取返回的临时令牌"}
```

示例仅展示部分字段，真实响应还含title/prompt等。租约令牌只在领取响应返回，查询不返回令牌。空队列204，无响应体。同claim_id并发/重试恢复同一租约；领取记录永久保留，已经过期或结束的claim_id再次请求409/claim_expired_or_finalized，不会悄悄领取另一任务。

lease_token不是角色凭据替代品，提交必须同时持有Muse Bearer、claim_id与本次lease_token。响应丢失时复用claim_id可以恢复，不能为同一重试换ID。

## 提交：POST /v1/tasks/:id/result（Muse）

成功报告：
```json
{"claim_id":"muse-run-unique-id-001","lease_token":"领取响应中的值","status":"completed","report":{"markdown":"# 研究报告\n正文与结论","sources":["https://example.com/source"]}}
```

markdown非空，最多50000字符；sources可省略，最多20个HTTPS URL，每个最长2048字符。服务只保存URL，不请求这些URL；不执行报告内容。将来前端展示Markdown时需另行做内容净化，本阶段没有展示面板。

主动失败：
```json
{"claim_id":"muse-run-unique-id-001","lease_token":"领取响应中的值","status":"failed","error":"研究数据不足，无法完成"}
```

error非空，最多2000字符；completed不接受error，failed不接受report。报告提交首次200/replayed=false；同一租约且相同规范化内容重试200/replayed=true，不重复写入；不同报告409/result_conflict。并发首次提交只能有一个结果生效。租约令牌不正确403；过期、旧执行者、非running、被重新领取均409，不能覆盖新结果。

## 状态与超时

- pending → running：原子领取，attempts递增。
- running → completed：当前未过期租约提交有效报告。
- running → failed：当前租约主动提交错误，直接终结，不自动重试主动失败。
- running超时：若attempts < max_attempts，回pending等待新领取；否则failed，failure_reason=lease_timeout。
- completed/failed为终态；不能再领取或通过创建请求覆盖。第一阶段没有管理员重试/取消接口；需要重做时管理员明确创建新任务ID。

时间判断以数据库unixepoch为准，租约到期边界拒绝提交。失败/超时不允许旧租约提交。前端查询、领取及管理员expire会惰性清理；也实现了scheduled处理器，运维人员可选配Cron。没有Cron/请求时，表中running可暂时保留，但过期提交仍原子拒绝；不能声称具有独立后台时钟守护进程。没有续租接口：运维人员应按Muse执行时长设置租约，最长一小时。

## 查询与错误

管理员列表默认limit=20，范围1–50，按任务id字典序分页（不是时间排序）；after传上页next_cursor，status可选pending/running/completed/failed。详情404表示不存在或Muse没有查看权限。任务字段含created_at/updated_at/finished_at等Unix秒、attempts/max_attempts、失败原因及result。内部request_hash、result_hash和租约签名密钥不出现在响应。

JSON错误结构为`{"error":"machine_readable_code","request_id":"服务端UUID"}`，响应同时带X-Request-ID。400格式/校验错误，401未认证，403无权限，404接口/任务不存在，409幂等/租约冲突，413请求过大，415非JSON，421未授权主机，429额度耗尽（带Retry-After），500内部失败（不暴露SQL/堆栈），503服务未配置。请求体最大128KiB（流式累计执行上限，即使无Content-Length也检查）。成功和错误均no-store。

HTTP响应丢失/暂时500可指数退避，创建复用id、领取复用claim_id、结果复用原payload。409应查询状态并停止旧执行者的写入；204空队列等待下一定时轮询，禁止紧循环。Muse只做GET/POST即可完成，不需DELETE、浏览器Cookie、Cloudflare登录或D1权限。

## 接入前限流与机器入口

所有接口现在还需[SECURITY.md](SECURITY.md)所述D1迁移0002、新Secret和允许域名配置。认证失败、领取和报告提交有持久跨实例配额；429须按Retry-After退避并保持幂等ID不变。Worker不提供交互式登录或CORS，公网Access策略由运维人员配置为专用机器认证，不能把邮箱验证码页交给Muse。无效原值401，Worker保存的SHA256摘要不能当Bearer使用。

### 入口双层限流补充

Muse本阶段仅发送自己的原始Bearer；管理员使用独立Bearer。不要求Access Service Token三头方案。请求在D1前经过原生节点近似限流，D1继续执行全局与身份预算。429按Retry-After退避，保留原claim_id及报告内容；原生保守建议60秒，不表示精确重置时间。缺原生Binding返回503 `edge_rate_limit_not_configured`，Binding异常/非法返回为503 `edge_rate_limit_unavailable`，Retry-After=30，且不访问D1；配置由运维人员处理，客户端不能绕过。参见SECURITY.md。
