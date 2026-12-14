# DSH Progress Reporter

[中文](README.md)

Codex-style progress communication for long-running DeepSeek Harness tasks: updates follow **elapsed time** and **meaningful work states**, never a mechanical tool-call count.

## 1. Problem it solves

DSH stays silent during long work. A build, a training run, or a chain of tool calls can take minutes while the transcript shows nothing, and the user cannot tell "stuck" from "working". Forcing a report every N tool calls is the opposite failure: routine steps get chopped into noise.

This plugin does one thing: at a safe step boundary it reminds the model to report, and gives it a policy worth following long-term. It never writes the report, never fabricates progress, and never starts an extra model request.

## 2. Features

- **One-time policy** seeded into the first admitted request of a session (plan, phases, blockers, plan changes, 1-3 sentences after long silence).
- **Silence checkpoints** after roughly 60 s without user-visible text, at the next step boundary; consecutive silence backs off 60 → 120 → 240 s, at most 3 forced reminders per user turn.
- **Real visible text only**: official `agent/assistant-stream` `text-delta` chunks and non-empty text blocks in `assistant/message` reset the timer; reasoning and tool arguments never do.
- **Resume dedupe**: derived history is checked before seeding a resumed session; if compaction folded the policy away it is restored inside the same pre-step request, with no extra model step.
- **Commit-driven accounting**: a proposed checkpoint consumes budget only when the host commits it to the session log (or the derived log confirms it); cancelled or dropped proposals are retried for free.
- **Main agents only by default**, so concurrent subagents do not flood the conversation.
- **Bundled `long-running-task` skill** teaching `run_in_background` plus `job_list`/`job_output` instead of guessing.
- **Fully local**: no network, no storage outside the session, no API keys, no LLM request of its own.

## 3. Install

Target client: **USTC TokenWorks 0.3.1 (bundled DSH 0.3.0-rc.1, Cordis 4.2.0)**.

1. Open Plugins → Add plugin → Install third-party plugin.
2. Paste the absolute path of `dsh-progress-reporter-0.3.0-rc.4.tgz`.
3. Check name/version, enable, restart when prompted.
4. The host enforces `engines.dsh = "0.3.0-rc.1"`; other runtimes are rejected. Do **not** grant a version exemption to bypass it.

Rollback: remove the package in Plugins and restart. No host files are modified.

## 4. Supported host and verification record

| Item | Value |
| --- | --- |
| Target host | TokenWorks 0.3.1 |
| Bundled DSH | 0.3.0-rc.1 |
| Cordis | 4.2.0 |
| Node | 22.19+ or 24+ (tested on 24.21.0) |
| Platform | macOS (arm64) |

Verified (executed, recorded in `docs/test-report.md`):

- 34/34 unit and contract tests (`npm test`, Node 24.21.0).
- Real plugin manager install of this tarball in an isolated HOME: compatibility gate passed without an exemption; `--dump-config` expands the six keys; `enabled:false` overlay applies; `remove` leaves no entry.
- `npm test` inside the installed package is also 34/34 (the tarball ships `test/`).

**Not verified**: Desktop UI rendering, live model cadence, resume/compaction on the production profile, hot unload. Those need the manual checklist in `docs/manual-acceptance.md`.

The old 0.2.2 line (tag `v0.2.2-local.1`) only supports TokenWorks 0.2.207 / DSH 0.2.2-rc.5. Do not mix them.

## 5. Configuration

Defaults live in `cordis.patch.yml`; restart DSH after changes:

```yaml
config:
  enabled: true
  intervalSeconds: 60
  minReportIntervalSeconds: 30
  backoffMultiplier: 2
  maxBackoffSeconds: 300
  reminderBucketCapacity: 3
  reminderRefillSeconds: 300
  toolStepAccelerator: 6
  includeSubagents: false
  debugTrace: false
  debugMaxEvents: 200
```

| Option | Meaning | Range / default |
| --- | --- | --- |
| `enabled` | Enable the plugin | `true` |
| `intervalSeconds` | First silence reminder | 15-3600, default 60 |
| `minReportIntervalSeconds` | Floor for the reminder gap | 5-3600, default 30 |
| `backoffMultiplier` | Silence backoff factor | 1-4, default 2 |
| `maxBackoffSeconds` | Backoff ceiling | 15-86400, default 300 |
| `reminderBucketCapacity` | How many reminders may burst | 0-20, default 3 |
| `reminderRefillSeconds` | Seconds per recovered token | 30-86400, default 300 |
| `toolStepAccelerator` | Text-free tool steps that allow an earlier reminder (0 disables) | 0-200, default 6 |
| `includeSubagents` | Also remind subagents | `false` |
| `debugTrace` | Emit redacted diagnostic JSON | `false` |
| `debugMaxEvents` | Diagnostic ring buffer size | 10-2000, default 200 |
| `legacyReminderCap` | Re-enable the old per-turn hard cap (migration only) | `false` |
| `maxRemindersPerTurn` | **Deprecated**; only used with `legacyReminderCap: true` | 1-10, default 3 |

