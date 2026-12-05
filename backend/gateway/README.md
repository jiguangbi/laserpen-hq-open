# Muse 专用受限网关

只有 `agent.your-domain.example`，仅 POST /v1/tasks/claim、POST /v1/tasks/{id}/result、GET /v1/news/context。无 GET任务详情、管理员接口或任意转发。网关只绑定Intel服务、Muse摘要及原生限流，无D1、管理员密钥、Access会话或其他部门Binding。Muse原始Bearer继续沿用，网关验证其SHA256后原样转发，由Intel再次鉴权。不能用摘要代替原始凭据。

本工作流只安装**暂停且无公网URL**的网关，不改Intel/Pages/D1/现有Access或主站。部署摘要直接来自已有Repository Secret BOOTSTRAP_MUSE_BEARER，永不输出原值。未知同名Worker拒绝覆盖。独立工作流仅owner/main手动执行，带批准SHA和专用确认，和生产部署共用串行锁。

完成安全测试后由已授权操作者在Cloudflare将agent.your-domain.example作为该网关的Custom Domain关联（先确认DNS/其他Worker未占用）；不将它纳入管理员邮箱Access流程。Intel仍关闭workers.dev及preview。保留现有站点Access不变。禁止启用全账户Access绕过。

## 受控试运行和关闭

默认 GATEWAY_ENABLED=0、GATEWAY_STOP_AT=0。正式接入前先确认Workers Free计划与免费用量，无新增订阅/付费资源；设置STOP_AT为未来最多24小时Unix秒、再设ENABLED=1。后端保持写入暂停时只做新闻上下文只读探针；通过后才按交接步骤排空测试任务并逐步开放正式任务。未设置 `GATEWAY_WINDOW_MODE=auto` 时，STOP_AT到期自动503，不受实例重启影响。`GATEWAY_WINDOW_MODE=auto` 时 Gateway 不再按 STOP_AT 拦截，是否接收由 Intel 的 D1 窗口和 `MUSE_SYNC_KILL` 决定，见 `docs/muse-sync-auto-renew.md`。ENABLED=0 或 GATEWAY_SYNC_ENABLED=0 可立即关闭。

原生网关全局60/分钟、IP20/分钟，按Cloudflare节点近似计数；Intel原有D1全球角色预算继续有效。请求最大131072字节，流式限制；上下游15秒超时；只允许JSON响应，剥除Cookie/重定向；日志只有生成请求ID、状态、固定错误类型。原生限流不是全局严格日账单封顶，外部洪水仍会占用免费请求额度。零新增费用不能靠估算保证；未确认平台超额会停止且无额外付费API前，新闻扫描继续0。

## Muse本人一次性配置

必须在网关上线并通过安全探针后执行。暂停测试5分钟领取，确认无在途任务/未导入报告；保留旧连接器以便回退。将正式连接器origin设为https://agent.your-domain.example，安全密钥槽填写自己保存的正式Muse原始Bearer（不发聊天）。只允许上述3接口，沿用新闻协议和普通研究报告契约、900秒新闻租约、稳定claim_id、429 Retry-After、409停止旧租约、401/403停止并报告。先运行一个只读context探针，接着仅执行总部新建的一条验收任务，完成后核对正式网页报告与来源；通过后才能打开定时领取。原始任务数据及报告不得删除或覆盖。

已完成的任务不等于在线心跳。现有网页overview只能确认running租约；闲置状态不能宣称Muse在线。成员关联为每台浏览器localStorage，手机需要同一稳定成员ID关联；后续在线心跳/同步需单独明确契约，不能用demo表示。

## 成本检查来源

Cloudflare Workers Free: https://developers.cloudflare.com/workers/platform/pricing/ （账户共享每日免费请求限制）；D1: https://developers.cloudflare.com/d1/platform/pricing/ （免费读写额度，超限行为按实际计划核对）；Muse官方 https://ai.meta.com/muse/ （存在免费额度和付费升级）。不启动任何外部搜索API订阅，不自动购买Muse额度。账户实际套餐/已订阅权益仍需实际界面核验，不用公开价格页替代。

## 回滚

网关失败只关闭自身ENABLED；保留Intel历史D1与Secrets。删除域名/Worker不是紧急停止的必要步骤。部署脚本重复执行会重新暂停，不能当作无停机日常发布。修复网关不会重建Intel或替换V8。
