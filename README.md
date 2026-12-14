# DSH Progress Reporter

[English](README.en.md)

让 DeepSeek Harness 在长任务中采用 Codex 式进度沟通：按**时间**和**有意义的工作状态**汇报，而不是按工具调用次数机械报数。

## 1. 解决的问题

DSH 默认不会在长任务中途主动说话。一次编译、一次训练、一串工具调用可能要跑好几分钟，用户只能盯着空白的步骤区猜“卡住了还是在干活”。反过来，按工具调用次数强制汇报又会把例行操作切碎成噪音。

这个插件只做一件事：在**安全的步骤边界**提醒模型“该汇报了”，并给模型一套可长期遵循的汇报规则。它不生成汇报内容、不伪造进度、不额外发起模型请求。

## 2. 核心功能

- **一次性策略注入**：新会话的第一个获准请求里注入一段进度沟通规则（计划、阶段、阻塞、计划变化、长静默时用 1–3 句话汇报）。
- **静默检查点**：约 60 秒没有用户可见文字后，在下一个步骤边界请求一次汇报；连续静默按 60 → 120 → 240 → 300 秒退避（封顶 300 秒），提醒次数由令牌桶决定而不是固定 3 次。
- **只认真实可见文本**：官方 `agent/assistant-stream` 的 `text-delta` 与 `assistant/message` 里的非空文本块才算“用户看到了文字”；reasoning 和工具参数不会重置计时。
- **恢复去重**：恢复会话前先读已持久化历史，已有策略就不再注入；上下文压缩把策略折叠掉后，才在同一个 pre-step 里补回，不额外增加模型 step。
- **提交驱动计数**：检查点提出后，只有宿主真的把它写进会话日志（或从派生历史能确认）才消耗提醒额度；被取消、被丢弃的提案不花预算。
- **默认只作用于主代理**：避免多个子代理同时刷屏。
- **附带 long-running-task 技能**：教模型用 `run_in_background` + `job_list`/`job_output` 查询真实进度，而不是猜。
- **完全本地**：不联网、不写会话外存储、不需要 API Key、不自行发起 LLM 请求。

## 3. 安装

目标客户端：**USTC TokenWorks 0.3.1（内置 DSH 0.3.0-rc.1、Cordis 4.2.0）**。

1. 在插件页选择「添加插件」→「安装第三方插件」。
2. 在「包名或地址」粘贴 `dsh-progress-reporter-0.3.0-rc.4.tgz` 的绝对路径。
3. 核对包名与版本，启用并按提示重启。
4. 安装由宿主校验：`engines.dsh = "0.3.0-rc.1"`，其他版本会被兼容性检查拒绝。**不要**为了装上而授予版本豁免。

回滚：在插件页卸载并重启即可回到无插件状态；宿主文件不会被修改。

## 4. 支持的宿主与验证记录

| 项目 | 值 |
| --- | --- |
| 目标宿主 | TokenWorks 0.3.1 |
| 内置 DSH | 0.3.0-rc.1 |
| Cordis | 4.2.0 |
| Node | 22.19+ 或 24+（开发与测试使用 24.21.0） |
| 平台 | macOS（arm64） |

已验证（执行过、有记录，详见 `docs/test-report.md`）：

- 单元/契约测试 34/34 通过（`npm test`，Node 24.21.0）。
- 真实 plugin manager 在隔离 HOME 中安装本 tgz：兼容性门禁通过，未使用豁免；`--dump-config` 正确展开 6 个配置项；`enabled:false` 覆盖生效；`remove` 后无残留条目。
- 安装包内直接 `npm test` 也是 34/34（包内含 `test/`）。

**未验证**：Desktop 界面渲染、真实模型是否按节奏汇报、生产 profile 上的 resume/compaction、热卸载。这些需要按 `docs/manual-acceptance.md` 人工验收。

旧的 0.2.2 线（tag `v0.2.2-local.1`）只适用于 TokenWorks 0.2.207 / DSH 0.2.2-rc.5，不要混用。

