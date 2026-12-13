> **Post-hoc status note (added after the review was committed).** Reviewer A ran
> against an uncommitted working tree whose fixes later became commit `b287c14`.
> Therefore "HEAD `5188b33` does not contain these changes" was true at review
> time and is stale now, and the "18/18" figure predates the three tests added in
> that commit (`npm test` is **21/21** at delivery). A targeted re-review of those
> fixes was done separately by Reviewer B — see `docs/review-report.md`.

# Independent review A — dsh-progress-reporter 0.2.2-local.1

Target: HEAD `5188b33` (tag `snapshot-6-acceptance`), baseline `e0be531`, branch
`local/tokenworks-progress-v0.2.2`. Host: USTC TokenWorks 0.2.207, DSH
`0.2.2-rc.5`, Cordis 4.1.0, Node 24.21.0, macOS arm64.
Method: read `lib/index.js`, `test/progress-reporter.test.js`, docs, tarball,
installed profile, `/tmp/session-audit3.jsonl`, 0.2.2 sources in `/tmp/dsh022`,
`/tmp/dsh022x` and the app.asar extract; ran `npm test` and `node --check`.
No plugin or test file was modified. Only this file was written.

## Verdict: CONDITIONAL PASS

No P0/P1 found. Code, manifest, compatibility gate and isolated-host behavior
check out; 18/18 unit tests pass. Conditions: fix the stale candidate checksum
(P2-1) and complete the human Desktop acceptance checklist
(`docs/manual-acceptance.md`, status also `NOT RUN` in `docs/test-report.md:3`)
before calling the package production-ready. P3 items are optional cleanups.

Note (concurrent worktree edit, not by this reviewer): at review end the tree
had uncommitted changes to `lib/index.js`, `package.json` and `README.md` —
skill registration gated on `config.enabled`, permissions/disclosure expanded,
and the pre-step wording fixed. The reviewed candidate tarball and HEAD
`5188b33` do not contain these changes. If they are adopted, commit them,
rebuild the tarball, record the new checksum (also the P2-1 fix) and re-run the
packaging checks.

## Findings

| ID | Sev | Evidence | Cause / impact | Fix / repro |
|---|---|---|---|---|
| P2-1 | P2 | `docs/progress.md:51-52` records sha256 `2a21a9e5…d1ab`; actual tarball `dsh-progress-reporter-0.2.2-local.1.tgz` is `12a0d059…2efc` (mtime 23:28, untracked via `.gitignore:5`). `docs/manual-acceptance.md:4` says "sha256 见交付说明". | Candidate was rebuilt after the progress note (commit `5188b33` contains only `docs/manual-acceptance.md`, so the delivered artifact is not traceable to a commit or recorded build). Users/reviewers cannot verify the delivered bytes; the acceptance checklist pins the wrong digest. Files inside the tarball do match HEAD (see verified V10). | Rebuild once, record the actual sha in `progress.md` and the delivery notes, ideally commit a `SHA256SUMS` for the candidate. Repro: `shasum -a 256 dsh-progress-reporter-0.2.2-local.1.tgz` vs `sed -n 51,52p docs/progress.md`. |
| P3-1 | P3 | `lib/index.js:230-246` registers the skill unconditionally, before any `enabled` check. Probe with `apply(ctx,{enabled:false})` still calls `skills.register({name:"long-running-task",…})` and installs all five listeners; `README.md:52` defines `enabled` as "是否启用插件". | A disabled plugin still reads its packaged `SKILL.md` and contributes a model-facing skill. Contradicts the documented config semantics; low runtime risk. | Gate registration on `config.enabled` (a config change restarts DSH anyway) or document that the skill is contributed even when disabled. Repro: `node --input-type=module -e 'import apply from "./lib/index.js"; const h={}; const ctx={on:(n,f)=>{h[n]=f},inject:(ns,cb)=>{const s={register:x=>ctx.regs.push(x)};ns.includes("skills")?cb({skills:s}):cb({})},regs:[]}; apply(ctx,{enabled:false}); console.log(ctx.regs.map(r=>r.name))'` → `[ 'long-running-task' ]`. |
| P3-2 | P3 | `package.json:62-64` `disclosure.permissions` and `README.md:83` / `README.en.md:81` list only "read agent lifecycle events" + "inject model-facing progress notices". But `lib/index.js:9-10,137-144` reads the packaged `skills/long-running-task/SKILL.md` with `readFileSync` at load. | Incomplete local-permission disclosure (no network/credentials involved). Anyone auditing file access sees an undocumented read of the plugin's own package file. | Add "read its own bundled skill file at load" to the README privacy sections and `disclosure.permissions`. Repro: `grep -n "readFileSync" lib/index.js`; `sed -n 77,84p README.md`. |
| P3-3 | P3 | `README.md:18` / `README.en.md:18` say the plugin only queues notices "到官方 pre-step 边界". Startup policy actually goes through `agent.inject`/next-step inbox (`lib/index.js:257-263`); only checkpoints use the pre-step waterfall (`lib/index.js:295-330`). | Documentation imprecision; behavior itself is correct and verified in the session log. | Split the wording: policy once via the startup inbox, checkpoints at the next pre-step. Repro: read `README.md:14-18` against `lib/index.js:257-263,295-330`. |
| P3-4 | P3 | `test/progress-reporter.test.js:30-32` mock `ctx.inject` calls the callback synchronously (real Cordis defers until the `skills` service exists); `:148-158` disabled test does not assert skill registration; only `compaction/end` uses `session/event` (`:204,212`), never `assistant/message`; the skill test `:416-427` asserts the payload only. | Unit suite is mock-only and leaves integration-sensitive paths unexercised: deferred skill registration, the `assistant/message` silence fallback, disabled-skill behavior, `deriveMessages()` throwing. No false green, but coverage is narrower than the report implies. | Add a deferred-inject test (invoke callback on a later tick), an `assistant/message` fallback test, and a disabled-skill assertion. Repro: `grep -n "session/event\|enabled: false\|skills" test/progress-reporter.test.js`. |

