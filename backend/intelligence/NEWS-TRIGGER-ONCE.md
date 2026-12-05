# 首轮新闻扫描：隔离管理员一次性触发

依赖PR8固定提交48c1ad5e3bdf0b336bbe41cc626d98d924fd2943。仅新增管理触发入口，不部署、不合并、不自动创建任务。该PR以PR8分支为base，审核仅看本次增量，PR8合并后再审核是否改指main。

## 安全约束

POST /v1/news/trigger-once直接调用原scheduleNews()；没有重新实现INSERT，没有新schema，没有修改scheduled handler或Muse API。既有原生入口限流、D1全局限流、管理员写入限流和脱敏日志全部生效。

仅管理员Bearer可调用，Muse403、未认证401。ENVIRONMENT必须精确test，NEWS_MANUAL_HOST必须精确等于请求hostname，NEWS_MANUAL_ENABLED必须为1，NEWS_SCAN_ENABLED必须为0（避免本次验收同时持续生成周期扫描）。默认为关闭；production环境无论其他开关如何都403。不根据调用者自报的environment/host判定，不向浏览器代理开放该路径。

这些是服务端配置闸门，不是Cloudflare账户级环境证明；运维必须核对目标Worker绑定的实际D1是批准的隔离库，不能把生产库绑定到标为test的Worker。正常的ALLOWED_API_HOSTS仍需匹配，原有Secret/Binding缺失继续安全拒绝。

## 开启与授权（由运维人员获批后配置，本轮未执行）

- ENVIRONMENT=test，核对目标Worker和D1 UUID。
- NEWS_SCAN_ENABLED=0，保留原清理Cron及Muse A领取Cron，不新增/改新闻Cron。
- NEWS_MANUAL_ENABLED=1。
- NEWS_MANUAL_HOST=目标隔离API的准确hostname，不含https或路径。
- NEWS_MANUAL_SLOT=本次固定20分钟槽的十进制字符串。slot=floor(选定时间戳毫秒/1200000)，由运维只计算一次并记录，重试不能重新计算或改值。0–10位规范非负整数。
- NEWS_WEBHOOK_ENABLED保持0，不改任何Bearer、签名密钥或任务数据。

本地配置只添加NEWS_MANUAL_ENABLED=0，不提供默认HOST/SLOT，避免复制模板自动可用。Secret由原安全连接器设置，不交给Codex、不写命令行/PR。没有新增密钥。

## 请求

由运维人员使用已有安全管理员连接器发起（不是Muse A，不是浏览器）：

POST https://<获批隔离API>/v1/news/trigger-once
Authorization: Bearer <管理员原始凭据，由安全连接器注入>
Content-Type: application/json

```json
{"confirm":"trigger-first-news-scan"}
```

confirm必须完全相同，不能省略；不接受客户端slot、timestamp、任务ID、prompt、环境或Agent等其他字段。选择固定slot是服务端授权的一部分，调用不能指定新时间来无限创建。

200示例：
```json
{"task_id":"news-scan-1494864","slot":1494864,"status":"scheduled"}
```

200表示该固定槽对应的任务与扫描关联存在，不表示新建、不表示Muse已执行，更不表示已导入。重复请求返回同一ID；即使原任务已完成/失败并被导入，重复调用也不会新建或重置任务。没有“重跑本槽”功能。

403 manual_trigger_disabled：测试/主机/开关/周期扫描配置不符合；503 manual_trigger_not_configured：slot缺失或格式错误；400 explicit_confirmation_required或unknown_field：请求不符合；409 news_scan_blocked：有其他扫描阻塞，未建本槽；409 manual_trigger_conflict：已有ID/slot映射或关键任务参数不符，停止人工核查，不覆盖/不修复。429按Retry-After退避；500/网络超时结果未知时先核查，然后可原样重试同配置/请求。

## 幂等与原子性

固定的服务端slot确保请求跨时间窗口仍使用同一个任务ID；一次性指本次授权槽只能产生一条任务，不是只允许一次HTTP调用。重新配置另一个slot相当于重新授权，必须另行审批；不能让每次请求自动换slot。

新建完全使用scheduleNews()的D1 batch，任务与news_scans关联原子提交；第二条写入失败时整体回滚。并发重试由原函数条件INSERT和唯一约束保护。额外只读核对拒绝把已有不匹配任务/slot静默当作本轮任务。接口不清理租约、不修补孤立任务、不更新已有任务。其他扫描pending/running/等待导入时遵循原阻塞条件。

不新增一次性消费表；即使开关短暂关闭后重开，同一固定slot仍返回原任务。任务记录/关联被人工删除或改变配置不在幂等承诺范围，禁止以删数据重新触发。

## 验收与关闭

1. 200后运维人员通过受控SELECT确认对应intelligence_tasks与news_scans的ID/slot关联。不要要求必为pending：Muse可能已领取或提交。不要按全库总数机械判断，存在其他合法并发操作。
2. 立即将NEWS_MANUAL_ENABLED恢复0。即使关闭延迟，同固定slot请求也不会创建第二条。NEWS_SCAN_ENABLED保持0；不用删除原清理Cron。
3. 真实扫描只由Muse A现有5分钟Routine领取执行，不使用模拟器代交。900秒租约、报告JSON、重试、限流及结果API全部与PR8一致。
4. 原维护Cron继续导入。运维人员核对news_scans.imported_at非空、ingest_error为空，再核对新闻表与前端，不只看任务completed。
5. 遇冲突/失败只报告；不删除历史任务、不恢复整库、不绕过限流、不手工补插关联。不部署到hq.your-domain.example。

测试覆盖：默认关闭/生产拒绝/主机绑定/周期扫描互斥/管理员认证/明确确认；并发幂等；终态重试不重跑；第二条写入故障整批回滚及恢复后安全重试；错误ID或slot不被接管；其他扫描阻塞；历史报告不变；管理员写限流及响应不泄露密钥。所有测试使用本地隔离D1，不是真实扫描验收。

本次验证：后端全量62/62通过（原53项+9项新增），退出0；Wrangler本地--dry-run构建通过，退出0。未执行云端请求、创建真实任务、部署或迁移。
