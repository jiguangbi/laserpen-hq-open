# GitHub Free 私有仓库：手动正式发布

本PR只准备流水线，未执行Cloudflare部署、未合并、未切Muse A。基于PR10 c0b6e5c（独立正式D1、历史迁移已由用户报告成功）。本流水线不再创建/迁移/清空数据库。

## 你以后怎么操作

首次尚无正式 Worker 时，先按下面“首次初始化”操作；不能直接运行 deploy-paused。

1. 打开GitHub → Actions → **Intelligence production (manual)** → Run workflow，选main。
2. 先在仓库 Variables 将 CF_APPROVED_RELEASE_SHA 设为你确认的完整40位 main 提交，再在 Run workflow 的 release_sha 填同一个值；operation选deploy-paused，confirmation填DEPLOY_PAUSED。这两个值必须一致，控制器和目标提交都必须仍在当前 origin/main 历史上。
3. 只允许仓库所有者 jiguangbi 手动触发/重新运行。测试和构建自动执行，部署步骤前再次检查 main/所有者/确认SHA；完成显示deployed_paused时网站代码才已发布，新闻扫描和新业务仍暂停。没有 Environment 或 Review deployments 步骤。
4. 你另外批准Muse A切换并确认它已经指向正式API（流水线不会修改Muse连接器）。确认测试扫描已关闭后，另一次Run workflow：operation=activate-scan，confirmation=ACTIVATE_AFTER_MUSE_SWITCH，勾选muse_production_confirmed；另外在仓库 Variables 将 CF_SCAN_ACTIVATION_APPROVED_SHA 设置为这次已部署的正式 SHA，才允许启用。默认不创建该批准变量。release_sha必须与已部署暂停版本一致。
5. 只想暂停：operation=pause，confirmation=PAUSE_NEW_TASKS。新任务创建/领取与新闻调度停止，已有报告仍可提交、维护仍可导入。不要为了暂停先删Cron或任务。
6. 正常失败自动暂停并恢复上一份Worker代码/Pages部署，D1保持原样。需要人工退回已知好版本，可再次deploy-paused指定此前已审核、具备暂停能力的main提交；不要直接回滚到带scan=1的旧Cloudflare版本。

必须先批准并合并PR10及本PR，工作流才会出现在默认main的Actions中；本次没有合并或运行它。现有R2 source mirror保留，仍仅做源码备份，未重复建设另一套镜像。

## 一次性GitHub设置（Free私有仓库，无需升级）

