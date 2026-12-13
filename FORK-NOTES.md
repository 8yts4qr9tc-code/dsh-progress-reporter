# 本地适配说明（非上游）

该目录是上游 `baiyuscc13724-max/dsh-progress-reporter` 的本地分支 `local/dsh-0.2.2-rc.5`，
用于把插件从 DSH `0.1.0-rc.x` 适配到本机运行时 `0.2.2-rc.5`。

## 上游原版在 0.2.2-rc.5 上的问题

1. **`agent/session-start` 事件已被移除**（0.2.2 的 dsh-agent 只提供
   `agent/created` / `agent/disposed` / `agent/status` / `agent/inbox/*` / `agent/pre-step` 等）。
   原版把「进度汇报规则」注入挂在 session-start 上，该监听永远不会触发 → 规则注入功能失效。
2. `peerDependencies` 声明 `^0.1.0-rc.7`，与运行时 `0.2.2-rc.5` 冲突，`install_bundle` 直接拒绝安装。

## 本地改动

- `lib/index.js`：把规则注入并入 `agent/created` 监听（创建即注入，仍默认排除 subagent），
  删除已失效的 `agent/session-start` 监听。
- `test/progress-reporter.test.js`：对应用例改为在 `agent/created` 后断言注入；
  新增「subagent 默认不注入」用例。
- `package.json`：`peerDependencies` 改为 `^0.2.2-rc.5`，版本号 `0.2.1-local.1`。

## 已核对的 0.2.2-rc.5 API（静态，来源为 app.asar 内 dsh-agent / dsh-session / dsh-llm 源码）

- `agent/created`：`{ agent, source: 'startup'|'resume'|'clear'|'compact', signal? }`
- `agent/pre-step`：waterfall，`PreStepDecision = { kind: 'reject' } | { kind: 'enter', messages }`
- `agent.inject(message: UserMessage)`：仍存在
- `session/event`：`(session, event)`，`assistant/message` 事件与 `event.time` 存在
- `MessageSource` 可扩展，`kind: 'plugin'` + `form: 'notice'` + `summary` 结构可接受

## 升级方式

上游发布兼容 0.2.x 的版本时，直接 `git fetch` 合并或重新 clone 替换，删除本分支改动。
