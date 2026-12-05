# 情报部正式上线最终候选：独立D1 + Service Binding

2026-11-05。此版本取代PR10初稿的共享D1方案。只做候选修复与本地验证：未合并、未部署、未读取或迁移真实D1，未切换hq.your-domain.example。运维人员负责用户批准后的Cloudflare操作，开发人员不参与。

## 1. 确定架构与集成完整性

```text
浏览器 / iPhone → 原Pages hq.your-domain.example（同一V8静态包）
                 → 精确 /api/intelligence/* → 管理Worker
                   Access JWT签名+ADMIN_EMAILS → HTTP Service Binding INTELLIGENCE
                   → 正式Intel Worker → 新建独立正式D1
Muse A原5分钟Routine（切换窗口改API_BASE） → 正式Intel HTTPS API → 同一正式D1
正式Intel：唯一5分钟维护 / 20分钟扫描；旧测试D1保留完整快照且业务冻结
```

PR6 c789c00：任务Schema、领取/幂等/结果/租约、双层限流、脱敏日志、GET业务只读。PR7 ecf330e：点击情报/Muse、真实状态、报告、Access管理员代理。PR8 48c1ad5：20分钟新闻任务、结构化入库、来源合并/筛选、Grok禁用。PR9 3c5a90c：隔离一次入口，production环境始终拒绝。PR10已汇总全部；本次仅改代理传输、迁移暂停及配置/离线工具/测试。原62+17项回归保留。architecture/assets/vendor 41文件、app.js/world.js/index.html和新闻UI均不作本轮改动。

只合并最终集成PR10，不再重复合并6–9覆盖候选。当前main基准仍为1e09aa43b2637484a4592bd3734502e6e3dfd305；批准后若main有变化，先重查冲突。现有R2 main镜像工作流不改；Pages自动发布必须在合并前由运维人员控制，不能以“不手工部署”假定主站不会更新。

## 2. 两个正式Worker配置

### Intel：release/config/intelligence.production.jsonc

- 新建独立D1 `laserpen-hq-intel-production`，实际UUID由运维人员配置，**必须不同于测试库**。模板零UUID不可部署。旧测试库不改绑定、不清空、不恢复覆盖。
- ENVIRONMENT=production；MUSE_AGENT_ID必须与历史任务归属一致。
- TASK_WRITES_PAUSED=1、NEWS_SCAN_ENABLED=0初始冻结；NEWS_MANUAL_ENABLED=0；NEWS_WEBHOOK_ENABLED=0；NEWS_RESEARCH_DAILY_LIMIT=0。
- ALLOWED_API_HOSTS包括`intel.service.internal`及获批正式Muse API准确主机；删去configure占位域名。内部URL只是Service Binding请求的Host，不做公网DNS请求。正式Muse公网入口仍只用单Bearer，不能套人类Access登录。
- Secret ADMIN_TOKEN_SHA256、MUSE_TOKEN_SHA256、LEASE_SIGNING_KEY、RATE_LIMIT_HMAC_KEY由受限秘密管理器配置，不交给Codex，不贴PR/命令行。正式管理员原始Token可单独生成；Muse A保留原Bearer原值，对应摘要复制到新环境，避免单密钥连接器换密钥。为已提交请求的幂等重放和回滚，优先保留原LEASE_SIGNING_KEY与MUSE_AGENT_ID，不在切换时轮换。不是将Secret存进数据库快照。
- EDGE_GLOBAL_LIMITER 1200/60、EDGE_IP_LIMITER150/60，93001/93002只是示例namespace，运维人员核对独立ID。缺Binding拒绝，不退化成内存计数。
- Cron精确`*/5 * * * *`与`*/20 * * * *`；暂停闸门为1时两者都不修改业务表；安全限流表仍可记账。workers_dev=false、preview_urls=false；运维人员另配获批Muse自定义HTTPS域名，不能绑定lh整站。

### 管理代理：release/config/panel.production.jsonc

- ENVIRONMENT=production；INTELLIGENCE_TRANSPORT=service_binding。
- services配置`binding=INTELLIGENCE, service=laserpen-hq-intel-production`，核对目标脚本/环境确为生产，不连测试Worker。
- INTELLIGENCE_ORIGIN=https://intel.service.internal。生产环境强制Binding；缺失返回503，不回退公网fetch。Service Binding不是身份替代，仍发送服务端管理员Bearer并由Intel校验摘要。
- INTELLIGENCE_ADMIN_BEARER Secret为正式管理员**原始值**，不是摘要；不提供Muse Token或D1绑定给代理。
- PANEL_ORIGIN=https://hq.your-domain.example；ACCESS_ISSUER/AUD取覆盖正式路径的真实Access应用；ADMIN_EMAILS=admin@example.com。RS256/issuer/aud/exp/iat/sub/email/type和名单均验证；仅登录不等于管理员授权。
- 代理只转发服务端Bearer、JSON及Cloudflare入口的CF-Connecting-IP以保留现有限流；不转发浏览器Cookie/JWT/Authorization，不伪造随机IP绕过限流。Binding缺可信入口头时拒绝；运维人员仍需云端验证平台头行为，不能只看本地测试。
- PANEL_LIMITER240/60、93010仅示例；关闭正文/头日志和默认/预览域名旁路。
- routes模板为空。获批后只挂`hq.your-domain.example/api/intelligence/*`，zone_name=your-domain.example；先在等价预发布域名测试Pages/Worker路由优先级和Access。不能用`hq.your-domain.example/*`吞掉其他部门。