- 不再引用 GitHub Environments、Environment Secrets、Environment Variables 或 required reviewers。原来的两个 Environment 可保留，但新流程完全不依赖它们，不因同名条目而自动回退。不要为此公开仓库或购买套餐。
- 在仓库 **Settings → Secrets and variables → Actions → Secrets → New repository secret** 配置 `CLOUDFLARE_API_TOKEN` 和 `BOOTSTRAP_MUSE_BEARER`。它们必须是 **Repository secrets**。Environment Secret 是不可逆显示的加密存储，不能由 Codex“读取后搬迁”；持有者须用自己保管的原始值直接在官方页面重新填写，不发聊天、不放Variables、不写源码或日志。`BOOTSTRAP_MUSE_BEARER` 仅在手动首次初始化的最后一步注入。
- 在同页面 **Variables → New repository variable** 配置下表参数。只需一组 Repository Variables，不再为两个环境重复填写。
- 新增 `CF_APPROVED_RELEASE_SHA`：所有者独立确认的完整40位 main 提交。所有运行（含暂停/回滚）都必须输入相同 SHA；首次未获批准合并前可不填，此时安全拒绝运行。不要用当前尚未合并的PR SHA假装main。回滚到历史main版本需重新确认该SHA。
- `CF_SCAN_ACTIVATION_APPROVED_SHA` 是未来扫描启用的单独确认，当前留空/不创建；只有此值也等于已部署SHA、确认文本正确且Muse切换被明确确认，才能 activate-scan。普通部署和Bootstrap始终暂停。
- 工作流只有 workflow_dispatch，没有 push、schedule、pull_request、workflow_call。两个job均限制官方仓库、main、触发者及重跑者为 jiguangbi；控制器再次校验官方工作流路径和事件提交，再使用真实Git历史确认目标提交及控制器提交均在origin/main上。任一校验缺失或错误均在使用Cloudflare凭据前失败。
- `GITHUB_TOKEN` 仅contents:read，checkout不保留认证；测试、依赖安装及制品构建均不注入生产Secret，只有最后的受检查步骤注入Repository Secret。保留精确资源校验、并发串行、不可变制品/哈希、健康检查和只回滚代码。
- **Free的安全边界：这些是本工作流的代码检查，不是GitHub平台级Environment审批或不可绕过的分支保护。拥有仓库写权限的人能够修改/新增其他工作流引用Repository Secrets。必须仅给可信人员写权限；本次不自动修改人员权限，也不把手动输入宣称为双人审批。** 如果未来需要对恶意维护者也强制隔离，应另行设计外部批准/凭据代理，而不是声称本次已经实现。
- 私有Free账户仍需有可用的GitHub Actions运行额度。额度/账单限制只由所有者核对，本次不购买额度。官方参考：[Repository Secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)、[Secrets作用域](https://docs.github.com/en/actions/reference/security/secrets)。

Repository Variables（ID不是凭据）：

| 名称 | 内容 |
|---|---|
| CF_ACCOUNT_ID | Cloudflare账户32位ID |
| CF_INTEL_WORKER | 已有正式Intel脚本名 |
| CF_PANEL_WORKER | 已有正式管理代理脚本名 |
| CF_TEST_WORKER | 原测试Intel脚本名，只读核对，不修改 |
| CF_PRODUCTION_D1_ID / CF_TEST_D1_ID | 两个不同的真实UUID |
| CF_PAGES_PROJECT | 现有V8 Pages项目名 |
| CF_INTEL_ORIGIN | Muse使用的正式HTTPS origin，无尾斜线 |
| CF_ACCESS_APP_ID | 覆盖hq.your-domain.example的Access应用UUID |
| CF_ACCESS_ISSUER / CF_ACCESS_AUD | 正式团队https://xxx.cloudflareaccess.com及应用AUD |
| CF_ADMIN_EMAIL | admin@example.com |

参数不符合、目标数据库等于测试库、绑定/Secret不齐、Access不符，常规部署预检拒绝，不猜资源或新建资源。不要将Bearer或Cloudflare Token填这些Variables。

## 一次性Cloudflare设置

1. 使用API Token，勿用Global API Key。仅授权现有账户/所需资源：Workers Scripts编辑/读取、现有Pages编辑、D1读取、Access应用与策略读取。优先平台可用的单Worker/资源范围；若权限粒度只能到账户，须了解Workers编辑本身是强权限，严管GitHub main/Secrets。流水线逻辑只写两个指定正式Worker和现有Pages；D1仅固定SELECT，不申请D1迁移权限，但不能把Workers编辑误称为没有任何间接数据库能力。
2. 保留现有Worker Secret：Intel四项摘要/签名/HMAC、代理原始管理员Bearer，直接留在Cloudflare。流水线通过keep_bindings保留，不读取值、不把原始管理员/Muse Token复制到GitHub，也不轮换它们。
3. 确认现有正式D1已迁移且Schema完整；Service Binding、原生限流、正式5/20 Cron、精确hq.your-domain.example/api/intelligence/*路由、Access邮件白名单已配置。工作流只更新版本及变量，不创建/修改Access/DNS/路由/Cron，不改测试Worker。
4. **先关闭Pages Git集成的自动正式部署，再合并流水线代码。** 否则main push仍可能绕过本手动流程上线；流水线会核查production_deployments_enabled=false，直接上传型项目不受此项影响。原R2 main源码镜像可继续，不是网站发布。
5. 首次旧代码若没有TASK_INTAKE_PAUSED能力，需先确认running=0、旧NEWS_SCAN_ENABLED=0、TASK_WRITES_PAUSED=1；否则流水线拒绝bootstrap。此项可由Cloudflare所有者按排空清单设置，不必固定由运维人员操作。之后流水线部署的代码具备新任务暂停能力，可自行排空。
6. 激活新闻前旧测试扫描必须0、测试库没有running任务，Muse切换需你独立批准并由Muse A自身更新安全连接器。流水线只核查并启用正式标志，不自动接管Muse或改测试环境。Webhook和正式单次入口一直0。

## 首次初始化（Bootstrap；尚未实际执行）

本操作解决“还没有 Worker，常规流程却要求读取旧版本”的循环依赖，**不等于网站上线**。从已批准的 main SHA 构建真实 Intel/代理代码，同一个手动工作流选择 `bootstrap-paused`，确认文本为 `BOOTSTRAP_WORKERS_PAUSED`，使用 Repository Secrets/Variables，不引用Environment。默认选项仍是原 deploy-paused，不能因合并或推送自动执行。

固定预定名称：Intel `laserpen-hq-intel-production`，代理 `laserpen-hq-management-production`。通过只读 Workers account subdomain 查询推导 `https://<Intel名>.<账户子域>.workers.dev`，不需要先创建资源；已有 CF_INTEL_ORIGIN 必须与推导值一致。名称/地址可以提前存入 GitHub Repository Variables，它们只是预定参数，不代表资源存在或地址已开通。

在仓库 Actions Secrets 增加一个 **Repository Secret**：`BOOTSTRAP_MUSE_BEARER`。使用密码管理器生成并保管专供正式 Muse 使用的随机值（32–256 个 base64url 字符），直接填 GitHub 官方 Secret 页面，不发聊天、不放普通变量。也可由持有者沿用已有原始 Muse 凭据，不能填 SHA256 摘要；建议正式与测试分开。当前不修改 Muse 安全连接器。该原始值仅在批准的 bootstrap 部署步骤读入内存，计算 SHA256 后以 Cloudflare Secret 形式写 Intel，绝不进入前端/构建产物/日志。正式原始值保留在持有者密码管理器，未来切换仍需独立批准；不要期待能从 GitHub 或 Worker 摘要取回原文。

管理员原始 Bearer、租约签名密钥、限流 HMAC 由运行器分别随机生成；管理员摘要写 Intel，原始管理员 Bearer 只写管理代理 Secret。不需要索取现有测试管理员凭据。重复完成的 bootstrap 不旋转凭据；它仅允许同一已完成提交重复检查，不替代日常版本更新。

顺序：

1. 验证账号、已迁移正式 D1 Schema、无 running/待导入任务、Access、Pages 自动正式发布已关闭。D1 只有固定 SELECT，完全不执行迁移或恢复。
2. 官方 Workers Beta **POST create** 预留两个新名称，同时明确关闭 workers.dev 和 preview URLs；不使用 create-capable PUT 去占用未知旧 Worker。Beta API 不可用或资源已被别人占用时直接失败，不回退到强制覆盖。之后上传临时拒绝所有请求的模块；临时模块没有 D1 操作。
3. 给 Intel 绑定原正式 D1，给代理绑定 Intel Service Binding；设置独立生产 Secret、原生限流和严格 Access 授权参数。安装正式5分钟/20分钟 Cron，但 `TASK_WRITES_PAUSED=1`、`TASK_INTAKE_PAUSED=1`、`NEWS_SCAN_ENABLED=0`，Cron 不产生业务写入。正式手动触发/Webhook 均0。
4. 上传已验证的真实业务代码，保留暂停。workers.dev/preview 仍关闭；**不绑定 hq.your-domain.example 路由、不改 Access/DNS、不上传 Pages、不修改测试环境、不切 Muse**。结果是 `bootstrapped_private_paused`，输出计划地址并明确 `public_api_enabled=false`。
5. 之后还需要单独批准接通 Intel 公网入口和管理代理的精确网站路由，再运行常规 deploy-paused 发布 Pages。当前 Token 没有 Zone Workers Routes 编辑权限，故本版本不擅自新增路由或扩大 Token。缺少这些连接时不得把 bootstrap 成功说成真实上线。网站发布、Muse 切换及扫描启用仍分阶段批准。

失败只处理本次创建或带本 bootstrap 标记且仍暂停的 Worker：关公网入口，恢复临时拒绝模块，保留 D1/资源/Secret；不自动删库删 Worker。中途断电可能留下私有的空 Worker，使用创建时标签识别，后续可继续；记录/接口形状无法确认则拒绝并人工核对，不能宣称任意失败均能自动恢复。初始化期间不要通过其他客户端并行修改两个预定资源；控制器检测可见版本变更并拒绝覆盖，不宣称跨多个 Cloudflare API 调用具备数据库事务原子性。

无需 运维人员 固定参与；所有者只负责安全页面填写一次正式 Muse 凭据及最终审批。首次实际云端预检/故障恢复演练未执行，Beta create 和旧 Script/Versions API 的互操作仍须由首次经批准运行实测。

参考官方 API：[创建 Worker](https://developers.cloudflare.com/api/resources/workers/subresources/beta/subresources/workers/methods/create/)、[上传模块/Secret](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/)、[Cron](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/schedules/methods/update/)。

## 流水线做了什么

测试→现有静态白名单构建→immutable artifact与逐文件SHA256→生产资源/Schema/Access/自动发布/Cron/绑定/Secret名称预检→暂停新任务并等待在途任务完成→新Worker版本100%发布→现有Pages主分支发布→后置健康检查。

生产默认TASK_INTAKE_PAUSED=1、TASK_WRITES_PAUSED=1、NEWS_SCAN_ENABLED=0。暂停新任务闸门默认不启用，不改变普通任务API；它允许已领取claim_id重放和报告提交。正常排空阶段TASK_WRITES_PAUSED=0，仅阻止新任务/新领取/扫描；定时清理和结果导入保留。排空最长约65分钟，90分钟job超时留恢复余量。

后置检查：Workers实际绑定/暂停标志、D1固定Schema SELECT、Intel未认证JSON401、站点和管理API到指定Access团队的登录跳转、Pages正式部署成功且commit一致。**不存用户OTP/会话、不新增Access服务身份、不绕过登录**；这不等同于自动完成登录后UI验收。首次授权后你仍需实际登录看报告/新闻，实际iPhone和关机独立运行按PR10清单验收。

## 失败与回滚边界

- 当前代码快照、绑定元数据和旧Pages部署ID仅在该runner内存，不上传到artifact，不输出Secret/报告正文。普通失败重新上传旧代码并强制暂停标志，绝不直接恢复旧scan=1配置；Secret使用keep_bindings保留，正式D1绑定不变。
- 排空超时或激活后失败：暂停新任务，允许已在执行的报告结束；不能为了回滚把它们丢掉。发布成功后失败且无活动任务时可全业务冻结。
- 没有数据库恢复、DROP/DELETE、migration、反向复制或Time Travel restore调用。发布前后D1只读校验不改变业务数据。
- 人工/其他系统同时部署会被版本检查发现，不强制覆盖未知版本；GitHub同工作流串行、cancel-in-progress=false。
- Cloudflare故障、权限撤销或强杀runner时，恢复可能无法完成；运行保持失败并给出recovery.complete=false。不要把自动恢复当作物理保证；恢复连接后先Run pause，再按已知好版本deploy-paused。不要随意取消发布中的job。

## 当前交付状态

代码及故障注入测试已准备；未使用真实Cloudflare凭据、未运行Actions正式job、未部署或切Muse。首次授权后的云端预检/回滚演练仍待执行。本版兼容Free私有仓库，不依赖付费环境功能；以后正常发布无需运维人员逐次手动部署；初始资源信息/权限和Muse自身切换由账户所有者即可完成，运维人员可协助但不是硬性角色依赖。


## 仅更新正式管理 Worker

现有 Intelligence production (manual) 新增 `deploy-panel-only`，确认文字 `DEPLOY_PANEL_ONLY`。仍需 main、仓库所有者、完整已批准 SHA、不可变制品和全部既有测试；使用 Repository Secrets，不新增密钥。合并本改动不会执行部署。

该操作只允许目标 `laserpen-hq-management-production`。读取正式 Intel 配置核对暂停标志及 Service Binding，读取 Access 策略，然后用现有 publish/deploy API 更新管理 Worker 的代码及 CI_RELEASE_SHA。保留原配置、Secrets、Service Binding 与限流绑定；不修改 Intel、Pages、D1、路由、Access、Cron 或 Muse。没有任务排空或扫描启用操作。

后置检查验证管理版本、配置和未登录 /api/intelligence/session、/api/intelligence/tasks 的拒绝响应。401 login_required 或正确 Access 团队登录跳转仅证明拒绝未认证请求，不代表登录后验收成功。结果显式标记 authenticated_acceptance=pending；批准生产更新后再用已登录会话验证两接口 200。

失败只恢复管理 Worker 原代码与元数据，复用现有 Secret 保留机制；发现并行未知版本不强行覆盖，报告 recovery.complete=false。不回滚数据库、不更新 Pages 或 Intel。回滚状态属于同次 runner 内存，不能代替跨运行备份。
