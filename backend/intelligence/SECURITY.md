# Muse 接入前安全加固（运维人员 执行清单）

本轮只更新PR #6和本地验证；没有读取、生成或交付任何真实Muse凭据，没有修改Cloudflare测试/生产配置。运维人员此前报告的41项真实HTTP测试是旧版本结果，本报告不把它们当成本次安全变更已上线的证明。

## 0. 原生入口限流（本次新增，D1之前）

请求顺序：HTTPS/配置/主机校验 → 可信CF来源IP的HMAC → `EDGE_GLOBAL_LIMITER.limit()` → `EDGE_IP_LIMITER.limit()` → D1入口全局/IP预算 → 应用身份认证 → D1认证失败或角色操作预算 → 任务处理。原生两检查均在第一次D1调用之前，对正确/错误/缺失Bearer一视同仁；大量认证失败、领取与报告提交均先被粗筛。D1已有认证失败、领取、提交及全局预算不变。

原生Binding由Cloudflare管理，不是自行维护Worker内存计数器。**按Cloudflare节点近似计数、最终一致，可超出阈值，不是全球严格限流**；不同节点独立额度，本地模拟测试不能证明云端一致性。跨节点总预算仍依靠D1的原子固定窗口。原生拒绝429，Retry-After=60是保守退避建议，不是精确剩余窗口。绑定缺失/没有limit方法返回503 edge_rate_limit_not_configured；异常或非布尔success返回503 edge_rate_limit_unavailable，Retry-After=30，均不访问D1、不回退绕过。异常内容不记录/回传。

原生全局键为固定常量，来源键为独立密钥HMAC的可信CF IP；不读取Bearer生成键，不使用请求路径、任务ID、查询串或客户端自报身份。不同允许域名共享键；更换Bearer不会刷新入口额度。IP可能共享NAT或轮换，由两级及D1总额度共同保护。

运维人员在**独立测试Worker**配置以下ratelimits；本仓库wrangler.local.jsonc只有本地示例，不是云端配置：

```json
{"ratelimits":[
 {"name":"EDGE_GLOBAL_LIMITER","namespace_id":"91001","simple":{"limit":1200,"period":60}},
 {"name":"EDGE_IP_LIMITER","namespace_id":"91002","simple":{"limit":150,"period":60}}
]}
```

name必须完全一致。namespace_id须为账户内有效正整数字符串，运维人员检查91001/91002是否已被其他项目占用，必要时分配两个不同且独立的ID，不能污染或共享主站计数。每个Worker环境显式配置，别假设环境继承；阈值是起始建议，运维人员按合成负载评估，不复制测试harness高阈值。period只支持10/60秒，本实现固定按60秒提示退避，建议保持60。Worker运行时能验证绑定接口和结果，不能反查部署阈值/namespace，运维人员必须审阅实际部署元数据。

本次不需要新D1迁移，0001/0002仍须存在。原生全局1200/来源150比D1入口1000/120稍宽，用于粗筛；不保证所有进入D1的流量都合法，不保证费用上限。分布式来源、IPv6轮换仍需独立API边缘防护与监控。

## 1. 持久、跨实例限流

`0002_security_limits.sql`在现有独立情报D1中新增 `intelligence_rate_limits`。每个计数使用单条SQL UPSERT/RETURNING，数据库时间划分60秒窗口，写入D1而非Worker内存/Cache/KV近似缓存；同数据库、相同密钥和身份的Worker实例/不同机房/不同允许域名共享额度。鉴权前有全局及每IP入口预算，鉴权失败单独计数，成功认证后按固定角色身份计领取/提交额度。换Token、随机claim_id、任务id、来源IP或域名不能重置Muse角色额度。

| scope | 默认每60秒额度 | 键 |
|---|---:|---|
| global | 1000 | 独立情报API全局 |
| ingress | 120 | HMAC后的可信CF来源IP |
| auth_failure | 10 | 同一HMAC IP，只计认证失败 |
| auth_failure_global | 100 | 全局，只计认证失败 |
| claim | 12 | 固定Muse身份（不按claim_id或Token） |
| submit | 20 | Muse身份，包括幂等报告重试 |
| read | 120 | 管理员/Muse分别计数 |
| admin_write | 30 | 管理员创建/维护 |