Actual wait: `delay = min(maxBackoffSeconds, max(intervalSeconds, minReportIntervalSeconds) × backoffMultiplier ^ silentReminders)`.
How many reminders a turn can get is decided by the token bucket, not by a fixed schedule: three tokens at start, one token recovered every 300 s, and a token is spent only when the host really commits a checkpoint. "Twelve per hour" is therefore the natural recovery rate, not a hard cap; a genuinely new user task may add one token at most once per 300 s.

## 6. How it works

The plugin listens to public host events and never edits the host:

| Event | Role |
| --- | --- |
| `agent/created` | Record agent/session, inspect derived history for an existing policy, set the pending flag |
| `agent/pre-step` (waterfall) | Add the policy or checkpoint to an admitted request; untouched for `reject`, aborted, or filtered-to-empty steps; other `PreStepDecision` fields are preserved |
| `agent/assistant-stream` | Count only `text-delta` as visible text |
| `session/event` | Confirm notices really committed (`user/message`); reset silence on visible `assistant/message`; re-check the policy on `compaction/end` |
| `agent/disposed` | Drop per-agent memory |

Injected messages use `source.kind = progress-reporter` and `form = notice`, rendered as a collapsible context row, **not** a user bubble.

A checkpoint has three stages: **proposed** (placed in the decision) → **committed** (written to the session log, budget +1) → **answered** (visible text resets silence and backoff). Cancelled or dropped proposals are retried without spending budget.

## 7. Known limitations

- **No mid-call updates**: a single blocking tool call or model request cannot be interrupted. Use `run_in_background: true` with `job_output` polling.
- **Three reminders per turn**: with 60/120/240 backoff the forced reminders stop after roughly 7 minutes in one turn; after that the model has to follow the policy text itself.
- **Token cost**: about 250-300 tokens for the policy, 130-180 per checkpoint. The plugin adds no model requests; the replies it prompts are ordinary conversation cost.
- **Report content is the model's**: the plugin only controls timing and policy; quality and latency vary.
- **Exact version only**: `engines.dsh` is a pinned value; a host upgrade needs a new verified release.
- **Subagents excluded by default**: enabling them costs context and budget per subagent whose output may not even be user-visible.

## 8. FAQ

**Why is there no progress bar?**
The plugin ships no UI. It injects one context notice and asks the model to speak. Visibility depends on the model following the policy.

**Why was there no update during that long command?**
It ran inside a single tool call. Use `run_in_background`, or split it into shorter commands.

**Will it duplicate the policy after a restart?**
No. Derived history is checked at `agent/created`; a resumed session already has it. Only compaction that really removes it restores one copy inside the next request.

**What if the plugin is reloaded while an agent is running?**
The rc.1 / `0.3.0-local.1` build kept per-agent state only in a WeakMap seeded by `agent/created`, so a replaced plugin instance left a live agent without state and `agent/pre-step` returned early — a confirmed source defect that can explain a 0-notice turn (whether the original 15:25 incident was triggered by a hot reload has no direct host lifecycle log and remains an unverified hypothesis). rc.4 carries live budget and silence state across same-process reloads via a weakly keyed per-agent ledger (so reloads cannot mint tokens) and lazily initializes unseen pre-existing agents with one immediately available reminder (never a full bucket).

**Does it cost extra?**
It makes no model requests itself. The cost is the 1-3 sentences the model writes when prompted; how many reminders can happen is decided by the token bucket (natural recovery: one token every 300 s), not by a fixed per-turn count.

**Does it support other DSH versions?**
No. `engines.dsh = "0.3.0-rc.1"` and the install gate rejects other runtimes, so an unverified host cannot degrade silently.

**Can I turn it off?**
Yes: `enabled: false` or uninstall. After a restart it injects nothing and registers no skill.

## 9. Original project and thanks

- Original project: `dsh-progress-reporter` — <https://github.com/baiyuscc13724-max/dsh-progress-reporter>
- The original Codex-style design is the foundation of this plugin; the MIT license and copyright notice are kept in `LICENSE`.
- This repository is the local USTC TokenWorks 0.3.1 adaptation line (`0.3.0-rc.1`); it is not interchangeable with the upstream 0.1/0.2 lines.

## Development

```sh
npm test          # 34 cases, no dependencies to install
npm pack          # builds dsh-progress-reporter-0.3.0-rc.1.tgz
```

## License

MIT, see `LICENSE`.
