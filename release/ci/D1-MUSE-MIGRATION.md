# 正式 D1 0004 一次性迁移

入口：GitHub → jiguangbi/laserpen-hq-open → Actions → **D1 production 0004 (manual only)** → Run workflow。工作流先合并进入 main 后才可从默认分支使用；提交 PR 不会执行迁移。

填写：
- Branch：main
- release_sha：当时 main 的完整 40 位 SHA（须与本次 workflow dispatch SHA 一致）
- confirmation：MIGRATE_PRODUCTION_0004_ONLY
- backup_confirmed：确认已经保存升级前 Time Travel Bookmark 后勾选

不需要本地 Node.js，也不需要粘贴 SQL。不需要重新设置 CF_APPROVED_RELEASE_SHA（该变量用于部署，不用于本次独立迁移）。

账号和 D1 数据库 ID 不写入仓库。运行时必须提供 Repository Variables CF_ACCOUNT_ID、CF_PRODUCTION_D1_ID，以及 Repository Secret CLOUDFLARE_API_TOKEN；缺失或格式不对即停止。Token 必须已经具有该账号 D1 Edit 执行权限；如果仍只有 D1 Read，则会失败，不能用代码绕过。工作流不申请权限、不修改 Token、不读取或输出其原文。

只有仓库所有者 jiguangbi 可以从 main 手动触发或重跑。与正式 Intel 部署使用同一并发组，不取消正在运行的操作。没有 push / PR 部署触发器、Environment 依赖或 Worker/Pages 部署步骤。

先验证：
1. Cloudflare 返回的生产 UUID、名称正确。
2. d1_migrations 精确包含 0001_intelligence.sql、0002_security_limits.sql、0003_news.sql（依顺序，无额外版本）；缺失记录不会擅自补记。
3. 0001–0003 全部表、索引和触发器 SQL 与仓库基准一致；0004 所有对象不存在，部分安装也拒绝。
4. 无 pending/running 任务；不自动切换暂停开关。
5. 两次读取完整旧表并在内存计算逐行摘要，包括 result_json 报告及来源。超过每表 10000 行保护上限停止，需另行审核，不无限扫描。数据库正文不写日志或上传为制品。

然后创建临时隔离 migrations_dir，只复制仓库 0004_muse_sync.sql，运行锁定版本 Wrangler `d1 migrations apply laserpen-hq-intel-production --remote --config <临时配置>`，使用原 d1_migrations。不会执行 0001–0003 或未来 0005，不使用手动 execute 写入迁移。Wrangler 自动记录版本；原始命令输出不回显，避免泄露 SQL/诊断信息。

结束验证所有新增对象及第四条迁移记录，逐表核对旧数据、旧迁移记录和研究报告摘要不变。成功只输出 migration_0004_verified。任何预检失败都不进入写操作。实际 apply 失败或事后检测差异时停止，不自动重试、不删除表、不自动 Time Travel 覆盖生产数据；需检查现场再决定恢复。

注意：两次预检不能给外部 Worker 或人工 SQL 加锁，GitHub 并发组也不约束 Console。执行期间应保持已确认的暂停状态，不进行其他数据库修改。若其他客户端仍在更新限流计数等旧表，严格摘要校验可能停止；不要放宽或跳过验证。数据库迁移不可声称“事后失败等于从未写入”，此时需人工审核现有 0004 状态。

本次工作只提交迁移工具，不更改生产数据、Worker、Pages、Gateway、密钥或任务开关，不创建付费资源。

官方机制参考：https://developers.cloudflare.com/d1/reference/migrations/ 与 https://developers.cloudflare.com/d1/wrangler-commands/#d1-migrations-apply

## 失败后只读检查

现有工作流新增 operation，默认 inspect。填写完整 main SHA、confirmation=INSPECT_PRODUCTION_0004_ONLY，backup_confirmed 可保持 false。锁定生产 ID、所有者及 main；不调用 Wrangler、不执行迁移、不读取报告正文，仅检查结构与迁移登记。输出固定状态：not_installed（未安装）、installed_unregistered（完整但未登记）、installed_registered（完整且已登记）、partial_or_inconsistent（部分或不一致）。后三种不得重跑迁移，应另行审查。此检查不能证明历史报告内容与失败前完全一致。

经过另行批准的 apply 若失败，输出固定 category/reason：authorization、configuration、sql、process 或 unknown。禁止输出子进程原始 stdout/stderr、SQL、Token 或任意异常 message。通用 401/403/10000 不足以断言缺少 D1 Edit，应核查账号范围和权限。进程超时或中断不证明未写入，必须先只读检查。不会自动重试或恢复数据。

旧运行丢弃的原始错误无法恢复。本修复不授权再次执行生产迁移；合并及只读检查等待批准。