使用固定窗口，窗口边界可能在极短时间内接受前后两窗口共2倍额度；不宣称滑动60秒或精确计费限额。计数在上限+1饱和，拒绝请求不执行任务变更。429带Retry-After（1–60秒）、JSON错误及服务端请求ID；Muse应等待并带抖动退避，不变更原claim_id或报告内容。D1不可用/迁移缺失时503+Retry-After=30，fail closed，不使用内存计数降级。

角色认证失败预算只阻止失败请求，不会因为别人输错Token就单独封锁正确凭据；所有请求仍受全局/来源IP入口预算。共享NAT/IP可能连带受入口限流，全局保护额度也可能导致一分钟拒绝新请求，运维人员要按真实流量评估。只有通过原生入口检查的请求才触达D1；此方案仍不替代边缘抗DDoS或数据库费用控制。

新增Secret `RATE_LIMIT_HMAC_KEY`：至少32随机字符，必须与LEASE_SIGNING_KEY不同，稳定跨实例使用。D1只记录HMAC IP键，不记录原IP或Bearer；HMAC标识仍是短期可关联的伪匿名数据，不是匿名化承诺。默认桶在窗口开始后120秒过期，Cron或管理员expire每次最多清理5000条。运维人员必须安排清理、监控积压并按需要多次调用；没有清理请求时旧桶继续占存储，但不影响新窗口计数。

可由运维人员用普通变量 `RATE_LIMITS_JSON` 覆盖上述已知键，值须为1–100000整数；未知键/非法值503，不接受客户端传限额。先沿用默认值复跑，再决定变更；禁止为了让测试通过就在云端把限额全部调高。测试工具里的高限额仅隔离功能回归用，不能复制到云端配置。

### 运维人员 必须补充的边缘配置

- 只对**独立情报API**配置可用的Cloudflare WAF/Rate Limiting/API保护，优先对明显认证失败、claim、result路径施加粗限流，且不使用JS Challenge/验证码挑战Muse。
- 本次已接入原生Worker Rate Limiting绑定，在D1前快速保护；按机房近似计数，不能替代D1总额度。
- 自定义域名上的zone级WAF规则不会自动覆盖workers.dev。若保留测试workers.dev，必须单独核查它的保护；不能只保护自定义域名后留下默认入口。
- 使用未来自定义域名后，优先关闭该独立Worker的workers.dev和preview_urls，并从允许主机清单删去旧入口。若测试必须继续保留默认域名，两个入口必须执行相同Worker认证/限流，均须兼容本阶段单Bearer机器认证，不启用Service Token。
- 可靠入口假设：公共请求经Cloudflare边缘，CF-Connecting-IP由Cloudflare提供。代码不信任X-Forwarded-For/X-Real-IP。缺少有效CF来源IP时503；不向未受信的其他Worker开放可伪造此头的service binding/代理入口。后端按完整IPv6地址限流，IPv6轮换/分布式来源由全局预算和边缘保护共同处理。

## 2. 结构化错误日志

4xx/5xx由固定白名单JSON日志输出：schema、request_id、error_type、error_code、status、method、route类型、stage、role、duration_ms、环境枚举。请求ID由服务端生成；忽略客户端X-Request-ID，响应头和JSON错误使用同一个ID。

不记录：Authorization/Bearer、角色Token摘要、租约令牌、LEASE_SIGNING_KEY/RATE_LIMIT_HMAC_KEY、Cookie/Access客户端密钥、IP、完整URL/查询参数、任务ID、标题/prompt/报告正文、SQL参数、原始异常message/stack或env对象。未知异常只记internal_error；定时任务失败只记固定维护失败类型。route记录tasks.result等模板，不带路径中的用户输入。日志输出失败不改变响应。无需在日志中存真实报告就能通过请求ID、处理阶段、错误类型定位。

