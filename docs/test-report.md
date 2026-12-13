# Test Report — dsh-progress-reporter 0.2.2-local.1

Status: **unit + isolated real-host executed; Desktop production acceptance NOT RUN**.
Only executed evidence is recorded below. Anything not executed is marked `NOT VERIFIED`.

## Environment

- Host: USTC TokenWorks desktop 0.2.207 (macOS 27.2.1 arm64).
- DSH: 0.2.2-rc.5 (cordis 4.1.0), verified via
  `ELECTRON_RUN_AS_NODE=1 "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" "…/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" --version`.
- Node v24.21.0, npm 11.19.0.
- Isolated test home: `/tmp/dsh-home-audit` (rsync copy of the real DSH home without
  sessions/storages/browser profile). Test profile: `headless-tw`.
- Real DSH home and the installed production profile were **not modified**.

## Unit tests

Command: `npm test` (Node v24.21.0), in
`/Users/linlinlin/projects/dsh-progress-reporter-v0.2.2`.

- `node --check lib/index.js`: clean.
- `node --test`: **18/18 pass**, ~50 ms.
- Harness: mock `ctx` + fake clock; no real host in unit tests.
- Categories: config clamp/disable, visible text vs reasoning/tool deltas, silence
  boundary, 60/120/240 backoff, per-turn cap and reset, startup/resume/legacy
  policy dedupe, compaction restore, reject/abort, waterfall field preservation,
  subagent isolation, concurrent sessions, disposed cleanup, bounded summary.

## Real-host install (isolated profile)

Command (real CLI, isolated home):

```
DSH_HOME=/tmp/dsh-home-audit ELECTRON_RUN_AS_NODE=1 \
  "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" \
  "…/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  plugin --profile headless-tw add …/dsh-progress-reporter-0.2.2-local.1.tgz
```

Result: pnpm `+ dsh-progress-reporter 0.2.2-local.1`, exit 0, **no compatibility
rejection** (only peer-dependency warnings from the host-provided peers).
`dsh --profile headless-tw --dump-config` lists `- id: progress-reporter`
(line ~2310 of the dump). Profile `package.json` gains both the dependency and
the bundles entry.

## Real-host run (web GUI)

Server: `DSH_HOME=/tmp/dsh-home-audit … bin.js --profile headless-tw --port 57501 --no-open`.
Session: `session-5efdee9c-d0c8-4d90-89aa-14a1e2679ed9`, cwd
`/Users/linlinlin/Documents/deepseek-harness/default-workspace`.
Log decoded with `/tmp/decode-session.js` → `/tmp/session-audit3.jsonl`
(zstd multi-frame; `zlib.zstdDecompressSync` alone only reads frame 1).

| # | User turn | Observed | Result |
|---|-----------|----------|--------|
| 1 | `Reply with exactly: ok` | `ok`; UI row `上下文注入 progress-reporter Codex-style progress policy / Codex 式进度规则` (collapsed context row, not a user bubble) | PASS |
| 2 | `Reply with exactly: done` (resume) | `done`; still exactly **one** policy `user/message` in the log, no duplicate | PASS (resume dedupe) |
| 3 | `Run sleep 75 in bash, then reply DONE` | model started background job `bash-83824b27e2bc4d28`, sent visible text "Started sleep 75 as background job … (75s — over the 60s visible-text limit …). Waiting for it to finish now."; UI row `后台任务状态更新`; then `DONE` | PASS (long-task channel) |
| 4 | `Do not use a background job. Run one blocking bash call sleep 75, then reply DONE.` | tool ran 82 s; at the next pre-step one checkpoint notice (`purpose:"checkpoint"`, 398 chars) was injected; model replied `DONE` without an extra visible progress line | PARTIAL (checkpoint injected; model chose to finish; no false output) |

Notice counts in the decoded log (verified with a Python scan):

- policy notices: **1** total across 5 turns (index 12), despite 4 resume/continue
  announcements → resume dedupe works on the real host.
