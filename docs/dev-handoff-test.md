# 代码交付测试

本文件只用于验证开发人员到 Codex 的代码交付流程，不包含功能改动。

## 源码版本

- 来源：Cloudflare R2 `laserpen-source-mirror/hq/latest.zip`
- main Commit：`9f2ba124d87bb7c1c1e6de46739562c19d7ca05a`（来自 `git archive` 压缩包注释）
- 压缩包 SHA256：`a0f3e430da1e080844c01f58c1ad03bc0089264ef3d11fe7159d2f34aaf5f334`
- 应用版本（`build.json`）：`fc7a433bf386`

## 开发人员 的开发职责

- 后端开发
- AI Agent 接入
- 任务调度
- 共享数据与状态同步

不负责：Three.js、3D 场景、前端与人物动画（Codex）；Cloudflare、部署与安全（运维人员）。

## 代码交付方式

1. 从 R2 下载最新 main 源码，核对 Commit 与 SHA256。
2. 在本地基于该源码修改，只改动任务范围内的文件。
3. 生成标准 unified diff 补丁（`git diff`，`a/` `b/` 路径前缀，相对仓库根目录）。
4. 用 `git apply --check` 与 `patch -p1 --dry-run` 验证补丁可在该 Commit 上干净应用。
5. 补丁文件交给 Neoko，由 Codex 在新分支上应用并提交 PR；开发人员 不直接推送 main、不部署。

## 约束

- 不修改已有代码、V8 美术或 Cloudflare 配置。
- 不在仓库中写入任何密钥、交易、VPS 或 AI Agent 凭据。
