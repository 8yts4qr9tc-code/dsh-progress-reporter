# Implementation Plan — v0.2.2-local.1

Target: USTC TokenWorks 0.2.207 / bundled DSH 0.2.2-rc.5 (cordis 4.1.0).
Baseline: `e0be531` (v0.2.1-local.1). Dev branch: `local/tokenworks-progress-v0.2.2`.

## Phase 0 — Environment (DONE, evidence 2026-12-13)

- App 0.2.207; app.asar `dsh/package.json` = 0.2.2-rc.5 (cordis 4.1.0); Node 24.21.0.
- Running host uses profile
  `~/Library/Application Support/tokenworks-desktop-harness/profiles/desktop`
  (process argv, 21:55). No `dsh-progress-reporter` is installed there, and
  none is installed in `~/.dsh/profiles/*`. The repo version is the only copy.
- `~/.dsh` belongs to the separate 0.3.0-rc.1 installation. Out of scope.
- Repo clean at `e0be531`; worktree created at
  `/Users/linlinlin/projects/dsh-progress-reporter-v0.2.2`.
- Prior audit copied to `docs/audit-report.md` (sha256 prefix `4d83ebe9`).
  Its P1-1/P1-2 (0.3.0 deliverable) are obsolete; P1-3 and all P2/P3 are
  re-verified against 0.2.2-rc.5 before being kept or dropped.

## Phase 1 — Compatibility & lifecycle (commit snapshot 3)

Decisions to confirm from 0.2.2-rc.5 source before coding:

1. **Compatibility gate.** Read `dsh-app-boot/src/plugin-compatibility.ts` and
   `dsh-plugin-manager` from the 0.2.2 extraction. If `engines.dsh` is honoured,
   declare the exact verified range there; keep peerDependencies coherent.
   Never use an exemption. Verify with a real isolated install on the 0.2.2
   runtime, not just `npm`.
2. **Manifest shape.** Confirm whether 0.2.2's `dsh-package-manifest` accepts
   `dsh.bundle.patch` and whether legacy `dsh.plugin/kind` fields are required,
   ignored, or rejected. Adjust to the documented shape only.
3. **Policy injection & dedupe.** Replace the blind `agent/created` injection:
   - startup: inject once;
   - resume: inject only if the restored history does not already contain the
     policy notice (marker: plugin id + form + summary);
   - clear: fresh context, inject again;
   - compact: detect the real 0.2.2 compaction event/state, re-inject only if
     the policy was actually dropped;
   - dispose: drop per-agent state.
   If history is not readable at `agent/created`, use the first `pre-step` of
   the session and a recorded per-session marker; document the fallback.
4. **Message source.** Verify 0.2.2 `MessageSource` extensibility, session
   validation, and client rendering for `kind:'plugin', form:'notice'`. The
   notice must never be a real `user` source, never trigger a user-turn reset,
   and never be counted as assistant output.
5. **Waterfall contract.** `return { ...decision, messages: [...] }` (preserve
   `startsRequestSeries` and any extension fields); return `reject` untouched;
   check `signal.aborted` before injecting; call `next()` exactly once.
6. **Isolation.** Per-agent state keyed by agent object; no global counters;
   subagents excluded unless `includeSubagents: true`; concurrent sessions
   independent.
7. **No timers.** Keep the event-driven design (no `setInterval`); all times
   compared on real events, so nothing can leak or fire after cancel.

## Phase 2 — Progress mechanism (commit snapshot 4)

- Config: `enabled`, `intervalSeconds:60`, `minReportIntervalSeconds:30`,
  `maxRemindersPerTurn:3`, `backoffMultiplier:2`, `includeSubagents:false`.
- Visible-text detection: assistant stream deltas (if 0.2.2 exposes them) and
  final `assistant/message`; only `text` blocks count. Reasoning, tool args,
  whitespace, and plugin notices never count. Dedupe delta vs final message.
- Silence: first reminder after 60 s silence at a pre-step boundary; then
  120 s; then 240 s; max 3 plugin-injected reminders per user turn. New real
  user message resets the per-turn counter. Visible text resets silence and
  backoff, not the per-turn count.
- Notice text: 1–3 sentences, current state / next step, no fabricated
  metrics, no internal reasoning. Policy prompt kept short.
