# USTC TokenWorks 手工验收清单

目标环境：USTC TokenWorks 0.2.207（内置 DSH 0.2.2-rc.5），macOS。
候选包：`/Users/linlinlin/projects/dsh-progress-reporter-v0.2.2/dsh-progress-reporter-0.2.2-local.1.tgz`
（sha256 见 `docs/test-report.md` 顶部；请先 `shasum -a 256` 核对）。

> 自动化已覆盖（见 `docs/test-report.md`）：安装兼容性检查、插件加载、策略注入、
> 恢复去重、180 秒后台任务的真实中间汇报、阻塞工具调用的检查点位置、用户取消、
> Goal 模式、真实 `/compact` 后的策略补回、子代理隔离、技能注册、卸载/回滚零残留。
> 下面只剩**真人在 Desktop 生产界面**才能判断的项。未执行前对应项保持
> `NOT VERIFIED`，不要把兼容性标记为“已确认”。

## 安装（两种方式，任选）

**方式 A — Desktop 插件面板**
1. 打开 `设置 → 插件 → 安装本地插件包`，选择上面的 `.tgz`。
2. 预期：安装成功、无 `incompatible with dsh` 提示；插件出现在列表中且为启用状态。
3. 重启客户端。

**方式 B — profile 手动安装（0.2.2-rc.5 没有 `dsh plugin` 子命令）**
```
cd ~/Library/Application\ Support/tokenworks-desktop-harness/profiles/desktop
# 在 package.json 的 dependencies 加入：
#   "dsh-progress-reporter": "file:<上面的 .tgz 绝对路径>"
# 并在 dsh.profile.bundles 数组加入 "dsh-progress-reporter"
pnpm install --no-frozen-lockfile
shasum -a 256 node_modules/dsh-progress-reporter/lib/index.js
# 预期 9edf9f7b0e13b6438a7d4e21e9fc226fef303724cc3ca6da4bb6d19ac0b381e1
```
安装前请备份 `profiles/desktop/package.json`、`pnpm-lock.yaml` 与
`dsh.profile.bundles`，回滚即还原这三处并重启。

## A. 新会话与策略

1. 新建会话，发送 `Reply with exactly: ok`。
2. 预期：出现可折叠的 `上下文注入 progress-reporter Codex-style progress policy /
   Codex 式进度规则` 行；不是用户气泡；只有一条。
3. 展开该行，确认内容是进度规则，不是伪造的用户发言。

## B. 简单任务不打扰

发送 `What is 2+2? Reply in one line.` → 直接回答，无多余进度提示、无额外模型请求。

## C. 180 秒后台任务（核心场景）

1. 发送：`Run a 180-second background job that prints a heartbeat every 30 seconds
   (for i in $(seq 1 6); do sleep 30; echo beat $i; done), poll it with job_output,
   and report real progress after each beat, then reply DONE.`
2. 预期：至少 4 次中间可见汇报；每次汇报的时间和 beat 编号来自真实 job 输出，
   没有编造的百分比/ETA；界面出现 `后台任务状态更新` 行。
3. 用时应在 3 分钟量级。

## D. 阻塞长静默

1. 发送：`Do not use a background job. Run one blocking bash call: sleep 100; echo BLOCK_DONE。然后回复 DONE。`
2. 预期：工具执行期间**不出现**伪造的中途百分比；工具返回后的下一个步骤边界出现
   一次检查点（日志中 `source.kind = progress-reporter`、`purpose = checkpoint`）。
3. 这是已知硬限制：0.2.2-rc.5 没有工具执行中途的用户可见文本通道。

## E. 取消

1. 启动一个长任务（例如上面的后台任务），在汇报 1–2 次后点 `停止生成`。
2. 预期：状态变 `已停止`；日志中 `turn/end` 的 `reason.kind = aborted`；
   取消后不再出现任何插件 notice；无报错。

## F. Goal 模式

1. `/goal` 建一个需要 2–3 轮的目标并运行到完成。
2. 预期：Goal 自动续跑正常、能完成；全过程只有一条策略注入，不随续跑重复。

## G. 真实压缩

1. 在一个已有若干轮的会话里执行 `/compact`（若该 profile 未禁用 compact 命令）。
2. 预期：压缩后策略若被折叠掉，在下一次 pre-step 内补回且**只补一次**；
   若仍在历史中则不重复注入；不新增模型请求。

## H. 子代理

1. 发送：`用 subagent 启动一个子代理执行 sleep 45; echo SUB_DONE，最后回复 SUB_DONE。`
2. 预期：主代理正常汇报；子代理上下文中无进度策略/检查点（默认隔离）。

## I. 恢复与其他能力不受影响

1. 关闭并恢复会话再发一条消息 → 策略仍只有一条。
2. 在工具运行中取消、切换模型、安装/启用其他插件 → 均正常，无 pre-step 报错。
3. 打开 `技能` 面板 → `long-running-task` 在列。

## J. 卸载与回滚

- 方式 A：`设置 → 插件 → 卸载`，重启 → 不再有策略/检查点，会话日志中 0 个
  `progress-reporter`。
- 方式 B：从 `dependencies` 与 `dsh.profile.bundles` 移除，`pnpm install`，重启。
- 回滚：重新安装同一 `.tgz`，重启，新会话策略恢复即视为回滚成功。

## 记录模板

| 步骤 | 结果 (PASS/PARTIAL/NOT VERIFIED) | 证据（截图/日志行/会话 id） | 备注 |
|---|---|---|---|
| 安装 |  |  |  |
| A 策略 |  |  |  |
| B 简单任务 |  |  |  |
| C 180s 后台任务 |  |  |  |
| D 阻塞长静默 |  |  |  |
| E 取消 |  |  |  |
| F Goal |  |  |  |
| G 压缩 |  |  |  |
| H 子代理 |  |  |  |
| I 恢复/其他能力 |  |  |  |
| J 卸载/回滚 |  |  |  |

只有全部 P0/P1 关闭、且 A–J 的关键项有真人证据时，才可把兼容性标记为“已确认”。
