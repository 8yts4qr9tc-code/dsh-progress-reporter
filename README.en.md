# DSH Progress Reporter

[中文](README.md)

Adds Codex-style progress communication to long-running DeepSeek Harness tasks: updates follow elapsed time and meaningful work states, never a mechanical tool-call count.

Target client: **USTC TokenWorks 0.2.207 (bundled DSH 0.2.2-rc.5)**. The package declares `engines.dsh = "0.2.2-rc.5"`; DSH's install compatibility check rejects any other runtime version.

## Features

- Seeds a short reporting policy when a new session starts: state the plan before complex work, and send 1-3 sentences after meaningful phases, blockers, plan changes, or long silence.
- Requests a progress update at the next safe pre-step boundary after about 60 seconds without visible assistant text. Consecutive silence backs off 60 → 120 → 240 seconds, at most 3 forced reminders per user turn.
- Treats only official `agent/assistant-stream` `text-delta` chunks and non-empty text blocks in final `assistant/message` events as user-visible text; reasoning and tool arguments never reset the silence timer.
- Checks the persisted history before seeding a resumed session, so the policy is not injected twice. After compaction folds the policy away, the very next pre-step (inside the same request) restores it, without an extra model step.
- Excludes subagents by default to avoid noisy concurrent updates.
- Runs locally with no network calls, storage, credentials, or API keys, and never starts an LLM request on its own.

The plugin only delivers `progress-reporter` `notice` context messages. The startup policy enters the official next-step inbox of the next model request through `agent.inject()` at `agent/created`; progress checkpoints go through the `agent/pre-step` waterfall. It does not fabricate user or assistant messages, and it does not modify DeepSeek Harness core code. The policy notice renders as a collapsible injected-context row; checkpoint notices are model-facing context and some builds fold them away — the visible feedback is the model's reply.

## Install

This plugin is not installed by default with Harness Desktop.

In USTC TokenWorks Desktop, open **Settings → DSH Plugins**, install the local package, then restart the client.

For isolated local verification, install into a test profile only (`DSH_HOME` pointing at an isolated home):

```bash
dsh plugin --profile <profile> add /path/to/dsh-progress-reporter-0.2.2-local.1.tgz
```

Uninstall with `dsh plugin --profile <profile> remove dsh-progress-reporter`. The package also
ships a `long-running-task` skill registered through the public `ctx.skills.register()` API;
the host must provide the `skills` service (the USTC TokenWorks composition does).

## Configuration

Defaults live in `cordis.patch.yml`:

```yaml
config:
  enabled: true
  intervalSeconds: 60
  minReportIntervalSeconds: 30
  maxRemindersPerTurn: 3
  backoffMultiplier: 2
  includeSubagents: false
```

| Option | Meaning |
|---|---|
| `enabled` | Enable the plugin (default `true`) |
| `intervalSeconds` | First silence reminder; 15-3600 seconds, default 60 |
| `minReportIntervalSeconds` | Minimum gap between reminders; 5-3600 seconds, default 30 |
| `maxRemindersPerTurn` | Forced reminders per user turn; 1-10, default 3 |
| `backoffMultiplier` | Silence backoff factor; 1-4, default 2 |
| `includeSubagents` | Also remind subagents; default `false` |

Restart DSH after changing configuration.

## Verified (real host, DSH 0.2.2-rc.5)

Measured on an isolated DSH home and a separate profile; the production profile was never touched:

- The install compatibility gate passes, the plugin loads, and the policy renders as a context-injection row rather than a user message.
- 180-second background job: the model produced 4 interim updates derived from real `job_output` data.
- One blocking tool call (`sleep 100`): no fabricated mid-call progress; exactly one checkpoint was injected at the next step boundary.
- User cancellation: `turn/end` records `aborted/user`, and nothing is injected after the abort.
- Goal mode: 4 auto-continued rounds kept exactly 1 policy notice; the goal completion event was unaffected.
- Real `/compact`: the policy was re-injected exactly once afterwards, inside the same request (no extra LLM request).
- Subagents with `includeSubagents: false`: 0 plugin messages in the subagent session log.
- Uninstall leaves 0 residue; reinstall restores the policy.

## How it works

- `agent/created`: fires for new and resumed sessions. The plugin reads `session.deriveMessages()`; if the history already contains its policy message it does nothing, otherwise it queues one policy notice through `agent.inject()`.
- `agent/assistant-stream` / `session/event`: only non-empty `text-delta` chunks or `assistant/message` events with a non-empty text block count as visible output.
- `agent/pre-step`: after `next()`, the plugin appends its notice while preserving every other decision field. It never injects on `reject`, aborted signals, or the boundary where a turn is about to end without a model call.
- `session/event` `compaction/end`: records that the policy must be re-checked; the next pre-step restores it in the same request, so no extra LLM request is made.

## Limitations

- Checkpoints only happen at step boundaries. A single long model request or tool call is never interrupted, and the plugin does not fabricate mid-call progress.
- The update text is generated by the current model. A model that ignores instructions may be late; the plugin retries after the next backoff interval.
- Verified against DSH 0.2.2-rc.5 only. Unverified hosts, including 0.3.x, are rejected by `engines.dsh` and need separate adaptation.
- Token cost has three separate parts; do not conflate them:
  1. Model requests made by the plugin itself: **0**. It only appends text to the existing `agent/pre-step` request; it opens no request, polls nothing, and starts no timer.
  2. Context cost of plugin notices: the policy notice is ~761 characters (~250–300 tokens, once per session, cached afterwards) and each checkpoint notice is ~398 characters (~130–180 tokens, at most 3 per turn). A measured 9-step session used 1 policy plus 2 checkpoints.
  3. Cost of the long task itself: background-job polling (`job_output`) and model-written interim updates are ordinary conversation steps and bill as such; that volume is decided by the task and workflow, not added by this plugin.

## Privacy and security

- Network: none
- Cloud: none
- Credentials: none
- Persistence: none
- Permissions: read agent lifecycle and streaming text events; read its own bundled `skills/long-running-task/SKILL.md` at load and register it as a skill; inject model-facing context notices (progress policy and checkpoints)

## Development

```bash
npm test
```

## License

MIT
