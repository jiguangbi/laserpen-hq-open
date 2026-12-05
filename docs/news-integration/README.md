# 情报部第二阶段联通交接

1. **运维人员执行**：[部署交接清单](DEPLOYMENT-CHECKLIST.md)，包括版本依赖、D1备份/迁移/无损回滚、Cron与隔离验收步骤。
2. **Muse A执行**：[新闻扫描任务格式](MUSE-A.md)，包括原领取/回传协议、字段限制、分级与跨轮去重。
3. **验收证据**：[待填写记录](ACCEPTANCE-RECORD.md)，不预填真实通过；[受控只读核对SQL](READONLY-CHECKS.sql)。
4. **仅格式示例**：[实际调度函数生成的task](examples/task-format-only.json)、[报告JSON](examples/report-format-only.json)、[含JSON字符串的完整result请求体](examples/result-format-only.json)。三者均不是可投递的真实研究结果。

2026-11-05本地：后端53/53、代理17/17，退出码均0。新增验证Cron重叠幂等、重复领取、旧表升级保留和样例格式；所有样例与技术测试使用隔离数据，真实新闻必须Muse A执行。

本轮无新增产品功能；唯一运行代码调整是移除旧的Muse A轻量/禁止深度研究指令，保留Grok禁用及接口安全边界。未合并、未部署，云端真实新闻和iPhone验收未执行。
