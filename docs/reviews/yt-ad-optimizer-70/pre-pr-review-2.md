# Pre-PR review: yt-ad-optimizer#70 Remove tests that catch nothing and take the waste out of CI

**Branch:** `yt-ad-optimizer-70-trim-tests` vs `origin/main` (merge-base `71a72f3` — yt-ad-optimizer#67 Keep the Pause icon in place during a run (#68))
**Reviewed at:** HEAD `504bd1e` (`yt-ad-optimizer#70 Give one late waveform test its 20 minute video back`), clean working tree (0 uncommitted files, 0 untracked files), 14 files total vs `71a72f3`, +690 / −85
**Delta under review:** Re-check (`--recheck`) of `docs/reviews/yt-ad-optimizer-70/pre-pr-review-1.md` (added at `62aee80`, reviewed at `7f4a169`).
- **Fix commits matching `pre-PR review 1 finding` (and named in the closure table):** `bc22a77` (`yt-ad-optimizer#70 pre-PR review 1 finding 1: no test covered the Medium and Light target lists`, 2 files, +11 / −12: `tests/planner.test.js`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`).
- **Additional commit after `62aee80`:** `504bd1e` (`yt-ad-optimizer#70 Give one late waveform test its 20 minute video back`, 3 files, +227 / −214: `tests/late-waveform.test.js`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`, `docs/reviews/yt-ad-optimizer-70/pre-pr-review-1.md`), which appended the remediation closure table, restored a 20-minute video fixture for one late-waveform test found while closing Finding 1, and refreshed full-run mutation counts.
**Reviewed against:** `docs/reviews/yt-ad-optimizer-70/pre-pr-review-1.md` (including its Remediation table and Approach decisions), `docs/reviews/yt-ad-optimizer-70/repro/repro-1-medium-light-curves-uncovered.js`, `docs/reviews/yt-ad-optimizer-70/repro/repro-2-manifest-missing-file-on-disk.js`, commits `bc22a77` and `504bd1e`, and open PR `nick-vogel/yt-ad-optimizer#71`
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Re-check surface discovery | `DOC_AT=$(git log --diff-filter=A --format=%H -1 -- docs/reviews/yt-ad-optimizer-70/pre-pr-review-1.md)` (`62aee80`) and `git log --reverse --format='%H %s' "$DOC_AT"..HEAD --grep "pre-PR review 1 finding"` | Matched `bc22a77`, identical to the closure table in `pre-pr-review-1.md`; `504bd1e` also sits after `62aee80` and was checked for regressions |
| Finding 1 preserved repro (`CURVES.medium` / `CURVES.light`) | `node docs/reviews/yt-ad-optimizer-70/repro/repro-1-medium-light-curves-uncovered.js` | Exit 0: 4/4 breaks caught (`CURVES.light.anchorsSec` emptied, `CURVES.light.minGapSec` 90 -> 900, `CURVES.medium.anchorsSec` truncated, `CURVES.medium.minGapSec` 60 -> 180) |
| Finding 1 surface & alignment check | Inspected `git show bc22a77`, `git diff 71a72f3..HEAD -- tests/planner.test.js`, parsed `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`, and checked PR `#71` via `gh pr view 71` | `tests/planner.test.js:423-435` restores `'medium'` and `'light'` with `room tone` and removes the stale comment; `test-verdicts.md` parses cleanly (211 rows, 97 `good:`, 182 `keep`, 8 `trim`, 21 `delete`, 0 malformed); PR `#71` body updated to `21` removed / `190` remaining / `3,178` of `7,767` and notes deferred Finding 2 |
| Finding 2 preserved repro (deferred LOW) | `node docs/reviews/yt-ad-optimizer-70/repro/repro-2-manifest-missing-file-on-disk.js` | Exit 1 (2/2 missed), matching the closure table (`not fixed`, `deferred: this pass takes MEDIUM and higher`) |
| Full unit suite at HEAD (`504bd1e`) | `node --test tests/*.test.js` | 190/190 pass across 36 suites, 0 fail, 0 skipped (1.51 s) |
| Regression check on `bc22a77` vs parent (`62aee80`) | Extracted `62aee80:tests/planner.test.js` into `mktemp -d` and ran `node --test tests/planner.test.js` on both sides | Parent `62aee80`: 22/22 pass (335 ms); `HEAD`: 24/24 pass (458 ms); no existing test weakened or broken, 8 `digital zero`/`constant level` deletions preserved |
| Regression & coverage check on `504bd1e` vs parent (`bc22a77`) | Extracted `bc22a77:tests/late-waveform.test.js` into `mktemp -d`, ran `node --test tests/late-waveform.test.js`, and mutated `CURVES.aggressive.anchorsSec` entries `600`, `720`, `840`, `960` to `0` on both sides | Parent `bc22a77`: 24/24 pass (1038 ms), 4/4 anchor mutations missed; `HEAD`: 24/24 pass (1027 ms), 4/4 anchor mutations caught |
| CI JS syntax check | `git ls-files -z '*.js' \| xargs -0 -r node -e 'for (const file of process.argv.slice(1)) vm.compileFunction(fs.readFileSync(file, "utf8").replace(/^#!.*/, ""), [], { filename: file })'` | Exit 0 across all tracked `.js` files |
| Shipped files untouched & em-dash check on `62aee80..HEAD` | `git diff --name-status 62aee80..HEAD` and `grep -n $'\xe2\x80\x94'` on diff excluding `pre-pr-review-1.md` | 0 shipped files touched (only `tests/planner.test.js`, `tests/late-waveform.test.js`, `docs/reviews/yt-ad-optimizer-70/*`); 0 em-dashes added |
| SHA existence check | `git cat-file -t` on `71a72f3`, `ac04384`, `7f4a169`, `62aee80`, `bc22a77`, `504bd1e` | All 6 resolve as `commit` |

**Overall:** Finding 1 (MEDIUM) from `pre-pr-review-1.md` is fully closed by `bc22a77`, proved by execution against `repro-1-medium-light-curves-uncovered.js` and verified across `tests/planner.test.js`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`, and PR `#71`. Neither `bc22a77` nor the follow-on commit `504bd1e` introduces any regression; `504bd1e` additionally restores coverage for Aggressive anchors `600`, `720`, `840`, and `960` in `tests/late-waveform.test.js` without slowing the suite. Finding 2 (LOW) remains intentionally deferred and explicitly documented in PR `#71`.

## Prior-review closure
- **Fully fixed (1 of 2):**
  - **Finding 1 (MEDIUM)** — Closed by `bc22a77` (`yt-ad-optimizer#70 pre-PR review 1 finding 1: no test covered the Medium and Light target lists`). Restores `'medium'` and `'light'` with `room tone` in `tests/planner.test.js:423-435`, updates `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:119-130`, updates PR `#71`'s description (`21` removed / `190` remaining), and turns `repro-1-medium-light-curves-uncovered.js` green (4/4 breaks caught).
- **Partially fixed (0 of 2):** None.
- **Untouched / deferred (1 of 2):**
  - **Finding 2 (LOW)** — Explicitly deferred in `pre-pr-review-1.md`'s remediation table (`this pass takes MEDIUM and higher`) and documented as an open low-severity exception in PR `#71`'s description. Not a merge blocker.

## Approach decisions
- **Preserve one test per guide curve (`aggressive`, `medium`, `light`, `every_min`) in `tests/planner.test.js` using `room tone`:** carried forward from `pre-pr-review-1.md` and implemented verbatim by `bc22a77`.
- **Keep `tests/manifest.test.js` trimmed and add the on-disk existence check to `tests/package.test.js` (`ships every file the manifest and the popup load`):** carried forward from `pre-pr-review-1.md` for whenever Finding 2 (LOW) is addressed as a follow-up.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed
- **1. `bc22a77` (`tests/planner.test.js:423-435` and `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:119-130`)** — Matches the recorded Approach decision and recommended diff exactly, closes all 4 `CURVES.medium`/`CURVES.light` breaks in `repro-1-medium-light-curves-uncovered.js`, preserves the 8 deleted `digital zero`/`constant level` curve duplicates, and keeps `tests/planner.test.js` green (24/24 in 458 ms, parallel full suite 1.51 s).
- **2. `504bd1e` (`tests/late-waveform.test.js:14,340-346` and `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`)** — Restoring `TWENTY_MINUTES` (`1200000 ms`, `slots: 10`) for `draws no plan during a run when the waveform arrives for a Quiet Breaks run and for the waiting editor at once` keeps all 24 `tests/late-waveform.test.js` tests passing (1027 ms vs 1038 ms at `bc22a77`) while catching `-> 0` mutations on Aggressive anchors `600`, `720`, `840`, and `960` that `bc22a77` missed; the refreshed `test-verdicts.md` table has 211 well-formed rows matching the `182 keep / 8 trim / 21 delete` split.

## Minor / nits

None.

## Test quality
tests restored in re-check delta: 2 (`medium` and `light` `room tone` guide-curve tests in `tests/planner.test.js`, plus 1 fixture extended from 10 to 20 minutes in `tests/late-waveform.test.js`) · green against parent with targeted breaks injected: 0 (all 4 `CURVES.medium`/`CURVES.light` mutations in `repro-1-medium-light-curves-uncovered.js` and all 4 `CURVES.aggressive` anchor `-> 0` mutations for `600`/`720`/`840`/`960` fail at `HEAD`) · tautology shapes found: 0 · removal tests found: 0. Full suite passes 190/190 across 36 suites.

## Before opening the PR
- **CI readiness:** Green (`node --test tests/*.test.js`: 190/190 pass; CI single-process JS syntax check exits 0).
- **Commit hygiene:** Working tree was clean at `504bd1e` (`origin/yt-ad-optimizer-70-trim-tests`) before writing this review doc; PR `#71` is already open and points to `504bd1e`.
- **Likely reviewer asks:** None beyond confirming Finding 2 (LOW) is tracked as a follow-up ticket if desired, as already noted in PR `#71`.

## Verdict
**Ready to merge (ready with follow-up for deferred Finding 2, LOW).** Zero CRITICAL, HIGH, or MEDIUM findings remain: Finding 1 (MEDIUM) from `pre-pr-review-1.md` is proved closed by execution, and no regressions were introduced by `bc22a77` or `504bd1e`.
