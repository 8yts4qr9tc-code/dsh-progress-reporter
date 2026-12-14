# rc.2 root cause (Phase A)

Scope: why the user received no assistant progress text during Clinical Phase 09E.3
(2026-12-14, ~36 minutes), and which host contracts rc.2 may rely on.

Evidence sources: the real session log
`$DSH_HOME/sessions/--Users-linlinlin-projects-Clinical--/session-0ba6238b-6849-45e8-8f49-283e9fa2369e/session.v4.jsonl.zstd`
(append-only zstd frames; decoded frame by frame, 21 345 events), the installed
production build `profiles/desktop/node_modules/dsh-progress-reporter@0.3.0-local.1`,
and the host packages extracted read-only from `app.asar` (`dsh-agent`,
`dsh-agent-loop`, `dsh-session`, `dsh-hmr`, `dsh-plugin-manager`).

## 1. CONFIRMED — what the user actually experienced

* Turn 106 of that session ran `2026-12-14 16:22:37 → 16:58:45` local time = **2168 s
  (36.1 min)**, 18 steps, 17 tool calls, and produced **exactly one assistant text
  message (553 chars)** at the very end (`turn/end reason: completed`).
* That turn began with a direct `user/message` (`source.kind === "user"`, 209 chars)
  and contained **zero progress-reporter notices**.
* The whole session contains only five plugin notices: a policy at `13:55:58` and
  checkpoints at `13:58:04`, `14:08:15`, `15:20:49`, `15:22:54` (398 chars each).
* From turn 104 (`16:03:32`) onward the plugin produced nothing at all — turns 104,
  105, 106, 107, 108, 109, 110 all have `plugin = 0`, despite 13/8/18/6/2/2/8 steps and
  dozens of safe `agent/pre-step` boundaries.
* Therefore the 36-minute silence was **not** a case of "the model received reminders
  and ignored them", and not a case of "the UI failed to render text". No reminder was
  ever delivered in that turn.

## 2. CONFIRMED — the code path that silently disables the plugin

Installed `lib/index.js` (`apply`, 322 lines, identical logic in rc.1 apart from the
pending-checkpoint accounting):

```js
const states = new WeakMap();          // per-agent plugin state
ctx.on("agent/created", ({ agent }) => { ... states.set(agent, state); });
ctx.on("agent/disposed", ({ agent }) => { states.delete(agent); });
ctx.on("agent/pre-step", async (payload, next) => {
  const decision = await next();
  ...
  const state = states.get(agent);
  if (!state) return decision;         // <-- silent, permanent no-op
  ...
});
```

`agent/pre-step`, `agent/assistant-stream` and `session/event` all bail out when the
per-agent state is missing. The state is created **only** in `agent/created`.

Host contract: `@deepseek-ai/dsh-agent`'s `AgentRegistry` emits `agent/created` exactly
once per agent, at `announce()` (sources: fresh creation, resume, clear, compaction),
and keeps live agents in its own map (`get(id)`, `list()`). Reloading a *plugin* does
not re-emit `agent/created` for agents that are already live — the plugin is simply
re-created, with an empty `WeakMap`, while the existing agent keeps running.

So any plugin re-instantiation after an agent already exists leaves that agent without
progress reporting for the rest of the host process's life, with no log line, no error,
and no user-visible symptom other than the silence the feature exists to prevent.

## 3. HYPOTHESIS (strong) — how the state was lost at ~15:25

* The TokenWorks process never restarted: pid 5403 started `2026-12-14 14:05:52` and is
  still the same process (`dsh-desktop-host` pid 5413 likewise).
* At `15:25` the plugin manager ran `pnpm remove dsh-timeline` (`operation-8rPMAO`),
  which rewrote `profiles/desktop/package.json` (mtime `15:25`) and therefore the
  ordered `dsh.profile.bundles` list.
* `dsh-hmr` recomposes the profile when that ordered bundle list changes, and replaces
  the affected plugins through ordinary Loader entry updates. `dsh-plugin-manager`
  calls exactly that path (`reload()` → `hmr.reconcileProfile()`).
