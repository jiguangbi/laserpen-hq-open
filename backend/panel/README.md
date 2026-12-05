> 第二阶段集成以 `docs/news-integration/DEPLOYMENT-CHECKLIST.md` 为准：PR6 c789c00及PR8 GET已业务只读，新增0003；下文旧GET副作用描述仅对应历史版本。

# 第二阶段：V8 情报任务面板与管理员代理

基准 main：1e09aa43b2637484a4592bd3734502e6e3dfd305。
对接契约：情报 Worker 提交728b9ea5d26890407373fefe4a70cd26e93b99c9。
已知目标：https://intel-test.your-domain.example 。仅记录，开发没有访问它。

## 运行与验收

需要Node 22以上。在backend/panel目录：

```
npm ci
npm test
npm run preview
```

打开 http://127.0.0.1:8781/?intelligence=1 。仅监听127.0.0.1，使用本机Miniflare内存D1、临时随机凭据、临时RSA签名登录身份。页面标注“隔离验收数据”，退出脚本后合成任务丢弃。没有任意外部fetch：测试上游仅允许isolated-intelligence.invalid并由本地dispatch处理。

这个预览脚本不属于生产Worker。正式Worker没有LOCAL_TESTING、免认证Header或测试密钥入口。预览脚本为测试注入登录断言，不代表已验证真实Cloudflare邮箱登录；真实登录仍需运维人员在隔离预览域名配置并验收。

打开情报部标签或“情报任务”按钮；成员原数据未必命名Muse，因此首次在面板选择对应人物。仅保存独立laserpen-muse-member-id映射，不重命名/新增/删除成员，不覆盖studio-members或楼层配置。恰好存在唯一名为Muse的成员时可自动匹配；其他情况不猜测。之后点击该人物或名单条目可打开任务面板。

任务支持状态筛选、按现有API游标翻页、详情、失败原因、安全文本报告、HTTPS来源链接、手机创建。原始Markdown作为文本显示，不执行HTML，不加载报告图片。任务时间显示创建/结束及含排队总耗时；没有精确总执行时长历史，不编造该指标。

## 认证与代理设计

浏览器 → 同源/api/intelligence → 验证Access JWT（RS256签名、issuer、audience、exp、iat/sub/email、8h最大年龄、type=app、允许邮箱）→ 服务端管理员Bearer → 情报Worker。

人类管理员通过独立预览应用的Access邮箱OTP或已批准IdP登录。浏览器持有Access会话Cookie，由Cloudflare附加Cf-Access-Jwt-Assertion；代理自身验证签名，不信任裸邮箱头。管理员原始Bearer仅是Worker Secret；Muse Token不需要提供给面板。此登录机制不施加到Muse机器API，不改变它的单Bearer方案。

浏览器仅能调用session、overview、tasks列表/详情及创建。没有领取、提交报告、清理、删除、取消或任意路径转发接口。POST要求精确同源Origin、JSON、自定义意图头；CORS不开放。请求体90KB、上游响应4MB、超时8秒，redirect:manual防止凭据随跳转外泄；不转发浏览器Cookie/JWT/Authorization到上游。未知上游错误只给固定错误代码，请求ID日志不含身份、凭据、报告或URL。

原生PANEL_LIMITER在JWT和上游访问前保护入口；缺失/失败安全拒绝。按节点近似计数，建议240次/60秒。既有情报API双层限流继续生效。每个前台标签页每分钟读取执行概览，面板打开时附加当前列表/详情读取；后台页面停止并将状态置未知。429遵循有界退避，禁止高频多标签轮询。映射人物仅在最近90秒内、租约未过期且后端存在running任务时打字，否则坐姿待机；网络错误立即未知。绑定人物禁用旧随机休息/演示动作，其他成员不改。

任务创建使用客户端随机ID，并在响应不明时冻结同一payload供重试。创建成功后的列表刷新失败不重新创建。刷新页面不持久化研究正文或重试密钥；若创建响应丢失后刷新，先查列表再创建，不能保证跨刷新自动恢复幂等请求。

## 运维人员 后续配置（本轮没有执行）

1. 只建立单独的预览面板Worker/域名，使用本目录构建。不要覆盖现有Pages主站或情报Worker，现有Access不修改；新增预览Access应用需单独审批。
2. 为预览应用全域（包括/api/intelligence/*）配置邮箱OTP/现有IdP仅允许指定邮箱登录；浏览器登录是人类通道，不是Muse Service Token通道。保护默认域名或保持workers_dev/preview_urls关闭，不能留旁路。直接伪造断言也会被应用JWT验证拒绝。
3. 配置普通变量PANEL_ORIGIN（预览HTTPS origin，无尾斜线）、ACCESS_ISSUER（https://团队.cloudflareaccess.com）、ACCESS_AUD（新预览应用AUD）、ADMIN_EMAILS（允许邮箱逗号分隔）、INTELLIGENCE_ORIGIN（获批的隔离情报API origin）。不要把任意用户URL作为上游。
4. Secret INTELLIGENCE_ADMIN_BEARER是管理员**原始凭据**，不是SHA256摘要。由运维人员从受控秘密存储设置，Codex和浏览器均不接收。不需要Muse Token。验收先用额外隔离后端及专用测试凭据；当前真实Muse任务所在Worker不要作为验收数据源。
5. 配置PANEL_LIMITER：limit=240,period=60，namespace_id=92010仅示例，核查账户无冲突后选独立ID。保留关闭invocation_logs/traces的日志配置，不启用记录请求头/正文的Tail。
6. `npm run build`仅准备公开资源并wrangler --dry-run。assets采用明确白名单，backend/测试夹具/秘密/源码备份不打入静态目录。需要发布时由运维人员另外审核执行；本PR没有新增自动部署。
7. 真实邮箱登录、拒绝其他邮箱、过期会话、CSRF、默认域名防护、创建幂等、移动端与代理回源必须在隔离环境复验。运维人员获批准接入真实后端后才设置真实origin与凭据。注意现有GET任务接口会惰性清理过期租约，不是无副作用的数据库读取。
8. 未来正式接入方案为同源管理代理；不能仅把JS放到现有静态Pages后声称后端已接通。可审核迁移此Worker+静态资源，或设计等价Pages路由，均不在本轮执行。

## 保护范围与限制

所有architecture、模型、纹理、灯光、人物资产及楼层数据保持基准字节不变。只在app.js/world.js添加点击与真实状态适配，index加载新模块；样式限定新dialog。

当前未实现任务取消、续租、报告编辑、实时推送、真实任务操作、iOS原生应用。轮询表示后端确认的最近状态，不证明Muse持续在线或每秒真实执行；有效租约内仍可能有最多60秒延迟。任务列表沿用API的ID顺序，不伪称最新时间排序。

参考：Cloudflare Access JWT验证 https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/

## 下一步：真实联通验收

当前部署契约的 GET 会清理其他过期任务；严格只读验收须先解决这一点。本轮准备了受控 SELECT、报告完整性核对工具和待审补丁，不把本地合成任务当作真实联通证据。
