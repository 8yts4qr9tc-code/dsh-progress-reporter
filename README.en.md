# DSH Progress Reporter

[中文](README.md)

Adds Codex-style progress communication to long-running DeepSeek Harness tasks: updates follow elapsed time and meaningful work states, never a mechanical tool-call count.

Target client: **USTC TokenWorks 0.3.1 (bundled DSH 0.3.0-rc.1)**. The package declares `engines.dsh = "0.3.0-rc.1"`; DSH's install compatibility check rejects any other runtime version.

## Features

- Seeds a short reporting policy when a new session starts: state the plan before complex work, and send 1-3 sentences after meaningful phases, blockers, plan changes, or long silence.
- Requests a progress update at the next safe pre-step boundary after about 60 seconds without visible assistant text. Consecutive silence backs off 60 → 120 → 240 seconds, at most 3 forced reminders per user turn.
- Treats only official `agent/assistant-stream` `text-delta` chunks and non-empty text blocks in final `assistant/message` events as user-visible text; reasoning and tool arguments never reset the silence timer.
- Checks the persisted history before seeding a resumed session, so the policy is not injected twice. After compaction folds the policy away, the very next pre-step (inside the same request) restores it, without an extra model step.
- Excludes subagents by default to avoid noisy concurrent updates.
- Runs locally with no network calls, storage, credentials, or API keys, and never starts an LLM request on its own.

The plugin checks derived history at agent creation and adds a context notice to an admitted step. A committed policy survives resume. Compaction can trigger a replacement on the next request.

## Install 0.3.0-local.1

In TokenWorks open Plugins → Add plugin → Install third-party plugin. Paste the absolute path of `dsh-progress-reporter-0.3.0-local.1.tgz`. Check the version, enable it and restart if prompted. Keep the local archive. On a compatibility warning stop and check the bundled runtime. Remove the package in Plugins to roll back to the unmodified host. The previous package requires its original runtime.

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


## Limits

A blocking call cannot report until it returns. Use bash with `run_in_background: true` where available. Check the returned job with bounded `job_output` reads. Notices consume context and normal polling and replies can incur model charges. Goal continuations share the current reminder budget while the agent lives. Reloading resets in-memory counters. The host can persist notices. The plugin has no separate storage or network client.

Desktop UI and live model adherence remain unverified. Run `npm test` for local checks.

## License

MIT
