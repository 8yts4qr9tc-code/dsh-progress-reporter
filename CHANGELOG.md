# Changelog

## 0.3.0-rc.4 - 2026-12-14

Final independent audit and hardening build. `0.3.0-rc.3` (tag `v0.3.0-rc.3`,
`dsh-progress-reporter-0.3.0-rc.3.tgz`) is preserved untouched.

- **P1 Delivery vs. response evidence separation.** `awaiting.delivery`
  (`confirmed` vs. `unknown`) is now tracked independently from budget
  reservation. When `reconcileCheckpoint()` cannot read derived history, a token
  is still reserved conservatively as `unknown`, but a subsequent normally
  completed text-free response settles as `unknown` rather than `unanswered` and
  never escalates to Level 2. A late `session/event` `user/message` for that
  exact checkpoint ID can still upgrade `delivery` to `confirmed` without a
  second token charge.
- **P2 Host-exact response correlation.** Aligned with the app-bundled DSH
  0.3.0-rc.1 `dsh-agent-loop/lib/index.js` contract:
  - `start` frames carry `{attemptId, turn, step}` and bind `awaiting.attemptId`
    to the active attempt (re-bound on retry);
  - `chunk` frames carry `{attemptId}` only and match strictly by bound
    `attemptId`, so stale chunks from a failed attempt cannot answer a retry;
  - `end` frames carry no `turn`/`step` and follow the synchronous durable
    event, so settlement uses durable `session/event` `assistant/message`
    (requiring finite `turn` and `step`, and treating `interrupted: true` as
    `unknown`);
  - `assistant/attempt` clears only `attemptId` so a retried step can still
    settle, while advancing to a new step closes any unsettled window as
    `unknown`.
- **P2 Cross-lifecycle budget & state guards.**
  - Process-local `WeakMap` budget ledger keyed by live `agent` object preserves
    token balance, refill timestamp, silence clock, `floorAt`,
    `seenUserMessages`, and `pendingCheckpoint` across same-process plugin hot
    reloads (preventing reload token farming while keeping lazy creation for
    pre-existing agents).
  - Duplicate `agent/created` never overwrites existing live state.
  - `agent/disposed` unmaps `agentsBySession` only when the mapping still points
    to the disposed agent.
  - `seenUserMessages` is seeded from `session.deriveMessages()` on fresh
    creation/resume so replaying historical user IDs cannot claim the new-task
    floor.
  - Direct user messages without a stable `id` neither earn the budget floor nor
    repeatedly reset the silence timer (`createUserMessage` in `@deepseek-ai/dsh-llm`
    always assigns a stable `id`).
- **P2 Explicit silence semantics (`POLICY_VERSION = 3`).** Policy and Level 1 /
  Level 2 checkpoint wording explicitly distinguish a final-report request and a
  no-fixed-schedule request (neither implies silence) from an explicit user
  request for no interim updates (which is respected).
- **Tests:** 87 pass on Node v24.21.0 (34 legacy + 37 rc.2/rc.3 + 16 rc.4 audit
  cases), plus real Cordis 4.2.0 36 min / 120 min virtual-clock checks and
  isolated `DSH_HOME` offline install/load verification. Live-model acceptance
  and Desktop GUI rendering remain `NOT VERIFIED` offline.
- **Artifact:** `dsh-progress-reporter-0.3.0-rc.4.tgz`.

## 0.3.0-rc.3 - 2026-12-14

Correction build of the rc.2 line. `0.3.0-rc.2` (tag `v0.3.0-rc.2`,
`dsh-progress-reporter-0.3.0-rc.2.tgz`) was reviewed externally after release and
is left untouched; every behaviour described in the 0.3.0-rc.2 entry below still
applies. This build corrects three defects found in that review.

- **P1-1 Response accounting.** Committing a checkpoint no longer counts as a
  model-ignored response. `commitCheckpoint()` only spends a token, advances the
  backoff counter and opens an awaiting window; `consecutiveUnanswered` rises only
  when a response is correlated to the same turn/step **and** the stream settles as
  `committed` + `assistant/message` **and** no meaningful text of that response was
  seen. Failures, retries, aborts, `assistant/attempt` settlements (which carry no
  success flag) and unreadable history are recorded as UNKNOWN and never counted.
  Level 2 therefore needs two reliably correlated, normally completed, text-free
  responses.
