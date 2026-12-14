# rc.2 test report

Date: 2026-12-14 (Asia/Shanghai). Machine: this user's Mac.
Host under test: USTC TokenWorks 0.3.1, bundled DSH 0.3.0-rc.1, Cordis 4.2.0,
Node v24.21.0 (Electron Node used for the packaged-plugin install check).

## 1. Unit and regression tests

Command: `npm test` in `/Users/linlinlin/projects/dsh-progress-reporter-v0.3`.

```
tests 71
pass 71
fail 0
```

Composition:

- `test/progress-reporter.test.js` — the 34 rc.1 cases, modernised where the rc.2
  contract is intentionally different (bucket instead of the per-turn cap, policy
  version 2, lazy state vs disposal). No case was deleted to hide a regression;
  the same file still covers reject/abort passthrough, the empty-step guard,
  subagent exclusion, stream text detection, disposal and legacy policy dedupe.
- `test/rc2-behavior.test.js` — 37 cases:
  - budget: initial capacity, fractional refill, capacity clamp, empty budget,
    commit-only spending, dropped proposal free, duplicate commit, lost event
    reconciliation, clock rollback, legacy `maxRemindersPerTurn` (no cap by
    default, hard cap with `legacyReminderCap: true`), new-task floor, 300 s
    floor cooldown, duplicate id gets nothing, resume/clear/compaction start
    empty and a repeated resume grants nothing, zero capacity denies the floor,
    a user message without a stable id never earns the floor;
  - virtual timelines: 36 minutes (≥ 6 reminders, gap ≤ 320 s) and 2 hours
    (≥ 20 reminders, gap ≤ 360 s) with no permanent stop;
  - correlation: uncommitted ≠ ignored, committed-but-unknown, only-tool-call
    response, frame from another step leaves the window open, a commit alone never
    escalates, UNKNOWN (`assistant/attempt`) never escalates, failed/aborted/
    abandoned attempts never escalate, duplicate end events count once, text of
    another step never confirms, Level 1 → Level 2 only after two reliably
    correlated text-free responses, reset after visible text;
  - text and tool steps: reasoning/tool call/tool result/`time-context`/blank or
    punctuation, control fragments and whitespace do not reset silence; a short
    Chinese line, `OOM` and `601 112/500` do; accelerator
    before the interval but never before `minReportIntervalSeconds`, never past an
    empty budget;
  - lifecycle: duplicate user id, same text new id, compaction restores the policy
    once, waterfall extension fields preserved, `{kind:"reject"}` untouched,
    aborted signal, disposed agent never resurrected, lazy state for an agent that
    never saw `agent/created`, subagent exclusion;
  - diagnostics: silent when disabled, whitelist only, bounded buffer, 40 lines
    per minute, no user/assistant text leakage, `hashId` stability.

Virtual-clock tests use a replaced `Date.now`; no real waiting is performed.

## 2. Real host runtime: install, load and behaviour

### 2.1 Install into an isolated profile

The production profile was not touched. An isolated `HOME`/`DSH_HOME` was used:

```
ISO=$(mktemp -d)
HOME=$ISO DSH_HOME=$ISO/.dsh \
  ELECTRON_RUN_AS_NODE=1 "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" \
  "/Applications/USTC TokenWorks.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  plugin --profile rc3 add dsh-progress-reporter-0.3.0-rc.3.tgz --offline
```

Result: `+ dsh-progress-reporter 0.3.0-rc.3`, installed through pnpm 11.28.5 with no
version exemption and no compatibility rejection (the only notice was the usual
generic peer-dependency warning). `plugin list` reports
`dsh-progress-reporter@0.3.0-rc.3`. `--dump-config` shows the installed rc.2
defaults composed into the profile (bucket 3 / refill 300 / maxBackoff 300 /
accelerator 6 / diagnostics off).

Running the packaged suite inside the installed package
(`node --test test/*.test.js` in
`$ISO/.dsh/profiles/rc3/node_modules/dsh-progress-reporter`): **71 tests, 71 pass**.

### 2.2 Load and behaviour in the real host runtime

