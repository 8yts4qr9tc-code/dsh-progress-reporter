# Test Report — dsh-progress-reporter 0.2.2-local.1

Status: **unit tests + isolated real-host integration executed; Desktop production
acceptance NOT RUN**. Only executed evidence is recorded here. Anything not
executed is marked `NOT VERIFIED`, and compatibility must not be called
"confirmed" until the human Desktop checklist passes.

Artifact under test (final, rebuilt after the last code change):

- Package: `dsh-progress-reporter-0.2.2-local.1.tgz`
- Absolute path:
  `/Users/linlinlin/projects/dsh-progress-reporter-v0.2.2/dsh-progress-reporter-0.2.2-local.1.tgz`
- SHA256: `d0eb20e69086aea870d4279dd718002824833d9a81fb6b43ef6ae242e10c4877`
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

`npm test` in `/Users/linlinlin/projects/dsh-progress-reporter-v0.2.2`:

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
PATH="/Users/linlinlin/.local/bin:$PATH" pnpm install --no-frozen-lockfile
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
