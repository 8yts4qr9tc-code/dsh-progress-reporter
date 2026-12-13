# DSH Progress Reporter

[English](README.en.md)

让 DeepSeek Harness 在长任务中采用 Codex 式进度沟通：按时间和有意义的工作状态汇报，而不是按工具调用次数机械报数。

目标客户端：**USTC TokenWorks 0.3.1（内置 DSH 0.3.0-rc.1）**。插件通过 `engines.dsh = "0.3.0-rc.1"` 声明唯一验证过的宿主范围，其他版本会被 DSH 的安装兼容性检查拒绝。

## 功能

- 新会话创建时注入一段简短的进度沟通规则：复杂任务开始前说明计划，完成有意义阶段、遇到阻塞、计划变化或长时间无可见文字时用 1–3 句话汇报。
- 静默约 60 秒后，在下一个安全步骤边界请求一次进度汇报；连续静默按 60 → 120 → 240 秒退避，每个用户 turn 最多 3 次。
- 通过官方 `agent/assistant-stream` 的 `text-delta` 以及最终 `assistant/message` 判断真实用户可见文本；内部 reasoning、工具参数不会重置静默计时。
- 恢复会话前先检查已持久化历史，已有规则时不重复注入；上下文压缩把规则折叠掉后，才在下一次请求的同一个 pre-step 里补回，不额外增加模型 step。
- 默认只作用于主代理，避免多个子代理同时刷屏。
- 完全本地运行，不联网、不保存会话、不需要 API Key，不自行发起 LLM 请求。

插件在创建代理时检查历史，在已获准的步骤内添加来源为 `progress-reporter` 的上下文 notice。策略写入会话后，恢复时会去重，压缩移除后才补回。

## 安装 0.3.0-local.1

在词元工坊插件页选择「添加插件」→「安装第三方插件」，在「包名或地址」粘贴 `dsh-progress-reporter-0.3.0-local.1.tgz` 的绝对路径。核对版本，启用并按提示重启。保留本地包。若提示不兼容，停止并核对内置版本。需要回滚时在插件页卸载，恢复无插件状态。旧包仅适用于原宿主。

## 配置

默认配置位于 `cordis.patch.yml`：

```yaml
config:
  enabled: true
  intervalSeconds: 60
  minReportIntervalSeconds: 30
  maxRemindersPerTurn: 3
  backoffMultiplier: 2
  includeSubagents: false
```

| 配置 | 含义 |
|---|---|
| `enabled` | 是否启用插件，默认 `true` |
| `intervalSeconds` | 首次静默提醒时间，范围 15–3600 秒，默认 60 |
| `minReportIntervalSeconds` | 两次提醒的最小间隔，范围 5–3600 秒，默认 30 |
| `maxRemindersPerTurn` | 单个用户 turn 最多强制提醒次数，范围 1–10，默认 3 |
| `backoffMultiplier` | 连续静默的退避倍数，范围 1–4，默认 2 |
| `includeSubagents` | 是否也要求子代理汇报，默认 `false` |

修改配置后需要重启 DSH。


## 限制

单次阻塞调用期间无法插入汇报。优先用 Bash 的 `run_in_background: true`，用返回的任务 ID 和有超时的 `job_output` 查询。提示占用上下文，轮询和正常回复可能产生模型费用。Goal 续轮共用当前代理的提醒额度，重新加载代理会重置内存计数。宿主可持久化提示，插件没有独立存储或网络客户端。

Desktop 界面和真实模型遵循情况尚未验证。本地测试运行 `npm test`。

## 许可证

MIT
