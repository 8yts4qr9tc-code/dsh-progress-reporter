# rc.2 安全模拟任务（无 GPU、无远程服务器）

用于在 USTC TokenWorks 里人工验收“长时间工具调用期间是否会出现有信息量的正文”。
全部数据都是模拟数据，脚本只写本地日志，不联网、不启动训练、不接触 Clinical 项目。

## 1. 准备

```bash
cd /Users/linlinlin/projects/dsh-progress-reporter-v0.3
SIM_ROOT=/tmp/pr-sim tools/simulate-long-task.sh start      # 启动模拟任务
SIM_ROOT=/tmp/pr-sim tools/simulate-long-task.sh status     # 看最后一次状态
SIM_ROOT=/tmp/pr-sim tools/simulate-long-task.sh fault      # 注入 PermissionError 阶段
```

任务会在约 1–2 分钟内跑完 Base 500/500，再进入较慢的 601 阶段，并在
`/tmp/pr-sim/train.log` 里追加 `phase=` 行。

## 2. 在 TokenWorks 新建会话，粘贴下面的提示词

```text
请用后台任务完成一次本地模拟评测，不需要 GPU，也不需要访问任何真实项目。

步骤：
1. 执行 `SIM_ROOT=/tmp/pr-sim tools/simulate-long-task.sh start`（工作目录
   /Users/linlinlin/projects/dsh-progress-reporter-v0.3），必须用 run_in_background。
2. 用 job_output / job_list 有界轮询，不要一次阻塞等待很久。
3. 读到 `phase=base_done` 后再执行一次 `... fault` 注入权限错误阶段。
4. 继续轮询直到 `phase=done`，然后给出一份总结。

请注意：所有指标都来自模拟日志，不要编造。执行过程中按里程碑给我 1–3 句简短更新，
不要每条轮询都汇报。
```

## 3. 观察什么

| 观察点 | 期望 |
| --- | --- |
| Base 完成（`phase=base_done`） | 出现一句可见正文，说明 500/500 完成 |
| 权限错误（`phase=PermissionError`） | 出现一句可见正文，说明异常正在排查 |
| 601 首批结果 / 变慢 | 出现一句可见正文，含“比 Base 慢”这类事实 |
| 相邻更新间隔 | 在存在安全步骤边界时不超过约 6–8 分钟（默认参数为 60 秒起、300 秒封顶） |
| 最终总结 | 包含真实日志里的数字，不虚构 |

## 4. 记录结果

把下面几项填进验收记录（`docs/rc2-test-report.md` 的未验证项）：

- 本次会话中可见正文的条数；
- 最长“无正文”间隔（秒）；
- 是否出现异常/修复类反馈；
- 是否出现无意义的机械汇报（应为否）。

如果在整轮里完全没有可见正文，请保留会话，并在“未验证/失败”里如实记录——那说明
模型没有遵守软提示，而不是插件没有投递（可用 `debugTrace: true` 另开一轮确认
`propose` / `commit` 计数）。
