# Pre-PR review: yt-ad-optimizer#29 Stop the executor tests from running forever when the executor loops

**Branch:** `yt-ad-optimizer-29-executor-loop-guard` vs `origin/main` (merge-base `96cfc63`, yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link and release 2.0.4 (#26))
**Reviewed at:** HEAD `d52e3cf` (yt-ad-optimizer#29 pre-PR review 1 closure table), clean working tree (0 uncommitted files, 0 untracked files), 1 file in re-check scope (`tests/executor.test.js`, +15 / −35 in fix commit `827d081`; +34 / −43 vs `96cfc63`)
**Delta under review:** Re-check of `docs/reviews/yt-ad-optimizer-29/pre-pr-review-1.md` (added at `537666f`, yt-ad-optimizer#29 pre-PR review 1); fix scope: `827d081` (yt-ad-optimizer#29 pre-PR review 1 finding 1: run the deletion test on the guarded fake Studio)
**Reviewed against:** `docs/reviews/yt-ad-optimizer-29/pre-pr-review-1.md` (Finding 1 and Remediation closure table), fix commit `827d081`, `tests/executor.test.js`, `lib/executor.js`, `docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js`
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Re-check fix surface | `DOC_AT=$(git log --diff-filter=A --format=%H -1 -- docs/reviews/yt-ad-optimizer-29/pre-pr-review-1.md)` (`537666f`) and `git log --reverse --format='%H %s' "$DOC_AT"..HEAD --grep "pre-PR review 1 finding"` | 1 fix commit (`827d081`), matching `pre-pr-review-1.md`'s Remediation table; `d52e3cf` only appended the closure table; 0 extension files changed |
| Finding 1 preserved repro | `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` | exit 0; all 4 loop mutations fail fast with `executor is looping` and exit cleanly (`insert-reclick-on-confirm-timeout` 77 ms, `insert-missed-rebaseline-on-resume` 84 ms, `delete-reclick-on-confirm-timeout` 77 ms, `waitForConfirmation-infinite-poll` 82 ms) |
| Full unit test suite | `node --test tests/*.test.js` | 63/63 pass across 8 files (13 suites; 6/6 in `tests/executor.test.js`, unchanged test count) |
| JS syntax check | `node --check` on `*.js`, `lib/*.js`, `tests/*.js` | all 20 JS files pass |
| Em-dashes in fix diff | `git show 827d081 -- tests/executor.test.js \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Parent vs HEAD regression check | Extracted `827d081^:tests/executor.test.js` into `mktemp -d` and ran `node --test` side by side against `HEAD` on unchanged `lib/executor.js` plus 3 executor mutations (`drop-manual-guard` at `lib/executor.js:358`, `unconfirmed-as-confirmed` at `lib/executor.js:401-405`, and `break-clickDelete` at `lib/executor.js:378`) | identical pass/fail outcomes on both sides: unchanged 6/6 pass; `drop-manual-guard` 5 pass / 1 fail (test 6); `unconfirmed-as-confirmed` 5 pass / 1 fail (test 6); `break-clickDelete` 4 pass / 2 fail (tests 1 and 6) |
| Complete fake-Studio coverage check | Read `tests/executor.test.js` in full (`1-267`) and `git show 827d081` | all 6 `it(...)` tests in `tests/executor.test.js` now route `getSnapshot` through `createFakeStudio` (`MAX_SNAPSHOT_READS = 1000`); `{ timeout: 5000 }` preserved on tests 2 and 6; `onProgress` `exec.stop()` hook preserved in test 6 |

**Overall:** Commit `827d081` cleanly closes Finding 1 (MEDIUM) from `pre-pr-review-1.md`: test 6 now uses the shared `createFakeStudio` helper with `setFailNextDeleteConfirm`, all four loop mutations in the preserved repro fail fast in 77-84 ms, and side-by-side parent-vs-HEAD checks confirm zero regressions across all 63 tests and existing red-check mutations. No new defects or regressions were introduced. The branch is ready to open a PR, with only the previously deferred LOW comment hygiene item (Finding 2 of `pre-pr-review-1.md`) remaining untouched.

## Prior-review closure
Re-checked `docs/reviews/yt-ad-optimizer-29/pre-pr-review-1.md` (2 findings total):
- **Fully fixed (1 of 2):** Finding 1 (MEDIUM, unguarded inline fake Studio in deletion test 6), closed by `827d081` (`yt-ad-optimizer#29 pre-PR review 1 finding 1: run the deletion test on the guarded fake Studio`). Proved by `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` exiting 0 with all 4 cases passing in under 90 ms, and by full inspection of `tests/executor.test.js`.
- **Partially fixed (0 of 2):** None.
- **Untouched / deferred (1 of 2):** Finding 2 (LOW, comment hygiene on `tests/executor.test.js:8`), explicitly deferred out of this remediation round per the closure table in `pre-pr-review-1.md`.

## Approach decisions
- **Bounding infinite executor loops in `tests/executor.test.js`:** count `deps.getSnapshot()` calls inside the shared `createFakeStudio` fake and throw after `MAX_SNAPSHOT_READS = 1000`, keeping `{ timeout: 5000 }` on confirmation-timeout tests as a backstop for non-spinning deadlocks. All 6 tests in `tests/executor.test.js` now share `createFakeStudio`, including test 6 via `setFailNextDeleteConfirm`.

## Confirmed Issues
None.

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **Difference in `clickDelete` slot-type filtering between the removed inline fake and `createFakeStudio` (`tests/executor.test.js:52-60`)** — The removed inline `clickDelete` matched by timestamp alone, while `createFakeStudio`'s `clickDelete` checks `s.type === 'manual'`. Side-by-side parent-vs-HEAD mutation testing proves test 6 still fails red if `lib/executor.js:358` drops its `candidate.type === 'manual'` guard (`assert.equal(studio.getDeleteClicks(), 0)` catches `2 !== 0`), and `revertLastRun` in test 1 continues to pass unchanged when `failNextDeleteConfirm` is `false`.

## Minor / nits
None.

## Test quality
Fix commit `827d081` adds 0 new tests, refactors test 6 onto the shared `createFakeStudio` helper, keeps all 63 unit tests passing across 8 files (6/6 in `tests/executor.test.js`, unchanged from `$BASE`), and preserves red-check coverage on manual-slot protection, unconfirmed-deletion handling, and `revertLastRun`.

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 63/63; `node --check` passes on all 20 JS files; `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` exits 0 (4/4); 0 extension files modified; 0 em-dashes in fix diff.
- **Commit hygiene:** Working tree was clean before this re-check. Commit `docs/reviews/yt-ad-optimizer-29/pre-pr-review-2.md` with subject `yt-ad-optimizer#29 pre-PR review 2` before opening the PR.
- **Likely reviewer asks:** None beyond confirming `node --test tests/*.test.js` passes 63/63 and `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` exits 0.

## Verdict
**Ready to open PR.** Finding 1 (MEDIUM) from `pre-pr-review-1.md` is closed with zero regressions, and no CRITICAL, HIGH, or MEDIUM findings remain open. Finding 2 (LOW comment hygiene on `tests/executor.test.js:8`) remains deferred from round 1 and does not block the PR.