## Verified with evidence

- V1 **Compatibility gate**: `dsh-app-boot/src/plugin-compatibility.ts:56-63` — when
  `engines.dsh` exists it alone decides (`peerDependencies` ignored);
  `semver.satisfies("0.2.2-rc.5","0.2.2-rc.5",{includePrerelease:true})` is true.
  Install gate `dsh-plugin-manager/src/operations.ts:516-535` only fails on
  unexempted unmet requirements; TokenWorks guard refuses only registry specs of
  protected packages, not a local tarball. Isolated install on the real 0.2.2-rc.5
  succeeded without exemption; the pinned range also correctly refuses 0.3.x.
  Peer ranges are exact `0.2.2-rc.5`/`^4.1.0`; no over-claim.
- V2 **Manifest**: `dsh-package-manifest/src/types.ts` `DshManifest` has no legacy
  `plugin`/`kind`; the package's `dsh {manifestVersion:1,bundle:{patch:"./cordis.patch.yml"}}`
  is valid; "not-bundle" applies only when `dsh.bundle` is absent. The patch is a
  single `- insert:` entry with the package name and config; `profile.ts:7-14`
  composes it, and the profile's `dsh.profile.bundles` carries the plugin.
- V3 **Event APIs and waterfall**: payloads match `dsh-agent/src/runtime-types.ts:291,300,351,400`
  (`agent/created` with `agent`/`source`/`signal`, `agent/disposed`, `agent/pre-step`
  waterfall with `{agent,messages,turn,step,signal,modelSelection}`,
  `agent/assistant-stream` with `{agent,frame}`; `dispatch.ts:40-60` injects `agent`
  into emits). `next()` is called exactly once and untouched on reject/abort;
  the spread preserves `startsRequestSeries`, `assembly`, `selection` and
  `toolSet` — verified by unit test and by the host idiom in
  `model-selection.ts:159-177`. Injected notices are valid `UserMessage`s
  (`id`/`role:'user'`/`content`/`source`), shape accepted by
  `dsh-llm/src/message.ts` and by real replay/resume.
- V4 **No duplicate injection / compaction**: real log has exactly one policy
  (seq 11, purpose `policy`) in five turns; turn 2 resume and turns 3–5 added no
  duplicate. Dedupe scans `session.deriveMessages()` at `agent/created` and after
  `compaction/end` (`lib/index.js:205-222,257-263,276-293`); `region.ts:209-242`
  commits the folded surface before appending `compaction/end`, so the ordering
  cannot re-inject a surviving policy. Legacy `kind:'plugin'` policies are
  recognized. Sessions predating install get one policy when their derived
  history lacks it (unit/source-verified; not live-tested before install), and
  "no skills/status" is not used for dedupe.