### V8静态发布

仓库根目录`node backend/panel/scripts/assets.mjs` → `backend/panel/.local/assets`，52个白名单公开文件（含_headers）。Pages仅发布此目录，不能发布仓库根目录/SQL/备份/后端/测试。入口缓存重校验已准备，无建筑和人物改造；同origin浏览器成员/楼层数据保留，禁止清理localStorage。手机本地成员布局原本不与桌面同步，本轮不增加同步功能。

## 3. 必须的业务冻结与迁移窗口

新增TASK_WRITES_PAUSED仅是运维安全闸门，默认未设置仍保持旧行为。设1后认证/限流继续执行，所有非GET业务请求503 task_writes_paused，scheduled跳过租约回收/新闻导入/建任务。GET业务只读仍可用；**不是整个数据库零写**，rate limits继续更新。

旧测试Worker须先部署此候选的暂停能力（先保持0，不中断原业务）。运维人员安排窗口，停止新研究创建和新扫描（NEWS_SCAN_ENABLED=0），暂停Muse A新的领取Routine，但允许已在运行的任务按原API完成。保留旧维护Cron直到running=0且所有completed扫描均imported或ingest_error已明确。

不得强制把运行任务改failed来赶迁移。普通研究租约可能长达1小时，必须等待真正完成/按原逻辑超时；pending任务可完整迁移。用户需确认暂停窗口，不允许Muse同时跑旧、新两套领取Routine。

排空后旧TASK_WRITES_PAUSED=1、NEWS_MANUAL_ENABLED=0，100%请求流量固定到暂停版本，等待在途调用结束；禁用旧20分钟Cron（可保留其配置但开关必须0）。确认GET读正常、POST返回503、业务快照连续两次一致，才允许取最终快照。原测试库从此保留冻结档案，不继续作为可写扫描系统。它不能与生产同时生成同批新闻；需要后续沙盒测试请用另一空测试库，不复制pending队列运行。

## 4. 安全迁移：独立正式D1，不重建原库

### 备份和导出

运维人员记录源/目标UUID（必须不同）、旧Worker/Pages部署ID、Cron、路由、迁移账本、Secret名称（不记值）。冻结后完整SQL备份+SHA256、UTC时间、Time Travel bookmark私有保存。备份可能含报告和凭据摘要，应限权/加密，不进Git、不通过聊天发密钥。

本次没有读取真实源库。实际迁移前必须在另一个获批隔离副本中使用真实受控快照重演，不能把本地合成7条当成真实源库迁移已过关。

### 目标Schema与离线工具

新正式库先按仓库0001→0002→0003初始化自己的迁移账本。旧库不得重跑或DROP。目标若已有任何业务记录，停下，不覆盖/清空。不要把原SQL整库备份直接导入已初始化目标，避免重复CREATE/TRIGGER。

`release/migration/snapshot.mjs`是离线迁移工具库，不是远程写接口：
- captureDatabase(db)：从已冻结的源副本/受控D1适配器读取固定业务表。
- validateSnapshot：拒绝running任务、completed扫描尚未导入及字段格式不匹配。
- manifest：逐表行数及规范化SHA256，不输出正文。
- renderSQL：仅INSERT业务数据，TEXT用UTF8十六进制转换，保留中文、引号、分号、NUL；不创建Schema、不含Token、不自动执行。
- assertEmptyTarget与verifyDatabase：检查目标空、迁移后逐字段hash及foreign_key_check。

迁移业务表：intelligence_tasks、intelligence_claims、news_scans、news_events、news_sources、news_dispatch_budget，顺序保持外键关系。保留ID、状态、prompt、result_json/hash、claim日志、全部时间、slot/event_key/来源、预算历史；成本字段null原样保留，不构成阻碍。迁移不复制intelligence_rate_limits（短期安全计数），目标独立限流从新环境记账；不复制_cf_*或d1_migrations内部表。

受控JSON格式为`{format:"laserpen.intel.migration.v1",tables:{表名:[完整原始行...]}}`，精确列定义见工具columns。运维人员可从冻结源的受限SELECT分页导出生成该结构；必须完整取尽各表，不能用只含前50/100条的API列表替代。数据文件不进仓库。

