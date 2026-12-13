# Review Report — dsh-progress-reporter 0.2.2-local.1

Two review passes were run by subagents with independent contexts (read-only, no
code edits). Both verified against the extracted app.asar 0.2.2-rc.5 sources, the
git diff, and executed evidence — not against the implementing agent's claims.

- **Reviewer A** (full review, `docs/review-a.md`): verdict **CONDITIONAL PASS**,
  no P0/P1, four P3 findings plus one P2 checksum/documentation mismatch.
- **Reviewer B** (targeted re-review of the fix commit `b287c14` only, per the
  wrap-up instruction to skip a second full pass): verdict
  **accept-with-notes**, no regression.

## Reviewer A findings and disposition

| ID | Severity | Location | Cause | Impact | Fix | Repro | Status |
|---|---|---|---|---|---|---|---|
| A-P2-1 | P2 | `docs/progress.md:51-52` | Recorded tarball sha256 `2a21a9e5…d1ab` from an earlier build; the artifact was rebuilt afterwards | A reader comparing hashes sees a mismatch and distrusts the artifact | Record the final hash once, and pin it in one place | `shasum -a 256 dsh-progress-reporter-0.2.2-local.1.tgz` vs the note | **Closed** (final hash `3f623a6b…215c` recorded in `docs/test-report.md` and `docs/progress.md`) |
| A-P3-1 | P3 | `lib/index.js:234` | Skill body was read and registered even with `enabled:false` | A disabled plugin still contributed a skill and a file read | Gate the read and the registration on `config.enabled` | Install with `enabled:false`, start a session, check `/` palette | **Closed** in `b287c14`; Reviewer B confirmed (`lib/index.js:234-246`, test `test/progress-reporter.test.js:148-158`) |
| A-P3-2 | P3 | `package.json:62-66`, `README.md:83`, `README.en.md:81` | `disclosure.permissions` did not mention the bundled SKILL.md read | Permission disclosure was incomplete | List the read explicitly | Inspect `dsh.disclosure.permissions` | **Closed** |
| A-P3-3 | P3 | `README.md:18`, `README.en.md:18` | Text implied all notices use the pre-step boundary, but the startup policy uses `agent.inject()` | Wrong mental model for debugging | Describe both boundaries | `git show HEAD:README.md \| sed -n '18p'` | **Closed**; Reviewer B found a follow-up wording slip at line 14, fixed in `ce4f422`'s successor |
| A-P3-4 | P3 | `test/progress-reporter.test.js` | Deferred `ctx.inject`, the `assistant/message` fallback and the disabled path were untested | Regressions in those paths would stay green | Add three tests | `npm test` | **Closed** (18 → 21 tests) |

## Reviewer B notes and disposition

| ID | Severity | Location | Cause | Impact | Fix | Repro | Status |
|---|---|---|---|---|---|---|---|
| B-N1 | P3 | `README.md:14`, `README.en.md:14` | Said the post-compaction policy is restored at "the next request's pre-step", while line 66 and the code say the *same* pre-step | Contradictory documentation | Align the wording | `git show <commit>:README.md \| sed -n '14p;66p'` | **Closed** (both READMEs now say "the same pre-step inside the same request") |
| B-N2 | P4 | `test/progress-reporter.test.js:148-158` | The disabled-path test asserts zero registrations but not the absence of the file read | An eager-read refactor could pass unnoticed | Spy/inject the reader, or assert via a temp filesystem | Refactor `embeddedSkillBody` to read eagerly, run `npm test` | **Accepted as a known coverage gap** (documented, not blocking) |
| B-N3 | P3 | `docs/review-a.md` | Committed as written when the tree was dirty: claims "18/18" and "HEAD `5188b33` does not contain these changes" | Stale, self-contradictory document | Add a post-hoc status note | `head -8 docs/review-a.md` | **Closed** (status note prepended) |

## Regression checks performed by Reviewer B

- Deferred `ctx.inject` with `enabled:true` registers exactly once; the skill body
  is captured before the injection, so no skip and no double registration.
- `config.enabled` gating is consistent: listeners, skill read/registration and
  the pre-step entry are all behind it; the policy-restore branch inherits the
  gate from its only writer.
- No top-level `readFileSync`; the read happens inside `apply()` only.
- `npm test`: 21/21 pass.

## Verdict

No P0, no P1, no open functional P2. Remaining items are P3/P4 documentation and
coverage gaps, all recorded above. Compatibility with USTC TokenWorks 0.2.207 /
DSH 0.2.2-rc.5 is **verified at the plugin/API level on an isolated profile** but
must not be called "confirmed" until the human Desktop checklist in
`docs/manual-acceptance.md` passes.
