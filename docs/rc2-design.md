# rc.2 design

Status: implemented on branch `feat/progress-reporter-rc2`. Unit tests pass
(71/71 in 0.3.0-rc.3). Real-model behaviour remains NOT VERIFIED — see the test report.

## Scope

rc.2 fixes two independent defects found in rc.1 / 0.3.0-local.1:

1. **State was attached only to `agent/created`.** The host does not re-emit that
   event for a live agent when a plugin instance is replaced, so after a reload
   the plugin's `agent/pre-step` listener found no state and returned silently
   forever. This is the confirmed cause of the 36-minute unreported turn
   (`docs/rc2-root-cause.md`).
2. **A per-turn hard cap with unbounded backoff.** Even with state present, three
   committed reminders (or `maxRemindersPerTurn: 4` in the production profile)
   ended a turn's reminders permanently, and the exponential factor
   `backoffMultiplier ^ silentReminders` had no ceiling.

## Budget model

State carries a fractional `tokens` balance.

- capacity: `reminderBucketCapacity` (default 3)
- recovery: `reminderRefillSeconds` (default 300) per token
- spending: exactly one token per **committed** checkpoint

`refillBudget(state, config, now)` adds `elapsed / (reminderRefillSeconds * 1000)`,
clamps at the capacity, and only ever moves `lastRefillAt` forward, so a clock
rollback cannot mint tokens. Tokens are fractional, so the natural rate is
approximately `3600 / reminderRefillSeconds` per hour with an initial burst; it is
not a hard cap.

Proposals are free. `pendingCheckpoint` records the proposed notice id; the token
moves only when `session/event` shows that id committed, or when
`reconcileCheckpoint` finds it in `session.deriveMessages()`. A proposal whose
history is unreadable is treated conservatively as `unknown`: the token is charged
to prevent duplicate injection, but the outcome is never presented as confirmed
and never counted as a model-ignored reminder.

### New-task floor

When a genuinely new direct user message arrives (unseen `message.id`, bounded
64-id window, never content-derived), the plugin:

1. reconciles any pending checkpoint,
2. refills naturally,
3. if the balance is below one token and at least
   `NEW_TASK_FLOOR_COOLDOWN_MS` (300 s) has passed since the last floor, adds
   enough for exactly one token.

The floor is at most one token, at most once per 300 s, and it never resets the
natural rate. It is refused for duplicate message ids, plugin notices,
`time-context`, `agent-instructions`, Goal continuations, tool results, retries and
compaction. `agent/created` with source `resume`, `clear` or `compaction` starts
with `min(capacity, 1)` tokens so restarting cannot farm reminders.

## Backoff and the tool-step accelerator

`backoffDelayMs` = `min(max(base, maxBackoffSeconds * 1000), base * multiplier ^ min(silentReminders, 16))`
with `base = max(intervalSeconds, minReportIntervalSeconds) * 1000`. Default
60 → 120 → 240 → 300 s, then capped.

`evaluateReminder` returns `{ok, reason, silentMs, delayMs}` with reasons
`disabled`, `pending-checkpoint`, `legacy-cap`, `budget`, `interval`, `tool-steps`,
`cooldown`. The accelerator only applies while `silentReminders === 0`, after
`toolStepAccelerator` consecutive assistant messages that contain tool calls and no
text, and only once `minReportIntervalSeconds` has elapsed — so it can bring the
first reminder forward but can never bypass the budget, the floor interval or the
post-unanswered protection.

## Response state machine

`commitCheckpoint` records `awaiting {id, turn, step, level}`. The state is settled
by:

- `agent/assistant-stream` `end` frames (they carry `turn` and `step`, so a frame
  from a different step leaves the window open),
- `assistant/attempt` events (the stream settled without a message).

Outcomes: `answered` (visible text observed for that response), `unanswered`
(response settled with no visible text), `unknown` (delivery or identity not
provable). Only `unanswered` increments `consecutiveUnanswered`, and only from 2
does the wording escalate to Level 2. `unknown` never escalates and never counts as
a confirmed ignored reminder.

## Text detection and dedupe

Visible text is an `agent/assistant-stream` `text-delta` chunk with non-blank text,
or an `assistant/message` text block with non-blank text. Reasoning blocks, tool
calls, tool results, notices, whitespace and pure punctuation never reset silence.
There is no minimum length: a short line such as `Base评测完成` counts. Only bounded
state is kept (timestamps, counters, ids), never message text.

Dedupe uses the host `message.id`. Two identical texts with different ids are two
different tasks; a repeated delivery of the same id is not.

## Policy versioning

`createPolicyNotice` emits `policyVersion: 2`. `policyVersionOf` maps legacy
generic `plugin` policies to 0, rc.1 policies (purpose `policy` without a version)
to 1, and rc.2 policies to 2. `sessionHasPolicy(session, version)` answers true
only at or above the requested version, so:

- an old session gets the rc.2 policy exactly once on resume,
- a session that already has rc.2 is not re-injected,
- `compaction/end` marks the policy pending and it is restored exactly once.

## Lazy state and disposal

`stateFor(agent, reason)` creates state on demand for an agent that never produced
`agent/created`, marking `lazyCreated` and setting `policyPending` from the derived
history. This is the defence against a reload that misses live agents. A
`disposedAgents` WeakSet prevents lazy creation from resurrecting a disposed agent.

## Diagnostics

`debugTrace` (default off) with `debugMaxEvents` (default 200). Records are
one-line JSON with a fixed whitelist (`DEBUG_FIELDS`), identifiers hashed by
`hashId` (sha256, 12 hex characters), a bounded ring buffer, and a 40-line/minute
budget. Emission goes through the host logger (`debug`, else `info`), never
`warn`, never throws, and never writes a file, opens a port or issues a request.
No user text, assistant text, reasoning, tool arguments or credentials can be
recorded. The host logger's own retention is unknown and is documented as a limit.

## Injection position

Unchanged: `{...decision, messages: [...notices, ...decision.messages]}`. The host
appends every decision message as `user/message` and then builds that step's request
from `session.deriveMessages()`, so a notice is guaranteed to travel with the step
that carried it. Moving it into the tail for recency was rejected: no evidence
justified changing the position, and the tool-call chain must not be disturbed.

## Deliberate non-goals

No tool blocking, no `tool_choice` manipulation, no extra model responses, no
sidecar model, no host modification, no fabricated assistant messages, no
persistent log file, no new dependency, database or daemon.
