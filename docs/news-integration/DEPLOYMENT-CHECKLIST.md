# 运维人员 部署交接清单 · 第二阶段隔离联通验收

本轮仅准备，不执行云端命令、不合并、不改hq.your-domain.example。2026-11-05。

## 固定版本、依赖与合并顺序

| PR | 已核对提交 | 职责 |
|---|---|---|
| #6 | c789c00c677586d58acff9050a80bc9f42e1dbba | Worker/D1/单Bearer/租约/限流，GET已移除租约回收 |
| #7 | ecf330ecf14bf80a6795f66fefca62cc04b75dad | V8点击+真实任务面板、Access管理员代理 |
| #8 | f63db28f001600bae508b7e16b4358a719d7821d及本轮交接补充提交 | 新闻调度/导入/查询/新闻面板，含6/7依赖 |

三项当前open、未合并。#8的Git父链继承#7，并直接纳入#6文件；不是Git ancestry上自动继承#6。逐文件核对：#6→#8原文件仅worker.js、harness.mjs、wrangler.local.jsonc改变；#7→#8原文件仅代理worker.js、panel.test.mjs、前端intelligence/panel.js改变；architecture/assets/vendor全部相同。#6迁移0001/0002及原API字段保持一致。

将来获批后顺序6→7→8；每次更新main后重新检查#8冲突与差异，不能无脑覆盖新main。独立隔离验收直接固定#8完整提交构建即可，不必先合并任何PR；不可仅部署#7旧后端或只复制news.js。

旧PR7验收文档描述的是728b9旧GET副作用，属于历史证据；集成验收以#6 c789c00及#8只读实现为准。旧PR6部署文档仅列0001/0002，本清单补充0003。PR8旧轻量/费用措辞由本轮指令替代：Muse A成本不设额度，不限制其充分检索；不得调用Grok研究员或Bot。

## API兼容与请求流程

Muse A（单Bearer）→独立Intel Worker→独立D1；浏览器/iPhone→新隔离管理域名Access登录→管理Worker同源/api/intelligence→校验JWT与ADMIN_EMAILS→服务端管理员Bearer→Intel Worker→D1。

原任务创建/领取/结果提交/查询字段与幂等均不变。新闻任务的prompt/markdown承载JSON，无新增Muse密钥、无签名头。Muse仅新增GET /v1/news/context权限，不能GET /v1/news或/scans。管理员新增GET /v1/news（priority/project/since/before）及/scans。管理代理仅新增GET /api/intelligence/news；没有浏览器claim/result/expire接口，没有通用转发。

所有GET不修改任务、领取、新闻记录；既有安全计数表仍写入。admin与Muse权限独立。管理入口Access不套到Muse机器API。管理员原始Bearer仅在代理Secret，Intel保存SHA256；不能把摘要当原凭据。运维人员自己从受控Secret来源配置，不发给Codex、PR、聊天或浏览器。

## 两套Cron的协作与准确保证

- Muse A每5分钟领取是Agent自己的Routine，不是Worker的清理Cron。
- Worker原维护Cron仍保留（以现网为准），追加精确字符串`*/20 * * * *`。Worker只在该cron匹配时建扫描任务；其他维护触发器只清理/导入。
- 每个scheduled处理先回收过期租约、清理限流计数，再导入已完成新闻，最后在20分钟触发时尝试建一条任务。
- UTC时间槽floor(scheduledTime/1200000)，同槽同ID。一个D1 batch原子判断+建任务+关联；并发重放只一条。已有pending/running扫描或完成但未导入的报告阻止新任务；失败/超时/格式隔离后下个新槽可继续，无补跑积压。
- t=00:00建任务，Muse下一次5分钟轮询领取；<=15分钟租约内提交；下一次维护Cron入库；前端打开新闻区后分钟轮询。两个Cron同分钟先后顺序不能假设，晚一次领取/导入允许。
- pending未领取会持续阻止后续扫描，需检查Muse Routine。原队列与人工研究共用，不能保证扫描立即领取或优先；不得为验收删除人工任务。
- 建任务幂等不等于网络/外部研究exactly-once：Muse A要single-flight、未知响应重试原claim_id、结果重试原payload；后端重复领取同ID返回同租约，过期旧ID409。重新扫描跨轮同事件仍需稳定event_key合并。
- max_attempts=1与900秒租约是当前执行边界，不是Muse费用预算；最多20事件、50k字符报告、20个外层来源是现有容量边界。Muse可在边界内充分扫描核实，不限制其调用次数。

