# Progress Log

## 2026-12-13 — Phase 0 complete

- Verified host: USTC TokenWorks 0.2.207, app.asar DSH 0.2.2-rc.5 (cordis 4.1.0),
  Node v24.21.0, npm 11.19.0, macOS 27.2.1.
- Confirmed the running host profile
  `~/Library/Application Support/tokenworks-desktop-harness/profiles/desktop`;
  plugin not installed there or in `~/.dsh/profiles/*`. Production untouched.
- Repo clean at `e0be531`; worktree `$HOME/projects/dsh-progress-reporter-v0.2.2`,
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

## 2026-12-13 23:39–00:20 — real-host verification round and freeze

Reviewer A returned CONDITIONAL PASS (no P0/P1; P2-1 checksum, P3-1..P3-4) and
its fixes landed as `b287c14` (21/21 unit tests). Then the required real-host
matrix was executed on the isolated home `/tmp/dsh-home-audit`:

- 180 s background job (`bf3b2daa`): 4 real interim updates, beats 30.011–30.018 s
  apart, no fabricated numbers.
- Blocking `sleep 100`: exactly one checkpoint at the first pre-step after the
  tool returned; no mid-call channel exists (documented limitation).
- Cancellation (`3c534b99`): `turn/end` `aborted/user`, 0 checkpoints, nothing
  injected after abort.
- Goal mode (`760a1e97`): 4 auto-continued rounds, single policy, goal completed.
- Real `/compact` on profile `headless-plain` (`b9ac3f97`): `compaction/start` →
  `compaction/summary` → `compaction/end`, policy restored exactly once inside
  the next pre-step, 3 plugin refs total.
- Subagent isolation (`5c2f255a` + subagent session): 0 plugin refs in the
  subagent log.
- Final tarball smoke (`1e3bbddb`): policy row + `FINAL-OK`, 1 policy notice.
- Cost: plugin adds 0 model requests; policy 761 chars once, checkpoint 398
  chars each (≤3/turn, backoff 60→120→240 s).

Reviewer B re-reviewed only `b287c14`: accept-with-notes, no regression; its
P3 wording slip in both READMEs was fixed. Documentation refreshed:
`docs/test-report.md` (real-host matrix, cost model, corrected install commands —
0.2.2-rc.5 has no `dsh plugin` subcommand), `docs/manual-acceptance.md`,
`docs/review-report.md`, both READMEs (verification matrix + three-part token
cost), `CHANGELOG.md`.

## 2026-12-14 — Release round 0.3.0-rc.1, Phase 0 (freeze)

- Verified host: TokenWorks `0.3.1`, bundled DSH `0.3.0-rc.1`, Cordis 4.2.0,
  Node `v24.21.0`, npm `11.19.0`, pnpm `11.28.5`, macOS 27.2.1.
- Real project = worktree `$HOME/projects/dsh-progress-reporter-v0.3`,
  branch `local/tokenworks-progress-v0.3.0`, clean at `d22e8df`, tag
  `v0.3.0-local.1`. The Documents clone still has the old 0.2.2 branch checked out;
  it is not the 0.3 source.
- Baseline artifact `dsh-progress-reporter-0.3.0-local.1.tgz`
  sha256 `952803b75469d837b181d08bda505c60dd961ad78bfde0b8710f89e0f508c269`;
  all 8 packaged files diff-identical to the worktree. Installed desktop copy has
  the same `lib/index.js` sha256 `efebe4db…afc4c`.
- Reproduced the external finding R1 locally: `npm test` inside the installed
  package prints `tests 0 / pass 0` and exits 0 because `node --test` finds no
  `test/` directory in the artifact.
- Opened `docs/release-plan.md` with the defect list (R1–R8) and phase checklist.
- No code, manifest or artifact changed in this phase; the usable version is
  untouched.

Next: Phase 1 — fix R1 (test script), R2 (checkpoint proposal/commit accounting),
R3 (skill diagnostics), with regression tests.

## 2026-12-14 — Release round 0.3.0-rc.1, Phase 1 (external-review fixes)

- **R1 test evidence.** `npm test` now runs `test/*.test.js` behind a shell guard;
  a checkout without tests exits 1 with an explicit message instead of reporting
  `tests 0` success. The tarball now ships `test/` (added to `files`), so running
  `npm test` inside the extracted artifact executes the real suite.
  Evidence: repo `npm test` → 34/34, exit 0; extracted
  `dsh-progress-reporter-0.3.0-local.1.tgz` → 34/34, exit 0; stripped copy
  (`/tmp/pkg-notest`, no `test/`) → exit 1 with the guard message.
