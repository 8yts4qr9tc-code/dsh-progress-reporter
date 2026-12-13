> Historical: this is the independent audit of the earlier 0.2.2 line, kept for
> provenance. Absolute paths were rewritten to `$HOME` for publication; findings
> apply to that line, not to `0.3.0-rc.1`. Current state: `docs/release-audit.md`.

# DSH Progress Reporter v0.3.0 独立技术审核报告

- 审核对象：`dsh-progress-reporter` 插件对 DeepSeek Harness v0.3.0 的适配
- 审核性质：独立技术审核，不修改代码
- 审核时间：2026-12-13（Asia/Shanghai）
- 审核方式：直接阅读插件源码、官方 DSH 0.3.0-rc.1 / 0.2.2-rc.5 app.asar 源码、Git diff、安装日志、真实执行 `npm test`；未执行真实宿主/Desktop 集成运行

## 0. 结论摘要

**最终判定：FAIL**

存在未解决的 P1 问题：

1. **P1-1**：`package.json` 的 `peerDependencies` 仍锁在 `^0.2.2-rc.5`，被 DSH 0.3.0-rc.1 的兼容性门禁拒绝安装。
2. **P1-2**：工作区 `$HOME/projects/dsh-progress-reporter v0.3.0` 为空；磁盘上唯一的插件仓库仍是 `local/dsh-0.2.2-rc.5` 分支、版本 `0.2.1-local.1`，不存在 v0.3.0 的代码、分支、标签或交付物。
3. **P1-3**：README 声明的扩展点与最低版本错误（`agent/session-start`、`0.1.0-rc.7`），与实现（`agent/created`）和实际运行时（0.3.0-rc.1）不一致。

**兼容性状态：未确认。** 本次审核只完成了静态 API 对照和 mock 单元测试；没有在 DSH 0.3.0-rc.1 的真实宿主或 Desktop 中成功安装并运行该插件。按审核要求，不得将兼容性标记为“已确认”。

---

## 1. 审核对象与版本事实

### 1.1 版本与位置

| 项目 | 实际值 | 证据 |
| --- | --- | --- |
| 本次审核会话的实时 DSH 运行时 | `0.2.2-rc.5`（USTC TokenWorks App 0.2.207） | 会话 runtime context：checkout `/Applications/USTC TokenWorks.app/Contents/Resources/app.asar/dsh/`；该 app.asar 内 `dsh/package.json` 版本 `0.2.2-rc.5` |
| 审核目标运行时 | `0.3.0-rc.1`（DeepSeek Harness.app） | `/Applications/DeepSeek Harness.app` 版本 `0.3.0-rc.1`；其 app.asar 内 `dsh/package.json` 版本 `0.3.0-rc.1` |
| 官方 0.2.2 源码 | 从 app.asar 静态提取到 `/tmp/dsh022` | 提取后的 `dsh-agent/package.json`、`dsh-app-boot/package.json` 均为 `0.2.2-rc.5` |
| 官方 0.3.0 源码 | 从 app.asar 静态提取到 `/tmp/dsh030` | `dsh-app-boot/package.json` 为 `0.3.0-rc.1` |
| 插件代码位置 | `$HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter` | 不在本会话工作区内 |
| 插件 Git 状态 | 分支 `local/dsh-0.2.2-rc.5`，HEAD `e0be531`，工作树干净 | `git branch -a`、`git log --oneline -3` |
| 插件版本 | `0.2.1-local.1` | `package.json:3` |
| 插件 peerDependencies | dsh-agent/llm/session 均为 `^0.2.2-rc.5` | `package.json:30-35` |
| 本会话工作区 | 空目录，无 `.git`、无源码、无 `docs/` | `ls -la "$HOME/projects/dsh-progress-reporter v0.3.0"`（审核开始时） |
| README 声明的最低版本 | `0.1.0-rc.7` | `README.md:57` |
| README 声明的挂载事件 | `agent/session-start` | `README.md:51` |
| 真实测试结果 | `npm test`：Node v24.21.0，9 个用例全部通过，约 40 ms | 在插件仓库实际执行 |

### 1.2 关键的“版本不一致”事实

同一交付物在不同位置声称了四个不同版本，任何一次“兼容性确认”都缺少唯一、可信的版本基准：

| 声称方 | 版本 |
| --- | --- |
| 项目目录 / 用户目标 | DSH **v0.3.0** |
| 本次会话实际运行时 | **0.2.2-rc.5** |
| 插件 package.json / FORK-NOTES / CHANGELOG | 面向 **0.2.2-rc.5** |
| 插件 README | **0.1.0-rc.7 或更高** |

> 特别注意：**本次审核会话本身运行在 0.2.2-rc.5 上**（runtime context 给出的 checkout 是 USTC TokenWorks App 的 app.asar）。即使在本会话里运行插件，也只能证明 0.2.2 行为，不能证明 0.3.0-rc.1 兼容性。0.3.0 的验证必须显式在 DeepSeek Harness.app（0.3.0-rc.1）中进行，并记录宿主版本。

另外，安装日志显示实际尝试安装的是发布版 `dsh-progress-reporter@0.2.0`（peerDependencies `^0.1.0-rc.7`），而不是本地 `0.2.1-local.1`；两者都会被 0.3.0-rc.1 拒绝，但说明“被拒绝的到底是哪个产物”也没有被固定下来。

---

## 2. 14 项审核结论总览

