# 第一阶段本地验证记录

基线仓库：jiguangbi/laserpen-hq-open，main在开发开始为 `9f2ba124d87bb7c1c1e6de46739562c19d7ca05a`。无AGENTS.md；已读取README及现有R2镜像工作流。本PR只新增backend/intelligence，不改已有前端或Cloudflare生产配置。

实际测试环境：macOS，Node24.22.1，Wrangler4.157.0，Miniflare5.20261103.0-beta（锁文件固定；Wrangler官方对应依赖）。测试在本地workerd运行真实Worker处理器，通过Miniflare本地D1绑定执行SQL及触发器；不是用内存Map替代数据库。

## 已执行

- `npm run check`：退出0，Worker语法检查通过。
- `npm test`：退出0，16项通过，0失败。
- `npm run test:loop`：退出0，合成Muse闭环：创建201/pending、领取200/running、提交200/completed、查询200/completed，报告内容一致。
- `npm run build`：退出0；Wrangler deploy **--dry-run**，仅本地输出bundle，明确显示“--dry-run: exiting now”，没有实际上传或创建资源。
- `npm install --package-lock-only --offline --ignore-scripts --no-audit --no-fund`：校正锁文件元数据；`npm ci --offline --no-audit --no-fund`后再次运行测试，验证可复现。

## 自动化覆盖

1. 创建→领取→提交→查询报告闭环。
2. 相同任务ID和相同请求重放；不同请求409。
3. 20个不同领取者并发争同一任务，仅一个领取成功，attempts只增加一次。
4. 10个相同claim_id并发，返回同一个任务/令牌，不消费第二任务。
5. 同一报告并发/重复提交幂等，不同报告不能覆盖。
6. 超时重排队、旧租约拒绝、达到次数上限进入failed。
7. 未跑清理时，过期租约也无法提交。
8. 主动failed终态与重试幂等。
9. 管理员/Muse最小权限、非法凭据及越权读/写。
10. 请求ID、字段、JSON、请求体上限和数值设置校验。
11. 报告格式、URL协议、长度与终态校验。
12. 管理列表分页/数量上限、无CORS授权、no-store与不泄露凭据。
13. HTTP和查询参数认证拒绝。
14. 已结束claim_id不能再次消费新任务。
15. 缺少密钥时503 fail closed。
16. 历史claim_id唯一约束冲突使领取更新/attempts一起回滚。

## 没有执行或宣称完成

没有Cloudflare真实部署、D1云资源创建、真实Muse请求/定时器、生产TLS/Access/网络测试、浏览器3D面板、旧Python状态同步集成、交易/钱包/VPS功能。没有进行负载容量或第三方渗透测试。没有设置任何真实Token。测试凭据在每个测试进程中随机生成且不打印。

现有Pages项目会自动响应Git分支，因此本PR提交使用`[CF-Pages-Skip]`标记避免预览部署，不修改工作流/Pages设置。R2镜像工作流仅main push或显式手动触发，本轮不触发。

## 参考的官方接口

- D1 prepared statements：https://developers.cloudflare.com/d1/worker-api/prepared-statements/
- D1 batch事务语义：https://developers.cloudflare.com/d1/worker-api/d1-database/
- Workers本地测试：https://developers.cloudflare.com/workers/testing/
- Cloudflare Pages跳过部署：https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/

## 2026-11-05：Muse接入前安全修订

同一PR #6追加，不合并、不部署。运维人员报告的41项云端HTTP测试属于前次版本；Codex本轮没有访问该真实测试API，没有把报告数字并入本地通过数。

### 本轮新增

- D1迁移0002、SQL原子固定窗口配额：入口、认证失败、Muse领取/提交和角色查询/管理员写入。
- 固定白名单结构化错误日志、服务端请求ID、Retry-After、限流数据库故障fail closed。
- 允许主机清单、默认域名/自定义域名同额度；安全原始Bearer摘要工具、只读机器入口探针。
- SECURITY.md列出运维人员的迁移/Secret/变量/清理Cron/边缘保护/机器Access与凭据交付步骤。

### 实际执行与结果

- `npm test`：36通过、0失败；原16项功能回归与20项安全测试。
- 真实本地workerd双Worker实例共享同D1：不同实例/来源IP不能扩大Muse额度。
- 持久D1目录：完整dispose并重启Worker后，限流计数仍生效。
- 并发认证失败阈值、报告重试限额、入口限制、数据库迁移缺失503、限额配置错误503、过期桶清理、收紧策略不降低现有计数。
- 实际Worker日志由Miniflare结构化回调捕获，验证请求ID关联、日志中无哨兵Bearer/查询串；单独验证日志白名单不序列化报告、异常、headers、env等敏感对象。
- Bearer原值/摘要区分、stdin哈希工具、默认/自定义域名约束、Access Cookie不能替代应用Bearer、302/HTML机器登录陷阱检测。
- `npm run check`：退出0。
- `npm run test:loop`：退出0，本地创建201→领取200→提交200→查询200，报告一致。
- `npm run build`：本地Wrangler dry-run退出0；新增配置schema通过，bundle 22.35KiB（gzip6.41KiB）；未实际上传。

测试不等于跨Cloudflare真实机房实测，不证明运维人员的现有边缘Access/WAF/日志已正确配置。固定窗口可在边界突发2倍额度；D1后端配额不替代边缘DDoS/费用防护。部署修订前必须由运维人员在独立测试环境应用迁移和新配置，再复跑原HTTP用例与SECURITY.md安全矩阵。

## 2026-11-05：单 Bearer + 原生入口限流

- `npm test`：退出0，42通过/0失败（原36项不删除，新增6项）；本地Miniflare/workerd+D1。
- 新增覆盖：原生检查顺序及无Token键、缺任一Binding、两个层级拒绝、异常/畸形返回拒绝；实际原生Binding命中HTTP429且D1计数不变；无Binding实际HTTP503且D1桶为空。
- 原有创建/领取并发/租约超时/旧租约拒绝/报告幂等/独立角色权限/持久全局限流/日志脱敏全部回归通过。原任务SQL及路由实现未改。
- `npm run check`：退出0。
- `npm run test:loop`：退出0；创建201→领取200→提交200→查询200，全程仅应用Bearer，无Access Service Token头。
- `npm run build`：退出0；Wrangler --dry-run，本地输出23.20KiB / gzip6.61KiB，列出EDGE_GLOBAL_LIMITER 1200/60s及EDGE_IP_LIMITER 150/60s。没有云端上传。
- 首次测试原可信来源IP用例因缺少新增Binding测试配置失败；补齐测试前置条件后完整42项通过。没有跳过用例。
- 本地原生模拟不证明Cloudflare跨节点一致性；云端原生计数本来就是节点内近似/最终一致，不能宣传为全球严格限流。未访问真实Worker，未复跑运维人员此前41项HTTP测试。
- 运维人员仍须审核两个namespace无冲突、每个环境Binding参数、单Bearer公网入口无交互拦截及真实HTTP回归。没有修改现有Access、生产配置、V8或hq.your-domain.example。