`tools/host-runtime-check.mjs` boots the installed plugin inside the **real Cordis
4.2.0 runtime** from the app bundle (read-only, through Electron's Node) and
drives it with host-shaped events on a virtual clock:

```
ELECTRON_RUN_AS_NODE=1 "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" \
  tools/host-runtime-check.mjs <installed lib/index.js> [minutes]
```

Observed (default rc.2 configuration):

```
plugin progress-reporter loaded into real cordis, active=true
step 1 proposals: policy,user
checkpoints in 36 min: 8
times (s): 60, 180, 420, 720, 1020, 1320, 1620, 1920
max gap (s): 300
levels: 1,1,1,1,1,1,1,1
diagnostics lines: 0
OK

checkpoints in 120 min: 25
max gap (s): 300
OK
```

This is the core acceptance target reproduced in the real runtime rather than a
mock: after the first three reminders the plugin keeps producing checkpoints for at
least two hours, the silence gap never exceeds the 300 s cap, escalation reaches
Level 2 only after repeated unanswered checkpoints, and diagnostics stay silent
while `debugTrace` is off.

Limitation of this check: it verifies the plugin container and the host event
contracts, not a live model. Whether a real model then writes visible text is
model behaviour (section 4).

### 2.3 Behaviour after the review fix round

The response state machine was corrected after the first candidate was reviewed:

- `commitCheckpoint()` no longer raises the confirmed-unanswered count. A commit
  only spends a token, advances the backoff counter and opens an awaiting window.
- The count rises only for a response correlated to the same turn/step whose
  stream settles as `committed` + `assistant/message` with no meaningful text.
- `assistant/attempt` payloads are `{turn, step, stream}` with no success flag, so
  that settlement is recorded as UNKNOWN and never as a confirmed ignore.
- Text detection now requires at least one letter or digit, so `。`, `!`, `...`,
  control fragments and whitespace no longer reset silence, while `OOM`,
  `评测完成` and `601 112/500` do.
- Text from another turn/step no longer confirms the awaiting checkpoint.
- `resume` / `clear` / `compaction` start with an empty bucket; the new-task floor
  is clamped by `reminderBucketCapacity` and requires a stable `message.id`.

Because the runtime check drives no model responses at all, its checkpoints now
report `levels: 1,1,1,1,1,1,1,1` for 36 minutes (all Level 1) — escalation needs
real response evidence, which Phase I's live-model run would provide. The 120-minute
run stays at Level 1 for the same reason and still produces 25 checkpoints with a
300 s maximum gap.

## 3. Real session evidence for the original failure (read-only)

Session `session-0ba6238b-6849-45e8-8f49-283e9fa2369e` (Clinical, 2026-12-10 →
2026-12-14), turn 106: 16:22:37 → 16:58:45 local = 2168 s, 18 model steps, 17 tool
calls, one visible assistant text of 553 characters at step 18, **zero
progress-reporter notices**. The five notices that do exist in that session are the
policy at 13:55:58 and checkpoints at 13:58:04, 14:08:15, 15:20:49, 15:22:54;
nothing at all from turn 104 (16:03) onward. Turn 106 began with a real direct user
message at step 1, which under rc.1 would have reset the per-turn counter — so the
per-turn cap cannot explain the silence, while a missing per-agent state can and
does.

## 4. Comparison experiment (Phase I)

NOT VERIFIED. The A/B/C real-model comparison (plugin off / rc.1 / rc.2 over the
simulated Base→601 training scenario) requires an authenticated model session in an
isolated profile. A headless run in the isolated profile
(`dsh --profile rc2 -p "reply with the single word: ok"`) started but produced no
output within 90 s and was cancelled by timeout (exit 124): the isolated profile has
no model credentials. What could not be completed on this machine:

- automating a live model turn inside an isolated profile without the user's GUI
  and without exporting credentials;
- therefore no real assistant text cadence, no token accounting and no milestone
  coverage figure can be reported for rc.2.

The simulation script and the manual steps are provided instead (section 5). Every
number above that comes from unit tests is labelled as such; nothing here claims a
model behaviour that was not observed.

## 5. Manual acceptance checklist (Desktop, user's production profile)

1. Keep the current production plugin as-is until acceptance; it is
   `dsh-progress-reporter@0.3.0-local.1`.
2. Install the candidate into a scratch profile first (see `docs/release-steps.md`)
   and confirm DSH starts with no plugin error.
3. On the real profile, replace the plugin with
   `dsh-progress-reporter-0.3.0-rc.3.tgz`, restart TokenWorks, open a **new**
   session in a long-task project (not a resumed one).
4. Run a task expected to take more than ~10 minutes with real work between tool
   calls (a training/evaluation job or a long build).
5. Observe, and record with timestamps:
   - the first visible progress update and the silence gap before it (target
     ≤ 6–8 minutes when safe boundaries exist);
   - whether updates cluster around real milestones rather than a fixed timer;
   - whether any update interrupts or breaks the task;
   - after `reminderBucketCapacity` reminders, whether updates keep coming later
     (bucket refill) instead of stopping permanently;
   - a session resumed from the sidebar: exactly one policy notice, no duplicate;
   - `/compact` in a long session: policy restored once, no duplication.
6. Rollback: reinstall `0.3.0-local.1` (or the rc.1 tarball), restart, and confirm
   the plugin loads again. Uninstalling the plugin also works: `plugin --profile
   desktop remove dsh-progress-reporter`.

## 6. Review fix table (0.3.0-rc.2 → 0.3.0-rc.3)

| Report item | Defect reproduced | Fix in this build | Test |
| --- | --- | --- | --- |
| P1-1 commit counted as ignored response | three commits without any response event escalated to Level 2; UNKNOWN history did the same | `commitCheckpoint()` only spends a token / opens the awaiting window; only `committed` + `assistant/message` correlated to the same turn+step with no meaningful text raises `consecutiveUnanswered`; `assistant/attempt`, failures, retries, aborts and duplicates record UNKNOWN | `a committed checkpoint alone never raises…`, `UNKNOWN delivery is never counted…`, `failed, aborted and abandoned attempts…`, `a duplicate end event never counts twice`, `escalation needs two reliably correlated…` |
| P1-2 punctuation counted as text | `。` and `!` reset silence | `isMeaningfulText()` requires at least one letter or digit (no length gate) | `punctuation and control fragments never count…`, `short Chinese, short English and bare metrics all count…` |
| P1-2 cross-step text confirmed the wrong checkpoint | delayed text of another step closed the awaiting window | `noteVisibleText(…, origin)` compares turn/step; only matching text (or no pending window) clears `awaiting` | `text from another step never confirms…` |
| P2 resume minted a token | consume, then resume before the natural refill → new reminder | `resume`/`clear`/`compaction` start with an empty bucket | `resume never mints a fresh budget…` |
| P2 floor could exceed capacity / id-less message earned budget | `reminderBucketCapacity: 0` still granted a floor; an id-less user message refreshed budget | floor clamped by capacity (0 disables) and gated on a stable `message.id` | `a zero-capacity bucket denies the new-task floor`, `a user message without a stable id never earns the floor` |
| Docs overstated evidence | README/CHANGELOG described 61 tests, a permanent 3-per-turn cap, and (in one draft) claimed the hot-reload trigger was proven | counts updated to 71, per-turn cap statements removed, confirmed source defect separated from the unproven hot-reload trigger, install artifact renamed to rc.3 | manual doc review |

Manifest consistency: `package.json` `dsh.disclosure` declares `network: []`,
`apiKeys: []`, `retention: "none"`; the diagnostics implementation only emits
through the host logger and writes no file, opens no port and issues no request, so
the declaration matches the code. The host logger's own retention stays unknown
and is listed as a limit.

## 7. Known limits recorded

- Desktop rendering of committed text was not observed offline (NOT VERIFIED).
- The host logger's retention behaviour for `debugTrace` is unknown.
- A single blocking tool call cannot emit new visible text; the plugin deliberately
  does not interrupt tool execution.
- Real-model compliance with the Level 1/Level 2 wording remains unverified until
  the manual acceptance above is done.
