# 2026-12-14 · TokenWorks 0.3 迁移和最终审核

**结论**　0.3.0-local.1 可提交 Desktop 人工验收。未发现未解决的 P0/P1。隔离宿主通过，生产 UI、真实模型行为和学校定制层 NOT VERIFIED。没有接入外部模型、新依赖、计时器或独立状态通道。

原标签实际指向 ef7ec8b，ce4f422 后还有两次文档提交。旧分支、标签及 SHA256SUMS 中的旧包保留。目录更名为 dsh-progress-reporter-v0.3。旧报告中的绝对路径仅供历史追溯。

|等级|复现与影响|处理|
|---|---|---|
|P1|0.2.2 包在新宿主被拒绝|锁定实际引擎和 peer，保留 bundle patch 与五项默认值|
|P1|末步有待处理输入，后续监听器过滤为空，旧检查点能使已结束的轮次继续|按宿主的空决策保护条件直接返回，首步策略也随已准入请求提交|
|P2|取消清空 inbox 或外层丢弃补回提案后，策略可能丢失|只在历史已有或收到策略落盘事件后清除待发标记|
|P2|销毁后晚到流和下一次步骤能重建计时状态|仅 created 建立状态，销毁后忽略|
|P2|nohup 加 & 不能保证得到宿主任务 ID|Skill 改用 run_in_background 和有界增量读取|
|P3|锁文件仍指向插件 0.1.1|重新生成仅含宿主 peer 声明的锁文件|

## 本机源码依据

只读来源为 USTC TokenWorks.app/Contents/Resources/app.asar，另复制对应 unpacked 原生文件到临时目录。外壳 lib/main.js:7704,15906,15984 和 dsh-desktop-host/lib/index.js:1111 指向默认目录 `~/Library/Application Support/tokenworks-desktop-harness/profiles/desktop`，只检查目录存在。下列包相对 dsh/node_modules/@deepseek-ai，省略的文件名均为 lib/index.js。

- dsh/lib/bin-W6I3O0EG.js:115–118 新增 plugin 命令并保护 desktop。dsh-client-ui-plugin-manager/src/client/locales.ts:25–30,78–80，dsh-plugin-manager:126,165–177,939–954,2881 支持绝对 tgz 路径和失败恢复。dsh-app-boot:7993–7995,9066–9067 仍优先校验 engines.dsh，再按 bundle.patch 合成配置。
- dsh-agent/src/runtime-types.ts:139–147,291,300,351,400 保留事件和 PreStepDecision。dsh-agent:236,729,758，dsh-agent-loop:611–622,719–737,768–770,804–812,871–884 说明取消清队列、过滤空步骤、消息提交和流分发。保留 startsRequestSeries 及其他字段。
- dsh-llm/src/message.ts:121,135,160–161 的 MessageSourceMap 可扩展。dsh-session-title:92 和 dsh-client-ui-chat/src/client/chat/ChatView.tsx:188 按 user 来源识别真人。dsh-llm:1393,1485 与 dsh-agent-loop:432–444,953–966 区分文本、推理和工具参数。
- dsh-session-store:1053–1063,1193，dsh-compaction-basic:489,640–658,1042–1054 支持 session/event、派生历史和压缩替换。dsh-subagent:333 标识子代理，dsh-goal-round-driver:147,295–315 的 goal 来源不重置用户轮额度。并发计数按代理隔离，重建代理会重置内存计数。
- cordis:1957 与 dsh-skill:212–233,271 仍支持延迟 inject、注册及释放。dsh-tool-bash:813–835,989，dsh-tool-jobs:298,375–393,469–481 支持后台任务、完成通知、限时读取和列表。轮询及回复有常规模型成本。

见 [测试报告](test-report.md) 和 [人工验收](manual-acceptance.md)。
