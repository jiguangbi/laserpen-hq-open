# Muse 同步窗口自动续期与一键停止

窗口状态保存在 Intel D1 表 `muse_sync_window`（单行），不再依赖定时改写 Worker 环境变量。Gateway 在 `GATEWAY_WINDOW_MODE=auto` 时不再用 `GATEWAY_STOP_AT` 截止时间拦截请求，把是否接收交给 Intel。认证方式、Muse Token、Access 均不变。

## 行为

- 有效窗口：`enabled=1`，`start_at <= now < stop_at`，且 `stop_at - start_at <= 7 天`。
- 自动续期：Intel 已有的 `*/5` 与 `*/20` 定时任务每次都会检查窗口（任务写入暂停时也会检查）。仅当未杀死、未关闭、窗口仍有效，且剩余不足 48 小时时，把 `start_at` 设为当前时间、`stop_at` 设为当前时间 + 7 天。`stop_at` 不会超过 `now + 7 天`。不新增 cron。
- 过期或已停止的窗口不会被定时任务重新打开，需要人工恢复 `start_at` / `stop_at`（并确保 `enabled=1` 且 `MUSE_SYNC_KILL` 不为 `1`）。
- 首次没有行时，会用当前 Worker 的 `MUSE_SYNC_START_AT` / `MUSE_SYNC_STOP_AT` 写入一行，行为与部署当时的环境变量一致。

管理员只读接口 `GET /v1/muse/status`（面板 `/api/intelligence/muse/status`）增加 `sync_window`：`start_at`、`stop_at`、`enabled`、`killed`、`auto_renew`、`remaining_seconds`。

## 一键停止（推荐）

在 Cloudflare 控制台打开 Worker `laserpen-hq-intel-production` → Settings → Variables and Secrets，把 `MUSE_SYNC_KILL` 设为 `1` 并保存。保存会生成新版本，只应改这一个变量。

- 立即效果：三个同步 POST 返回 HTTP 503，`{"error":"muse_sync_killed"}`。自动续期不会再延长窗口。
- 恢复接收：把 `MUSE_SYNC_KILL` 改回 `0`（或删除该变量）。如果停止期间窗口已经过期，恢复开关不会自动重开，需要先把 D1 窗口改成仍有效的 7 天区间。
- 不要改管理员 Token、Muse Token 或其他密钥。

已有开关仍然有效，可叠加使用：

| 开关 | 位置 | 同步响应 |
|---|---|---|
| `MUSE_SYNC_KILL=1` | Intel | 503 `muse_sync_killed` |
| `MUSE_SYNC_ENABLED=0` | Intel | 503 `muse_sync_paused` |
| 窗口无效或过期 | Intel D1 | 503 `muse_sync_window_closed` |
| `GATEWAY_SYNC_ENABLED=0` | Gateway | 503 `gateway_sync_paused` |
| `GATEWAY_ENABLED=0` | Gateway | 503 `gateway_paused` |

`GATEWAY_WINDOW_MODE` 不是 `auto` 时，Gateway 仍按 `GATEWAY_STOP_AT` 在鉴权前返回 503 `gateway_trial_expired`。

## 回滚

回滚 Intel / Gateway 的 Worker 版本会恢复旧代码，但不会撤销 D1 迁移，也不会删除 `muse_sync_window` 行或已写入的新闻。旧 Intel 代码会重新只看环境变量里的 `MUSE_SYNC_START_AT` / `MUSE_SYNC_STOP_AT`。回滚 Gateway 后，若 `GATEWAY_WINDOW_MODE=auto` 不被旧代码识别，将重新按 `GATEWAY_STOP_AT` 截止。