## 5. 配置参数

默认值在 `cordis.patch.yml`，修改后需重启 DSH：

```yaml
config:
  enabled: true
  intervalSeconds: 60
  minReportIntervalSeconds: 30
  backoffMultiplier: 2
  maxBackoffSeconds: 300
  reminderBucketCapacity: 3
  reminderRefillSeconds: 300
  toolStepAccelerator: 6
  includeSubagents: false
  debugTrace: false
  debugMaxEvents: 200
```

| 配置 | 含义 | 范围/默认 |
| --- | --- | --- |
| `enabled` | 是否启用 | 默认 `true` |
| `intervalSeconds` | 首次静默提醒时间 | 15–3600，默认 60 |
| `minReportIntervalSeconds` | 提醒间隔下限 | 5–3600，默认 30 |
| `backoffMultiplier` | 连续静默的退避倍数 | 1–4，默认 2 |
| `maxBackoffSeconds` | 退避上限 | 15–86400，默认 300 |
| `reminderBucketCapacity` | 令牌桶容量（可连续提醒次数） | 0–20，默认 3 |
| `reminderRefillSeconds` | 每恢复 1 个令牌所需秒数 | 30–86400，默认 300 |
| `toolStepAccelerator` | 连续多少个无正文工具步后可提前提醒（0 关闭） | 0–200，默认 6 |
| `includeSubagents` | 是否也要求子代理汇报 | 默认 `false` |
| `debugTrace` | 是否输出脱敏诊断 JSON | 默认 `false` |
| `debugMaxEvents` | 诊断环形缓冲上限 | 10–2000，默认 200 |
| `legacyReminderCap` | 是否重新启用旧的每轮硬上限（仅迁移用） | 默认 `false` |
| `maxRemindersPerTurn` | **已废弃**，仅在 `legacyReminderCap: true` 时生效 | 1–10，默认 3 |

实际等待时间：`delay = min(maxBackoffSeconds, max(intervalSeconds, minReportIntervalSeconds) × backoffMultiplier ^ silentReminders)`。
提醒总量由令牌桶决定，而不是固定时间表：初始 3 个令牌，每 300 秒恢复 1 个，只有宿主真正提交检查点时才消耗令牌。因此“每小时最多 12 次”只是自然恢复速率，不是硬上限；新的用户任务最多额外补 1 个令牌（300 秒冷却）。

## 6. 工作原理

插件挂在宿主公开的事件上（不修改宿主代码）：

| 事件 | 作用 |
| --- | --- |
| `agent/created` | 记录 agent/session，检查派生历史里是否已有策略，决定是否待注入 |
| `agent/pre-step`（waterfall） | 在已获准的请求里补策略或检查点；`reject`/取消/被过滤成空的步骤一律不动；保留 `PreStepDecision` 的其他字段 |
| `agent/assistant-stream` | 只把 `text-delta` 记为可见文本 |
| `session/event` | 确认策略/检查点是否真的写进日志（`user/message`）；`assistant/message` 有文本就重置静默；`compaction/end` 触发策略复查 |
| `agent/disposed` | 清理该 agent 的内存状态 |

注入的消息 `source.kind` 是 `progress-reporter`、`form` 是 `notice`，在界面里显示为可折叠的 context 行，**不是**用户气泡。

检查点有三个阶段：**提出**（pre-step 放进 decision）→ **提交**（宿主写入会话日志，扣 1 个令牌）→ **被回答**（出现可见文本，重置静默与退避）。被取消或丢弃的提案会重试，不消耗额度。

「已确认未回应」只在**可靠关联**到同 turn/step、正常完成（`assistant/message`）且没有任何有效正文时才 +1；失败、重试、中断、取消以及 `assistant/attempt` 结算一律记为 UNKNOWN，不计入。Level 2 强化提醒需要先出现两次这样的已确认未回应。