## D1变更与数据保护

0001：intelligence_tasks、intelligence_claims、领取日志trigger及队列/租约索引。0002：intelligence_rate_limits。均属已有PR6，不重跑、不删表。

0003_news.sql仅新增：
- news_scans：task_id主键/外键、唯一slot、imported_at、ingest_error、token/估算成本/依据。
- news_events：event_key主键、标题/中文摘要、news_at、priority、project_tags JSON、verified、首次/末次扫描时间、所属扫描外键。
- news_sources：event_key+url复合主键，累计合并来源。
- news_dispatch_budget：UTC day唯一、used≤3，仅未来Grok预算预留，当前不发送/不预约。
- news_time索引。无ALTER/UPDATE/DELETE旧记录；导入只读取已完成且news_scans有关联的新扫描，不导入历史真实报告。

### 备份与迁移（仅运维人员受限会话执行）

1. 记录目标account、Worker、D1 UUID、迁移账本、Cron、当前部署提交；确认目标是新的隔离库，不是原任务库。不输出Secret值。备份目录私有，不放Git、不放公开静态目录。
2. 对任何准备迁移的已有库，先导出完整SQL，记录文件SHA256、时间与D1 Time Travel bookmark，校验导出非空、包含任务/领取记录。备份含报告与凭据摘要，应加密/限权保存。**本轮不碰现有库**；此项是以后获批迁移要求。
3. 使用仓库锁定Wrangler，私有config只绑定获批目标。示意命令（替换目标后人工核对，不照抄现网名称）：
```sh
npx wrangler d1 export <TARGET_DB> --remote --output=<PRIVATE_BACKUP_FILE> --config=<PRIVATE_CONFIG>
npx wrangler d1 time-travel info <TARGET_DB> --config=<PRIVATE_CONFIG>
npx wrangler d1 migrations list <TARGET_DB> --remote --config=<PRIVATE_CONFIG>
```
4. 全新隔离库按0001→0002→0003顺序；已具0001/0002的库只让migration ledger应用待执行0003。若之前手工建表、账本不一致，先停下核对，不通过重复初始化“修复”。确认migration list只有期望项才执行migrations apply。不要对同一库既execute文件又migrations apply同一迁移。
5. 推荐全新隔离库不复制真实任务、原始密钥或私人报告。需要测试升级路径时，用本地旧schema验证，或受控备份在另一个私有隔离库恢复，严禁覆盖原库；含真实数据的副本须另行授权。
6. 迁移后核对旧表/trigger存在、旧记录数与关键报告hash一致（真实并发环境需要审查窗口/审计区分合法写入），新增表空，再启动新代码。不能只看migration命令退出0。

命令格式与Time Travel恢复性质参考Cloudflare官方文档：
https://developers.cloudflare.com/d1/reference/wrangler-commands/
https://developers.cloudflare.com/d1/reference/time-travel/

### 回滚（保持数据）

先NEWS_SCAN_ENABLED=0并移除新增20分钟Cron，保留原维护Cron和Muse既有队列，不取消已领取任务。现代码关闭开关只阻止新建，维护仍会导入已有完成报告。需要撤新闻界面时回退管理静态包/代理到#7；需要撤后端时先评估活动扫描结果的接收与导入，再退到#6只读版本。保留全部新表/记录/0003账本，旧代码兼容额外表。

不提供DROP表或删除任务的“down迁移”；不重建、不清库、不恢复整库覆盖新写入。Time Travel restore会原地覆盖且取消在途查询，不是普通回滚，必须另行事故审批并评估最新任务丢失风险。本清单不授权该操作。

## 隔离环境配置清单（尚未执行）

运维人员新建独立验收Intel Worker+D1、管理Worker+HTTPS域名+Access应用，均不得绑定hq.your-domain.example，也不覆盖已运行Muse研究的Worker/D1。

