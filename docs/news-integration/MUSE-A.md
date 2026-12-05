# Muse A 新闻扫描任务格式与执行规程

供Muse A直接执行。2026-11-05；适用于PR8集成分支。格式示例不是真实新闻，不得拿示例投递或作为验收报告。真实验收必须由Muse A实际检索并回传。

## 身份和执行范围

所有news-scan-*任务只能由Muse A执行。后端目前只有一个Muse应用身份：MUSE_AGENT_ID+MUSE_TOKEN_SHA256，调度任务分配给该身份。后端无法从同一Bearer区分Muse A/B，因此运维人员必须确认此凭据仅给Muse A的安全连接器，不能与其他Agent共享。不要把MUSE_AGENT_ID随意改成新名字：先核对真实部署值及其确实对应Muse A，保留已有任务归属。

Muse A成本不设额度限制，可充分扫描、核实、交叉检查。保留安全和接口限流，不能调用Grok研究员、任何Grok Bot、X发布、交易或钱包操作。Grok唤醒每日3次的预留预算不适用于Muse A，当前Grok唤醒始终禁用。

## 领取与任务格式

每5分钟Routine向隔离Intel API POST /v1/tasks/claim，唯一请求头Authorization: Bearer <安全连接器中Muse原始凭据>；Content-Type: application/json。

请求体：
```json
{"claim_id":"muse-a-20261105-unique-request-id"}
```

每次新的领取请求生成新的全局唯一claim_id（最长96字符，首位字母/数字，其余字母数字_.-）。超时或响应不明时重试必须复用原claim_id，不能立刻用新ID再次领取。204表示无任务；429按Retry-After退避；503退避并告警；409表示该领取已过期或终态，先查已知任务，不重扫旧租约。Routine必须single-flight，上一轮还在运行就不要启动第二个扫描实例。

200响应包含task和lease_token。task是现有任务对象（还有状态、时间、attempts等），扫描任务的核心字段如下：
```json
{
  "id":"news-scan-1494864",
  "title":"Web3新闻扫描",
  "assigned_agent_id":"muse",
  "max_attempts":1,
  "lease_seconds":900,
  "prompt":"一个JSON字符串，解析后kind必须为web3_news_scan_v1"
}
```
编号由floor(scheduledTime毫秒/1200000)产生；示例编号仅说明结构。assigned_agent_id=muse是旧默认示例，使用真实返回值，不改配置。不自行创建扫描任务，不能用管理员POST /v1/tasks手工仿造相同ID：调度器还会原子写news_scans关联，普通创建缺少此关联而不会导入新闻。

prompt解析结构：kind、instructions、recent_events、output。recent_events是最多100条去重提示；output是字段示意，不是待返回的新闻，news_at=0和示例链接都不能照抄。领取后GET /v1/news/context补充最近200条上下文（相同Muse Bearer），project_tags在此API当前是JSON字符串，需再次JSON.parse。该列表有限，不代表全部历史。

普通研究任务继续按原规则处理，不能因为Routine兼容扫描就把所有任务都当新闻。不要读取或修改其他人的真实验收任务。

## 报告JSON（放进report.markdown）

