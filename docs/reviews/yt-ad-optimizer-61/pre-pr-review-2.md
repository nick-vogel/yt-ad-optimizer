# Pre-PR review: yt-ad-optimizer#61 Make the plan when the waveform arrives late

**Branch:** `yt-ad-optimizer-61-late-waveform` vs `origin/main` (merge-base `88073ec59077ff58b86ade6990f03e6c7b8c7145`, `yt-ad-optimizer#51 Speed up quiet detection with the same result (#57)`)
**Reviewed at:** HEAD `cda60aa22bfbce23cae97b6e9ed91be250f7d62f` (`yt-ad-optimizer#61 pre-PR review 1 closure`), clean working tree (0 uncommitted files, 0 untracked files before this review doc), 5 files total vs `origin/main` (+865 / -5); re-check scope: 2 fix commits (`8e4cc9f18f5f9688e08d1c4aeeb5023797c90dd9`, `e5964e926ad90d77e1796768153aa79a6279c25d`), 3 files (`content.js`, `page-bridge.js`, `tests/late-waveform.test.js`, +71 / -5 across `d4cbfef..e5964e9`)
**Delta under review:** Re-check of `docs/reviews/yt-ad-optimizer-61/pre-pr-review-1.md` (added at `d4cbfef4950f4e078c3a3950b180df35fc01134f`, `yt-ad-optimizer#61 pre-PR review 1`; closure recorded at `cda60aa22bfbce23cae97b6e9ed91be250f7d62f`, `yt-ad-optimizer#61 pre-PR review 1 closure`), covering fix commits:
- `8e4cc9f18f5f9688e08d1c4aeeb5023797c90dd9` (`yt-ad-optimizer#61 pre-PR review 1 finding 1: Keep waiting for the waveform when a try fails for a passing reason`)
- `e5964e926ad90d77e1796768153aa79a6279c25d` (`yt-ad-optimizer#61 pre-PR review 1 finding 2: Check that the page was asked for the waveform before testing what stops it`)

