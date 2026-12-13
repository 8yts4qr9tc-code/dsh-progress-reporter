# Progress Log

## 2026-12-13 — Phase 0 complete

- Verified host: USTC TokenWorks 0.2.207, app.asar DSH 0.2.2-rc.5 (cordis 4.1.0),
  Node v24.21.0, npm 11.19.0, macOS 27.2.1.
- Confirmed the running host profile
  `~/Library/Application Support/tokenworks-desktop-harness/profiles/desktop`;
  plugin not installed there or in `~/.dsh/profiles/*`. Production untouched.
- Repo clean at `e0be531`; worktree `/Users/linlinlin/projects/dsh-progress-reporter-v0.2.2`,
  branch `local/tokenworks-progress-v0.2.2`.
- Audit report copied to `docs/audit-report.md`; 0.3.0-only findings marked obsolete.
- Plan, AGENTS.md, test/review docs created; baseline tag planned.

Next: Phase 1 — read 0.2.2 compat gate, manifest, lifecycle/history APIs, message
source and waterfall contract from the extracted app.asar sources.

## 2026-12-13 22:10 — Phase 1 + Phase 2 implemented (snapshot 3)

- `lib/index.js`: modern manifest/config, exact `engines.dsh` gate, dedupe on resume
  via `session.deriveMessages()`, `compaction/end` recheck, full `PreStepDecision`
  spread, reject/abort untouched, assistant-stream text-delta detection,
  60/120/240 backoff, max 3 reminders per turn, per-agent WeakMaps, disposed cleanup,
  subagent exclusion by default.
- `package.json` 0.2.2-local.1; `cordis.patch.yml` carries the new config keys;
  README/README.en/CHANGELOG/FORK-NOTES rewritten for 0.2.2-rc.5.
- Unit suite rewritten: 17/17 pass (`npm test`, Node 24.21.0, mock ctx only).
- Commit `a992d74`, tag `snapshot-3-compat`. Phase 1 and Phase 2 share one commit
  because the config surface and the waterfall handling landed together; noted as
  a deviation from the 7-snapshot plan.

## 2026-12-13 22:21 — Phase 3 research + skill

- Read 0.2.2 tool/job/skill packages from app.asar. No plugin-writable mid-tool
  status channel; `tools/*` are pre/post only, `agent/status` is host-owned.
- Native non-blocking path confirmed: `job_output` / `job_list` / `job_kill`
  plus persistent-bash background jobs; `job_list` shows a live progress line.
- Added `skills/long-running-task/SKILL.md` and one policy line pointing long
  commands at background jobs. Honest limitation retained for a single blocking
  tool call.
- Skill install roots verified in source; real loading still `NOT VERIFIED`.
- `npm test` 17/17 after the policy change.

## 2026-12-13 23:24 — real-host skill registration fix

- Found that the tarball `skills/` directory is not scanned; skill-catalog had
  18 entries without `long-running-task`.
- Registered the skill through `ctx.skills.register()` from a deferred
  `ctx.inject(["skills"], ...)` child plugin; probe overlay on a real boot shows
  `long-running-task` in `ctx.skills.list()`.
- `npm test` 18/18 (new registration test). Tarball rebuilt, sha256
  `2a21a9e5aed06fcff6930315cc110aeb4c1be483f00c783c8293e2c5ac33d1ab`.
