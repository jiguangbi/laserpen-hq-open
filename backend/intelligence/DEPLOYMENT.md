> 第二阶段集成以 `docs/news-integration/DEPLOYMENT-CHECKLIST.md` 为准：PR6 c789c00及PR8 GET已业务只读，新增0003；下文旧GET副作用描述仅对应历史版本。

# 运维人员 配置与部署交接（本轮没有执行云端操作）

## 本次安全修订的优先交接

先阅读[SECURITY.md](SECURITY.md)：新增0002限流迁移、RATE_LIMIT_HMAC_KEY、ALLOWED_API_HOSTS、ENVIRONMENT；后端限流、结构化日志、机器入口与原始Bearer交付清单都在该文档。旧41项真实HTTP测试尚需由运维人员针对新版本复跑。本轮仅本地验证，没有修改已部署测试环境或生产。

## 单 Bearer 与双层限流配置（本次新增）

Muse仅需要一个原始应用Bearer；管理员另有独立应用Bearer，权限不合并。不启用Access Service Token三头认证，不改现有Access或主站。如果独立入口被现有交互式Access阻挡，先报告，不能擅自移除。

运维人员在独立测试Worker及每个对应环境配置：

| Binding name | namespace_id示例 | simple.limit | simple.period |
|---|---|---:|---:|
| EDGE_GLOBAL_LIMITER | 91001 | 1200 | 60 |
| EDGE_IP_LIMITER | 91002 | 150 | 60 |

使用Workers `ratelimits`配置数组，完整JSON见SECURITY.md。两个namespace须独立且不与账户其他应用冲突，示例ID不是已分配资源。先配Binding再更新测试代码；缺失返回503且不触达D1。原生按节点近似计数，不是全球限额；D1持久全局/角色限流全部保留。本次无新增Schema迁移，不轮换任何现有凭据或签名密钥。

真实HTTP补验：检查部署元数据的name/namespace/threshold/period；测试环境临时低阈值命中原生429，确认D1计数不再增加；恢复建议值；移除Binding的隔离副本返回503；复跑任务创建/领取/租约/幂等/报告与原安全矩阵。云端近似计数不可按本地精确命中次数断言。测试workers.dev和未来自定义域名均仅需Bearer，不允许302/HTML/交互挑战。只对该独立API操作，真实Muse接入及生产发布另行审批。

## 资源清单

1. 独立 Worker（建议名laserpen-intelligence-api，运维人员决定实际命名），不要替换Pages主站，也不要绑定 `hq.your-domain.example/*`。
2. 独立 D1 数据库，仅用于情报任务，绑定名必须为DB。表按顺序由migrations/0001_intelligence.sql与0002_security_limits.sql创建；任务与领取记录不与浏览器成员localStorage混用。
3. 单独HTTPS API域名/路由或经批准的workers.dev地址；由运维人员配置，不假设已有正式API地址。现有hq.your-domain.example、Access和Pages配置不动。
4. Worker Secret：RATE_LIMIT_HMAC_KEY（独立随机值用于限流标识），ADMIN_TOKEN_SHA256、MUSE_TOKEN_SHA256（不同角色的256位随机Bearer原值的SHA256摘要）；LEASE_SIGNING_KEY（至少32随机字节的独立随机字符串）。Secret值不写进配置/仓库，不传浏览器。
5. Worker普通变量：MUSE_AGENT_ID=muse、ALLOWED_API_HOSTS（精确域名清单）、ENVIRONMENT，按需配置RATE_LIMITS_JSON。远端不设置LOCAL_TESTING；worker缺少必要Secrets时fail closed。
6. 可选Cron（如每分钟清理），调用已提供scheduled处理器；无Cron也会在请求时惰性清理并拒绝过期提交。
7. 运维人员评估独立限流、日志保留、D1备份/数据保留和告警策略；这不是本阶段已创建的资源。敏感prompt/report不得写HTTP访问日志或自定义日志。

## 本地开发与验证

Node >=22（本轮用24.22.1）及npm。后端没有运行时npm依赖；测试/构建工具固定在package-lock.json。所安装Wrangler的官方依赖包含Miniflare 5 beta，测试使用该版本提供的V4参数转换器；不要不经测试漂移版本。

```sh
cd backend/intelligence
npm ci
npm run check
npm test
npm run test:loop
npm run build
```

`build`脚本仅做wrangler `--dry-run`本地打包，使用零UUID占位的local配置，无云资源写入。测试使用Miniflare/workerd本地D1，自动应用migration，凭据测试运行时随机生成且不输出。不会接触真实Muse/现有本地8770服务/云端账户。

mock-muse脚本走同一个Worker fetch处理器和本地D1，模拟HTTPS URL的Request，经管理员创建→Muse领取→提交→管理员查询。它验证API协议与数据库状态；不代表公网DNS/TLS、Cloudflare Access、真实Muse定时器已经验证。真实端到端由运维人员部署隔离环境后另行安排。

## 配置模板的边界

wrangler.local.jsonc仅供本机dry-run/调试，database_id全零不是资源；不要用它部署远端。运维人员在忽略目录`.local/`保存私有远端配置，使用真实D1 ID、受批准的新Worker名称、MUSE_AGENT_ID和独立API路由；远端不要复制LOCAL_TESTING=1。secret通过Cloudflare安全机制设置，不能提交`.dev.vars`或`.local/`。

若手动 `wrangler dev --config wrangler.local.jsonc --local`，需先在本机D1应用迁移，并自行生成本地测试秘密配置；禁止填生产凭据。默认端口请另外指定为空闲端口。自动化测试不依赖手工步骤。

## 将来的部署顺序（仅说明；不是本轮操作记录）

- PR审核通过后，运维人员先创建隔离Worker+D1，应用迁移、设置Secrets，再部署到独立测试域名。不要配置自动生产发布工作流。
- 由管理员安全保存管理员Bearer；仅将Muse专属Bearer安全提供给Muse。Muse拿不到管理员Token、LEASE_SIGNING_KEY、Cloudflare/D1/GitHub权限。
- 验证DNS/TLS、401/403、任务闭环、幂等/并发/超时，才考虑真实Muse接入和正式API发布。
- LEASE_SIGNING_KEY必须跨部署保持稳定；轮换会使未结束租约的令牌失效，应排空/终止现有租约后再轮换并安排重领。角色Bearer通过对应摘要更新轮换；本阶段单角色单凭据，无多密钥重叠期。
- 回滚Worker代码前检查Schema兼容。迁移采用追加方式，禁止回滚时DROP生产任务表。第一阶段没有自动清理终态任务/领取日志，运维人员需后续制定保留策略。

没有配置Cloudflare资源、没有写入真实秘密、没有新增Pages Functions或更改已有生产路由，没有连接真实Muse。既有Python /api/status 和3D前端不自动读取本后端；将来需要单独设计已授权的集成层。
