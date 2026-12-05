# 最终候选回归证据 · 独立正式D1 / Service Binding

## 结论与范围

本地代码候选通过90项测试（后端62、代理17、上线/迁移/Binding11）；未证明真实Cloudflare生产授权和数据迁移已完成。当前可进入批准后的预发布部署与真实快照重演，**尚不能直接正式放行**。

本轮唯一运行代码修复：管理代理生产模式强制Service Binding（缺失不回公网）、旧/新Intel业务写入暂停闸门。没有改新闻协议、模型、界面、人物或楼层。成本null保持合法且不构成阻碍。Grok webhook关闭，生产单次入口拒绝。

## 本轮实际执行

| 验证 | 结果 |
|---|---|
| npm --prefix backend/intelligence test | 62/62，退出0；PR6–9原回归完整保留 |
| npm --prefix backend/panel test | 17/17，退出0；原认证/权限/任务/新闻/限流兼容 |
| node --test release/test/*.test.mjs | 11/11，退出0；7生产集成+3迁移+1实际Binding |
| 两生产模板Wrangler --dry-run | 均退出0，无上传、无真实UUID绑定 |

Service Binding用Miniflare/workerd实际运行管理Worker和Intel Worker，临时RS256密钥/JWKS、真实本地D1、既有原生/D1限流；没有用假Response替代Intel接口。通过合法JWT创建/读取任务和新闻，伪造JWT401，缺可信入口IP503。出站测试拦截器只允许临时JWKS，不存在公网Intel回退。测试另有一个本地边缘适配器模拟Origin转交以避开Miniflare RPC代理的Origin限制，不属于生产代码，不跳过JWT或Bearer校验。云端Binding元数据仍需运维人员实测。

## 独立库复制与迁移验证

本地源D1产生：已完成中文研究报告（含引号/分号/emoji/NUL）、failed研究、待领取研究、两轮新闻扫描共7条合成新闻、来源与claim日志。排空后捕获六业务表，渲染仅INSERT的UTF8十六进制SQL，导入另一个独立本地D1。

- 六表行数、规范化逐字段SHA256完全相同，foreign_key_check无异常；trigger和claim历史保留，不因INSERT重放更新trigger。
- null成本原样保留，不做费用推断。
- 目标暂停时POST503、只读可用；目标持久化重启并解除暂停后，待领取任务继续，旧终态claim重放409、不重跑。
- 复制前后源库业务manifest一致，目标继续执行不反向改变源库。
- 重复导入明确失败、不静默覆盖；第二批故障在本地D1 batch整体回滚，不留下半套业务记录；数据被改动能被hash核对发现。
- running任务、completed但待导入的新闻、缺列快照全部拒绝。

**这是从本地合成源库复制到独立本地目标库，不是已导出/恢复真实测试D1。** 用户真实两轮7条新闻的原文未在本轮读取。真实私有快照、云端文件导入/工具能力、最终行数/hash和切换冻结证据仍待运维人员完成。

## PR6–9完整性核对

固定提交：6 c789c00、7 ecf330e、8 48c1ad5、9 3c5a90c。PR10已包含四项，仍未合并。原Schema0001/0002/0003、任务接口字段、GET只读修复、Muse领取/结果幂等/失败处理、新闻入库、前端报告/新闻/真实动画与隔离入口闸门均保留。此次代理增加传输分支；旧本地/预览HTTPS测试保持兼容，生产不能自动回退HTTPS。

app.js/world.js/index.html、intelligence前端、architecture/assets/vendor未作本轮改动；既有41个美术文件仍与main一致。release/evidence/source-baseline.json为PR9源文件hash基准；相对该基准本轮明确改变的已有文件包括后端worker/security、代理、release配置与测试文档，不能再引用初稿“只有assets打包改变”的描述。

## 浏览器与安全证据边界

PR10初稿已做本地桌面与390×844新闻/报告/创建、楼层切换、人物映射/刷新、浏览器无warning/error；界面本轮未变，未重复冒称实际iPhone硬件验收。临时身份注入仅release/preview-local.mjs，不在生产bundle。

此前两个锁定依赖npm audit均0已知漏洞；本轮没有改依赖/lock。静态白名单52文件、本机HTTP/hash全部通过，backend/release/秘密不打包；本轮额外核对源码差异及敏感文件排除。模式扫描不是绝对安全证明。没有获取任何真实Bearer/Secret、没有云端数据库或Muse请求。

放行仍需：独立目标UUID、Secret受控配置、Service Binding/真实Access与精确路由、真实源快照隔离重演、排空/冻结切换、实际iPhone和关闭Mac观察。详见DEPLOYMENT.md与ACCEPTANCE.md，均未预填通过。