## 7. 从 rc.1 升级时发生了什么

- **热重载后不再失联**：rc.1 把每个 agent 的状态只放在由 `agent/created` 初始化的 WeakMap 里；插件实例被替换后，仍在运行的 agent 没有状态，`agent/pre-step` 直接原样返回。这个提前返回是**已确认的源码缺陷**，足以解释“整轮 0 次提醒”；原始案例是否正是被 15:25 的依赖变更触发的热重载，**没有直接日志证据**（仅有时序与技能目录证据间接支持）。rc.4 对同进程热重载通过按 `agent` 对象弱引用的进程内账本延续余额与静默计时（不因重载刷令牌），对从未见过的存量 agent 惰性建状态并给 1 个可用令牌（不是满桶）。
- **`0.3.0-local.1` 与 rc.1 的差异**：生产环境当时装的是 `0.3.0-local.1`（322 行），没有 `pendingCheckpoint` 三级记账、没有提交确认与对账、没有诊断、也没有兼容旧 legacy policy 的判断；rc.1 才加入提交阶段与 `reconcileCheckpoint`。两者共有的缺陷就是上面的 WeakMap 初始化与“每轮 N 次”硬上限。

## 8. 已知限制

- **单次阻塞调用插不进去**：插件只能在步骤边界行动。一个 10 分钟的 `sleep` 期间不会有任何新文字；请用 `run_in_background: true` + `job_output` 轮询。
- **提醒是软提示**：插件只能请求，不能强制。模型即使收到 Level 2 也可能继续只输出 reasoning 与工具调用；这种情况下插件如实记录 UNKNOWN/未回应，不伪造正文。
- **有 token 成本**：一次策略约 250–300 tokens，每个检查点约 130–180 tokens；插件本身不新增模型请求，但被提醒后的正常回复算普通对话开销。
- **不控制汇报内容**：内容是模型写的；插件只负责提示时机与规则。模型可能写得敷衍或延迟。
- **仅支持精确版本**：`engines.dsh` 是精确值，宿主升级后需要重新验证并发布新版本。
- **子代理默认不注入**：打开 `includeSubagents` 会让每个子代理都消耗额度和上下文，且它们的输出不一定对用户可见。

## 9. 常见问题

**为什么界面上看不到“进度条”？**
插件不提供 UI，只注入一条 context notice（折叠行）并要求模型说话。进度是否可见取决于模型是否按规则汇报。

**为什么刚才那条长命令期间没有提醒？**
因为它在单次工具调用里。换 `run_in_background`，或者用多次短命令分段。

**重启后会不会重复注入策略？**
不会。插件在 `agent/created` 时先读派生历史；恢复的会话已有策略就跳过。压缩把策略折掉时才会在同一个请求里补回一次。

**会不会让我多付钱？**
插件不发起任何模型请求。成本来自被提示后模型多说的那 1–3 句话；提醒条数由令牌桶（自然恢复每 300 秒 1 个）决定。

**支持别的 DSH 版本吗？**
不支持。`engines.dsh = "0.3.0-rc.1"`，安装门禁会拒绝其他版本；这是为了不让未验证的运行时静默降级。

**可以关掉吗？**
可以：`enabled: false` 或直接卸载，重启后不再注入任何内容，也不注册技能。

## 10. 原项目与致谢

- 原项目：`dsh-progress-reporter` — <https://github.com/baiyuscc13724-max/dsh-progress-reporter>
- 原作者的 Codex 式进度沟通设计是本插件的基础，MIT 许可证与版权声明保留在 `LICENSE`。
- 本仓库是面向 USTC TokenWorks 0.3.1 的本地适配线（`0.3.0-rc.1`），与上游 0.1/0.2 线不能混用。

## 开发

```sh
npm test          # 34 个用例，无需安装依赖
npm pack          # 生成 dsh-progress-reporter-0.3.0-rc.1.tgz
```

## 许可证

MIT，见 `LICENSE`。
