# Test Report — dsh-progress-reporter 0.3.0-rc.1 (release round)

Executed 2026-12-14 on the development worktree
`~/projects/dsh-progress-reporter-v0.3`, branch `local/tokenworks-progress-v0.3.0`.
Only executed evidence is recorded; anything not run is `NOT VERIFIED`.

Environment: TokenWorks 0.3.1 (Info.plist), bundled DSH 0.3.0-rc.1
(`dsh --version` through `ELECTRON_RUN_AS_NODE`), Cordis 4.2.0, Node v24.21.0,
npm 11.19.0, pnpm 11.28.5, macOS 27.2.1. Artifact under test (release candidate):
`dsh-progress-reporter-0.3.0-rc.1.tgz`
sha256 `e2d3f7b3cfaf90cc0f83035cf564011f9a767f48dc8c2d6f1fcc84d5ee35f0ae`
(`lib/index.js` `80908b13ebbb790949ee5fd281fcf7c5f09731ca5056995ccd54571516aef1b1`).
The earlier `0.3.0-local.1` build (`9ea91432…`) contains the same code and is
superseded only by the version string.

## 1. Unit / contract suite

```sh
cd ~/projects/dsh-progress-reporter-v0.3 && npm test
# node --check lib/index.js && { guard } && node --test test/*.test.js
# ℹ tests 34 / pass 34 / fail 0 / duration_ms ~51, exit 0
node --check lib/index.js                      # exit 0
node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"   # OK
```

- 34 cases, no timers, no `sleep`, no network, controllable clock (`Date.now` patched,
  restored in `after()`).
- Zero-test guard proven both ways: the packaged copy without `test/`
  (`/tmp/pkg-notest`) now exits 1 with
  `dsh-progress-reporter: no test/*.test.js in this checkout ...`; the repo exits 0.
  Node 24 treats an unmatched `test/*.test.js` glob as zero tests and exits 0, which
  is why the guard, not the glob, is the safety net.

## 2. Coverage matrix (requested areas)

| Area | Evidence |
| --- | --- |
| Initial policy injection | `startup injects one policy notice; resume with history does not`; notice has `source.kind=progress-reporter`, `form=notice`, `purpose=policy` |
| Resume dedupe | same case + `legacy generic plugin policy is recognised and not duplicated` (0.2.1-era `kind: plugin` messages) |
| Compaction | `compaction only restores a policy that the summary really removed` |
| 60/120/240 silence | `silence threshold and exponential backoff`; `one checkpoint after silence, backoff, then max three per turn` (proposals at 60 s, 180 s, 420 s) |
| Per-turn cap | `the per-turn cap holds for committed checkpoints`; `a real user task resets the per-turn limit` |
| Checkpoint cancelled/discarded | `discarded checkpoint proposals spend no budget and are re-proposed`; `a lost commit event is reconciled from the session log exactly once`; `duplicate commit events do not double count`; `a user/message event for another checkpoint id changes nothing`; `an outstanding proposal is dropped with the agent without injecting` |
| Visible text vs reasoning | `visible assistant text ignores reasoning, tool calls and whitespace`; `assistant/message text resets silence when no stream frame arrived`; `assistant/message without text does not reset silence`; `late stream and repeated steps cannot revive disposed state` |
| Multi-agent isolation | `concurrent sessions keep independent silence state` |
| Subagent exclusion | `subagents are excluded by default but can be enabled` |
| Dispose / cleanup | `disposed agents stop receiving notices`; `an outstanding proposal is dropped with the agent without injecting` |
| Enable / disable | `disabled plugin injects, reminds and registers nothing`; real profile overlay `enabled: false` composes (see §3) |
| Skill registration | `embeds the long-running-task skill through ctx.skills`; `skill registration survives a deferred inject callback`; `a missing skill body warns once and registers nothing`; `a failing skill registration warns instead of throwing`; `a failing skills inject warns instead of throwing`; `apply never throws because of skill problems and needs no logger` |
| Abnormal / duplicate events | `reject and abort decisions pass through unchanged`; `empty or filtered steps stay empty and uncommitted policy is retried`; `waterfall preserves other decision fields and message order` |
| Manifest / host API | real plugin-manager install below; `engines.dsh = "0.3.0-rc.1"` and exact peerDependencies accepted without an exemption |

