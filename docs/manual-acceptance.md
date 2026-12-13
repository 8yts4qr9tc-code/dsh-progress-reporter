# USTC TokenWorks 手工验收清单

目标环境：USTC TokenWorks 0.2.207（内置 DSH 0.2.2-rc.5），macOS。
候选包：`dsh-progress-reporter-0.2.2-local.1.tgz`（sha256 见交付说明）。

> 自动化已覆盖的部分（安装/加载、策略注入、恢复去重、后台长任务、卸载/回滚、
> 技能注册）记录在 `docs/test-report.md`。下面的步骤需要真人在 Desktop 界面中完成，
> 未执行前对应项必须保持 `NOT VERIFIED`，不要标记为通过。

## A. 在隔离 profile 中安装（不要先覆盖生产）

1. 用测试 `DSH_HOME` 启动一个 web/Harness 实例（示例：`/tmp/dsh-home-accept`），
   或复制现有 profile。
2. 执行：
   `dsh plugin --profile <test-profile> add <candidate.tgz>`
   预期：pnpm 成功，`~/.dsh/profiles/<test-profile>/package.json` 的
   `dependencies` 与 `dsh.profile.bundles` 都出现插件；启动日志无
   `did not activate`。
3. 打开 `设置 → 插件`，确认 `dsh-progress-reporter` 已启用。

## B. 新会话与策略

1. 新建会话，发送 `Reply with exactly: ok`。
2. 预期：界面出现可折叠的 `上下文注入 progress-reporter Codex-style progress
   policy / Codex 式进度规则` 行；它不是用户气泡，不重复出现。
3. 选中该行展开，确认内容为进度规则，不是伪造的用户发言。

## C. 简单任务不打扰

1. 发送 `What is 2+2? Reply in one line.`
2. 预期：直接回答；没有额外“进度汇报”提示条，没有强制插入的模型请求。

## D. 复杂任务反馈

1. 发送一个需要多步的任务，例如：
   `Create three files a.txt, b.txt, c.txt with different content, then summarize.`
2. 预期：开始前有简短计划；每个有意义阶段/阻塞后有 1–3 句真实进展；
   不出现内部 reasoning、不编造指标或完成状态。

## E. 长静默（阻塞工具调用）

1. 发送：`Do not use a background job. Run one blocking bash call sleep 75, then reply DONE.`
2. 预期：工具执行期间界面不会出现伪造的中途百分比；工具返回后的下一个安全
   step 出现一次进度检查点（日志中 `source.kind = progress-reporter`、
   `purpose = checkpoint`），模型据此给出/继续工作。
3. 记录：该构建是否单独显示检查点上下文行；若折叠，以模型回复作为用户可见反馈。

## F. 后台长任务与技能

1. 发送：`Run sleep 90 as a background job, report real status, then reply DONE.`
2. 预期：模型用后台 job，界面出现 `后台任务状态更新`；汇报来自真实 job 状态，
   没有假的百分比/ETA；结束时检查退出码。
3. 打开 `技能` 面板，确认 `long-running-task` 已列出；展开内容应为真实操作规则。
4. 记录一次 180 秒以上的真实任务（训练/构建/数据或远程）：
   阶段、指标来源日志行、异常、退出码、产物路径。

## G. 恢复会话去重

1. 关闭并重新打开/恢复同一会话，再发送一条消息。
2. 预期：策略上下文行仍然只有一条；日志中 `progress-reporter` 的
   `purpose: policy` 计数不增加。

## H. 上下文压缩

1. 在同一会话产生若干轮后执行 `/compact`（或界面压缩命令）。
2. 预期：压缩后策略若被折叠掉，会在同一 pre-step 内补回且只补一次；
   若仍在历史中则不重复注入；不额外增加模型请求。

## I. Goal / 取消 / 其他插件

1. 创建一个 Goal 并运行；确认 Goal 状态、取消按钮、工具执行正常。
2. 在工具运行中点击停止；确认插件不注入、不报错、不残留状态。
3. 安装/启用其他插件，确认 pre-step waterfall 字段没有被本插件破坏。

## J. 卸载与回滚

1. `dsh plugin --profile <test-profile> remove dsh-progress-reporter`，重启。
2. 预期：不再出现策略/检查点上下文；日志中 0 个 `progress-reporter`。
3. 重新 `add <candidate.tgz>`，重启，新会话策略恢复。→ 回滚路径成立。

## 记录模板

| 步骤 | 结果 (PASS/PARTIAL/NOT VERIFIED) | 证据（截图/日志行/会话 id） | 备注 |
|---|---|---|---|
| A 安装 |  |  |  |
| B 策略 |  |  |  |
| C 简单任务 |  |  |  |
| D 复杂任务 |  |  |  |
| E 阻塞长静默 |  |  |  |
| F 后台任务/技能 |  |  |  |
| G 恢复去重 |  |  |  |
| H 压缩 |  |  |  |
| I Goal/取消 |  |  |  |
| J 卸载/回滚 |  |  |  |

只有全部 P0/P1 关闭、且 A–J 中关键项有真人证据时，才可把兼容性标记为“已确认”。
