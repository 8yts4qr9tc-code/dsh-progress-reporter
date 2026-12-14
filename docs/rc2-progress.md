# rc.2 progress index

Single source of truth for this round. One section per phase; each records what is
done, which clauses it satisfies, files touched, real test results, open problems and
the Git commit.

## Phase A — forensics and host contract (done)

* A1 baseline confirmed: source repo `dsh-progress-reporter-v0.3` at `be05ca4`
  (branch `local/tokenworks-progress-v0.3.0`), rc.1 tarball SHA256 matches
  `e2d3f7b3…35f0ae`, 34 unit tests, engines/peerDeps as declared.
* A2 real-session forensics: the failing turn is turn 106,
  `2026-12-14 16:22:37 → 16:58:45` (2168 s, 18 steps, 17 tool calls, 1 text of 553
  chars, **0** plugin notices). The plugin went silent from turn 104 (16:03) onward;
  the last notice was `15:22:54`.
* A3 host contract verified from the extracted 0.3.0-rc.1 sources: pre-step notices are
  appended before `buildRequest()` and reach the same step's request with no
  `source.kind` filtering; `agent/created` fires once per agent; `AgentRegistry`
  exposes `get()`/`list()`; assistant-stream frames carry `turn`/`step`/`attemptId`;
  the empty-step guard matches the core's own `installModelSelection`.
* A4 verdict: **Case A + Case B** — plugin-local lifecycle bug plus an independent
  budget/backoff defect. No host-architecture blocker.
* A5 output: `docs/rc2-root-cause.md`.
* Files: `docs/rc2-root-cause.md`, `docs/rc2-progress.md`.
* Commit: Phase A snapshot.
* Open: whether the Desktop rendered committed text (NOT VERIFIED offline); whether the
  model complies once a reminder is actually delivered (Phase I).

## Phase B — redacted diagnostics (done)
* `debugTrace` (default false) and `debugMaxEvents` (10–2000, default 200) added;
  `createDiagnostics(ctx, config)` keeps a bounded ring buffer, emits at most 40
  one-line JSON records per 60 s window through `logger.debug` (falling back to
  `logger.info`, never `warn`, never throwing) and is a no-op when disabled.
* Field whitelist `DEBUG_FIELDS`; ids are sha256-truncated (`hashId`); no user
  text, assistant text, reasoning, tool arguments or credentials can reach it.
* Verified by `test/rc2-behavior.test.js` (silence when off, whitelist, bounded
  buffer, per-minute budget, no text leakage).
* Limit recorded: the host logger's own retention is unknown; reading diagnostics
  requires the Desktop log location, so the plugin never writes its own file.

## Phase C — token bucket budget (done)
* Defaults now `reminderBucketCapacity 3`, `reminderRefillSeconds 300`,
  `maxBackoffSeconds 300`, `toolStepAccelerator 6`; `remindersThisTurn` no longer
  caps a turn unless the deprecated `maxRemindersPerTurn` is explicitly re-armed
  with `legacyReminderCap: true` (default false).
* `refillBudget` is fractional, clock-rollback safe (never rewinds `lastRefillAt`),
  clamped to capacity; tokens are spent only when a checkpoint is committed.
* `resetOnUserTask` no longer refills the bucket; a new task tops up to exactly 1
  token (`NEW_TASK_FLOOR_TOKENS`) at most once per 300 s
  (`NEW_TASK_FLOOR_COOLDOWN_MS`), after reconciling the pending checkpoint and
  after natural refill, and only for a real, previously unseen direct user
  message id (bounded 64-id window, never content hashing).
* `agent/created` with source `resume`/`clear`/`compaction` starts with at most
  one token, so repeated resume cannot farm reminders.

## Phase D — backoff and response state machine (done)
* `backoffDelayMs` = min(max(base, `maxBackoffSeconds`), base * multiplier^min(n,16)).
* `evaluateReminder` returns `{ok, reason, silentMs, delayMs}` with reasons
  `disabled` / `pending-checkpoint` / `legacy-cap` / `budget` / `interval` /
  `tool-steps` / `cooldown`; the tool-step accelerator only fires before the
  interval branch when `silentReminders === 0`, at least
  `toolStepAccelerator` silent tool steps are counted, and
  `minReportIntervalSeconds` has elapsed.