运维人员在独立Worker开启控制台结构化日志存储，设置环境 `ENVIRONMENT=test` 或production。关闭自动invocation_logs和traces，避免平台默认请求URL/查询参数元数据另行泄漏；不要配置抓取请求body/headers的Tail Worker、第三方日志或调试代理。本地配置已示范：

```json
{"observability":{"enabled":true,"logs":{"enabled":true,"invocation_logs":false},"traces":{"enabled":false}}}
```

这是**该独立Worker**的配置要求，不修改账户全局日志或主站。日志最小权限与保留期由运维人员设定；高流量拒绝日志需用平台采样/保留限制，不能靠本地内存采样来保证覆盖或费用。应告警401/429/503异常、D1失败、限流桶积压；同一时间窗口的大量429不应触发无限重试。

## 3. 公网访问：Muse 是机器客户端

新增普通变量 `ALLOWED_API_HOSTS`：逗号分隔的精确主机名，不含scheme、端口、路径或通配符。例如测试默认域名和将来自定义API域名；只填写运维人员确认的真实独立API主机。空值/非法配置503，未列主机421。两个允许域名共享限流键；不能靠更换域名扩大Muse额度。这不代替Cloudflare路由/Access配置。

### 本阶段确定：单 Bearer 应用认证

Muse安全连接器只能管理一个密钥。本阶段每次只发送 `Authorization: Bearer <原始Muse凭据>`；不启用Access Service Token、不要求CF-Access-Client-Id/Secret，不把Access Cookie当应用身份。管理员继续使用另一个独立原始Bearer和权限，不能共用Muse凭据。限流HMAC密钥与租约签名密钥仅保存在Worker端，不交给Muse，因而不占连接器密钥槽。

由运维人员审核独立API的入口策略，确保workers.dev和将来自定义API域名不会被邮箱登录302、HTML、JS Challenge或验证码拦截。不能为此修改现有Access、主站hq.your-domain.example或账户全局策略。如果现有保护无法兼容单Bearer，应报告阻碍并等待授权，不能自行取消既有门禁。旧Service Auth方案不是当前部署要求；只读探针本阶段不注入任何CF_ACCESS变量。

### 交给 运维人员 的真实HTTP验收矩阵

- 测试workers.dev、自定义域名（配置后）、preview alias（应关闭或相同保护），逐入口检查；主站hq.your-domain.example不参与改动。
- 正确原始Muse Bearer能领任务、提交；摘要当Bearer时401；缺Bearer时Worker JSON401，越权列表JSON403；不能是HTML/302/人机验证。
- 单Bearer完整闭环成功；Access请求头或Cookie不能替代应用Bearer，缺少应用Bearer仍由Worker拒绝。
- 实际限流命中429与Retry-After；跨来源IP/不同允许域名对同一Muse配额仍累加；错误凭据达到阈值，正确凭据在其他入口预算未耗尽时仍可工作。
- 检查日志只含白名单，使用合成哨兵值验证Bearer、查询串、报告和签名材料都不出现；验证请求ID能关联错误响应。
- 可以显式运行`node scripts/probe-machine-access.mjs`：从秘密管理器注入INTELLIGENCE_API_ORIGIN、MUSE_BEARER；本阶段不设置CF_ACCESS变量。该只读探针GET管理员列表，Muse预期得到**Worker JSON403+X-Request-ID**，用于证明请求到达应用而未被登录页截获。不会创建/领取任务；不打印响应body、Location或凭据；强制redirect:manual。它不是完整API验收替代品。本轮未运行真实域名探针。

## 4. 原始 Bearer 与 Worker 摘要必须区分

已核查代码：Worker执行 `SHA256(Authorization中的原始字符串)`，与MUSE_TOKEN_SHA256比较；客户端必须拿到**原始随机Bearer**，不能发送保存的摘要。原值经过SHA256不可逆，Codex不能从Worker摘要恢复原值。