- checkpoint notices: **2** (index 52 after the background-job silence, index 69
  after the blocking 75 s call) — at most one per step, none when visible text was
  fresh.
- no plugin message impersonates `kind:"user"`; UI renders them as context rows
  (collapsible), not user speech.
- no extra LLM request: 7 steps over 5 turns, the same number of steps the turns
  needed; the notice rides in the step's existing pre-step request. Per-step
  usage from the log: totalTokens 23.9K, 24.0K, 24.3K, 24.4K, 24.7K, 25.1K, 25.3K;
  cache read 22.7K–25.1K. Plugin text: policy ~761 chars (~250–300 tok, once per
  session), checkpoint ~398 chars each (~130–180 tok).

## Uninstall / rollback

- `dsh plugin --profile headless-tw remove dsh-progress-reporter` → pnpm removed
  the dependency; profile `package.json` **and** `dsh.profile.bundles` lost the
  plugin automatically (no stale bundle row).
- Reboot same home (port 57502), new session `Reply with exactly: uninstalled`:
  UI context rows are only `runtime-context`, `skill-catalog`, `time-context`;
  session log `/tmp/session-uninstall.jsonl` contains **0** occurrences of
  `progress-reporter` and no policy/checkpoint. → uninstall works, zero residue.
- Reinstall same tarball (`plugin add`) → reboot (port 57503) → new session
  `Reply with exactly: rollback`: policy context row is back. → rollback works.

## Skill registration (real host)

- The packaged `skills/long-running-task/SKILL.md` is not discovered from the
  tarball directory. The plugin registers it through the public
  `ctx.skills.register()` API, deferred with `ctx.inject(["skills"], ...)`.
- Verified by booting the audit profile with a temporary probe overlay
  (`/tmp/probe.yml` + `/tmp/probe-skill.mjs`) that prints
  `await ctx.skills.list()`: the live registry contains
  `long-running-task` next to the shipped skills. Probe removed afterwards;
  it is not part of the package.
- Unit test `embeds the long-running-task skill through ctx.skills` covers the
  registration payload (name, source `bundled`, frontmatter stripped).

## Long-task simulation

- 180 s-class command was not run; a 75 s `sleep` was used in both modes.
- Background mode (`sleep 75` as job): supported by the native jobs channel
  (`job_output`/`job_list`/`job_kill`, `后台任务状态更新` row); the model reported
  real status derived from the job, no fabricated percentage/ETA. PASS.
- Blocking mode (single foreground `sleep 75`): no public plugin API can emit
  text into a running tool card; the checkpoint is injected only at the next
  pre-step (after the tool returns or before the next tool call). The model
  replied `DONE` directly. This is the documented hard limit. PARTIAL by design.
- Checkpoint cap/backoff (max 3 per user turn, 60→120→240 s) is covered by unit
  tests; the live run only reached the first checkpoint per turn.

## Cost comparison

- Not measured against a plugin-off baseline. Recorded: plugin adds one policy
  notice per session (~250–300 tok, cached afterwards) and one checkpoint per
  eligible step (~130–180 tok). No extra request, no timer, no idle LLM call.
- Aggregate UI counters: 172K tok over 5 turns (each request re-reads ~24–25K
  context; cache hit 89–92%).

## Not verified (must stay explicit)

- Desktop production profile installation and visual acceptance by a human.
- Live compaction (`/compact`) policy restore; only unit-tested and source-verified.
- Live subagent run isolation (`includeSubagents:false`): unit-tested; no subagent
  spawned in the real-host session.
- Goal/cancel/tool-execution regression in the real host.
- 180 s long command, training-like task, failure/non-zero exit path.
- Skill *use* by the model in a live run (the skill is loaded and listed; no
  live task exercised its instructions).
- UI rendering of the checkpoint notice itself: it is a model-facing context
  injection; the chat folded/hid it in this build (policy rows are visible).
  Effective user-visible feedback is the model's generated text, not the notice.
