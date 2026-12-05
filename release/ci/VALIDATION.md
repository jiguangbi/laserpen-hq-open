# 手动正式部署流水线验证

基于 PR #10 / c0b6e5c7c5508f60878dcc7dde848132ae6d61ff。2026-11-05。

本地全部 106 项通过，退出码均为 0：后端 63、管理代理 17、已有正式集成/迁移/Service Binding 11、流水线控制器 15。工作流 YAML 解析及静态构建通过。无依赖变更。

控制器使用内存 Cloudflare 替身验证手动授权、暂停、排空、版本快照、健康检查失败、旧代码与 Pages 恢复、并发变更拒绝覆盖、D1 只读限制、Secret 保留和隔离测试保护。后端使用本地 D1/Worker 验证新领取被暂停时已有租约仍能回传结果。未访问真实 D1、未部署、未合并、未改变 Muse 连接。

未执行 GitHub 托管运行器或 Cloudflare 真实部署；首次授权后仍需实际预检、健康检查和故障恢复演练。Access 健康检查验证未登录访问确实受保护，不替代用户登录后完整报告/iPhone 验收。远程凭据撤销或运行器被强制终止时无法保证自动恢复，必须查看失败摘要并使用暂停/已知版本重新发布；生产 D1 从不自动回滚。

以上为早期实现的历史证据。当前GitHub Free版本已移除Environment依赖，使用仓库级配置，见下方最新记录及[README](README.md)。

## 首次初始化补充验证（2026-11-05）

本轮重新执行 **122/122**，退出码均为0：后端63、管理代理17、正式集成/迁移/Binding11、流水线31（原15+Bootstrap新增16）。YAML解析、白名单静态构建和真实Worker bundles构建通过。前端与美术47个文件逐字节不变，R2工作流未改。

新增验证包括：独立确认文本、API地址由账户子域推导、缺Secret拒绝、显式POST创建而非PUT覆盖、私有预留、无D1 SQL写入、两个角色Secret对应、重复运行不轮换密钥、不误报其他提交已部署、未知同名Worker拒绝、活动任务阻断、部分失败/部署一半后恢复拒绝模块、空Worker标签恢复、并发占名拒绝、异常文本不泄密、Cloudflare schedules对象响应归一化。

所有控制平面调用使用本地替身；**没有运行GitHub Actions、创建正式Worker、开公网入口、修改网站路由/Access/DNS、迁移真实D1或切换Muse A**。真实Beta create与旧Script/Versions互操作、Secret写入权限、Cloudflare响应形状、云端失败恢复仍待经批准首跑验证。

浏览器只完成非密钥Environment变量并只读确认Pages自动正式发布Disabled。两个Environment各12变量，Worker名称/地址是预定值，不能当作资源已创建或API已可访问的证据。原始Secret不读不显示；BOOTSTRAP_MUSE_BEARER需所有者在官方GitHub安全页面填写。

## GitHub Free适配（当前版本，2026-11-05）

移除workflow的environment引用；Secrets/Variables改为Repository作用域。新增manual-guard，无秘密地核查官方仓库、workflow_dispatch、main、所有者/重跑者、工作流路径/提交、独立确认的完整SHA；验证job和部署job重复检查真实main祖先关系，最终Cloudflare入口再检查。扫描另需单独SHA及Muse确认，默认关闭。Free写权限可修改其他workflow的限制已明确，不能冒充平台级审批或强制分支保护。

新增12项守卫测试，包括真实临时Git历史、未合并提交及force-push后拒绝、缺确认SHA、其他分支/仓库/触发事件/重跑者拒绝、扫描单独确认、Cloudflare调用前拒绝，以及YAML中无Environment和Secret仅最后一步注入的结构检查。原Bootstrap16及控制器15全部保留。

没有读取/显示/输出真实密钥，没有迁移加密Environment Secret，没有修改正式网站、D1、Muse或现有扫描。PR保持未合并，Actions没有运行。云端运行和故障恢复仍需以后授权，不将本地测试写成正式部署成功。

本轮最终实测 **134/134**：现有后端63+代理17+正式集成/迁移/Binding11=91，流水线/Bootstrap/Free守卫43，所有命令退出0。Ruby YAML解析通过、确认deploy job没有environment字段、静态白名单资源及真实Worker bundle构建通过。V8前端/美术47文件逐字节不变，R2镜像工作流未改；没有新增依赖。
