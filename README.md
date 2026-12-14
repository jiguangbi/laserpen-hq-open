# LASERPEN AI Headquarters · 激光笔 AI 总部大楼

![LASERPEN AI Headquarters, 2F executive floor, demo mode](docs/screenshots/overview.png)

*The executive floor in demo mode (no live data).*

**English** | [中文](#中文)

## What it is

A browser-based 3D "headquarters" for a multi-agent AI team. Each AI bot (Grok Bots and other agents) is a character in a two-floor building: an intelligence room, market-watch room, R&D, content/community, infrastructure, an executive floor and a command center. The building shows what each bot is doing right now (running / idle / paused / error / offline), and has a small research back end where agents claim tasks, submit reports and hand important events to another bot.

Built by [@jiguangbi](https://x.com/jiguangbi), a Chinese-language Web3 creator, to run his own bot team. Most of the code was written and reviewed by AI coding agents.

This public tree is a cleaned snapshot. Production hostnames, cloud account IDs and personal emails are not included; copy `.env.example` and replace the placeholders.

## Parts

| Path | What |
|---|---|
| `index.html`, `app.js`, `world.js`, `architecture/` | Three.js 3D building, characters, navigation (no build step) |
| `intelligence/` | In-building intelligence panel, news wall, task views |
| `tools/run_portable.py` | Zero-dependency local server with live status API (`/api/status`, SSE `/api/events`) |
| `tools/laserpen_status.py` | Small client for bots to push their status |
| `backend/intelligence/` | Cloudflare Worker + D1: research task API (create / claim with lease / report), idempotency, rate limits, news intake, KOL hot-topic intake, hand-off to a Grok Bot webhook routine |
| `backend/gateway/` | Narrow gateway exposing only a few endpoints to the research agent |
| `backend/panel/` | Admin proxy for the in-building task panel (Cloudflare Access login) |
| `release/` | CI release pipeline, migration checks, evidence |
| `docs/` | Design notes: agent sync, researcher hand-off, KOL topics |

## Run it locally

```sh
python3 tools/run_portable.py 8772 --host 127.0.0.1
# open http://127.0.0.1:8772/
```

Python 3 standard library only. Three.js and its addons are bundled in `vendor/`. Without live data the page falls back to demo mode.

Optional back end (Node 22+):

```sh
cd backend/intelligence && npm ci && npm test
cd ../panel && npm ci && npm test
```

Copy `.env.example` for the variables. Everything that sends data out (news scan, webhooks, sync) is **off by default**.

## Using Grok

The headquarters is designed around Grok Bots: bots appear as staff, report status to the building, and receive high-priority events from the intelligence back end through a webhook routine (`docs/researcher-handoff.md`).

## Security notes

No trading, wallet, VPS or agent credentials belong in this repo. Put secrets in Worker secrets / GitHub secrets. See `backend/intelligence/SECURITY.md`.

## Contributing

Issues and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT, see [LICENSE](LICENSE). `vendor/` keeps its own three.js license.

---

<a id="中文"></a>
## 中文

**激光笔 AI 总部大楼**：给多 bot AI 团队用的浏览器 3D 总部。每个 bot（Grok Bot 等）是楼里的一个角色，大楼分两层：情报部、行情室、研发部、内容/社区部、机房、接待区，以及总经办和指挥中心。大楼实时显示每个 bot 的状态（运行/空闲/暂停/异常/离线），后端是一个小型研究任务系统：agent 领任务、交报告，重要事件转交给另一个 bot。

作者 [@jiguangbi](https://x.com/jiguangbi)，中文 Web3 内容创作者，自用。代码主要由 AI 编码 agent 编写和评审。

这份公开代码是清理后的快照。生产域名、云账号 ID 和个人邮箱都不在仓库里；请复制 `.env.example` 并填入自己的配置。

### 本地运行

```sh
python3 tools/run_portable.py 8772 --host 127.0.0.1
# 浏览器打开 http://127.0.0.1:8772/
```

只用 Python 3 标准库，Three.js 已放在 `vendor/`，无需构建。没有实时数据时自动进入演示模式。

可选后端（Node 22+）：`backend/intelligence`、`backend/panel` 下 `npm ci && npm test`。环境变量见 `.env.example`。所有对外发送的功能（新闻扫描、webhook、同步）默认关闭。

### 与 Grok 的关系

大楼围绕 Grok Bot 设计：bot 作为员工出现在楼里、向大楼上报状态，情报后端把高优先级事件通过 webhook routine 转交给研究员 Bot（见 `docs/researcher-handoff.md`）。

### 安全

仓库里不应出现交易、钱包、VPS、agent 的凭据；密钥放 Worker secrets / GitHub secrets。详见 `backend/intelligence/SECURITY.md`。

### 许可证

MIT，见 [LICENSE](LICENSE)。`vendor/` 保留 three.js 自己的许可证。