## 3. Real host: install / compose / disable / remove

Isolated `HOME=/tmp/rel-home2`, `DSH_HOME=/tmp/rel-home2/.dsh`; CLI =
`ELECTRON_RUN_AS_NODE=1 "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" ".../dsh/lib/bin.js"`.

| Step | Result |
| --- | --- |
| `plugin --profile rel2 add <tgz> --offline` | installed, compatibility gate passed (no rejection, no exemption) |
| `npm test` inside the installed `node_modules/dsh-progress-reporter` | 34/34, exit 0 (artifact ships `test/`) |
| `--profile rel2 --dump-config` | `id: progress-reporter` with `enabled:true, intervalSeconds:60, minReportIntervalSeconds:30, maxRemindersPerTurn:3, backoffMultiplier:2, includeSubagents:false` |
| `--patch /tmp/off.yml` (`enabled: false`) | composed entry shows `enabled: false` |
| `plugin --profile rel2 remove dsh-progress-reporter` | removed; `--dump-config` has 0 `progress-reporter` references |

Final `0.3.0-rc.1` artifact, same isolated-CLI procedure (`HOME=/tmp/rc-home`):

| Step | Result |
| --- | --- |
| extract tgz and `npm test` inside `package/` | 34/34, exit 0 |
| `plugin --profile rc add <rc.1 tgz> --offline` | installed; `+ dsh-progress-reporter 0.3.0-rc.1`; gate passed, no exemption |
| `npm test` in `profiles/rc/node_modules/dsh-progress-reporter` | 34/34, exit 0 |
| `--profile rc --dump-config` | entry with `enabled:true` and the six config keys |
| `plugin --profile rc remove dsh-progress-reporter` | removed; 0 `progress-reporter` references |


## 4. NOT VERIFIED in this round

- Desktop GUI rendering of the policy / checkpoint context rows.
- Real model behaviour (whether a live model actually reports at the requested cadence).
- Live resume/compaction on a production profile, hot unload of a loaded plugin.
- Single long blocking tool call (no mid-call channel exists by design).

Those require the manual Desktop checklist in `docs/manual-acceptance.md`.

# 0.3.0-local.1 · 2026-12-14

词元工坊 Info.plist 的 CFBundleShortVersionString 为 0.3.1。提取的 dsh、agent、llm、session、skill 和 plugin-manager 为 0.3.0-rc.1，Cordis 4.2.0。Node 24.21.0，pnpm 11.28.5。以下结果仅针对本次运行。

- `npm test` 基线 21/21，修复后 23/23。`node --check lib/index.js`、JSON.parse 通过。Node 24 的 `node --test test/` 报 MODULE_NOT_FOUND，改用 `node --test test/*.test.js` 通过 23/23。
- `npm pack --silent` 生成 dsh-progress-reporter-0.3.0-local.1.tgz，SHA256 `952803b75469d837b181d08bda505c60dd961ad78bfde0b8710f89e0f508c269`。tar 列出 8 文件，解包后与正式安装目录 diff -rq 无差异。
- 新建独立 HOME、DSH_HOME。下列 CLI 指向从本机应用提取的 dsh/node_modules/@deepseek-ai/dsh/lib/bin.js。未复制配置或密钥。临时 --patch 探针向 llm.registerAdapter 注册本地脚本，驱动真实 AgentLoop、持久化、压缩、Goal、工具与技能服务。模型文本和摘要为测试输入，未请求在线模型。探针仅覆盖隔离 dsh-base，未启动生产 Desktop。