- **P1-2 Text detection and correlation.** Progress text must contain at least one
  letter or digit, so `。`, `!`, `...`, `———`, whitespace and control fragments no
  longer reset silence, while `评测完成`, `OOM` and `601 112/500` still do (no length
  threshold was introduced). Visible text only closes the awaiting window when it
  belongs to the awaited turn/step; text from another step still updates the global
  silence clock but cannot confirm a pending checkpoint.
- **P2 Budget lifecycle.** `resume`, `clear` and `compaction` start with an empty
  bucket instead of one token, so repeated resume or hot reload cannot mint a
  reminder; lazy state creation (the rc.2 fix for a missed `agent/created`) keeps
  its one-token start but never a full bucket. The new-task floor is clamped by
  `reminderBucketCapacity` (0 disables it) and requires a stable `message.id`, so an
  id-less user message never earns budget.
- Tests: 71 pass (34 modernised legacy cases + 37 behaviour cases), including
  escalation-only-on-correlated-evidence, UNKNOWN/failed/aborted/duplicate end
  events, punctuation-only text, text from another step, resume budget, zero
  capacity and id-less user messages.
- Artifact: `dsh-progress-reporter-0.3.0-rc.3.tgz`.

## 0.3.0-rc.2 - 2026-12-14

Fixes the failure mode where an agent could run for tens of minutes with only
reasoning and tool calls and no user-visible progress text.

- **Token bucket budget.** `maxRemindersPerTurn` no longer ends a turn's
  reminders permanently. The bucket holds 3 tokens, refills one token per 300 s,
  and spends a token only when the host commits a checkpoint. The old hard cap is
  available only through the explicit `legacyReminderCap: true` opt-in.
- **New-task floor.** A real new user task tops the bucket up to exactly one token
  at most once per 300 s. Duplicate deliveries of the same `message.id`, plugin
  notices, `time-context`, Goal continuations, retries and compaction never earn
  it. Resume, clear and compaction start with an empty bucket: the derived
  history carries no per-notice timestamps, so the balance is not reconstructed
  and repeated resume can never mint a fresh budget.
- **Backoff ceiling.** Silence backoff is 60 → 120 → 240 → 300 s and then capped;
  a six-step `toolStepAccelerator` can bring the first reminder forward, never
  past the budget, the minimum interval or the post-unanswered protection.
- **Response state machine.** A checkpoint is committed (budget spent, window
  opened) and then settled separately. The confirmed-unanswered count rises only
  when a response is tied to the same turn/step **and** the stream reports
  `committed` + `assistant/message` **and** no meaningful text of that response
  was observed. Failures, retries, aborts, `assistant/attempt` settlements,
  unreadable history and unknown delivery never raise it, so Level 2 needs two
  reliably correlated text-free responses rather than three arbitrary commits.
- **Lazy per-agent state.** State is created on demand, so a plugin reload that
  does not re-emit `agent/created` for a live agent can no longer leave the plugin
  inert. Disposed agents are never resurrected.
- **Text and policy versioning.** Only real assistant text (`text-delta` chunks or
  text blocks containing a letter or digit) resets silence: reasoning, tool calls,
  tool results, notices, whitespace, control fragments and pure punctuation such
  as `。` or `!` do not, and no minimum length is applied, so `OOM`, `评测完成` and
  `601 112/500` all count. Text from another turn/step never confirms the pending
  checkpoint. Policies carry
  `policyVersion: 2`; legacy and rc.1 policies are upgraded exactly once, and
  compaction restores the current policy exactly once.
- **Redacted diagnostics.** `debugTrace` (default off) emits whitelisted, hashed,
  rate-limited JSON through the host logger; no user or assistant text, reasoning,
  tool arguments or credentials are recorded, and no file or network side channel
  is created.
- Tests: 71 pass (34 modernised legacy cases + 37 behaviour cases), including
  virtual 36-minute and 2-hour silences, budget exhaustion/refill, dropped
  proposals, unreadable history, correlation, duplicate end events, UNKNOWN
  handling, punctuation-only text, resume budget, zero capacity, id-less user
  messages, dedupe, compaction and waterfall passthrough.
- Artifact: `dsh-progress-reporter-0.3.0-rc.2.tgz` (first candidate, superseded by
  0.3.0-rc.3). The tag `v0.3.0-rc.2` and its artifact are immutable.

## 0.3.0-rc.1 - 2026-12-14

First release candidate for the public repository.

- Checkpoint accounting is commit-driven: a pre-step only proposes, the budget
  advances when the host commits the notice (or the derived log confirms it).
  Cancelled or dropped proposals are retried without spending the per-turn cap.
- Policy and checkpoint each have one bounded, diagnosable path: skill loading and
  registration failures log one warning through `ctx.logger` and never throw.