| # | 审核项 | 结论 | 关键证据 / 对应问题 |
| --- | --- | --- | --- |
| 1 | 实际 DSH 版本与源码、依赖是否一致 | **不通过** | 运行时 0.2.2-rc.5、目标 0.3.0-rc.1、README 0.1.0-rc.7、依赖 ^0.2.2-rc.5；P1-1、P1-2、P1-3 |
| 2 | 新旧事件接口及消息结构迁移 | **部分通过** | `agent/session-start` → `agent/created` 迁移方向正确（0.2.2/0.3.0 均无 session-start）；但 resume 重复注入、compaction 无处理；P2-1、P2-2 |
| 3 | package.json 是否满足新版兼容性检查 | **不通过** | 0.3.0 门禁按 peerDependencies 校验，`^0.2.2-rc.5` 不满足 0.3.0-rc.1；P1-1 |
| 4 | pre-step waterfall 是否保留上下游行为与字段 | **部分通过** | 先 `await next()`，未丢 `messages`；但返回新对象会丢 `startsRequestSeries`；P2-6 |
| 5 | 初始化/恢复/压缩是否重复注入 | **部分通过** | startup 正常；resume 重复注入 policy；compaction 既不重置也不重注入；P2-1、P2-2 |
| 6 | stream 事件区分可见文本 / reasoning / 工具参数 | **通过** | 插件不监听 stream，只读 `assistant/message`；只把 `type:'text'` 且非空 trim 视为可见；reasoning 被忽略；`dsh-llm/src/types.ts:69,76` |
| 7 | 定时器泄漏、竞态、取消后继续运行 | **通过** | 无 `setInterval`/`setTimeout`；纯事件时间比较；`signal.aborted` 检查；WeakMap 随 `agent/disposed` 清理 |
| 8 | 主代理 / 子代理 / 并发会话状态隔离 | **部分通过** | 以 agent 为键的 WeakMap，per-agent 状态；`session.header.origin === 'subagent'` 正确；`includeSubagents:true` 未测试；P3-4 |
| 9 | 长工具调用期间的用户可见反馈渠道 | **部分通过** | 只在步骤边界注入；单次长模型调用/长工具调用期间无实时渠道（README 自认）；P2-3 |
| 10 | 是否伪造消息、进度、指标或额外 LLM 请求 | **通过（有成本）** | 不伪造进度文本，不伪造指标；注入的是真实模型上下文；不新增请求，但每次检查点会强制多产生一次可见回复；P2-4 |
| 11 | 对 Goal、取消、工具执行、其他插件的影响 | **部分通过/未完全验证** | 取消：`signal.aborted` 后返回原 decision；工具执行：仅追加消息；其他插件：替换 decision 可能丢字段；Goal：未提取到 goal 包，未验证；P2-6 |
| 12 | 凭据泄露、危险权限、未授权日志读取 | **通过** | 仅 import `node:crypto`；无网络、无 env、无文件/日志读取；`disclosure` 声明 `network:[]`、`apiKeys:[]`、`retention:none` |
| 13 | 测试是否仅 mock、缺乏真实 DSH 集成测试 | **不通过** | 9 个用例全部基于手写 `{ on }` mock；无真实宿主、无 plugin manager、无 session log 断言；P2-5 |
| 14 | Git 提交、版本冻结、文档、回滚机制 | **不通过** | 无 v0.3.0 分支/tag；版本 0.2.1-local.1；CHANGELOG 停在 0.2.1-local.1；回滚仅有“重新 clone”一句话；P1-2、P3-3 |

---

## 3. 问题清单

> 严重等级定义：P0 崩溃/数据丢失/安全；P1 核心功能或兼容性错误；P2 一般功能、性能或边界问题；P3 可维护性与文档优化。

### P1-1 安装兼容门禁不满足：peerDependencies 锁在 0.2.2 线上

**证据位置**

- `package.json:30-35`：`"@deepseek-ai/dsh-agent": "^0.2.2-rc.5"`、`dsh-llm`、`dsh-session` 同版本；无 `engines.dsh`。
- DSH 0.3.0 门禁：`/tmp/dsh030/dsh-app-boot/src/plugin-compatibility.ts:55-72`（`unmetRequirements`）。仅当插件声明了自身 `engines.dsh` 时才只校验它；否则逐个校验所有 `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` peer，`semver.satisfies(runtimeVersion, range, { includePrerelease: true })`。
- 安装入口：`/tmp/dsh030/dsh-plugin-manager/src/index.ts:626`，`if (compatibility !== undefined && !compatibility.exempted) throw new ManagementFailure('incompatible-version', ...)`。
- 真实安装日志：`~/.dsh/profiles/desktop/.plugin-manager/logs/operation-oT9Oug/pnpm.log:15`：

  ```text
  dsh: installation rejected: Plugin dsh-progress-reporter@0.2.0 is incompatible with dsh 0.3.0-rc.1:
  requirements {"@deepseek-ai/dsh-agent":"^0.1.0-rc.7","@deepseek-ai/dsh-llm":"^0.1.0-rc.7","@deepseek-ai/dsh-session":"^0.1.0-rc.7"}.
  ... To accept this risk explicitly, grant the exact-version exemption ... then retry ...
  ```

- 用 0.3.0 自带的 semver 实测：

  ```text
  satisfies('0.3.0-rc.1', '^0.2.2-rc.5', {includePrerelease:true}) = false
  satisfies('0.3.0-rc.1', '^0.3.0-rc.1',   {includePrerelease:true}) = true
  satisfies('0.2.2-rc.5', '^0.2.2-rc.5',   {includePrerelease:true}) = true
  ```

**原因**

`^0.2.2-rc.5` 展开为 `>=0.2.2-rc.5 <0.3.0-0`：带预发布基线的 caret 会把上界写成 `0.3.0-0` 哨兵，从而排除所有 `0.3.0-*` 预发布（实测 `new semver.Range('^0.2.2-rc.5').range` 为 `>=0.2.2-rc.5 <0.3.0-0`，`0.2.9` 满足、`0.3.0-rc.1` 不满足）。由于 package.json 没有自身 `engines.dsh`，门禁走 peerDependencies 分支，必然拒绝。这不是“可选风险”，而是安装阶段的硬失败。

**影响范围**

- DSH 0.3.0-rc.1 的 Desktop / CLI 无法通过 plugin manager 安装此插件；只能走 exact-version exemption（明确提示“may cause crashes or data loss”），而这会把未验证的风险转嫁给用户。
- 安装失败后 manager 会恢复 `package.json`、`pnpm-lock.yaml`、`node_modules`，因此也不存在“装上了但没生效”的中间状态。
- 这与 P1-2（根本没有 0.3.0 产物）互为因果：版本号、peer 范围和文档都还停在 0.2.2。

**修改建议**

1. 为 0.3.0 线单独发版（例如 `0.3.0-local.1` 或 `0.3.0`），peerDependencies 改为 `^0.3.0-rc.1`；或者声明自身 `engines.dsh: "^0.3.0-rc.1"`（注意：`>=0.3.0-rc.1 <0.4.0` 在 `includePrerelease` 下会错误接受 `0.4.0-rc.1`，不要使用）。
2. 保留 0.2.2 线为独立分支/版本，不要在同一 package.json 里同时声称两条线。
3. 修改后用 0.3.0 的 `evaluatePluginCompatibility` 或真实安装验证，并把日志留档。
4. 若确需兼容 0.2.2 与 0.3.0，使用 `engines.dsh` 范围并分别测试两个运行时；不要用 peer caret 硬凑。

**复现方法**