```sh
node "$CLI" --version
node "$CLI" plugin --profile audit add "$NEW" --offline
node "$CLI" audit --dump-config
node "$CLI" audit --patch "$T/probe.yml"
node "$CLI" audit --patch "$T/off.yml" --patch "$T/probe.yml"
node "$CLI" plugin --profile audit remove dsh-progress-reporter
node "$CLI" plugin --profile audit add "$OLD" --offline
```

|实测项|结果|
|---|---|
|安装、启用、回滚|旧包被拒并恢复原状态。新包正式安装，dump-config 显示 true/60/30/3/2/false。再装旧包被拒，自动恢复新版，重新启动可加载。未用豁免|
|会话与 Skill|首次请求只有一条 policy，来源 progress-reporter，与 user 分开。dispose 后 agents.resume 再运行仍为 1。skills.get 命中 long-running-task|
|压缩、隔离、取消|compactNow 返回 true，下一请求 compact-checkpoint 后只有 1 条 policy。origin=subagent 无策略。流中 cancel(user) 得到 aborted，直至下一次输入没有新增提示|
|时间与文本|真实 job_list 工具步骤，测试时钟推进约 60/119/1/240/500/60 秒，累计检查点 0/1/1/2/3/3/3。另一次插入可见文本后约 60 秒恢复提醒，累计 0/1/1/2。非墙钟长测|
|后台 Bash|外层沙箱初次阻止 sandbox-exec，获准在外层运行隔离宿主后，宿主沙箱执行 echo phase-one、sleep 2、echo phase-two。job_output 等待 500 ms 得 phase-one / running，测试适配器据此发出文字，下一次读到 phase-two / completed / exit 0|
|Goal|上限 2，观察到两轮 goal 输入，单条策略，达到上限 blocked，再由测试调用 complete 成功|
|禁用、卸载|enabled=false 覆盖或正式 remove 后重新启动，技能查询未命中且无策略。remove 不接受 --offline，去掉参数后成功。重装最终包后两者恢复|

NOT VERIFIED：生产配置、界面渲染、真实模型汇报质量、单次长阻塞调用和热卸载中的会话。临时探针随隔离目录清理，以上是执行记录，仓库只保留单元测试。

---

以下原样保留旧版记录，版本、路径和命令不适用于 0.3。

# Test Report — dsh-progress-reporter 0.2.2-local.1

Status: **unit tests + isolated real-host integration executed; Desktop production
acceptance NOT RUN**. Only executed evidence is recorded here. Anything not
executed is marked `NOT VERIFIED`, and compatibility must not be called
"confirmed" until the human Desktop checklist passes.

Artifact under test (final, rebuilt after the last code change):

- Package: `dsh-progress-reporter-0.2.2-local.1.tgz`
- Absolute path:
  `$HOME/projects/dsh-progress-reporter-v0.2.2/dsh-progress-reporter-0.2.2-local.1.tgz`
- SHA256: `3f623a6b37b94f0544e4a0ccfe7b1c0826d93343e0c0ac8fac8f49a26576215c`
- Git commit: `ce4f422` (tag `v0.2.2-local.1`)
- 8 files: `LICENSE`, `lib/index.js`, `package.json`, `CHANGELOG.md`,
  `README.md`, `README.en.md`, `skills/long-running-task/SKILL.md`,
  `cordis.patch.yml`

## Environment

- Host: USTC TokenWorks desktop 0.2.207 (macOS 27.2.1 arm64).
- DSH: 0.2.2-rc.5 (cordis 4.1.0), checked with
  `ELECTRON_RUN_AS_NODE=1 "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" "…/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" --version`.
- Node v24.21.0, npm 11.19.0, pnpm 11.28.5.
- Isolated test home `/tmp/dsh-home-audit` (copy of the real home, sessions and
  storages excluded). Test profiles: `headless-tw` (web GUI on port 57501,
  `billion-context` bundle present) and `headless-plain` (port 57502,
  `billion-context` removed so `/compact` and auto-compaction are live).