**Reviewed against:** `docs/reviews/yt-ad-optimizer-61/pre-pr-review-1.md`, its preserved repro `docs/reviews/yt-ad-optimizer-61/repro/break-1-waveform-wait-tried-drops-late-plan.test.js`, parent commit `d4cbfef4950f4e078c3a3950b180df35fc01134f`, and merge-base `88073ec59077ff58b86ade6990f03e6c7b8c7145`
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass (`--recheck`)

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Re-check surface & closure-table parity | `DOC_AT=$(git log --diff-filter=A --format=%H -1 -- docs/reviews/yt-ad-optimizer-61/pre-pr-review-1.md)` (`d4cbfef`); `git log --reverse --format='%H %s' "$DOC_AT"..HEAD --grep "pre-PR review 1 finding"` | Exact match with `pre-pr-review-1.md` closure table: 2 fix commits (`8e4cc9f`, `e5964e9`) plus `cda60aa` updating `pre-pr-review-1.md`; Finding 3 (LOW) remains skipped as documented |
| JavaScript syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Full unit test suite at HEAD | `node --test tests/*.test.js` | Passed (179/179 across 34 suites, 0 failed, 0 skipped) |
| Finding 1 preserved repro (`8e4cc9f^` vs `HEAD`) | Ran `node --test docs/reviews/yt-ad-optimizer-61/repro/break-1-waveform-wait-tried-drops-late-plan.test.js` on `HEAD` and against `8e4cc9f^:content.js` + `8e4cc9f^:page-bridge.js` in `mktemp -d` | **Closed** (3/3 fail on `8e4cc9f^`, 3/3 pass on `HEAD`) |
| Finding 1 added regression tests on `8e4cc9f^` and mutations | Ran `HEAD:tests/late-waveform.test.js` in `mktemp -d` against `8e4cc9f^`, and against 3 mutants of `HEAD` (removing `waveformKey` `try/catch`, removing `{ unreadable: true }`, reverting `tried: !!built.unreadable`) | **Closed** (exact 4 new tests fail on `8e4cc9f^`; mutants fail 2/20, 2/20, and 4/20 respectively) |
| Finding 1 full trigger closure & fallback check | Executed custom harness in `mktemp -d` against `8e4cc9f^` and `HEAD` covering `snap.durationMs === 0` race during `tried: true` retry, throw inside `processChunk` (sample index 5), unreadable waveform already present on initial open (and recovery if removed before first tick), and old `8e4cc9f^:page-bridge.js` + `HEAD:content.js` fallback | **Closed** (`snap.durationMs === 0` race fails on `8e4cc9f^` and recovers on `HEAD`; `processChunk` throw sets `unreadable: true` and stops after 1 try; initial unreadable tries once, stops at tick 1, and recovers if removed before tick 1; old bridge fallback recovers cleanly) |
| Finding 2 base-checkout oracle (`$BASE` vs `HEAD`) | Replaced `content.js` and `page-bridge.js` in `mktemp -d` with `git show 88073ec:<file>` and ran `node --test <tmp>/tests/late-waveform.test.js` | **Closed** (20/20 fail red against `88073ec`, 0 pass; all 3 previously green guard tests now fail with `'nothing asked for the waveform'`; 20/20 pass on `HEAD`) |
| Regression check (`8e4cc9f^` vs `HEAD`) | Ran pre-fix `d4cbfef:tests/late-waveform.test.js` and `d4cbfef:tests/audio-analysis.test.js` against `HEAD` code, plus differential `8e4cc9f^` vs `HEAD` harness on immediate waveform, late 2 s waveform, missing waveform (3.5 s timeout), and missing duration (3.5 s timeout) | **No regressions** (30/30 pre-fix tests pass on `HEAD`; differential responses and button labels 100% identical across all 4 cases) |
| Finding 3 preserved repro status check | Ran `node --test docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js` on `HEAD` | Open as documented (fails; Finding 3 LOW was intentionally skipped in `pre-pr-review-1.md`) |
| Em-dash check on fix commits | `git diff d4cbfef..e5964e9 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Live YouTube Studio browser check (Chrome & Firefox) | Not run | Outside re-check scope and no live Studio session available (carried from `pre-pr-review-1.md` Needs Further Investigation A) |

**Overall:** Both Confirmed MEDIUM findings from `docs/reviews/yt-ad-optimizer-61/pre-pr-review-1.md` are fully closed and proved by execution, with zero regressions against `8e4cc9f^` (`d4cbfef`). Commit `8e4cc9f` propagates `{ unreadable: true }` from `page-bridge.js` (including `waveformKey` throws) through `fetchEnvelope` and `buildCurrentPlanDetailed` so transient missing-waveform, `snap.durationMs === 0`, hidden-tab timeout, and settings-change failures never permanently stop polling, and commit `e5964e9` strengthens the three guard tests so all 20 tests in `tests/late-waveform.test.js` fail red against `$BASE` (`88073ec`). Finding 3 (pre-existing LOW in `resetEditorSession`) remains untouched as a non-blocking follow-up per the prior closure table, and the branch is ready to open a PR with that follow-up noted.

## Prior-review closure

From `docs/reviews/yt-ad-optimizer-61/pre-pr-review-1.md`: **2 of 3 Confirmed findings fully fixed** (all 2 MEDIUM blockers closed), **0 partially fixed**, **1 untouched** (Finding 3 LOW, explicitly skipped in the prior closure table).

| Prior finding | Severity | Fix commit | Re-check verdict |
| --- | --- | --- | --- |
| 1. `waveformWait.tried` permanently stops waiting after a transient missing-waveform, hidden-tab timeout, or settings-change failure | MEDIUM | `8e4cc9f` (`yt-ad-optimizer#61 pre-PR review 1 finding 1: Keep waiting for the waveform when a try fails for a passing reason`) | **Closed** - `computeEnvelopeChunked` catches `waveformKey` throws and `handleEnvelope` returns `{ unreadable: true }` only on `computeEnvelopeChunked` errors; `content.js` sets `waveformWait.tried` from `!!built.unreadable`; preserved repro flips 3/3 fail (`8e4cc9f^`) to 3/3 pass (`HEAD`), all 4 new regression tests fail on `8e4cc9f^` and pass on `HEAD`, and `snap.durationMs === 0` race, `processChunk` throw, initial unreadable, and old-bridge fallback all hold |
| 2. Three new guard tests in `tests/late-waveform.test.js` pass unchanged against `$BASE` because they do not assert polling started | MEDIUM | `e5964e9` (`yt-ad-optimizer#61 pre-PR review 1 finding 2: Check that the page was asked for the waveform before testing what stops it`) | **Closed** - `assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform')` added to all 3 guard tests; `tests/late-waveform.test.js` now fails 20/20 red against `88073ec` and passes 20/20 on `HEAD` |
| 3. `resetEditorSession` advances `embeddedRefreshSeq` without cancelling an armed `embeddedRefreshTimer` | LOW (pre-existing, exposed) | skipped | **Untouched** - explicitly deferred in `pre-pr-review-1.md` closure table; preserved repro `docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js` still fails on `HEAD` as expected |