- Cost: local arithmetic only; no LLM call, no synthetic step, no tool-call
  spam. One bounded notice per eligible pre-step.

## Phase 3 — Long-running tasks (commit snapshot 5)

Research from real 0.2.2 sources, in priority order:

1. Native tool-progress / non-blocking status channel (check session/tool
   events, client extension points). Use only if public, stable, user-visible.
2. Non-blocking execution: the 0.2.2 host supports background bash jobs
   (`run_in_background`, `job_output`, `job_kill` are available in this
   session). Ship `skills/long-running-task/SKILL.md` instructing start →
   record id → poll at sane intervals → report real state; never re-launch,
   kill, or fabricate. Verify how 0.2.2 loads project/personal skills.
3. Otherwise document the limitation: a single blocking tool call cannot emit
   mid-call progress.

### Phase 3 findings (2026-12-13, read from the live 0.2.2 app.asar)

- Public tool events are `tools/pre-execute`, `tools/execute`, `tools/post-execute`,
  `tools/result`, `tools/change` (`dsh-tools/src/events.ts`). None carries
  incremental progress while a tool body is running; `tools/result` fires after
  the call settles. Session events contain `tool/call` and `tool/result` only
  (`dsh-tools/src/batch.ts:247,256`).
- `agent/assistant-stream` publishes only model output (text-delta,
  reasoning-delta, tool-call-delta); `agent/status` is host-owned
  `idle|running` and cannot be written by a plugin. There is no public
  plugin API that injects text into a running tool card or a status bar.
- Supported non-blocking path: `dsh-tool-jobs` registers `job_output`,
  `job_list`, `job_kill`; `job_list` reports a live progress line and status,
  and completion notices wake/inject into the owning agent. `dsh-tool-bash-persistent`
  keeps background shell jobs across calls. The client ships a jobs panel.
  Both tools are present in the USTC composition (visible in this session).
- Skill roots (`dsh-skill-filesystem/src/index.ts:256-264`): project
  `.dsh/skills`, project `.agents/skills`, `<dshHome>/skills`,
  `~/.agents/skills`. USTC `dshHome` is
  `~/Library/Application Support/tokenworks-desktop-harness`; it has no
  `skills/` directory yet, while `~/.agents/skills` exists.
- Decision: ship `skills/long-running-task/SKILL.md`, document install into
  `~/.agents/skills/long-running-task/`, and keep the honest limitation.
  Real skill loading is verified in Phase 4 or marked `NOT VERIFIED`.

## Phase 4 — Verification (commit snapshots 6, 7)

- Unit tests: fake clock, config edges, disable, visible-text matrix, backoff,
  turn cap, user reset, plugin notice not user, startup/resume/clear/compact,
  dedupe, reject/abort, multi-listener waterfall field preservation, subagent
  isolation, concurrency, includeSubagents:true, dispose.
- Isolated real-host run on 0.2.2-rc.5 (separate profile or headless runtime);
  no production changes. Record exactly what is executed vs `NOT VERIFIED`.
- Long-task simulation: 180 s script, periodic real output, failure/non-zero
  exit, user cancellation; check the task is not duplicated or killed.
- Cost: plugin off vs on on comparable tasks; record token/request counts
  available from real logs, else state the limitation; never invent numbers.
- Reviewer A after Phase 2, Reviewer B before delivery (independent subagent,
  no code edits). Fix P0/P1, disposition every finding.
- Deliver: tarball, SHA256, install/uninstall/rollback, manual Desktop
  acceptance checklist. Stop before touching the production profile.

## Git snapshots

1. baseline confirmation `e0be531` + tag.
2. plan + docs.
3. compatibility/lifecycle fix.
4. core progress mechanism.
5. long-task optimization.
6. tests + audit fixes.
7. final candidate freeze + tag `v0.2.2-local.1`.

## Open risks

- Headless real-host harness may not exist; Desktop UI checks may need the user.
- Resume/compact dedupe API may be insufficient in 0.2.2; fallback must be
  proven, not assumed.
- Plugin notice rendering in 0.2.2 must be seen on the real client.
- Skill loading path for 0.2.2 must be verified before shipping the Skill.