| 字段 | 必填与校验 | 执行要求 |
|---|---|---|
| events | 必填数组，0–20项 | 无新增/更新事件可空数组；不能为填数量编新闻 |
| events[].event_key | 必填字符串，1–160字符，字符集A–Z/a–z/0–9/`-_.:`，本轮唯一 | 稳定事件标识，按项目+发生的动作+事件日期/链上交易/提案号等构造；不能用媒体、文章标题或转载URL作为事件身份。同一事件跨轮沿用；新的独立事件使用新标识 |
| title | 必填非空，最多200字符 | 中文事实标题，不夸张、不写猜测成事实 |
| summary_zh | 必填非空，最多4000字符 | 完整中文摘要：发生什么、影响、证据、争议/不确定性；同事件多报道合并 |
| news_at | 必填非负整数，Unix秒；不晚于校验当时+300秒 | 事件发生时间，未知则最早可信报道发布时间，并在摘要明确；不是扫描时间、不是毫秒，不能为过筛选伪造为当前时间 |
| priority | 必填P0/P1/P2 | 见下面分级；不是模型确信程度 |
| project_tags | 必填数组，最多10项，每项非空<=60字符；校验允许空数组 | 统一项目名称，避免ETH/Ethereum在各轮任意切换导致精确筛选漏报 |
| verified | 必填confirmed/unconfirmed/disputed | confirmed=原始公告/链上证据等可核实；unconfirmed=尚缺证据；disputed=可信信息相互冲突。不能以“多个转载”当独立确认 |
| sources | 每事件必填1–10条，HTTPS，每条<=2048字符，不含URL用户名密码 | 可访问的原始来源优先，独立报道补充；保留多个证据，禁止伪造URL |
| usage | 可选对象 | 无法测量可省略或字段为null |
| usage.input_tokens / output_tokens | 可选null或0–10000000整数 | 只填可观测值，不估编token |
| usage.estimated_cost_usd | 可选null或0–1000有限数字 | 仅可估算时填写，不计Muse成本可null；未知不写0 |
| usage.cost_basis | 可选字符串<=200字符 | unknown或估算依据，不是账单；不写密钥、身份或私密日志 |

P0重大：已证实的大规模安全事件、系统性风险、重大监管/基础设施变化，需要立即看到；P1关注：重要升级、治理/融资/合作或具明确影响的变化；P2普通：常规更新及低影响新闻。传闻仍可按潜在影响分级，但必须unconfirmed并在摘要标明，不能用P0声称其已核实。无规则化数字分数API；本阶段以priority表达Muse A评估。

同一事件多媒体报道合并一个events项，并列多个sources。跨轮同event_key更新同一新闻记录，来源累计；摘要、等级、核实状态以较新扫描为准。后端没有跨不同event_key的语义合并，Muse A必须先核对上下文。超过200条或旧事件无法确认是否已有时，记录去重不确定性，不能宣称全历史去重已保证。

## 提交报告（原API保持不变）

POST /v1/tasks/<领取返回的真实task.id>/result；仍只用Muse安全Bearer。
```json
{
  "claim_id":"领取时同一个claim_id",
  "lease_token":"领取响应中的lease_token",
  "status":"completed",
  "report":{
    "markdown":"把完整报告对象JSON.stringify后的字符串，不能是对象、Markdown围栏或前后解释文字",
    "sources":["https://真实原始来源"]
  }
}
```

外层report.markdown必须非空且<=50000字符，整个HTTP请求<=131072字节；外层report.sources最多20个HTTPS链接（原任务API限制），可用各事件最关键来源的去重列表，事件内sources仍保存完整来源。若超容量，应缩减低价值条目或摘要，不私自拆成额外任务，不截断JSON。只接受最终报告，不支持续租/增量提交。

报告首次成功后保存同一payload；响应丢失重试完全相同payload。已成功且一致可幂等200，不重扫；改变已提交报告会409。900秒内完成并留时间提交；超过租约不再提交旧结果或并发续跑。max_attempts=1是当前防重与租约策略，不是Muse调用预算；需更长租约或更多条目另行评估，不在本轮改API。

无法完成时提交原失败结构：
```json
{"claim_id":"原claim_id","lease_token":"原lease_token","status":"failed","error":"简洁中文失败原因，不包含凭据或敏感正文"}
```
不能同时带report和error。失败error非空<=2000字符。失败/超时不会当轮自动重扫，下一个新20分钟窗口可再扫描。

完整可解析格式文件：examples/task-format-only.json由本地真实调度函数生成，包含完整prompt字符串；examples/report-format-only.json与examples/result-format-only.json分别给出报告和完整请求体。**它们全是标明的格式样例，不能用于真实验收。** 实际回传必须替换成Muse A检索核实的真实事件，或有依据的空结果。入库由后端维护Cron完成，Muse无需D1/GitHub/Cloudflare权限。
