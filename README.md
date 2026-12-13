# DSH Progress Reporter

[English](README.en.md)

让 DeepSeek Harness 在长任务中采用 Codex 式进度沟通：按时间和有意义的工作状态汇报，而不是按工具调用次数机械报数。

目标客户端：**USTC TokenWorks 0.2.207（内置 DSH 0.2.2-rc.5）**。插件通过 `engines.dsh = "0.2.2-rc.5"` 声明唯一验证过的宿主范围，其他版本会被 DSH 的安装兼容性检查拒绝。

## 功能

- 新会话创建时注入一段简短的进度沟通规则：复杂任务开始前说明计划，完成有意义阶段、遇到阻塞、计划变化或长时间无可见文字时用 1–3 句话汇报。
- 静默约 60 秒后，在下一个安全步骤边界请求一次进度汇报；连续静默按 60 → 120 → 240 秒退避，每个用户 turn 最多 3 次。
- 通过官方 `agent/assistant-stream` 的 `text-delta` 以及最终 `assistant/message` 判断真实用户可见文本；内部 reasoning、工具参数不会重置静默计时。
- 恢复会话前先检查已持久化历史，已有规则时不重复注入；上下文压缩把规则折叠掉后，才在下一次请求的同一个 pre-step 里补回，不额外增加模型 step。
- 默认只作用于主代理，避免多个子代理同时刷屏。
- 完全本地运行，不联网、不保存会话、不需要 API Key，不自行发起 LLM 请求。

插件只投递来源为 `progress-reporter`、形式为 `notice` 的上下文消息，不伪造用户或 assistant 消息，也不修改 DeepSeek Harness 核心代码。启动策略在 `agent/created` 时经 `agent.inject()` 进入下一次模型请求的官方 next-step inbox；进度检查点走 `agent/pre-step` waterfall。策略消息在界面中显示为可折叠的 injected-context 行；检查点 notice 是模型侧提示，部分构建会把它折叠在上下文里，真正的用户可见输出是模型据此生成的回复。

## 安装

本插件不是 Harness Desktop 默认插件，仅在用户主动选择时安装。

在 USTC TokenWorks Desktop 中打开 **设置 → DSH 插件**，选择本地插件包安装，然后重启客户端。

本地开发验证使用隔离 profile，不直接覆盖生产配置（`DSH_HOME` 指向隔离目录）：

```bash
dsh plugin --profile <profile> add /path/to/dsh-progress-reporter-0.2.2-local.1.tgz
```

卸载：`dsh plugin --profile <profile> remove dsh-progress-reporter`。插件包同时带一个
`long-running-task` 技能，通过公开的 `ctx.skills.register()` 注册；宿主需要提供
`skills` 服务（USTC TokenWorks 组合已提供）。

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

## 已验证（真实宿主，DSH 0.2.2-rc.5）

在隔离的 DSH home + 独立 profile 中实测通过，生产 profile 未被修改：

- 安装兼容性检查通过，插件被加载，策略以“上下文注入”行显示而非用户消息。
- 180 秒后台任务：模型基于 `job_output` 给出 4 次真实中间汇报，ok.
- 单次阻塞工具调用（`sleep 100`）：无中途伪造进度，工具返回后的下一个步骤边界注入 1 条检查点。
- 用户取消：`turn/end` 记录 `aborted/user`，取消后插件不再注入任何内容。
- Goal 模式：4 轮自动续跑只保留 1 条策略，无重复；goal 完成事件正常。
- 真实 `/compact`：压缩后策略被重新注入恰好一次（同一请求内补回，无额外 LLM 请求）。
- 子代理（`includeSubagents: false`）：子代理会话日志中 0 条插件消息。
- 卸载后 0 残留，重装后策略恢复。

## 工作方式

- `agent/created`：新会话、恢复会话都会触发。插件读取 `session.deriveMessages()`，若历史中已有本插件的策略消息则跳过；否则通过 `agent.inject()` 排队一条策略 notice。
- `agent/assistant-stream` / `session/event`：只有非空 `text-delta` 或含非空 text 块的 `assistant/message` 才算用户可见文本。
- `agent/pre-step`：调用 `next()` 后，在不破坏其他插件 decision 字段的前提下追加 notice；reject、abort 和“turn 即将空结束”的边界不注入。
- `session/event` 的 `compaction/end`：只记录“需要重新确认策略”的标记，下一次 pre-step 在同一请求中补回，避免额外 LLM 请求。

## 限制

- 进度检查只能发生在步骤边界。单次模型请求或单个工具调用本身持续很久时，插件不会强行中断它，也不会伪造中途进度。
- 汇报内容由当前模型生成；不遵循指令的模型可能延迟，插件会在下一次退避间隔后再次提醒。
- 插件安装前已在运行的会话不会立刻收到策略；下一次恢复或新会话时才注入。
- `long-running-task` 技能已确认在真实宿主中加载并出现在技能目录，但尚未在真实长任务中评测模型对它的遵循程度。
- 已在本机验证宿主为 DSH 0.2.2-rc.5。0.3.x 等未验证宿主会被 `engines.dsh` 拒绝安装，需另行适配。
- Token 成本分三类，不要混为一谈：
  1. 插件自身的模型请求：**0 次**。它只在已有的 `agent/pre-step` 请求里追加文本，不新建请求、不轮询、不设定时器。
  2. 插件 notice 的上下文成本：策略 notice 约 761 字符（约 250–300 token，每会话一次，之后命中缓存），检查点 notice 约 398 字符（约 130–180 token，每轮最多 3 条）。实测一次 9 步会话共 2 条检查点 + 1 条策略。
  3. 长任务本身的成本：后台任务轮询（`job_output`）和模型主动写的中间汇报都属于正常对话步骤，会各自产生请求与输出 Token；这部分由任务和工作流决定，不是插件额外开销。

## 隐私与安全

- 网络请求：无
- 云端服务：无
- 凭据：无
- 持久化：无
- 权限：读取代理生命周期与流式文本事件；加载时读取自身包内的 `skills/long-running-task/SKILL.md` 并注册为技能；注入模型可见的上下文 notice（进度策略与检查点）

## 开发

```bash
npm test
```

## 许可证

MIT