- V5 **Silence accounting**: stream chunks are accepted only for `type:'chunk'`
  text deltas carrying `text` (`dsh-llm/src/assistant-stream.ts:114-118,216`);
  reasoning/tool-call deltas are ignored. `assistant/message` fallback uses
  `hasVisibleAssistantText` and real log events have a `text` part. The plugin's
  own notices have `source.kind:'progress-reporter'`, are excluded by
  `isDirectUserMessage`, and do not reset silence or turn reminders. No
  double-count: stream resets silence, final message resets it again harmlessly.
- V6 **No timers/leaks/extra requests**: no `setTimeout`/`setInterval`, no
  network/HTTP imports, no log reads; `WeakMap`s for agents/sessions are cleaned
  on `agent/disposed`; listeners are Cordis-scoped. Real run: 7 assistant
  messages for 7 steps/5 turns, i.e. one model call per step; `agent/inject`
  queues next-step without waking, and the host loop breaks before the next
  pre-step when a turn ends with an empty inbox (`dsh-agent-loop/src/agent.ts:339-430`),
  so the plugin cannot create a request on its own.
- V7 **Real user-visible channel**: the notice is model-facing context. In the
  chat client, `input-message` treats `source.kind !== 'user'` as a context node
  (`contextMessage` kind `'context'`, `contextForm` `'notice'`, producer label
  `progress-reporter`); steering UI filters `kind==='user'`. No fabricated user
  bubble and no fabricated progress text: of 11 real-log `user/message` events,
  4 are real user messages, 3 are plugin notices (policy 761 chars, checkpoints
  398 chars), 1 is the tool-jobs notice and 3 are host context items; assistant
  text is the model's own.
- V8 **Security/privacy**: no network, credentials, environment reads, or
  unrelated log reads; only its own packaged `SKILL.md` (see P3-2). Disclosure
  declares offline, no keys, no retention.
- V9 **Tests**: `node --check` clean; `node --test` → tests 18, pass 18, fail 0
  (~49 ms). Tests genuinely cover normalization, startup dedupe, legacy policy,
  compaction ordering, reject/abort, backoff, per-turn cap, visible-text reset,
  own-notice non-reset, waterfall field preservation, subagents, concurrency and
  disposal. Gaps in P3-4.
- V10 **Packaging/git**: tarball has 8 files, and each file's sha equals
  `git show HEAD:<file>`; `lib/index.js` sha `4e2c3c3c…` in tarball and installed
  profile `node_modules/dsh-progress-reporter`; installed profile dependency and
  `dsh.profile.bundles` both present once. HEAD `5188b33` was clean when
  verified; the later uncommitted edits are noted above. Tags at the planned
  snapshots (`baseline/tokenworks-e0be531`, `snapshot-4-longtask`,
  `snapshot-5-fixes`, `snapshot-6-acceptance`); no secrets in tracked files.
- V11 **Docs vs behavior**: README config keys and defaults match
  `normalizeConfig`; rollback/uninstall instructions match the observed
  remove/reinstall (session with zero `progress-reporter`, then policy restored);
  `FORK-NOTES` compatibility claims match the gate source.

## NOT verified

- Desktop production-profile install and human visual acceptance (explicitly
  `NOT RUN` in `docs/test-report.md:3,124`; checklist unexecuted).
- Live `/compact` policy restore and live subagent isolation (unit/source only;
  no compaction or subagent occurred in the real session).
- Sessions that existed before install, and concurrent live sessions: dedupe and
  cross-session isolation are unit/source-verified only.
- Goal/cancel/tool-execution regression, 180 s-class task, failure/non-zero path.
- Skill **use** by the model in a live run; the real-host `ctx.skills.list()`
  claim rests on the report's probe and was not reproducible here (probe output
  not retained; probe overlay files exist under `/tmp` but no captured result).
- Visual confirmation of the context row: the rendering path was read in the
  minified `dsh-client-ui-chat/lib/client.js`, not observed in the GUI.
- Cost/cache figures in `docs/test-report.md` were not independently measured.
- Reproducibility of the delivered tarball: untracked artifact, and its sha is
  not the one recorded (P2-1).
