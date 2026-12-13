# Release Plan — dsh-progress-reporter 0.3.0-rc.1

Status: **IN PROGRESS** (Phase 0 frozen 2026-12-14)

This file is the task list for the open-source release round. It is intentionally
checklist-shaped so each phase can be marked done only with recorded evidence.

## 1. Target

- Release version: `0.3.0-rc.1`
- Only supported host: USTC TokenWorks 0.3.1, bundled DSH `0.3.0-rc.1`, Cordis 4.2.0
- Compatibility range stays exact (`engines.dsh`, peerDependencies); this round does
  **not** widen it.

## 2. Frozen baseline (Phase 0, 2026-12-14)

| Item | Value |
| --- | --- |
| App | USTC TokenWorks `0.3.1` (Info.plist `CFBundleShortVersionString`) |
| Bundled DSH | `0.3.0-rc.1` (`dsh --version` via `ELECTRON_RUN_AS_NODE`) |
| Node / npm / pnpm | `v24.21.0` / `11.19.0` / `11.28.5` |
| macOS | 27.2.1 |
| Repository | `https://github.com/baiyuscc13724-max/dsh-progress-reporter.git` (`origin`) |
| Baseline branch | `local/tokenworks-progress-v0.3.0` |
| Baseline commit | `d22e8df` (`Freeze TokenWorks 0.3.1 candidate and document isolated verification`) |
| Baseline tag | `v0.3.0-local.1` |
| Baseline artifact | `dsh-progress-reporter-0.3.0-local.1.tgz`, sha256 `952803b75469d837b181d08bda505c60dd961ad78bfde0b8710f89e0f508c269` (local copy later removed by the rebuild; see progress log) |
| Source hash | `lib/index.js` sha256 `efebe4db97c5455d4666692fb0a47de04172f2c7bc79d198b10a2afb2d3afc4c` |
| Installed desktop copy | `~/Library/Application Support/tokenworks-desktop-harness/profiles/desktop/node_modules/dsh-progress-reporter`, version `0.3.0-local.1`, same `lib/index.js` hash |

Artifact ↔ source equality was checked by extracting the tarball and diffing all 8
packaged files against the worktree: all `same`.

### Workspace mapping (important)

| Path | Role |
| --- | --- |
| `$HOME/projects/dsh-progress-reporter-v0.3` | **Active development worktree** (this release is built here) |
| `$HOME/Documents/deepseek-harness/plugins/dsh-progress-reporter` | Primary clone; its checked-out branch is the old `local/dsh-0.2.2-rc.5` line (159-line implementation) — do not confuse it with the 0.3 code |
| `$HOME/projects/dsh-progress-reporter v0.3.0` | Session workspace; contains only `docs/audit-report.md` |

## 3. Defects in scope

| ID | Source | Finding | Planned fix |
| --- | --- | --- | --- |
| R1 | External review | `npm test` reports `tests 0` and exits 0 in the packaged artifact (`node --test` with no test dir) | DONE: guard script fails loudly without tests; artifact now ships `test/` so `npm test` runs the real suite |
| R2 | External review | Checkpoint counters (`lastReminderAt`, `remindersThisTurn`, `silentReminders`) are advanced when a notice is *proposed*, not when committed | DONE: proposal → commit accounting with log reconciliation, 7 regression tests |
| R3 | External review | `embeddedSkillBody()` / `skills.register()` fail silently | DONE: `readSkillBody`/`installSkill` warn via `ctx.logger` and never throw |
| R4 | Code review (this round) | `minReportIntervalSeconds` is `max(interval, minReport)` — dead config while ≤ interval | Decide: document exact semantics or remove; must not silently mislead |
| R5 | Code review (this round) | 3 reminders/turn + 60/120/240 backoff → silence after ~7 min in one turn | Document as known limitation; cover with a test so behavior is intentional |
| R6 | Code review (this round) | `AGENTS.md` still says app 0.2.207 / DSH 0.2.2-rc.5 and "do not use 0.3.0-rc.1" | DONE: refreshed for TokenWorks 0.3.1 / DSH 0.3.0-rc.1 |
| R7 | Code review (this round) | README says policy is injected "on session creation"; implementation injects on the first admitted pre-step | Correct wording in both READMEs |
| R8 | Release engineering | No `.github/workflows` CI; repo metadata unverified against the real remote | DONE: CI added; `repository`/`homepage`/`bugs` match `origin` |

## 4. Phase checklist

Release candidate artifact: `dsh-progress-reporter-0.3.0-rc.1.tgz`,
sha256 `e2d3f7b3cfaf90cc0f83035cf564011f9a767f48dc8c2d6f1fcc84d5ee35f0ae`.

- [x] **Phase 0** — freeze baseline, record versions, verify artifact == source, open this plan
- [x] **Phase 1** — fix R1–R3 (minimal diffs), add regression tests (34/34)
- [x] **Phase 2** — full regression run, record command + counts (34/34, real install cycle)
- [~] **Phase 3** — automated real-host install/compose/disable/remove done; GUI behaviour checklist issued for manual execution (`docs/manual-acceptance.md`)
- [x] **Phase 4** — README/CHANGELOG/CI/metadata/sensitive-data scan (rc.1 artifact `e2d3f7b3…`)
- [ ] **Phase 5** — independent Reviewer pass, fixes, re-review, `docs/release-audit.md`, GO/NO-GO

## 5. Release boundaries

- No `git push`, no GitHub Release, no npm publish without explicit user approval.
- Do not touch the production profile; any real install test uses an isolated
  `HOME`/`DSH_HOME`.
- No new runtime dependency; no change to the host compatibility range.
- Every phase ends with a commit and a `docs/progress.md` entry.

## 6. Open questions for the user

1. Keep the `local/tokenworks-progress-v0.3.0` branch name for the release, or rename
   to `release/0.3.0-rc.1` before publishing?
2. Should the packaged tarball be attached to the GitHub Release (artifact), and is
   npm publishing in scope for this round?