- The real home `~/Library/Application Support/tokenworks-desktop-harness` and
  the production profile were **not modified**.

## Unit tests

`npm test` in `$HOME/projects/dsh-progress-reporter-v0.2.2`:

- `node --check lib/index.js`: clean.
- `node --test`: **21/21 pass**, ~43 ms.

Harness: mock `ctx` + controllable clock; no real host in unit tests. Covered:
config clamp/disable, disabled plugin registers no skill, deferred `ctx.inject`
skill registration, visible text from `text-delta` and from `assistant/message`
(vs reasoning-only and tool-delta), silence boundary, 60/120/240 backoff,
per-turn cap and reset, startup/resume/legacy policy dedupe, compaction restore,
reject/abort handling, waterfall field preservation, subagent isolation,
concurrent sessions, disposed cleanup, bounded summary.

## Real-host installation (isolated profile)

There is **no `dsh plugin` CLI subcommand** in 0.2.2-rc.5 — `bin.js` only accepts
`--profile/--port/--no-open/--host/--public-url/--tls-*`, and `dsh plugin add …`
fails with `error: too many arguments. Expected 0 arguments but got 3`. The
working paths are the Desktop "本地插件包安装" entry or a manual profile install:

```
cd /tmp/dsh-home-audit/profiles/headless-tw
# package.json dependencies: "dsh-progress-reporter": "file:<abs path>/dsh-progress-reporter-0.2.2-local.1.tgz"
# dsh.profile.bundles already lists "dsh-progress-reporter"
rm -rf node_modules/dsh-progress-reporter node_modules/.pnpm/dsh-progress-reporter*
PATH="$HOME/.local/bin:$PATH" pnpm install --no-frozen-lockfile
```

Result: pnpm `+ dsh-progress-reporter 0.2.2-local.1`, exit 0, **no compatibility
rejection** (the `engines.dsh = "0.2.2-rc.5"` gate passes; only peer-dependency
warnings for host-provided peers). Installed file hashes equal the tarball:

- `node_modules/dsh-progress-reporter/lib/index.js` =
  `9edf9f7b0e13b6438a7d4e21e9fc226fef303724cc3ca6da4bb6d19ac0b381e1`
  = `git show HEAD:lib/index.js`
- `README.md` = `6c7b4bf1e69a8fbc267cd4b9ebfbbd04f4e4bbc930cfce628340f85397c5847f`
  = `git show HEAD:README.md`
- `CHANGELOG.md` and `package.json` likewise match `HEAD` byte for byte.

Server for the real-host runs:

```
DSH_HOME=/tmp/dsh-home-audit ELECTRON_RUN_AS_NODE=1 \
  "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" \
  "…/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  --profile headless-tw --port 57501 --no-open > /tmp/audit-final.log 2>&1
grep -o "http://127.0.0.1:57501/?token=[A-Za-z0-9_-]*" /tmp/audit-final.log
```

Session logs: `/tmp/dsh-home-audit/sessions/<workspace>/session-<id>/session.v4.jsonl.zstd`.
The file is a chain of zstd frames, so a whole-buffer decompress only returns
frame 1; the readers used here scan for the `28 b5 2f fd` magic and decompress
frame by frame.

## Real-host integration matrix

All rows below were executed in the isolated home/profile; each row names the
session whose log is the evidence.