```bash
# 1. 静态复现：用 0.3.0 自带 semver 校验
cd /tmp/dsh030 && node -e "const s=require('./semver'); console.log(s.satisfies('0.3.0-rc.1','^0.2.2-rc.5',{includePrerelease:true}))"
# 输出 false

# 2. 真实复现：在 DSH 0.3.0-rc.1 的 profile 中安装
#    安装日志见 ~/.dsh/profiles/desktop/.plugin-manager/logs/operation-oT9Oug/pnpm.log:15
#    门禁源码见 /tmp/dsh030/dsh-app-boot/src/plugin-compatibility.ts:55-72
#    抛出点见 /tmp/dsh030/dsh-plugin-manager/src/index.ts:626
```

---

### P1-2 v0.3.0 交付物不存在：工作区为空，仓库仍停在 0.2.2 分支

**证据位置**

- 审核开始时 `ls -la "$HOME/projects/dsh-progress-reporter v0.3.0"`：

  ```text
  total 0
  drwxr-xr-x@ 2 linlinlin staff 64 Dec 13 19:08 .
  drwxr-xr-x@ 13 linlinlin staff 416 Dec 13 19:09 ..
  ```

  目录创建于 19:08，除本报告外无任何内容，无 `.git`。

- 插件仓库 `git branch -a`：

  ```text
  * local/dsh-0.2.2-rc.5
    main
    remotes/origin/HEAD -> origin/main
    remotes/origin/main
  ```

- `git log --oneline -3`：`e0be531 local: adapt to dsh 0.2.2-rc.5 (agent/created policy injection, peer deps)` / `ecab516 feat: adopt Codex-style progress reporting` / `f17e6b8 fix: make bundled installation self-contained`。
- 无 `v0.3.0` tag、无 `local/dsh-0.3.0*` 分支。
- `package.json:3` 版本 `0.2.1-local.1`；`CHANGELOG.md` 最新条目为 0.2.1-local.1（适配 0.2.2-rc.5）；`FORK-NOTES.md` 标题即“本地适配说明（非上游）……从 DSH 0.1.0-rc.x 适配到 0.2.2-rc.5”。

**原因**

开发 Agent 的工作只完成了“让插件在 0.2.2-rc.5 上能注入 policy”的阶段性修复，尚未开始 v0.3.0 适配；项目工作区又是空的，因此没有任何可审核的 v0.3.0 产物。`FORK-NOTES.md` 的“升级方式”也写明：等上游发布兼容 0.2.x 的版本，或重新 clone，而不是本地产出 0.3.0 版本。

**影响范围**

- 审核目标（v0.3.0 插件交付）不存在，无法进行任何真实宿主或 Desktop 验收。
- 没有可冻结的版本、可回滚的 tag、可复现的构建产物；发布流程无法启动。
- 用户拿到的唯一可用产物 `0.2.1-local.1` 明确只面向 0.2.2-rc.5，与“DSH v0.3.0”目标不匹配。

**修改建议**

1. 在 `$HOME/projects/dsh-progress-reporter v0.3.0` 初始化仓库或把现有仓库迁入，建立 `local/dsh-0.3.0-rc.1` 分支。
2. 在 0.2.2 分支的基础上完成 0.3.0 适配（见 P1-1、P1-3），版本号改为 `0.3.0`（或 `0.3.0-local.1`），更新 CHANGELOG / README / FORK-NOTES。
3. 打 tag（例如 `v0.3.0`），保留 0.2.2 分支作为回滚线；在 FORK-NOTES 写明回滚命令。
4. 用 DSH 0.3.0-rc.1 真实安装并跑一次会话，留下日志/截图作为验收证据。

**复现方法**

```bash
ls -la "$HOME/projects/dsh-progress-reporter v0.3.0"   # 空
cd $HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter
git branch -a          # 只有 local/dsh-0.2.2-rc.5 / main
git tag                # 只有 v0.1.0 v0.1.1 v0.2.0
grep -m1 '"version"' package.json   # 0.2.1-local.1
```

---

### P1-3 README 声明的扩展点与最低版本错误

**证据位置**

- `README.md:51`：

  > 插件监听官方 `agent/session-start`、`agent/pre-step` 与 `session/event` 扩展点。会话开始时，它把 Codex 式沟通规则作为模型上下文注入……

- `README.md:57`：`需要 DeepSeek Harness 0.1.0-rc.7 或更高兼容版本。`
- 官方 0.2.2 / 0.3.0 源码中均不存在 `agent/session-start`：对 `/tmp/dsh022` 和 `/tmp/dsh030` 全量 `grep -rn "agent/session-start" --include=*.ts` 均无命中。
- 实际实现使用 `agent/created`：`lib/index.js:115`；`FORK-NOTES.md` 明确写着“`agent/session-start` 事件已被移除”。
- 0.3.0 的事件契约：`/tmp/dsh030/dsh-agent/src/runtime-types.ts:291`（`agent/created`）、`:152`（`SessionStartSource = 'startup'|'resume'|'clear'|'compact'`）。

**原因**

代码改用了 `agent/created`，但 README 未同步；版本声明也没有随运行时升级（0.1.0-rc.7 → 0.2.2-rc.5 → 0.3.0-rc.1），形成“文档描述的是一个不存在的扩展点 + 一个错误的最低版本”的组合。

**影响范围**

- 任何按 README 做集成/验收的人都会去监听一个不存在的 `agent/session-start`，从而误判插件“已生效”；在 0.3.0 上最低版本要求也是错的。
- 这是兼容性声明的一部分：文档声称的 DSH 契约与实际代码、实际运行时均不一致，不能作为兼容性证据。
- 审核者/用户无法从 README 判断该装哪个版本、该信哪个事件。

**修改建议**

1. 把 README 的扩展点改为 `agent/created` / `agent/pre-step` / `session/event`，并说明 `agent/created` 会在 `startup` / `resume` / `clear` / `compact` 时触发（若实现只对部分 source 注入，需写明）。
2. 最低版本改为实际验证过的 `0.3.0-rc.1`（并注明这是预发布）。
3. 增加“已验证环境”表格（宿主版本、插件版本、验证日期、验证方式）；未验证的环境明确标“未验证”。
4. 同步更新 README.en.md、CHANGELOG、FORK-NOTES。

**复现方法**

```bash
cd $HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter
sed -n '51p;57p' README.md
grep -rn "agent/session-start" /tmp/dsh022 /tmp/dsh030 --include=*.ts   # 无命中
grep -n "agent/created" lib/index.js
```

---

### P2-1 恢复（resume）时重复注入 policy

**证据位置**

