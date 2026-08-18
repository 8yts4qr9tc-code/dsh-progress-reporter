# DSH Progress Reporter

[English](README.en.md)

让 DeepSeek Harness 在长任务中像 Codex、Claude Code 一样主动汇报进度，而不是连续执行很久却没有可见说明。

## 功能

- 运行超过 90 秒没有可见文字时，请求一次进度汇报。
- 连续调用 6 次工具仍没有可见文字时，请求一次进度汇报。
- 要求模型用当前会话语言简短说明“已完成、正在做、下一步或阻塞”。
- 汇报后继续自动工作，不打断官方 Goal 机制。
- 默认只作用于主代理，避免多个子代理同时刷屏。
- 完全本地运行，不联网、不保存会话、不需要 API Key。

插件只在模型进入下一步前插入进度检查点，不伪造模型消息，也不修改 DeepSeek Harness 核心代码。

## 安装

在 Harness Desktop 中打开：

1. **设置 → DSH 插件市场**。
2. 搜索 `dsh-progress-reporter`。
3. 点击安装并重启 Harness。

本仓库带有 GitHub topic `dsh-plugin` 后，会被社区市场定时自动收录。

## 配置

默认配置位于 `cordis.patch.yml`：

```yaml
config:
  enabled: true
  intervalSeconds: 90
  toolCallThreshold: 6
  minimumSteps: 3
  repeatAfterSteps: 2
  includeSubagents: false
```

| 配置 | 含义 |
|---|---|
| `intervalSeconds` | 最长无可见文字时间，范围 15–3600 秒 |
| `toolCallThreshold` | 无可见文字时的连续工具调用阈值 |
| `minimumSteps` | 至少执行多少步后才允许提醒 |
| `repeatAfterSteps` | 模型忽略提醒后，间隔多少步再次提醒 |
| `includeSubagents` | 是否也要求子代理汇报 |

修改配置后需要重启 DSH Web。

## 工作方式

插件监听官方 `agent/pre-step` 与 `session/event` 扩展点。达到时间或工具阈值后，它会追加一条折叠的插件 notice，要求模型在继续调用工具前先输出简短进度。检测到可见 assistant 文本后，计数立即重置。

## 限制

- 进度检查只能发生在步骤边界。单次模型请求或单个工具调用本身持续很久时，插件不会强行中断它。
- 汇报内容由当前模型生成；极少数不遵循指令的模型可能延迟到下一步，插件会按 `repeatAfterSteps` 再提醒。
- 需要 DeepSeek Harness `0.1.0-rc.7` 或更高兼容版本。

## 隐私与安全

- 网络请求：无
- 云端服务：无
- 凭据：无
- 持久化：无
- 权限：只读取代理生命周期事件，并注入模型可见的进度检查点

## 开发

```bash
npm install
npm test
```

## 许可证

MIT