| 材料 | 放在哪里 | 谁能拿到 |
|---|---|---|
| 原始Muse Bearer | Muse安全凭据存储；运维人员受控秘密管理器 | Muse与授权运维，不给浏览器或研究任务 |
| MUSE_TOKEN_SHA256 | Worker Secret | Worker/运维人员；不给Muse当原值 |
| 原始管理员Bearer | 管理员服务秘密存储 | 管理员，不给Muse |
| ADMIN_TOKEN_SHA256 | Worker Secret | Worker/运维人员 |
| LEASE_SIGNING_KEY / RATE_LIMIT_HMAC_KEY | 各自独立Worker Secret | 仅Worker与授权运维 |
| 每次lease_token | Muse本次领取响应和短期任务上下文 | 本次Muse执行者，不进入日志 |
| Access Service Token | 本阶段不配置、不交付 | 不占用Muse连接器密钥槽 |

安全交付步骤由运维人员执行：
1. 在可信秘密管理器用密码学安全随机源生成至少32随机字节的独立Muse原值（建议base64url或hex文本），不要在聊天、Issue、PR、任务prompt、命令行参数、shell历史或普通共享文件传递。
2. 对**将交给Muse的确切文本**按UTF-8做一次SHA256，不对底层随机字节另算、不要双重哈希、不要把尾部换行算进去。
3. 本仓库`hash-bearer.mjs`只接受秘密管理器经stdin管道输入，拒绝CLI参数/交互echo，不保存文件，只输出64位摘要；输入允许43–128位base64url/hex风格文本，会去掉单个行尾换行，不接受其他空白。它不是生成或交付真实凭据的工具。
4. 摘要通过Cloudflare Secret设置为MUSE_TOKEN_SHA256；原值通过有身份验证、权限限制、短期可撤销的一次性秘密共享或Muse的安全凭据配置通道交付。应确认接受者是Muse本人/其已授权安全配置入口，不能把一次性链接贴进公开任务。若Muse没有安全秘密存储/受控交付通道，停止真实接入，不用普通任务文本代替。
5. 管理员原值单独保管；Muse从来不需要管理员、D1、GitHub、Cloudflare管理凭据。
6. 双方以合成任务验证原值有效、摘要无效；只确认请求ID/状态，不互相回显原值。原值遗失时生成新值并更新摘要，不能恢复；泄漏立即轮换并撤销旧值。

本轮没有收到或读取运维人员实际使用的原始Bearer，也没有执行交付。运维人员必须确认：原值仍安全保管、Muse安全接收通道可用、没有把摘要误当原值。若此前只保存了摘要，必须重置该角色原始凭据。现阶段仍是单密钥，轮换需协调停发/配置更新，不能承诺无缝双密钥过渡。

## 5. 安全升级顺序（只交接，不在本轮执行）

1. 保持PR #6未合并；先在既有独立测试环境备份D1并审核新增代码/迁移。
2. 由运维人员确认0001/0002迁移已应用，配置上述两个原生Binding，再配置独立RATE_LIMIT_HMAC_KEY、ALLOWED_API_HOSTS、ENVIRONMENT及可选限额；保留旧租约签名密钥与角色摘要，除非另行明确轮换。
3. 在该测试Worker配置兼容单Bearer的独立机器入口、边缘保护、结构化日志保留与清理Cron（不动主站/账户全局策略）。
4. 用受审核分支在测试环境更新，由运维人员执行；缺迁移/缺新配置时本代码故意503，不能在未配齐时替换现有测试服务后声称可用。
5. 复跑旧41项HTTP用例，并新增上述安全矩阵，提供本次Commit、URL、时间、通过/失败、429/日志脱敏证据。Codex本地测试不代替此记录。
6. 审核通过后再决定接入真实Muse；生产发布/PR合并仍需用户明确批准。

参考官方文档：
- https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
- https://developers.cloudflare.com/workers/configuration/cloudflare-access/
- https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
