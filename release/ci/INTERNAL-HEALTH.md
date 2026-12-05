# 私有 Intel 的正式发布健康检查

deploy-paused 不再访问已关闭的 Intel workers.dev。改为 GET https://hq.your-domain.example/api/intelligence/health/intel，经现有 Access JWT 验证和管理员白名单后，通过现有 INTELLIGENCE Service Binding、现有服务端管理员身份调用只读 /v1/tasks?limit=1。仅返回 {"ok":true}，不转发任何任务字段。失败仍中止并走既有恢复流程。

GitHub Actions 运行器没有交互式 Access 登录身份。因此运行前需由授权管理员在 Repository Secrets 的 DEPLOY_ACCESS_JWT 保存当前有效的 Access 应用 JWT（不是 Cloudflare API Token、Muse Bearer 或管理员 Bearer）。只在 GitHub 官方 Secret 页面填写，禁止发聊天、写仓库、输出日志或上传制品；使用后可删除，过期需更新。该秘密仅在 deploy-paused 的最终受保护步骤注入。它具有现有管理员会话权限，应按管理员凭据保护；本 PR 不创建更宽的 Access 策略、不提供认证旁路、不自动取得浏览器 Cookie。

操作仍使用既有 Intelligence production (manual)：main、经批准完整 SHA、operation=deploy-paused、confirmation=DEPLOY_PAUSED、Muse 切换选项保持未选。缺失凭据在写入前拒绝；凭据过期或被拒绝则健康检查失败并恢复。生产不自动部署，必须先审批合并和单独批准运行。

该修复仅替换 deploy-paused 的 Intel 检查。原站点/Access/Pages 后置检查继续保留；不能把内部健康通过等同于完整发布通过。不会开放 Intel 公网入口，不修改 D1 schema/历史数据、Muse 或扫描配置。健康调用经过现有只读业务API，其既有限流计数行为保持不变。