- `lib/index.js:115-120`：`agent/created` 对每个 agent 无条件执行 `states.set(...)` 和 `agent.inject(createPolicyNotice(config))`（仅排除 disabled / subagent），没有区分 `source`。
- 0.3.0 恢复路径确实会以 `'resume'` 触发 `agent/created`：
  - `/tmp/dsh030/dsh-agent-loop/src/index.ts:534`：`source: options.mode === 'create' ? 'startup' : 'resume'`；
  - 同文件 `:605`：resume 路径 `source: 'resume'`；
  - `/tmp/dsh030/dsh-agent-loop/src/index.ts:404`：`await loopCtx.agents.announce(agent, source, abort.signal)`。
- 注入的 policy 会作为 `user/message` 写入会话日志：`/tmp/dsh030/dsh-agent-loop/src/agent.ts:449-458`（`this.session.append('user/message', message, { surfaceOp: 'append' })`）。
- 恢复会加载同一会话的既有历史（`source: 'resume'` 的语义即 persisted loads），因此上一次启动时写入的 policy 已经在历史里。

**原因**

迁移到 `agent/created` 后，把“启动”和“恢复”都当成了首次创建；没有对 `SessionStartSource` 做过滤，也没有按 session 去重。`agent/created` 的 payload 里本来就有 `source`（`runtime-types.ts:291`），实现未使用。

**影响范围**

- 每次 resume 都会在历史中再追加一份约 100 token 的 policy notice；多次 resume 会累积多份，造成上下文污染和 token 成本。
- 模型会看到重复的“进度汇报规则”，可能被理解为用户重复强调，改变其行为权重。
- 恢复后如果用户长时间不说话，这份排队中的 policy 会一直占在 inbox 里，直到下一个 step 才被 append。

**修改建议**

1. 只对首次生命周期注入：`if (source !== 'startup' && source !== 'clear') return`；或者
2. 按 session id 去重：在 WeakMap/Set 中记录已注入的 session id，resume 时先检查历史里是否已存在 `source.plugin === 'dsh-progress-reporter'` 的 policy（需要读日志，成本较高），或持久化一个 per-session 标记；
3. 补充单元测试：同一 agent 对象 emit 两次 `agent/created`（startup + resume）时只注入一次；真实宿主 resume 后检查日志中 policy 条数。

**复现方法**

```js
// 基于 test/progress-reporter.test.js 的 mock harness
const app = harness({});
const target = agent();
app.emit("agent/created", { agent: target, source: "startup" });
app.emit("agent/created", { agent: target, source: "resume" });
console.log(target.injected.length); // 2，期望 1
```

---

### P2-2 compaction 未处理：policy 可能丢失，静默状态不重置

**证据位置**

- `lib/index.js` 只注册了 `agent/created`、`agent/disposed`、`session/event`、`agent/pre-step`（`:115-156`），没有 compaction/compaction 完成相关的监听或状态重置。
- 0.3.0 的 `SessionStartSource` 类型含 `'compact'`（`/tmp/dsh030/dsh-agent/src/runtime-types.ts:152`），但在已提取的全部 `@deepseek-ai` 包中未找到 `source: 'compact'` 的 emitter；压缩是会话内的 compaction，不会创建新 agent。
- 因此 compaction 后：既不会触发 `agent/created` 重新注入 policy，也不会执行 `freshState()`；`lastVisibleAt` 仍是压缩前的旧值。

**原因**

实现假设 policy 只在 agent 创建时注入一次，且状态与 agent 同生命周期；没有把“历史被压缩/重写”当作需要重新建立上下文的时机。

**影响范围**

- 压缩可能把 policy 摘要掉或降权，之后模型不再遵循进度汇报规则，但插件不会补注。
- 压缩后的第一个 pre-step 可能因为 `lastVisibleAt` 很旧而立即插入检查点，在压缩刚结束、上下文最紧的时候额外增加一条 notice。
- 与 P2-1 组合时，resume + compaction 的行为更难预测。

**修改建议**

1. 先确认 0.3.0 的 compaction 是否有可监听事件（`session/event` 的 compaction 类型或 agent 事件）；若有，监听并 `resetState` + 按需重注入 policy。
2. 若没有事件，至少在 pre-step 中检测“当前上下文是否还含 policy”（例如按消息 source/plugin 扫描最近 N 条），缺失时补注一次，并设置 per-session 标记避免反复注入。
3. 压缩后重置 `lastReminderAt`，避免立刻插入检查点（是否重置 `lastVisibleAt` 需按产品语义决定）。

**复现方法**

```bash
# 静态：确认无 compaction 监听
grep -n "compact\|compaction" lib/index.js      # 无命中
# 动态：在 0.3.0 真实会话中触发 compaction，检查压缩后的日志是否仍有 policy，
#       以及下一次 pre-step 是否立即产生 checkpoint（需真实宿主，当前未执行）
```

---

### P2-3 长工具调用期间没有真实可用的用户可见反馈渠道（设计边界）

**证据位置**

- `lib/index.js:137-155`：检查点只在 `agent/pre-step` 注入；模型/工具执行期间插件没有任何输出通道。
- 0.3.0 的会话事件只有 `tool/call` 与 `tool/result`，没有工具执行中的 progress 事件：`/tmp/dsh030/dsh-session/src/types.ts:361`、`:375`；对 `progress` 的检索无结果。
- `README.md` 的“限制”已自认：“进度检查只能发生在步骤边界。单次模型请求或单个工具调用本身持续很久时，插件不会强行中断它。”

**原因**

DSH 没有提供“运行中工具/模型的中间进度”这一类可写事件；插件只能等 step 边界。这不是实现 bug，而是能力边界，但意味着“超过 60 秒必有可见文字”的承诺在单次长调用内无法兑现。

**影响范围**

- 一个 10 分钟的工具调用期间，用户仍然看不到任何新文字；插件的价值集中在多步骤、多工具的场景。
- 若产品对外宣称“60 秒必有反馈”，会与真实行为不符（README 已部分澄清，但标题/摘要仍可能被误读）。
- 没有伪造输出，也没有额外请求；这是正确的取舍。

**修改建议**

1. 文档明确写成“在下一个步骤边界之前不会打断正在执行的工具/模型请求”，不要承诺硬性 60 秒。
2. 如需真实中间反馈，先确认宿主是否提供支持的 UI 通道（例如 tool/call 开始/结束的通知、宿主级进度条）；不要自行伪造 assistant 文本或写未声明的 session 事件。
3. 若未来 DSH 提供 tool progress 事件，再评估接入。

**复现方法**

```bash
grep -n "tool/call\|tool/result" /tmp/dsh030/dsh-session/src/types.ts
grep -rn "progress" /tmp/dsh030/dsh-session/src/types.ts /tmp/dsh030/dsh-agent/src/runtime-types.ts
# 均无工具执行中 progress 事件
```

