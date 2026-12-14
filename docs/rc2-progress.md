# rc.2 progress index

Single source of truth for this round. One section per phase; each records what is
done, which clauses it satisfies, files touched, real test results, open problems and
the Git commit.

## Phase A — forensics and host contract (done)

* A1 baseline confirmed: source repo `dsh-progress-reporter-v0.3` at `be05ca4`
  (branch `local/tokenworks-progress-v0.3.0`), rc.1 tarball SHA256 matches
  `e2d3f7b3…35f0ae`, 34 unit tests, engines/peerDeps as declared.
* A2 real-session forensics: the failing turn is turn 106,
  `2026-12-14 16:22:37 → 16:58:45` (2168 s, 18 steps, 17 tool calls, 1 text of 553
  chars, **0** plugin notices). The plugin went silent from turn 104 (16:03) onward;
  the last notice was `15:22:54`.
* A3 host contract verified from the extracted 0.3.0-rc.1 sources: pre-step notices are
  appended before `buildRequest()` and reach the same step's request with no
  `source.kind` filtering; `agent/created` fires once per agent; `AgentRegistry`
  exposes `get()`/`list()`; assistant-stream frames carry `turn`/`step`/`attemptId`;
  the empty-step guard matches the core's own `installModelSelection`.
* A4 verdict: **Case A + Case B** — plugin-local lifecycle bug plus an independent
  budget/backoff defect. No host-architecture blocker.
* A5 output: `docs/rc2-root-cause.md`.
* Files: `docs/rc2-root-cause.md`, `docs/rc2-progress.md`.
* Commit: Phase A snapshot.
* Open: whether the Desktop rendered committed text (NOT VERIFIED offline); whether the
  model complies once a reminder is actually delivered (Phase I).

## Phase B — redacted diagnostics (pending)

## Phase C — token bucket budget (pending)

## Phase D — backoff and response state machine (pending)

## Phase E — text detection, dedupe, policy versioning (pending)

## Phase F — policy and delivery (pending)

## Phase G — long-running skill (pending)

## Phase H — unit and regression tests (pending)

## Phase I — real host acceptance (pending)

## Phase J — review, freeze, package (pending)