- **R2 checkpoint accounting.** Counters are now commit-driven, matching the
  policy path: a pre-step only records `pendingCheckpoint = {id, at}`; the budget
  advances on the host's committed `user/message` for that id, or on
  reconciliation from `session.deriveMessages()` when that event was lost.
  A discarded proposal is retried without spending budget; duplicate commits do
  not double count; `shouldRequestProgress` never proposes while one is pending.
  Module docs describe the three stages: proposed → committed → answered.
- **R3 skill diagnostics.** `readSkillBody()` and `installSkill()` are exported;
  a missing body or a failing `inject`/`skills.register` logs one bounded warning
  through `ctx.logger?.warn?.()` and never throws into the host.
- Tests: 23 → **34** (7 checkpoint-accounting, 4 skill failure-mode). Four
  existing checkpoint tests were adapted to commit through `session/event`; no
  assertion was weakened.
- New artifact sha256 `9ea9143238ef92dde61aaedba1e3634b2a0c611d6e19059d186c0121de121c6a`
  (`lib/index.js` `80908b13…f1b1`). The previously frozen `0.3.0-local.1`
  artifact `952803b7…` is superseded but still on disk and in tag history.

Open notes for the reviewer:
1. Reconciliation uses the proposal time (`pending.at`) as `lastReminderAt` when
   the commit event never arrives; the normal path uses `event.time`.
2. Reconciliation matches the committed copy by the plugin-generated message id;
   the event path additionally requires plugin source kind + `purpose`.

## 2026-12-14 — Phase 2 (regression evidence)

- `npm test` 34/34 exit 0 (Node v24.21.0, ~51 ms); `node --check` exit 0;
  `package.json` parses. No timers, sleeps or network in the suite.
- Coverage matrix written into `docs/test-report.md` §2 for all 14 requested areas,
  each pointing at a named test or a real-host step; nothing is claimed that was
  not executed.
- Real plugin-manager cycle in isolated `HOME=/tmp/rel-home2` with the new artifact:
  install passes the compatibility gate, `npm test` inside the installed package is
  34/34, `--dump-config` shows the 6 config keys, an `enabled: false` overlay
  composes, `remove` deletes the entry (0 references afterwards).
- NOT VERIFIED in this round: GUI rendering, real-model cadence, live
  resume/compaction on the production profile, hot unload, single blocking call.

## 2026-12-14 — Phase 3 (real client: automated part + manual checklist)

- Automated, real host (app-bundled CLI, isolated `HOME`/`DSH_HOME`): install of
  the candidate tgz passes the compatibility gate without exemption; the installed
  copy runs `npm test` 34/34; `--dump-config` exposes the 6 config keys;
  `enabled:false` overlay composes; `remove` leaves 0 `progress-reporter` entries.
- GUI behaviour cannot be automated from this session: the web UI at
  `http://127.0.0.1:61015` answers `unauthorized` to the managed browser, so no
  rendering or real-model run is claimed. `docs/manual-acceptance.md` now carries
  the exact 5–10 minute, GPU-free task (five 60 s phases, `run_in_background` +
  `job_output`) and Pass/Fail table for checks A–F.

## 2026-12-14 — Phase 4 (release preparation)

- Version bumped to `0.3.0-rc.1` (`package.json`, `package-lock.json`); tarball
  rebuilt as `dsh-progress-reporter-0.3.0-rc.1.tgz`
  sha256 `e2d3f7b3cfaf90cc0f83035cf564011f9a767f48dc8c2d6f1fcc84d5ee35f0ae`;
  `SHA256SUMS` reduced to the one current artifact (older rows pointed at
  gitignored files that no longer exist).
- Artifact re-verified end to end: extracted `npm test` 34/34; real plugin-manager
  install in `/tmp/rc-home`; installed package `npm test` 34/34; `--dump-config`
  shows the six keys; `remove` leaves 0 references.
- README.md / README.en.md rewritten with the nine required sections (problem,
  features, install, verified host record, configuration, internals, limitations,
  FAQ, upstream attribution).
- CHANGELOG has the `0.3.0-rc.1` entry; AGENTS.md refreshed for TokenWorks 0.3.1 /
  DSH 0.3.0-rc.1; `.github/workflows/ci.yml` added (Node 22/24, tests, pack list).
- Publication hygiene: personal absolute paths in tracked docs rewritten to
  `$HOME`; no API keys/tokens/emails found in the working tree or in a
  `git rev-list --all` pattern scan. `docs/audit-report.md` carries a historical
  header; its findings target the 0.2.2 line.
- Note: the earlier local tarballs (`0.3.0-local.1` `952803b7…` and the superseded
  build `9ea91432…`, plus `0.2.2-local.1` `3f623a6b…`) were deleted by the rebuild
  step (`rm -f *.tgz`). They are gitignored and were never committed; rollback
  remains possible from tag `v0.3.0-local.1` or the installed plugin copy.