---

### P2-4 长时间静默时检查点无上限累积

**证据位置**

- `lib/index.js:149-155`：每次满足 `shouldRequestProgress` 就 `lastReminderAt = Date.now()` 并追加一条 `createProgressNotice()`；没有次数上限、没有退避、没有按 turn 计数。
- `normalizeConfig` 允许 `intervalSeconds` 最小 15 秒（`lib/index.js:35-41`）。
- `README.md` 自认“极少数不遵循指令的模型可能延迟，插件会在下一次完整静默间隔后再次提醒”。

**原因**

用“距离上次可见文字/上次提醒的时间”作为唯一触发条件；模型若持续不输出可见文本（例如连续大量工具调用），每个间隔都会再插一条，形成线性增长。

**影响范围**

- 以 60 秒间隔、每次 notice/模型回复合计约 100–200 token 估算，1 小时可累积约 6k–12k token；设为 15 秒时可达 24k–48k token/小时。这些都会进入模型上下文并计费。
- 在接近上下文上限的会话中，检查点本身可能加速触发 compaction。
- 反复的“请汇报”提示可能干扰模型的自主执行节奏。

**修改建议**

1. 每个 turn 限制检查点次数（例如 2–3 次），超过后不再注入，直到出现新的可见文本或用户输入。
2. 对“提醒后仍无可见文本”的情况做指数退避（60s → 120s → 240s），而不是固定间隔重复。
3. 按 turn/step 记录提醒次数，并在 `resetState` 时清零；补充对应单元测试。
4. 评估将默认 `intervalSeconds` 提高到 120–300 秒，减少长任务中的噪声。

**复现方法**

```js
// mock：让 preStep 连续运行，不产生 assistant/message
(async () => {
  const app = harness({ intervalSeconds: 15 });
  const target = agent();
  app.emit("agent/created", { agent: target, source: "startup" });
  let count = 0;
  for (let i = 0; i < 20; i++) {
    const d = await app.preStep(payload(target));
    count += d.messages.length; // 随迭代增长
  }
  console.log(count); // > 1，且无上限
})();
```

---

### P2-5 测试全部为 mock，未覆盖 0.3.0 关键契约与真实宿主

**证据位置**

- `test/progress-reporter.test.js:10-24`：`harness()` 只实现 `ctx.on`，`preStep()` 直接返回传入的 decision；没有 cordis waterfall 链、没有第二个监听者、没有 `reject`、没有 aborted signal。
- 9 个用例（`:54-152`）覆盖：配置钳制、reasoning 忽略、间隔边界、policy 注入、subagent 不注入、tool-call 不触发、静默检查点、可见文本重置、直接用户输入不打断。
- 未覆盖：`decision.kind === 'reject'`、`signal.aborted`、resume 重复注入、compaction、多 agent 并发、`includeSubagents: true`、真实 `session/event` 数据形状、真实 cordis waterfall 顺序、真实 plugin manager 安装。
- 实际执行：`npm test` → Node v24.21.0，9 pass / 0 fail；`node --check` 只做语法检查。
- 仓库内不存在集成测试目录、fixture profile、启动宿主脚本或 CI 配置。

**原因**

测试围绕纯函数和手写 mock 构建，验证的是“逻辑在假设的输入下正确”，不是“在 DSH 0.3.0 的真实事件流下正确”。也正因如此，P1-1 的安装门禁失败没有被任何测试捕获（测试根本不经过 plugin manager / app-boot）。

**影响范围**

- 无法据此声称任何 0.3.0 兼容性；resume/compaction/waterfall 字段这类高风险路径完全无测试。
- 未来升级 DSH 时，mock 不会随官方类型漂移而失败，回归会被掩盖。
- 真实安装、真实 UI、真实日志形状均未被验证。

**修改建议**

1. 增加真实宿主集成测试（这是审核要求的核心）：
   - 在临时目录创建 DSH 0.3.0-rc.1 profile，安装本地 bundle，启动会话，发送一条会触发多步工具调用的 prompt；
   - 断言：安装通过、policy 只注入一次、静默后出现 checkpoint、`assistant/message` 可见文本后不再触发、日志中的 `source.kind/form` 与 `surfaceOp` 正确。
2. 增加契约级单测：
   - 两个 listener 的 waterfall 顺序，后置 listener 返回 `startsRequestSeries` 时插件不丢字段；
   - `decision.kind === 'reject'`、`signal.aborted`；
   - `includeSubagents: true` 与多 agent 并发隔离；
   - resume 两次只注入一次。
3. 在 CI 中固定 DSH 版本，并对 `peerDependencies`/`engines.dsh` 做安装兼容性断言。

**复现方法**

```bash
cd $HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter
npm test                                   # 9 pass
grep -n "reject\|aborted\|resume\|compact\|includeSubagents: true" test/progress-reporter.test.js
# 仅 includeSubagents 默认 false 用例，无 reject/abort/resume/compact 覆盖
```

---

### P2-6 pre-step 返回新对象，会丢失其他监听者设置的 `startsRequestSeries`

**证据位置**

- `lib/index.js:151-155`：

  ```js
  state.lastReminderAt = Date.now();
  return {
    kind: "enter",
    messages: [...decision.messages, createProgressNotice()],
  };
  ```

  这里重新构造了 decision，而不是在 `decision` 上展开。
- 0.3.0 的 `PreStepDecision` 允许 `startsRequestSeries?: true`：`/tmp/dsh030/dsh-agent/src/runtime-types.ts:139-146`。
- agent-loop 会读取该字段并影响请求构造：`/tmp/dsh030/dsh-agent-loop/src/agent.ts:439`（`const startsRequestSeries = firstAttempt && decision.startsRequestSeries === true`）、`:461`。
- 目前在已提取的官方源码中没有找到设置该字段的生产者（只有类型定义和读取点），因此当前影响是潜在的；其他插件或未来版本若设置，会被本插件静默丢弃。

**原因**

waterfall 监听者应保留 `next()` 结果中的其他字段；当前实现只保留了 `kind` 和 `messages`。DSH 的 waterfall 语义（cordis 4.2.0 `src/events.ts:299`）是外层监听者拿到下一层的返回值，返回值决定最终结果；重新构造对象等于部分覆盖。

**影响范围**

- 若上游/其他插件依赖 `startsRequestSeries` 来开启新的消息序列（影响缓存/流式/重试语义），本插件一旦触发检查点就会清掉该标记，行为取决于监听顺序，难以复现。
- 当前官方代码无生产者，故不构成现行崩溃；但属于 waterfall 契约错误，升级后可能变成实际 bug。