* The plugin's skill stayed visible in the session's skill catalog because the new
  instance registers the same skill again — the absence of a catalog change is
  therefore consistent with a reload, not evidence against one.
* Timeline fit: last plugin output `15:22:54` (turn 103), operation `15:25`, first
  plugin-free turn `16:03:32`. Nothing else happened in between.

Status: HYPOTHESIS, because the host writes no plugin-lifecycle log
(`~/Library/Logs/词元工坊/tokenworks-host.log` ends at the 14:06 boot), so the reload
itself is not directly observable after the fact. rc.2 must not depend on it being
true: the fix must make the plugin self-healing for *any* missed `agent/created`.

## 4. CONFIRMED — secondary design defect (independent of §2)

`shouldRequestProgress` returns `false` once
`state.remindersThisTurn >= config.maxRemindersPerTurn` (production: 4, rc.1 default 3),
and the counter only resets when a direct user message arrives. Backoff grows as
`max(interval, minReport) * backoffMultiplier ** silentReminders`, unbounded (after 6
unanswered reminders at ×2 with a 20 s base the wait is 21 min; after 10 it exceeds
5.7 h). So even with state intact, a single long turn can go permanently silent after
a handful of unmet reminders. That is the defect Phases C/D address with the token
bucket, capped backoff and two-level escalation.

## 5. CONFIRMED — host contracts rc.2 relies on

* **Notices are guaranteed to reach the very next request.** In
  `dsh-agent-loop/lib/index.js` `step(decision)` appends every `decision.messages`
  entry as a `user/message` *before* `buildRequest()` runs, and `buildRequest()` takes
  its payload from `session.deriveMessages()` with no `source.kind` filtering. A notice
  added by a pre-step listener is therefore in that same step's model request whenever
  the step runs, and a non-empty decision guarantees the step runs.
* **The empty-step guard is the host's own convention**: the core listener
  `installModelSelection` (`dsh-agent/lib/index.js:233-246`) uses the identical
  `if (decision.messages.length === 0 && (step === 1 || messages.length > 0)) return decision;`
  and the identical `{...decision, messages: [...]}` spread.
* **Response correlation is available**: `agent/assistant-stream` frames carry
  `{type:"start"|"chunk"|"end", attemptId, revision, turn, step}` with
  `attemptId = "<sessionId>:<attempt>"`; the terminal frame reports
  `outcome:{kind:"committed", eventType, seq}` where `eventType` is `assistant/message`
  on success and `assistant/attempt` when the stream settled without a message. Visible
  text is a `chunk` with `chunk.type === "text-delta"` and non-blank `chunk.text`.
* **Live agents are enumerable**: `ctx.inject(["agents"], …)` provides `get(id)` and
  `list()`, so a plugin can seed state for pre-existing agents, and lazy per-agent state
  creation covers every other ordering.

## 6. NOT VERIFIED

* Whether the Desktop UI rendered everything the host committed (no rendering evidence
  is available offline; text-bearing events exist in the log for other turns).
* Whether the model would have complied had a reminder actually been delivered during
  turn 106 — no reminder existed, so this says nothing about model compliance. That
  question can only be answered by Phase I.
* The exact reload trigger at 15:25 (see §3).

## 7. Verdict and rc.2 scope

Phase A circuit breaker: **Case A + Case B**. The blocking defect is a plugin-local
lifecycle bug (fixable with the public API, no host change), and the budget/backoff
design is independently defective. Proceed with Phases B–J. Primary rc.2 fixes:

1. **Lazy per-agent state** — never depend on `agent/created` alone; recover
   automatically after any plugin reload, without re-injecting a policy that already
   exists and without pretending the silence started earlier than it did.
2. **Token-bucket budget** replacing the permanent per-turn cap (Phase C), with capped
   backoff, tool-step accelerator and two-level escalation (Phase D).
3. **Redacted diagnostics** (Phase B) so the next incident is diagnosable from the
   session log instead of inferred.
4. Policy versioning, user-message dedupe and text detection hardening (Phase E/F),
   remote long-task skill guidance (Phase G), and the full test/real-host matrix
   (Phases H/I).
