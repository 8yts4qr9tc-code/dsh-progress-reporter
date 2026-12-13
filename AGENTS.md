# AGENTS.md — dsh-progress-reporter (USTC TokenWorks)

## Project

A DeepSeek Harness plugin that adds time-based, milestone-oriented progress
reporting to long-running agent sessions. One supported host:

| Item | Verified value |
| --- | --- |
| App | USTC TokenWorks 0.3.1 (Info.plist `CFBundleShortVersionString`) |
| Bundled DSH | 0.3.0-rc.1 |
| Cordis | 4.2.0 |
| Node / npm | v24.21.0 / 11.19.0 |
| macOS | 27.2.1 |
| Release branch | `local/tokenworks-progress-v0.3.0` |
| Release version | `0.3.0-rc.1` |
| Upstream | `https://github.com/baiyuscc13724-max/dsh-progress-reporter` |

Official API reference is only the source inside
`/Applications/USTC TokenWorks.app/Contents/Resources/app.asar/dsh/`.
The 0.2.2 line (`v0.2.2-local.1`) targets TokenWorks 0.2.207 / DSH 0.2.2-rc.5 and
must not be mixed with this one.

## Absolute rules

1. Never modify `/Applications/USTC TokenWorks.app`, its `app.asar`, or official sources.
2. Never bypass the plugin compatibility check or grant a version exemption.
3. Never install into, modify, or restart the user's production profile without
   explicit approval. Real install tests use an isolated `HOME`/`DSH_HOME`.
4. Never commit API keys, tokens, passwords, `.env` files, session logs, or
   credential-bearing output. Do not read unrelated user config for testing.
5. No extra LLM request for progress reporting. No fabricated progress,
   percentages, metrics, ETA, or messages. No hidden reasoning exposed.
6. No new runtime dependency, daemon, database, or network service.
7. No `git push`, no GitHub Release, no npm publish without explicit user approval.
8. Keep diffs small and reviewable; never `git add -A` blindly.

## Verification discipline

- Source beats claims. Every host API used is cited by file and line from the
  app-bundled DSH 0.3.0-rc.1 sources.
- Unit tests use a controllable clock; never `sleep` in tests.
- "Verified" means executed on this machine and recorded; everything else is
  `NOT VERIFIED`, including GUI rendering and live model behaviour.
- Each phase ends with a commit, a `docs/progress.md` entry, and updated evidence.

## Commands

```sh
npm test                                     # 34 cases, no dependencies needed
node --check lib/index.js
npm pack                                     # builds the tarball (gitignored)
ELECTRON_RUN_AS_NODE=1 \
  "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" \
  "/Applications/USTC TokenWorks.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  plugin --profile <isolated> add <tgz> --offline
```

## Docs protocol

- `docs/progress.md` — short rolling log per phase (date, phase, evidence, next).
- `docs/test-report.md` — executed evidence only: command, output counts, limits.
- `docs/release-plan.md` — release checklist and defect list.
- `docs/release-audit.md` — independent reviewer findings, P0–P3, final verdict.
- `docs/manual-acceptance.md` — steps only a human on the Desktop can execute.
- `docs/audit-report.md` — previous independent audit of the 0.2.2 line, kept verbatim.
- `CHANGELOG.md` — released behaviour only.

## Definition of done

Candidate tarball + SHA256, install/uninstall steps, unit + real-host evidence,
reviewer report with no open P0/P1, manual acceptance checklist, and an explicit
GO / CONDITIONAL GO / NO-GO decision. Production stays untouched until the user
accepts.