## Approach decisions
- Every try sets `waveformWait.tried` from the page bridge's structured `{ unreadable: true }` flag on `computeEnvelopeChunked` failure rather than copying `waveformWait.tried` or matching error text (honoured verbatim by `8e4cc9f`).
- Every stop-condition guard test in `tests/late-waveform.test.js` asserts `page.count('capabilities') > 0` before exercising the stop condition, matching sibling tests in the file (honoured verbatim by `e5964e9`).

## Confirmed Issues

None.

## Needs Further Investigation

### A. Live YouTube Studio verification in Chrome and Firefox - manual browser pass (carried from `pre-pr-review-1.md`, outside re-check scope)
`tests/late-waveform.test.js` runs against `tests/helpers/fake-dom.js` with a synthetic timer queue and cannot observe real YouTube Studio waveform/duration attachment timing or real browser background-tab clamping. Confirm manually in Chrome and Firefox on a live Studio mid-roll editor that a delayed waveform builds the plan once without redrawing the bar or inspector while waiting.

## Reviewed and Dismissed
- `content.js:1179, 1214` (other callers of `buildCurrentPlanDetailed`: `handlePreview` and `applyPlan`) - checked both callers; neither reads `built.unreadable` and both handle `!plan || !plan.ok` identically to `8e4cc9f^`.
- `page-bridge.js:436-447` (`done(false, msg, { unreadable: true })` serialization via `sendResponse`) - verified `sendResponse` passes `data` through JSON unchanged and `fetchEnvelope` guards `res && res.data && res.data.b64` before decoding, so `{ unreadable: true }` never takes the success path.
- `tests/late-waveform.test.js:56` (`addTimer` using `ms || (everyMs > 1 ? 1 : 0)` so `setTimeout(processChunk, 0)` defers to the next slow tick when `everyMs > 1`) - verified both `slowTimers(60000)` tests pass on `HEAD` and `still makes the plan when timers run once a minute` still passes on `8e4cc9f^`, while the new hidden-tab long-video test fails red on `8e4cc9f^` and passes on `HEAD`.
- `page-bridge.js:296-303, 391-395` and `content.js:680-687, 819, 1117` (regression differential check `8e4cc9f^` vs `HEAD`) - proved identical outputs across immediate waveform, late 2 s waveform, 3.5 s missing waveform, and 3.5 s missing duration; 30/30 pre-fix tests (`d4cbfef:tests/late-waveform.test.js` and `d4cbfef:tests/audio-analysis.test.js`) pass on `HEAD`; full suite passes 179/179.

## Minor / nits

None.

## Test quality
Re-check of commits `8e4cc9f` and `e5964e9` on `tests/late-waveform.test.js`: 4 regression tests added in `8e4cc9f` (all 4 fail red on `8e4cc9f^` and pass on `HEAD`, catching all 3 single-line mutations of `8e4cc9f`'s production changes), and 3 existing guard tests strengthened in `e5964e9`. All 20 tests in `tests/late-waveform.test.js` now fail red (20/20) against `$BASE` (`88073ec`), with 0 removal tests and 0 tautology shapes found.

## Before opening the PR
- **CI readiness:** Both `.github/workflows/ci.yml` steps pass on `HEAD` (`node --check` on every tracked `.js` file exits 0; `node --test tests/*.test.js` passes 179/179 across 34 suites).
- **Commit hygiene:** Both remediation commits (`8e4cc9f`, `e5964e9`) are cleanly scoped one-finding-per-commit; commit `docs/reviews/yt-ad-optimizer-61/pre-pr-review-2.md` when ready.
- **Likely reviewer asks:** Manual live YouTube Studio check in Chrome and Firefox (Needs Further Investigation A) and optional follow-up ticket for pre-existing LOW Finding 3 (`resetEditorSession` cancelling armed `embeddedRefreshTimer`).

## Verdict
**Ready to open a PR with follow-ups.** Both Confirmed MEDIUM blockers from `docs/reviews/yt-ad-optimizer-61/pre-pr-review-1.md` are closed and proved by execution with zero regressions; pre-existing LOW Finding 3 (`resetEditorSession` leaving `embeddedRefreshTimer` armed) remains open as a non-blocking follow-up.