**修改建议**

```js
return { ...decision, kind: "enter", messages: [...decision.messages, createProgressNotice()] };
```

并补一个 waterfall 测试：注册一个返回 `{ kind:'enter', messages:[], startsRequestSeries:true }` 的上游监听者，断言插件返回值仍带该字段。

**复现方法**

```js
// 在 mock harness 中让 next() 返回带 startsRequestSeries 的 decision
(async () => {
  const decision = { kind: "enter", messages: [], startsRequestSeries: true };
  const out = await app.preStep(payload(target, []), decision);
  console.log(out.startsRequestSeries); // undefined，期望 true
})();
```

---

### P3-1 `source.kind: 'plugin'` 是未声明的“万能 kind”，依赖未知类型兜底

**证据位置**

- `lib/index.js:75-90`（`createNotice`）：`source: { kind: "plugin", plugin: "dsh-progress-reporter", form: "notice", summary }`。
- 0.3.0 `MessageSourceMap` 只声明 `user` / `model` / `tool` / `system-prompt`，并明确注释“there is no shared catch-all plugin kind … Merge-extensible … consumers fall through unknown kinds”：`/tmp/dsh030/dsh-llm/src/message.ts:135`。
- UI 对未知 kind 的兜底：`dsh-client-ui-chat/src/client/conversation-nodes/message.ts:96` 把 `source.kind !== 'user'` 归为 `context` 节点；`event-projection.ts:60-80` 的 `contextProducer` 用 source.kind 作为 label（未知时显示 `plugin`）；`KNOWN_FORMS` 含 `notice`（`event-projection.ts` 契约定义）。
- 实际渲染为可折叠的 Context injection 行：`dsh-client-ui-chat/src/client/chat/ContextInjectionRow.tsx`（标题 `message.contextInjection`，label = producer.label，summary 来自 form）。

**原因**

插件用了一个共享的、未在类型系统中声明的 kind，而不是像官方 `plugin-reference` 那样通过模块扩展声明自己的 kind（示例见 `/tmp/dsh030/dsh-plugin-manager/src/plugin-reference.ts` 的 `declare module '@deepseek-ai/dsh-llm' { interface MessageSourceMap { 'plugin-reference': ... } }`）。当前能工作，是因为所有消费者都对未知 kind 做了兜底。

**影响范围**

- 运行时目前可显示（context 行，label 为 `plugin`），不会拒绝；但语义弱：UI 无法区分本插件与其他用 `kind:'plugin'` 的插件，`form` 与 `summary` 也缺少类型约束。
- 未来 DSH 若收紧 `MessageSource` 校验或改变未知 kind 的兜底，会突然失效。`surface.ts` 当前不校验 source kind（`/tmp/dsh030/dsh-session/src/surface.ts:166-220`），所以暂时不会报错。
- 属于“可运行但不符合官方声明模式”的兼容性债务。

**修改建议**

1. 声明本插件自己的 source kind（例如 `progress-reporter`），并在 `form: 'notice'` + `summary` 下保持现有结构；如果希望显示更友好的 producer 名称，按官方方式做模块扩展（TypeScript 声明或至少文档化）。
2. 若坚持用 `plugin`，在 README 中明确这是未声明的兜底 kind，并说明 UI 显示为通用 context 行。
3. 增加一个断言：注入的 notice 在真实 UI 中显示为 context 行而不是用户气泡（需要真实宿主截图）。

**复现方法**

```bash
grep -n "kind" lib/index.js | sed -n '1,10p'          # kind: "plugin"
grep -n "no shared catch-all plugin kind" /tmp/dsh030/dsh-llm/src/message.ts
grep -n "source.kind !== 'user'" /tmp/dsh030/dsh-client-ui-chat/src/client/conversation-nodes/message.ts
```

---

### P3-2 package.json 残留旧版 manifest 字段

**证据位置**

- `package.json:19-25`：`"dsh": { "plugin": true, "kind": "server", "bundle": { "patch": "./cordis.patch.yml" } }`。
- 0.3.0 的 `DshManifest` 只有 `manifestVersion` / `bundle` / `profile` / `client`：`/tmp/dsh030/dsh-package-manifest/src/types.ts`；`plugin` 与 `kind` 不在类型中。
- 0.3.0 plugin manager 判定“可管理的插件”只看 `dsh.bundle`：`dsh-plugin-manager/src/operations.ts:84,109-118`；`types.ts:305` 的 `not-bundle` 文案。

**原因**

沿用了 0.1/0.2 时代的 manifest 约定，未随 0.3.0 清理。

**影响范围**

- 目前是无效字段，被忽略，不会导致安装失败（安装失败是 peerDeps，见 P1-1）。
- 会让维护者误以为 `plugin: true, kind: 'server'` 仍然参与 0.3.0 的加载判定，增加排查成本。

**修改建议**

删除 `plugin`/`kind`，只保留 `dsh.bundle.patch`；如果客户端插件形态需要 `dsh.client`，按 0.3.0 类型补上（本插件是纯 server 侧，不需要）。

**复现方法**

```bash
grep -n "plugin\|kind" package.json      # 19-21 行
grep -n "interface DshManifest" -A15 /tmp/dsh030/dsh-package-manifest/src/types.ts
```

---

### P3-3 版本冻结、CHANGELOG、tag 与回滚机制不完整

**证据位置**

- `package.json:3` 版本 `0.2.1-local.1`；没有 v0.3.0 tag（`git tag` 仅 `v0.1.0`/`v0.1.1`/`v0.2.0`）。
- `CHANGELOG.md` 最新条目为 `0.2.1-local.1`（适配 0.2.2-rc.5）；没有 0.3.0 条目。
- `FORK-NOTES.md` 的“升级方式”：上游发布兼容 0.2.x 的版本时 `git fetch` 合并或重新 clone 替换，删除本分支改动 —— 只覆盖“向上游合并”，没有覆盖“0.3.0 发布失败时如何回滚到 0.2.2 可安装版本”。
- 工作区无构建产物、无 release 附件、无 checksum。

**原因**

项目尚处于本地分支实验阶段，没有建立正式发布流程。

**影响范围**

- 无法回答“当前发布的到底是哪个版本、对应哪个 DSH、出问题回滚到哪”这三个问题。
- 与 P1-2 结合，v0.3.0 交付没有任何可审计的冻结点。

**修改建议**