- `npm test` fails loudly when no test file is present instead of reporting
  `tests 0` success; the tarball now ships `test/`, so `npm test` inside the
  installed package runs the real suite (34 cases).
- Added GitHub Actions CI (Node 22 and 24, unit tests, pack listing).
- README.md and README.en.md rewritten: problem, features, install, verified
  host record, configuration semantics, internals, limitations, FAQ, upstream
  attribution.
- Artifact: `dsh-progress-reporter-0.3.0-rc.1.tgz` (hash in `SHA256SUMS`).

## 0.3.0-local.1 - 2026-12-14

- Target TokenWorks 0.3.1 with DSH 0.3.0-rc.1 and Cordis 4.2.0.
- Deliver policy on admitted steps, retry discarded proposals, ignore late events after disposal and leave filtered steps empty.
- Use host-managed background jobs and bounded incremental reads in the bundled skill.

## 0.2.2-local.1 - 2026-12-13

- Target USTC TokenWorks 0.2.207 / bundled DSH 0.2.2-rc.5 through `engines.dsh: "0.2.2-rc.5"`; remove the legacy `dsh.plugin` / `dsh.kind` manifest fields and keep `dsh.bundle.patch`.
- Declare exact host peer dependencies (`@deepseek-ai/dsh-agent`, `dsh-llm`, `dsh-session` = `0.2.2-rc.5`, cordis `^4.1.0`) only for documentation; the install gate reads `engines.dsh` alone.
- Preserve every `PreStepDecision` field (`...decision`) instead of rebuilding `{ kind, messages }`, and never inject after `reject` or an aborted signal.
- Deduplicate the progress policy on resume by scanning `session.deriveMessages()` before injecting; after `compaction/end`, restore a policy that the summary actually folded away inside the next pre-step.
- Detect real user-visible text from `agent/assistant-stream` `text-delta` chunks and final `assistant/message` text blocks; ignore reasoning and tool-call deltas.
- Ship `skills/long-running-task/SKILL.md` (background jobs, real log-derived state, no fabricated metrics) and name background jobs in the policy; a single blocking tool call still cannot emit mid-call progress in 0.2.2-rc.5.
- Register that skill through the public `ctx.skills.register()` API from a deferred `ctx.inject(["skills"], ...)` child plugin, because tarball `skills/` directories are not scanned; verified in a real host boot (`ctx.skills.list()` contains `long-running-task`).
- Back off consecutive silence checkpoints as 60 → 120 → 240 seconds, cap forced reminders at 3 per user turn, and reset the turn cap only on a real user message.
- Keep per-agent state in `WeakMap`s, clean it in `agent/disposed`, and exclude subagents by default.
- New `progress-reporter` message source kind with `form: 'notice'` and a bounded summary; legacy `plugin`-kind policies are still recognised.
- Rewrite the unit suite (21 tests) around controllable time, waterfall contract, lifecycle dedupe, compaction, concurrency, subagent isolation, disabled-plugin skill gating and the `assistant/message` visible-text fallback.
- When `enabled: false` the plugin no longer reads its bundled `skills/long-running-task/SKILL.md` and registers nothing, so a disabled plugin contributes no permissions.
- Disclose the bundled SKILL.md read in `dsh.disclosure.permissions` and in both READMEs.
- Document the two delivery boundaries explicitly: the startup policy goes through `agent.inject()` into the next-step inbox, checkpoints go through the `agent/pre-step` waterfall.
- Separate the three token-cost sources in the READMEs: 0 model requests from the plugin, ~250–300 tokens for the one-time policy notice, ~130–180 tokens per checkpoint; background-job polling and model-written updates are ordinary conversation steps, not plugin overhead.

## 0.2.1-local.1 - 2026-12-13

- Adapt the local branch to DSH 0.2.2-rc.5: move policy injection from the removed `agent/session-start` event to `agent/created`.

## 0.2.0 - 2026-08-18

- Replace the fixed tool-call threshold with Codex-style time and meaningful-state guidance.
- Ask agents to report meaningful phase completion, blockers, decisions, and upcoming lengthy work.
- Use a 60-second silence checkpoint at the next official step boundary.
- Remove step-count and tool-count configuration.

## 0.1.1 - 2026-08-18

- Remove runtime dependencies so desktop preinstallation is self-contained.

## 0.1.0 - 2026-08-18

- Add time-based and tool-call-based progress checkpoints.
- Reset silence tracking when visible assistant text appears.
- Exclude subagents by default.
- Add bounded configuration and bilingual documentation.