| # | Scenario | Evidence | Result |
|---|----------|----------|--------|
| 1 | 180 s background task with real interim progress | session `bf3b2daa-f351-46db-ad3a-1abf33713f99`; job `bash-5c536afc40544e74` ran `for i in $(seq 1 6); do sleep 30; echo "beat $i"; done`; model polled with `job_output wait:true` (45 s cap) and wrote visible text at 23:46:19 / 23:47:09 / 23:47:57 / 23:49:30 with beat timestamps 30.011–30.018 s apart, total 180.09 s | PASS |
| 2 | Blocking single tool call (`sleep 100; echo BLOCK_DONE`) | same session turn 2: one tool call, 1 min 48 s; exactly one checkpoint (`purpose:"checkpoint"`, 398 chars) injected at 23:52:26, i.e. the first pre-step after the tool returned | PASS (by design; no mid-call channel exists) |
| 3 | User cancellation | session `3c534b99-85e6-4f75-aeca-e3f7d181a659`; job `bash-46bb4920c0db4dde`; stop clicked 00:01:54 → `turn/end {"reason":{"kind":"aborted","reason":{"kind":"user"}}}`; exactly 2 plugin refs (policy spliced + policy message), **0** checkpoints, nothing injected after abort, no plugin error in the server log | PASS |
| 4 | Goal mode | session `760a1e97-29c6-4fa0-badf-c83e29d4a0a3`; `goal/change` created 00:02:18, 4 auto-continued rounds, `goal/change` completed 00:04:21; 4 turns / 11 steps produced only 2 plugin refs (single policy, no per-continuation duplicate) | PASS |
| 5 | Real `/compact` | profile `headless-plain`, session `b9ac3f97-27ae-4503-9745-b78dec40ccaf`; `command/run {name:"compact"}` seq 31 → `compaction/start` 00:10:51 → `compaction/summary` → checkpoint `user/message` → `compaction/end` 00:11:01; the next turn re-injected the policy exactly once (3 plugin refs total, restored inside the same pre-step, no extra request) | PASS |
| 6 | Subagent isolation (`includeSubagents:false`) | main session `5c2f255a-f93b-4ff0-b892-0448fa3d8d99` spawned `sub-sleep`; subagent log `…/b1fbda1b-f183-4e06-8521-eb0dbdaaeb22/session.v4.jsonl.zstd` has `subagent/descriptor` and **0** `progress-reporter` refs | PASS |
| 7 | Skill registration | `/` palette in the live GUI lists `long-running-task Run long builds, training, evaluation, data or remote jobs …`; earlier boot probe confirmed it inside `ctx.skills.list()` | PASS |
| 8 | Loading of the final tarball | session `1e3bbddb-fe8b-4996-a234-f767639d9adc`: policy context row rendered as `上下文注入 progress-reporter`, reply `FINAL-OK`, exactly 1 policy notice, 1 model request | PASS |
| 9 | Resume/restart dedupe | session `5efdee9c-d0c8-4d90-89aa-14a1e2679ed9` over 5 turns/4 resumes: policy notices = **1** | PASS |
| 10 | Uninstall / reinstall residue | after removing the dependency: 0 `progress-reporter` occurrences and no context rows; after reinstall: policy back | PASS |

## Cost accounting (measured)

- Plugin-originated model requests: **0**. The plugin only appends text to an
  existing `agent/pre-step` request; no timer, no polling, no idle request.
  Session `bf3b2daa` had 2 turns / 9 steps → exactly 9 `assistant/message`
  records = 9 model calls, none of them caused by the plugin.
- Notice size: policy = 761 chars (~250–300 tokens, once per session, thereafter
  cached); checkpoint = 398 chars (~130–180 tokens), at most 3 per turn and
  backed off 60 → 120 → 240 s.
- Task-driven cost (not plugin overhead): background-job polling
  (`job_output wait:true`) and the model's own interim updates are ordinary
  conversation steps and bill as such.

## Not verified (must stay explicit)

- Desktop production profile installation and a human visual acceptance pass
  (device/DPI rendering, collapsed-row behaviour) — see `docs/manual-acceptance.md`.
- Longest tested silence in one blocking tool call: 100 s; multi-minute training
  loops were not run end to end.
- Model adherence to `long-running-task` skill instructions inside a real long
  job (the skill loads and is listed; its effect is not benchmarked).
- Behaviour under `includeSubagents: true` in a real host (unit-tested only).
- Any host other than USTC TokenWorks 0.2.207 / DSH 0.2.2-rc.5 — other versions
  are rejected by `engines.dsh` rather than silently misbehaving.
