# AGENTS.md — dsh-progress-reporter (USTC TokenWorks)

## Project

Optimize `dsh-progress-reporter` for the **only** target host: USTC TokenWorks
(词元工坊) on macOS.

| Item | Verified value |
| --- | --- |
| App version | 0.2.207 |
| Bundled DSH | 0.2.2-rc.5 (cordis 4.1.0) |
| Node / npm | v24.21.0 / 11.19.0 |
| macOS | 27.2.1 |
| Plugin repo (primary) | `/Users/linlinlin/Documents/deepseek-harness/plugins/dsh-progress-reporter` |
| Dev worktree | `/Users/linlinlin/projects/dsh-progress-reporter-v0.2.2` |
| Dev branch | `local/tokenworks-progress-v0.2.2` |
| Baseline commit | `e0be531` (v0.2.1-local.1) |
| Target version | `0.2.2-local.1` |

Official API reference is only the source inside
`/Applications/USTC TokenWorks.app/Contents/Resources/app.asar/dsh/`.
Do **not** use DeepSeek Harness 0.3.0-rc.1 as the target host.

## Absolute rules

1. Never modify `/Applications/USTC TokenWorks.app`, its `app.asar`, or the
   official sources.
2. Never bypass the plugin compatibility check or grant a version exemption.
3. Never install into, modify, or restart the user's production profile
   (`~/Library/Application Support/tokenworks-desktop-harness/profiles/desktop`)
   without explicit user approval. `~/.dsh/profiles/*` belongs to a different
   DSH installation (0.3.0-rc.1); leave it untouched.
4. Never store or commit API keys, tokens, SSH keys, passwords, `.env` files,
   full user session logs, or credential-bearing outputs. Don't read unrelated
   user config or credentials for testing.
5. No extra LLM request may be issued for progress reporting. No fabricated
   progress, percentages, metrics, ETA, user messages, or assistant messages.
   No hidden reasoning may be exposed.
6. No new runtime dependency, database, daemon, or network service.
7. Do not call Codex. No npm publish, no git push, no production overwrite.
8. Only `docs/` and plugin source/test files are edited. Keep commits small and
   reviewable; never `git add -A` blindly.

## Verification discipline

- Source beats claims. Every host API used must be cited by file and line from
  the extracted 0.2.2-rc.5 sources.
- Unit tests use a controllable clock; never `sleep` in tests.
- Real-host results are the only basis for "verified". Anything not executed on
  the actual 0.2.2-rc.5 runtime is `NOT VERIFIED`.
- Each milestone needs a commit (7 snapshots defined in
  `docs/implementation-plan.md`).
- Two independent Reviewer passes (subagent, separate context), findings in
  `docs/review-report.md`; Reviewer never edits code.

## Docs protocol

Keep `docs/progress.md` as a short rolling log (date, phase, evidence, next).
Keep `docs/test-report.md` strictly evidence-based (command, result, limits).
Keep `docs/review-report.md` with issues P0–P3, evidence, impact, fix, repro.
`docs/audit-report.md` is the previous independent audit, kept verbatim.
`CHANGELOG.md` records released behaviour only.

## Commands

```bash
node --check lib/index.js
node --test test/
node -e "JSON.parse(require('fs').readFileSync('package.json'))"
git diff --staged   # inspect before every commit
```

## Definition of done

Candidate tarball + SHA256, install/uninstall/rollback steps, unit + real-host
evidence, first-audit issue disposition table, Reviewer report, manual Desktop
acceptance checklist. No unresolved P0/P1. Production stays untouched until the
user explicitly accepts.