* `commitCheckpoint` records `awaiting {id, turn, step, level}`; `settleAwaiting`
  resolves it from `agent/assistant-stream` end frames and `assistant/attempt`
  events as `answered` / `unanswered` / `unknown`; UNKNOWN delivery never
  escalates and never counts as a confirmed model-ignored reminder.
* Level 2 wording is used only from `consecutiveUnanswered >= 2`.

## Phase E — text, dedupe, policy versioning (done)
* Visible text = `agent/assistant-stream` `text-delta` chunks or `assistant/message`
  text blocks with non-whitespace content; reasoning, tool calls, tool results
  and notices never reset silence. No minimum length: a short Chinese line counts.
* Dedupe by `message.id` in a bounded set; identical text with a different id is a
  new task. Plugin notices, `time-context`, `agent-instructions`, Goal
  continuations and tool results are not direct user messages.
* `policyVersionOf` distinguishes legacy (0), rc.1 (1) and rc.2 (2);
  `sessionHasPolicy(session, version)` returns true only at or above the requested
  version, so an old-session resume injects rc.2 exactly once, and compaction
  restores it exactly once.

## Phase F — policy and delivery (done, placement unchanged)
* Policy text rewritten for rc.2: plan first, milestones/anomalies/fixes, 1–3
  sentences as visible assistant text, remote/long-job guidance, explicit
  silence requests respected, "final report" not treated as silence, no
  fabrication, no reasoning exposure.
* Level 1 and Level 2 checkpoint wording implemented and distinct.
* Injection position deliberately unchanged (`[...notices, ...decision.messages]`):
  the host appends every decision message as a `user/message` and builds the same
  step's request from the derived history, so the position is legal, and no
  evidence justified moving it into the tail (see rc2-root-cause.md).

## Phase G — long-running skill (done)
* `skills/long-running-task/SKILL.md` keeps its structure and gained two sections:
  remote jobs over SSH (a local `ssh` exit proves nothing about the remote process;
  never relaunch without proving remote state; reuse the server's own task manager;
  bounded polling; keep local job and remote process apart) and a milestone list
  (preflight, real start, first results, phase/checkpoint complete, artifacts,
  OOM/NaN/permission errors, slowdown, fix applied, completion).
* Registration and degradation untouched: a missing `skills` service logs one
  bounded warning and never breaks loading.

## Phase I — real host acceptance (partial)
* DONE: isolated-profile install of the packaged tarball (no version exemption),
  packaged suite 61/61 inside the installed package (71/71 in 0.3.0-rc.3), `--dump-config` shows the
  rc.2 defaults, and `tools/host-runtime-check.mjs` runs the installed plugin in
  the real Cordis 4.2.0 runtime from the app bundle:
  - 36 min of silence → 8 checkpoints at 60/180/420/720/1020/1320/1620/1920 s,
    max gap 300 s, levels 1,1,1,1,1,1,1,1 (no response evidence → all Level 1);
  - 120 min → 25 checkpoints, max gap 300 s;
  - diagnostics silent with `debugTrace` off.
* NOT VERIFIED: live-model A/B/C comparison (plugin off / rc.1 / rc.2) and Desktop
  rendering. The isolated profile has no model credentials; a headless run was
  cancelled after 90 s with no output. Simulation script + manual checklist are
  delivered instead (`docs/rc2-test-report.md` sections 4-5).

## Phase J — review, freeze, package (done for the candidate)
* Self-review instead of an independent sub-agent review (single-session run):
  diff read back file by file, `git diff --staged` inspected before each commit,
  no credentials or session logs in the tree, tarball contents verified to match
  the working tree, packaged suite re-run from the tarball.
* Known P2/P3 limits recorded rather than extended: Desktop rendering unverified;
  host logger retention unknown; model compliance unverified; a single blocking
  tool call still cannot emit visible text (by design).
* Artifact: `dsh-progress-reporter-0.3.0-rc.2.tgz`, SHA256 in `SHA256SUMS`;
  tag `v0.3.0-rc.2`. No push, no Release, no npm publish.