1. 版本号与 CHANGELOG 对齐目标线（0.3.0），遵循 SemVer；预发布用 `-rc.N`。
2. 打 tag 并推送；保留 0.2.2 分支/tag 作为回滚目标。
3. FORK-NOTES 增加回滚步骤（切回 `local/dsh-0.2.2-rc.5`、重装、清理 profile 中的 patch 行），以及“exact-version exemption 的授予/撤销”操作。
4. 每次发版记录：DSH 版本、插件版本、验证环境、验证人、验证日志位置。

**复现方法**

```bash
git tag
grep -n "0.2.1-local.1" CHANGELOG.md
sed -n '1,40p' FORK-NOTES.md
```

---

### P3-4 `includeSubagents: true` 未测试，且子代理检查点未必对用户可见

**证据位置**

- `lib/index.js:118` 与 `:147`：`includeSubagents` 为 true 时不排除 `origin === 'subagent'` 的 agent；policy 与 checkpoint 都会注入子代理。
- 子代理判定：`lib/index.js:66-68`（`agent?.session?.header?.origin === "subagent"`）；0.3.0 该字段存在：`/tmp/dsh030/dsh-session/src/types.ts:133`（`readonly origin?: SessionOrigin`）、`:154`（`SessionOrigin='subagent'|'side'|'rewind'`）。
- 测试只覆盖默认 false（`test/progress-reporter.test.js:86-91`），没有 true 的用例。

**影响范围**

- 打开后，每个子代理会话都会得到 policy 和周期性检查点，消耗子代理上下文与 token；子代理的输出通常不直接呈现给用户，可能“花了钱但用户看不到”。
- 与主代理的检查点叠加时，可能出现主/子代理同时输出进度，观感混乱。

**修改建议**

1. 保留默认 false；若提供 true，在 README 明确“子代理检查点主要用于调试/内嵌展示，不保证用户可见”。
2. 增加 true 的单元测试与真实宿主观测。
3. 评估是否应只对 `side`/顶层会话注入，而永久排除 `subagent`。

**复现方法**

```js
const app = harness({ includeSubagents: true });
const child = agent("subagent");
app.emit("agent/created", { agent: child, source: "startup" });
console.log(child.injected.length); // 1
```

---

### P3-5 `agent/created` 注入未检查 `signal` 是否已中止

**证据位置**

- `lib/index.js:115-120`：回调只取 `{ agent }`，未使用 payload 里的 `signal`（0.3.0 定义见 `/tmp/dsh030/dsh-agent/src/runtime-types.ts:291`：`{ agent, source, signal? }`）。
- `agent.inject` 只是把消息放进 inbox 的 next-step 队列（`/tmp/dsh030/dsh-agent-loop/src/agent.ts:185`），不会立即唤醒 driver；若创建随后被取消/销毁，消息可能留在队列中。

**原因**

把创建事件当成一定成功的同步点，没有处理取消。

**影响范围**

- 取消/销毁路径下可能留下一条孤立的 policy，若该 agent 之后仍被复用（或 inbox 未被清空），会在下一次 step 被 append。
- 影响很小（policy 内容无害，且 `cancel()` 默认 `keepInbox:false` 会清空队列），属于边界健壮性问题。

**修改建议**

```js
ctx.on("agent/created", ({ agent, signal }) => {
  if (signal?.aborted) return;
  ...
});
```

**复现方法**

```js
const ac = new AbortController(); ac.abort();
app.emit("agent/created", { agent: target, source: "startup", signal: ac.signal });
console.log(target.injected.length); // 1，期望 0
```

---

## 4. 其他观察（不构成问题，但需记录）

1. **没有伪造用户消息气泡**：notice 的 `source.kind` 不是 `user`，UI 将其投影为 `context` 节点（`conversation-nodes/message.ts:96`），渲染为可折叠的 Context injection 行（`ContextInjectionRow.tsx`），不会显示成用户发言。审核项 10 在“不伪造”这一点上通过。
2. **不新增 LLM 请求**：检查点是在既有 step 的 pre-step 追加消息，不会自行调用模型；但会促使模型在下一步输出可见文本，属于预期成本（见 P2-4）。
3. **不读取日志/凭据/网络**：`lib/index.js:1` 只 import `node:crypto`；`package.json` 的 `disclosure` 声明 `network: []`、`apiKeys: []`、`retention: "none"`；与源码一致。
4. **无定时器**：全文件无 `setInterval`/`setTimeout`；时间判断基于 `event.time`（Unix epoch ms，`dsh-session/src/types.ts:500-510`）与 `Date.now()`，单位一致。
5. **surface 校验不会拒绝 notice**：`dsh-session/src/surface.ts:166-220` 的 `validateSessionEventData` 不校验 `message.source` 的具体 kind，因此注入的 `kind:'plugin'` 不会在 append 时被拒绝（但仍建议按 P3-1 声明 kind）。
6. **cordis waterfall 使用正确**：`await next()` 只调用一次，未触发 “next() called multiple times”；`reject` 与 aborted 均原样返回。

---

## 5. 未验证项（必须如实标注）

以下项目本次没有真实环境证据，不能视为通过：

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| DSH 0.3.0-rc.1 真实安装 | **未验证（已证伪）** | 真实安装日志显示被 `incompatible-version` 拒绝（P1-1）；修复后需重装验证 |
| DSH 0.3.0-rc.1 真实会话运行 | **未验证** | 无任何 0.3.0 会话日志含本插件事件 |
| Desktop UI 实际渲染 | **未验证** | 静态推断为 context 行；无截图/DOM 证据 |
| resume 重复注入（真实宿主） | **未验证** | 代码与事件契约支持该结论；未在真实 resume 中数 policy 条数 |
| compaction 行为 | **未验证** | 未找到 `'compact'` emitter；真实压缩事件名/顺序未知 |
| Goal 交互 | **未验证** | 已提取的 393 个包中未找到 goal 相关包；无法判断注入的 user 角色消息是否影响 Goal 计数 |
| `clear` / `compact` 触发 | **未验证** | 类型存在，提取包内无 emitter |
| `includeSubagents: true` | **未验证** | 仅代码路径分析 |
| 主/子代理与并发会话真实隔离 | **未验证** | 仅有 per-agent WeakMap 的静态分析 |
| 与其他插件的 waterfall 顺序 | **未验证** | 仅验证 cordis 语义与单监听者 mock |

---

## 6. 最终判定

### 判定：FAIL

依据审核规则“存在未解决的 P0、P1 问题，必须判定 FAIL”：

- **P1-1 未解决**：peerDependencies 不满足 DSH 0.3.0-rc.1 的安装门禁，真实安装被拒绝。
- **P1-2 未解决**：v0.3.0 交付物不存在（工作区为空，仓库仍在 0.2.2 分支，无 tag/版本）。
- **P1-3 未解决**：README 的扩展点与最低版本声明错误。

