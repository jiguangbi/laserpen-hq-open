# R2 源码镜像

- main 每次更新，GitHub Actions(`.github/workflows/r2-mirror.yml`)用 `git archive` 打包。
- 上传到私有 R2 Bucket `laserpen-source-mirror`：`hq/latest.zip`、`hq/<commit>.zip`、`hq/latest.json`(commit、时间、SHA256、大小)。
- 写入凭据只存在 GitHub Actions Secrets；读取只发 15 分钟预签名链接。
- 本文件仅用于验证同步，不影响网站。