Intel沿用DB、ADMIN_TOKEN_SHA256、MUSE_TOKEN_SHA256、LEASE_SIGNING_KEY、RATE_LIMIT_HMAC_KEY、MUSE_AGENT_ID、ALLOWED_API_HOSTS、ENVIRONMENT及两原生Binding。新隔离环境Secret在受控渠道生成/交付，既有环境不轮换。NEWS_SCAN_ENABLED初始0；NEWS_WEBHOOK_ENABLED=0；NEWS_RESEARCH_DAILY_LIMIT=3只给未来Grok预算。

管理配置PANEL_ORIGIN、ACCESS_ISSUER、ACCESS_AUD、ADMIN_EMAILS=admin@example.com、INTELLIGENCE_ORIGIN（新隔离API）、INTELLIGENCE_ADMIN_BEARER Secret（原始管理员值）、ASSETS及PANEL_LIMITER。原生限流namespace必须账户内独立，默认域名/preview_urls关闭或等同保护，不用交互Access拦Muse。

现有每5分钟Muse Routine不擅自改目标/停止。运维人员与Muse A确认能否用同一Muse A安全连接器建立指向新隔离API的验收Routine并保持single-flight；连接器一次一个密钥时，不要求新增第二密钥或让Codex接收凭据。若不能安全并行，暂停云端验收并安排用户认可的切换窗口，保留原Routine配置和活动任务。不能改由模拟器或其他Agent扫描来绕过。

## 真实新闻验收步骤（仅Muse A）

1. 运维人员确认固定提交、独立域名/D1绑定、迁移和备份；配置扫描关闭，验证未授权401/403、缺Binding503、429退避、原任务API。保持Webhook关闭，无下游URL/Secret。
2. Muse A确认原始Bearer安全连接、single-flight、JSON输出和900秒期限，读取docs/news-integration/MUSE-A.md。不要让运维代领/代交报告；Codex/模拟客户端不写真实新闻。
3. 用户批准隔离运行后运维人员启用扫描和新增20分钟Cron，保留清理Cron；等待真实平台触发，不手工伪造管理员news-scan任务。记录slot/任务ID/创建时间，同槽不得多条。
4. Muse A独立5分钟Routine领取，真实检索来源、核实、去重、分级并按原API回传。记录尝试次数、领取/完成时间与去敏请求ID。无值得记录事件可events:[]，不能为了验收捏造；需要后续真实非空轮次才能验收新闻列表展示。
5. 下次维护后检查news_scans.imported_at非空且ingest_error为空；新闻字段与原报告一致；相同event_key一条、来源累计。观察至少两轮真实结果：如无同事件重报，仅能说明本地去重测试通过，不能声称真实跨轮合并已验证。
6. 登录管理预览，检查实际来源标识、等级/项目/起止筛选、完整摘要、来源可开；iPhone Safari真实设备同样验证。模拟390px截图只能算布局测试，不代替真实iPhone。核对其他部门、楼层、成员资料和V8画面保留。
7. 只读记录扫描/scans、新闻/news及D1核对证据；验证Webhook调用数0，预算used=0；不为验收人工制造真实failed任务或耗尽限流。错误/超时负例只在本地/另一个故障隔离环境用技术测试数据，不能把模拟新闻截图混入真实验收。
8. 填ACCEPTANCE-RECORD.md，区分本地证据与真实Muse证据。提供脱敏任务ID、状态链、来源、扫描时间、iPhone截图；私密报告、Cookie、Bearer、lease_token不进入公共材料。

## 谁执行、缺什么

Codex：代码契约核对、文档/格式样例、本地回归、PR维护；本轮不持云端权限或真实密钥。运维人员：仅获批隔离资源、D1备份迁移、Secret/Access/Cron、部署版本与日志核对。Muse A：唯一真实扫描执行者与报告提交者。用户：确认隔离入口/登录及必要Routine切换窗口，实际iPhone登录验收，后续另批合并/正式发布。

当前缺：隔离API与管理预览HTTPS地址、D1/迁移证据、Access授权就绪、Muse A安全连接与Routine就绪、真实两轮扫描和iPhone记录。只有这些完成后才可签署联通验收；本轮没有替运维执行任何远端命令。