在有Node的受控运维机转换：
```sh
node release/migration/snapshot.mjs <PRIVATE_SNAPSHOT_JSON> <NEW_PRIVATE_SQL_FILE>
```
工具只写新文件、权限0600、禁止覆盖；不连接Cloudflare。随后由运维人员使用锁定Wrangler远端文件导入或同等受控D1 Import API，仅指向新目标，导入期间TASK_WRITES_PAUSED=1、NEWS_SCAN_ENABLED=0。工具不提供自动部署命令，不能把源UUID带入写命令。

若运维人员只有单条/query权限、没有Node/文件导入工具，必须先安排具备工具的受限运维执行者；不能口头假定工具可用。不能在未核验目标前逐条插入后就放行。目标部分失败时继续冻结，检查状态并按审查方案恢复；禁止覆盖旧源或重复忽略冲突。导入无ON CONFLICT忽略，重放必须明确失败，避免静默遗漏。

### 最终校验

冻结源快照manifest → 目标导入后逐表manifest完全一致，foreign_key_check无结果、trigger/索引和迁移账本正确；源再次读取业务manifest仍一致。原报告正文/来源、真实7条新闻、pending任务均核对。不要仅看总行数。没有任何目标业务写入前保留该基准作为可回退点。

## 5. Muse A切换与防重复

1. 旧扫描关闭、Muse新领取暂停、原任务排空、旧业务冻结；最终快照与目标验证通过。新正式Worker依然TASK_WRITES_PAUSED=1/scan=0，可只读预发布核对。
2. Muse A安全连接器仅修改API_BASE为批准的正式HTTPS入口，保留原单Bearer，不索取新第二密钥。确认旧Routine不再领取，正式任务队列仅新库；测试API保留但POST503。
3. 新TASK_WRITES_PAUSED=0、NEWS_SCAN_ENABLED仍0；启用同一个Muse A 5分钟Routine，先确认迁移pending任务正常领取/提交、旧终态不重跑。返回不明继续原claim_id，不人为新建重复研究。
4. 确认旧扫描开关0、旧库冻结、无在途旧写入，再将正式NEWS_SCAN_ENABLED=1，启用正式5/20 Cron。切换窗口可短暂停扫，不补造历史任务；保留原slot和event_key使新轮与历史去重衔接。
5. 观察两个正式slot和新闻导入，确认旧库业务hash不再改变。Grok webhook始终关闭，生产manual入口始终拒绝。只有一个Muse A领取目标与一个调度负责方。

## 6. 正式发布与验收

需用户批准后才执行：自动发布控制→备份/排空/冻结→真实快照隔离重演→新独立D1迁移校验→两正式Worker与Service Binding预发布→Muse切换→批准合并PR10与Pages静态/精确API路由发布→正式授权和实际iPhone验收。当前代码/config是候选，不自动绑定真实资源。

Cloudflare Access只保护人的站点/管理路径，允许指定邮箱；不能挡Muse HTTPS机器调用。验证登录、未授权拒绝、Cookie/密钥不进响应；Binding缺失不走公网；公开后台源码不可访问；原报告和新闻列表/筛选真实一致；其他部门、人物及双层结构不变。390px本地模拟不是实际iPhone；须实际Safari登录和创建一条获批任务。

关闭Mac30–40分钟，通过iPhone和服务端时间戳核对新slot→Muse领取→回传→入库。必须确认Muse Routine与检索工具是云端而非本机Muse应用/登录浏览器依赖；此项尚未由本轮执行。

## 7. 故障暂停与回滚（分界清楚）

- 仅扫描故障：NEWS_SCAN_ENABLED=0，保留维护和正在执行的Muse任务，先不要TASK_WRITES_PAUSED=1以免截断有效提交；排空后才冻结。
- 迁移/绑定/授权失败且目标未有新业务：目标保持冻结/scan0，撤新路由，恢复旧Pages；经核对目标没有新写入后才恢复旧库TASK_WRITES_PAUSED=0、旧Muse连接及唯一旧扫描。源备份和目标失败数据保留，不删库。
- **目标开始接收新业务后不可直接把Muse和代理切回旧D1**，否则丢失目标新任务/新闻并重复执行旧pending。应回滚页面/代理/Worker代码但继续使用正式D1作为权威库；保留生产Muse目标。若必须回库，先排空/冻结两边、备份并另审反向差异迁移，本轮没有自动反向覆盖工具。
- 不以Time Travel整库覆盖当普通回滚；它会覆盖后续合法数据，只能事故专项审批。不得删真实任务或新闻“恢复干净”。

## 8. 仍需运维放行的阻碍

本地代码、独立库复制、实际本地Service Binding、原API回归已准备；**正式上线仍需**真实源快照的隔离重演和hash证据、实际迁移/导入工具能力、独立目标UUID/Secret/Binding/Access配置核对、排空切换窗口及真实iPhone/关机验收。成本为null不在阻碍清单。上述必须由运维人员在用户批准后执行，Codex本轮没有访问Cloudflare账户或真实数据库。

官方参考：Service Binding https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/http/ ，D1导入 https://developers.cloudflare.com/d1/best-practices/import-export-data/ ，备份 https://developers.cloudflare.com/d1/reference/time-travel/ 。
