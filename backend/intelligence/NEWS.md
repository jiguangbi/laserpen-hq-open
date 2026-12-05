# Web3 新闻扫描 · 独立扩展

第二阶段执行以[部署交接清单](../../docs/news-integration/DEPLOYMENT-CHECKLIST.md)和[Muse A任务格式](../../docs/news-integration/MUSE-A.md)为准。Muse A成本不设额度，旧轻量/节费措辞不再作为执行限制；Grok始终禁用。

依赖PR6 c789c00（只读修复）、PR7 ecf330e（管理员代理/面板）。该分支组合两份未合并依赖以供独立验收；现有PR不改变，审核顺序6→7→本PR，合并依赖后应整理本PR差异。无部署。

## 调度与成本

新增唯一Cron `*/20 * * * *`，保留现有清理Cron原样。scheduled先执行原清理，再导入已完成扫描，只有该cron精确匹配才安排扫描。NEWS_SCAN_ENABLED=1显式启用；缺省关闭。新增0003迁移须先应用到额外隔离D1，不能对已有库重跑0001/0002。
固定20分钟slot→固定任务ID；D1原子条件INSERT+同批scan记录。并发/重放同slot只有一条。pending/running扫描或尚待导入的完成报告阻止新建；不补历史积压轮次。失败/超时/格式错误不自动再做昂贵研究，下一新slot再尝试。每任务max_attempts=1，lease_seconds=900。pending长期未领取会持续阻止调度，须运维检查Muse，不自动复制队列。异常导入数据库失败不吞掉，Cron记录脱敏错误并失败，下一维护周期重试幂等入库。
每20分钟是机会窗口，非准时完成保证。Muse每5分钟轮询、人工任务排队与维护导入均有延迟。扫描结果在下一维护Cron入库，故要保留原定时维护频率。

Muse A可充分检索核实，不以费用限制扫描能力，不得调用任何Grok研究员或Bot。现有15分钟租约和20条报告容量仍保留，属于接口与并发边界，不是调用费用配额。用户报告的真实Muse能力不等于本PR已做真实扫描验收。

## 报告契约与去重

原任务API、Bearer、claim/result字段均不变。扫描任务在prompt标kind=web3_news_scan_v1，输出纯JSON到report.markdown，report.sources仍遵守原接口上限。events最多20条，字段见src/news.js中的prompt示例。Muse核实原始链接、中文摘要、P0/P1/P2、项目标签、Unix秒news_at、confirmed/unconfirmed/disputed。usage记录输入输出token、estimated_cost_usd、cost_basis；不可观测必须null/unknown。估算来自Muse自报，不是账单。

Muse以稳定event_key合并同一事件的跨媒体报道，GET /v1/news/context提供最近200条标识，prompt附最近100条。后端按event_key唯一合并并累计来源；仅确定性去重，不能识别Muse误用两个不同ID的同一事件。有限上下文不能保证无限历史语义去重，真实上线前需人工抽查跨轮事件标识。保留所有原任务报告，格式错误仅news_scans.ingest_error标记，不修改原任务状态或报告。重复导入不重复来源；数据库批处理保证新闻与导入标记原子提交。

## 查询与3D面板

GET /v1/news：admin，priority/project/since/before筛选，按news_at倒序最多100条；时间区间[since,before)。GET /v1/news/scans：admin，最近50轮，attempts、创建/结束及含排队总耗时、失败原因、导入错误、usage估算。GET /v1/news/context：admin或Muse，只提供有限去重上下文。全部业务只读，沿用现有原生+D1限流。
代理新增同源GET /api/intelligence/news，仍校验Access JWT+管理员名单，Bearer只在服务器。3D情报部原面板新增可展开新闻区，按等级/项目/起止时间查询，点击展开摘要、核实状态与HTTPS来源，安全textContent不执行HTML。打开新闻区时随既有分钟轮询刷新；不改建筑/人物/灯光。

## Webhook与预算

旧预留 NEWS_WEBHOOK_ENABLED 缺省关闭；即使误设1，reserveResearchWake 仍 503 fail closed，正式预检也禁止打开。真正的研究员转交见 [docs/researcher-handoff.md](../../docs/researcher-handoff.md)：由 RESEARCHER_HANDOFF_ENABLED 控制，只转发 Muse 原样标记为 P0 或 P1 的事件，北京日最多 3 次，按 event_key 去重。生产默认关闭。不能把预算表或旧 news_dispatch_budget 当作研究员已接入。

## 运维交接（待审批执行）

1. 审核6/7/本PR，备份D1，在全新隔离D1先应用0001–0003；已有测试库只执行新增0003，先核对迁移账本。
2. 保留原Bearer摘要、签名密钥、绑定与限流配置，不轮换、不接触既有任务。确认现有维护Cron，再追加20分钟Cron，禁止覆盖原触发器列表。
3. NEWS_SCAN_ENABLED保持关闭，验证已有CRUD、过期清理、MuseAPI和代理登录；新路由需现有安全限流配置。
4. 用模拟Muse跑闭环、合并、失败、并发、预算；再由用户审批一轮真实轻量扫描，确认Muse A身份与安全工具边界后才设1。
5. 单独预览部署代理与新闻面板；不改hq.your-domain.example。核对10名成员和现有布局，真实数据展示需另验收。
6. 关闭扫描可设NEWS_SCAN_ENABLED=0并移除新增Cron，保留原清理Cron；保留新增表和任务报告，不删库、不回滚原记录。

本地测试结果：后端53通过，代理17通过；全部隔离数据，无真实新闻、无Muse调用、无云端写入。浏览器新闻区及云端Cron真实调度仍待部署后验收。

本地wrangler示例提供5分钟维护+20分钟扫描触发器，仅供隔离环境；现有云端维护Cron以实际配置为准，不可用示例覆盖。