即使把 P1-3 降级为 P2，P1-1 与 P1-2 已足以判定 FAIL。

### 兼容性状态

| 维度 | 结论 |
| --- | --- |
| 静态 API 兼容（所用事件/字段是否存在于 0.3.0） | **可能兼容，但未确认**：`agent/created`、`agent.inject`、`agent/pre-step` waterfall、`session/event`、`session.header.origin`、`type:'text'/'reasoning'` 均在 0.3.0-rc.1 中保留；`runtime-types.ts` 在 0.2.2 与 0.3.0 间未变 |
| 安装兼容 | **不兼容**：被 `incompatible-version` 拒绝 |
| 真实宿主/Desktop 兼容 | **未验证**：不得标记“已确认” |
| 行为正确性 | **部分通过**：mock 测试通过；resume/compaction/长任务/并发未验证 |

**修复后重新审核的通过条件**

1. P1-1：0.3.0 线版本、peerDeps/`engines.dsh` 通过 `evaluatePluginCompatibility`，真实安装成功并留日志。
2. P1-2：在目标工作区建立 0.3.0 代码与版本冻结（分支、tag、CHANGELOG、回滚说明）。
3. P1-3：README 与实际事件/版本一致。
4. P2-1、P2-2、P2-4、P2-5、P2-6：修复或有明确豁免理由；补 resume/compaction/waterfall/真实宿主测试；P2-3 在文档中如实描述步骤边界限制。
5. 完成至少一次 DSH 0.3.0-rc.1 真实会话验收（含 resume 与 compaction），附日志/截图。

---

## 7. 复现命令汇总

```bash
# 1. 版本与工作区
ls -la "$HOME/projects/dsh-progress-reporter v0.3.0"
cd $HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter
git branch -a && git tag && git status --short
grep -m1 '"version"' package.json                    # 0.2.1-local.1

# 2. 0.3.0 安装门禁（静态）
cd /tmp/dsh030
node -e "const s=require('./semver'); console.log(s.satisfies('0.3.0-rc.1','^0.2.2-rc.5',{includePrerelease:true}))"
# false
sed -n '55,72p' dsh-app-boot/src/plugin-compatibility.ts
sed -n '626p' dsh-plugin-manager/src/index.ts

# 3. 真实安装拒绝日志
grep -n "installation rejected" ~/.dsh/profiles/desktop/.plugin-manager/logs/operation-oT9Oug/pnpm.log

# 4. 测试
cd $HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter
npm test
grep -n "function harness" test/progress-reporter.test.js   # 只有 ctx.on mock

# 5. 文档与代码不一致
sed -n '51p;57p' README.md
grep -rn "agent/session-start" /tmp/dsh022 /tmp/dsh030 --include=*.ts   # 无命中
grep -n "agent/created" lib/index.js

# 6. resume 重复注入（mock）
# 见 P2-1 的复现片段；真实宿主需在 0.3.0 会话中 resume 后统计 policy 条数

# 7. 官方事件/字段位置
grep -n "agent/created\|agent/pre-step\|SessionStartSource" /tmp/dsh030/dsh-agent/src/runtime-types.ts
grep -n "session/event" /tmp/dsh030/dsh-session/src/index.ts
grep -n "startsRequestSeries" /tmp/dsh030/dsh-agent/src/runtime-types.ts /tmp/dsh030/dsh-agent-loop/src/agent.ts
```

---

## 8. 证据索引

| 证据 | 位置 |
| --- | --- |
| 插件 apply / 事件注册 / 注入逻辑 | `$HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter/lib/index.js:101-157` |
| notice 结构与 kind/form | 同上 `:75-98` |
| 子代理判定 | 同上 `:66-68` |
| 静默判定 | 同上 `:70-75` |
| 插件 package.json（版本/peer/dsh 字段） | `$HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter/package.json:3,19-35` |
| README 错误事件与版本 | `$HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter/README.md:51,57` |
| FORK-NOTES 目标版本与回滚 | `$HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter/FORK-NOTES.md` |
| 单测 harness（纯 mock） | `$HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter/test/progress-reporter.test.js:10-24` |
| Git 分支/提交 | `git -C $HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter log --oneline -3` |
| 安装拒绝日志 | `~/.dsh/profiles/desktop/.plugin-manager/logs/operation-oT9Oug/pnpm.log:15-16` |
| 0.3.0 兼容性门禁 | `/tmp/dsh030/dsh-app-boot/src/plugin-compatibility.ts:55-72,94-101` |
| 0.3.0 安装抛错 | `/tmp/dsh030/dsh-plugin-manager/src/index.ts:626` |
| `agent/created` / `agent.inject` / `agent/pre-step` | `/tmp/dsh030/dsh-agent/src/runtime-types.ts:271,291,351` |
| `PreStepDecision` / `startsRequestSeries` | `/tmp/dsh030/dsh-agent/src/runtime-types.ts:139-146` |
| resume 路径 | `/tmp/dsh030/dsh-agent-loop/src/index.ts:404,534,605` |
| inbox 声明顺序 | `/tmp/dsh030/dsh-agent-loop/src/inbox.ts:201-206` |
| 注入消息写入 user/message | `/tmp/dsh030/dsh-agent-loop/src/agent.ts:449-458` |
| `startsRequestSeries` 读取 | `/tmp/dsh030/dsh-agent-loop/src/agent.ts:439` |
| `session/event` 签名 | `/tmp/dsh030/dsh-session/src/index.ts:75` |
| `SessionOrigin` / `origin` | `/tmp/dsh030/dsh-session/src/types.ts:133,154` |
| `SessionEvent.time` | `/tmp/dsh030/dsh-session/src/types.ts:500-510` |
| 无 tool progress 事件 | `/tmp/dsh030/dsh-session/src/types.ts:361,375` |
| surface 不校验 source kind | `/tmp/dsh030/dsh-session/src/surface.ts:166-220` |
| `MessageSourceMap` 无 catch-all plugin | `/tmp/dsh030/dsh-llm/src/message.ts:135` |
| UI 将非 user 投影为 context 行 | `/tmp/dsh030/dsh-client-ui-chat/src/client/conversation-nodes/message.ts:96`、`src/client/chat/ContextInjectionRow.tsx` |
| cordis waterfall 语义 | `/tmp/dsh030/cordis/src/events.ts:299` |

---

*本报告只做审核，未修改任何插件代码；仅在目标工作区新增 `docs/audit-report.md`。*
