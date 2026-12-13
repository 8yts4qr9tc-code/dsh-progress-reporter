# Test Report

Status: **NOT RUN** for v0.2.2-local.1. Populate only with executed evidence.

## Format

For every test: command, environment, expected, actual, result, limitation.

## Unit tests

- Baseline `npm test` at `e0be531`: 9/9 pass (mock ctx only; no host integration).
- v0.2.2-local.1, 2026-12-13: `npm test` on Node v24.21.0 → **17/17 pass**,
  ~50 ms. `node --check lib/index.js` clean. All tests use a mock ctx and a
  fake clock; categories: config clamp/disable, visible text vs reasoning vs
  tool deltas, silence boundary, 60/120/240 backoff, per-turn cap and reset,
  startup/resume/legacy-policy dedupe, compaction restore, reject/abort,
  waterfall field preservation, subagent isolation, concurrent sessions,
  disposed cleanup.
- `npm pack --dry-run`: tarball `dsh-progress-reporter-0.2.2-local.1.tgz`
  (files verified after adding `skills/`; sha256 recorded at release).

## Real host (USTC TokenWorks 0.2.207 / DSH 0.2.2-rc.5)

- **NOT RUN yet.** Plan: isolated profile on the USTC 0.2.2-rc.5 runtime,
  real install gate, plugin load, notice rendering, resume compaction, Goal and
  cancel regression. Anything not executed stays `NOT VERIFIED`.

## Long-task simulation

- Pending.

## Cost comparison

- Pending; report only counts obtainable from real logs, else state the limit.