## Review round (after external review of 0.3.0-rc.2)
* P1-1 fixed: `commitCheckpoint()` no longer raises `consecutiveUnanswered`; the
  count only rises for a response correlated to the same turn/step that settles as
  `committed` + `assistant/message` with no meaningful text. `assistant/attempt`
  settlements, failures, retries, aborts, duplicates and unreadable history are
  UNKNOWN and never counted.
* P1-2 fixed: `isMeaningfulText()` requires a letter or digit (punctuation,
  controls, whitespace rejected; no length threshold); visible text only closes the
  awaiting window when it belongs to the awaited turn/step.
* P2 fixed: `resume`/`clear`/`compaction` start with an empty bucket; the new-task
  floor is clamped by `reminderBucketCapacity` and needs a stable `message.id`.
* Tests: 71 pass (34 legacy + 37 behaviour), including the new boundary cases.
  Real-Cordis runtime check re-run for 36 and 120 minutes: same timelines, all
  Level 1, diagnostics silent, OK.
* Version bumped to `0.3.0-rc.3` because the `v0.3.0-rc.2` tag and tarball are
  immutable and were already handed to review.

## Final independent audit (0.3.0-rc.4)
* P1 fixed: separated delivery evidence (`awaiting.delivery`: `confirmed` | `unknown`)
  from budget reservation so an `unknown` delivery never escalates to `unanswered` or
  Level 2; a late `session/event` `user/message` for the same checkpoint id can
  upgrade delivery evidence without a second token charge.
* P2 fixed (host-exact correlation): verified against app-bundled DSH 0.3.0-rc.1
  `dsh-agent-loop/lib/index.js` — `start` frames bind `attemptId` for `{turn, step}`,
  `chunk` frames match strictly by bound `attemptId`, durable `assistant/message`
  settles `{turn, step}` (with `interrupted: true` treated as `unknown`),
  `assistant/attempt` clears only `attemptId` so retries stay correlated, and
  advancing to a later step closes unsettled windows as `unknown`.
* P2 fixed (budget & lifecycle): process-local `WeakMap` ledger preserves live
  balance/silence/floor/dedupe across same-process HMR reloads; duplicate
  `agent/created` is ignored; `agent/disposed` only unmaps `agentsBySession` if still
  mapped to that agent; `seenUserMessages` is seeded from `session.deriveMessages()`;
  id-less user messages neither earn budget nor reset silence.
* P2 fixed (explicit silence): `POLICY_VERSION` bumped to 3; policy and Level 1/2
  wording distinguish final-report and no-fixed-schedule requests from explicit
  no-interim-updates requests.
* Verified: 87/87 unit tests (Node v24.21.0, both repo and unpacked tarball), real
  Cordis 4.2.0 36 min (8 checkpoints, max gap 300 s) & 120 min (25 checkpoints, max
  gap 300 s), isolated `DSH_HOME` offline install/dump-config/Cordis-load/uninstall.
* NOT VERIFIED: live-model acceptance and Desktop GUI rendering (isolated profile has
  no credentials; production `~/.dsh` untouched).
* Artifact: `dsh-progress-reporter-0.3.0-rc.4.tgz`
  (`4ca5b13e1164302022fb367a2909ac3f4b11bbd9feca7e63dc01e6e8fd978b78`), tag `v0.3.0-rc.4`.
  `v0.3.0-rc.3` and `dsh-progress-reporter-0.3.0-rc.3.tgz` preserved untouched.
* Real-model Desktop acceptance (2026-12-14, USTC TokenWorks 0.3.1 Desktop): **PASS**.
  14m54s live run; context injected, bundled `long-running-task` skill loaded, 7
  incremental visible Chinese progress updates + final report, covering anomaly
  diagnosis, `base` metrics, `sft601` transition, `PermissionError` + recovery, and
  completion without fabrication or unnecessary confirmation pauses.
* Pre-publish hygiene: sanitized personal home paths and private session UUID in
  `docs/`; fixed `tools/simulate-long-task.sh` (`sft601` loop unreachable bug; `tools/`
  is excluded from npm tarball so `dsh-progress-reporter-0.3.0-rc.4.tgz` is unchanged);
  updated `docs/release-steps.md` for `0.3.0-rc.4`.
