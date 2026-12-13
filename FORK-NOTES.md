# 本地适配说明（非上游）

本目录是上游 `baiyuscc13724-max/dsh-progress-reporter` 的本地分支
`local/tokenworks-progress-v0.2.2`，基线为 `e0be531`，目标宿主是
**USTC TokenWorks 0.2.207 内置的 DSH 0.2.2-rc.5**（非官方 DSH 0.3.x）。

## 兼容性

- `package.json` 使用 `engines.dsh: "0.2.2-rc.5"` 声明唯一验证过的宿主；
  0.2.2-rc.5 的 `plugin-compatibility.ts` 在存在 `engines.dsh` 时只检查该字段。
- `dsh` 清单只保留 `manifestVersion` 与 `bundle.patch`；0.2.2 的
  `DshManifest` 不再使用 `plugin` / `kind`。
- peerDependencies 固定为 `0.2.2-rc.5`（cordis 为 `^4.1.0`），仅用于文档；
  profile 的 `pnpm-workspace.yaml` 设置 `autoInstallPeers: false`，不会把
  官方包重复装进 profile。

## 相对 0.2.1-local.1 的修改

- `agent/pre-step` 使用 `{ ...decision, messages }` 保留其他插件字段，
  reject/abort 原样返回。
- `agent/created` 先读 `session.deriveMessages()`：恢复会话已有策略时不重复注入。
- `compaction/end` 后只检查派生历史，缺失时在下一次 pre-step 同请求补回策略。
- 可见文本改为监听 `agent/assistant-stream` 的非空 `text-delta` 与最终
  `assistant/message`；reasoning / tool-call 不计入。
- 静默提醒支持 60/120/240 秒退避、每 turn 最多 3 次、真实用户消息重置。
- notice 使用 `kind: "progress-reporter"`、`form: "notice"`，不再使用泛化
  `plugin` kind；兼容识别 0.2.1 写入的旧消息。
- 子代理默认排除；`agent/disposed` 清理状态；所有状态为 per-agent WeakMap。

## 已验证的 0.2.2-rc.5 接口（来源：USTC TokenWorks.app 内 app.asar）

- `agent/created`：`{ agent, source: 'startup'|'resume'|'clear'|'compact', signal? }`
- `agent/assistant-stream`：`{ agent, frame }`，`chunk.chunk.type === 'text-delta'`
- `agent/pre-step`：waterfall，`PreStepDecision = { kind: 'reject' } | { kind: 'enter', messages, ...扩展字段 }`
- `agent.inject(message: UserMessage)`
- `session/event`：`(session, event)`，`assistant/message`、`event.time`
- `Session.deriveMessages()`：当前派生历史快照，用于去重
- `session/event` 的 `compaction/end`：压缩完成事件

以上结论来自 app.asar 源码静态阅读和本仓库单元测试；真实客户端安装与
Desktop UI 验收仍在 `docs/test-report.md` 中记录。

## 升级方式

上游发布兼容 0.2.x 的版本时，可直接合并或替换；本分支的差异集中在
`lib/index.js`、`package.json`、`cordis.patch.yml` 和文档。
