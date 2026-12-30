# Pre-PR review: yt-ad-optimizer#56 Show the first plan sooner when the mid-roll editor opens (adversarial)

**Branch:** `yt-ad-optimizer-56-first-plan-sooner` vs `origin/main` (merge-base `1d14305fdca4c35d6e275c14b477cb25ff47bc31`, `yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53)`)
**Reviewed at:** HEAD `723e64da155a370c2a87e5ee7f3d3ff0a6311999` (`yt-ad-optimizer#56 pre-PR review 2: closure`), clean working tree, 8 files total vs `origin/main` (+712 / -12)
**Re-check scope:** Fixes for `docs/reviews/yt-ad-optimizer-56/pre-pr-review-2.md` (added at `d048faf5a817f54bef6f66c9179ee3039c69ff2c`, `yt-ad-optimizer#56 pre-PR review 2`):
- `cac175a2072d828de39d2c412d290faef8fe2fee` (`yt-ad-optimizer#56 pre-PR review 2 finding 1: Give up on a late waveform after 3.5 seconds of real time`) - 2 files (`page-bridge.js`, `tests/audio-analysis.test.js`), +35 / -6 (matches the closure table in `pre-pr-review-2.md`; Finding 2 LOW remains unfixed)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#56` ("Show the first plan sooner when the mid-roll editor opens") and `docs/reviews/yt-ad-optimizer-56/pre-pr-review-2.md`
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass (re-check)

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Full unit test suite | `node --test tests/*.test.js` | Passed (156/156 across 33 suites) |
| Finding 1 preserved repro on `HEAD` vs `cac175a^` | Ran `node --test docs/reviews/yt-ad-optimizer-56/repro/break-1-envelope-retry-exceeds-deadline-when-throttled.test.js` on `HEAD`, and against `cac175a^:page-bridge.js` in `mktemp -d` | **Held** (2/2 fail on `cac175a^`, 2/2 pass on `HEAD`) |
| Finding 1 added regression tests on `HEAD`, `cac175a^`, and mutant | Ran `tests/audio-analysis.test.js` on `HEAD`, against `cac175a^:page-bridge.js`, and against a mutant removing `++attempts < MAX_ATTEMPTS` in `mktemp -d` | **Held** (passes 13/13 on `HEAD`; fails throttled-timer test on `cac175a^` and backward-clock test on mutant) |
| Finding 1 full trigger closure matrix on `HEAD` | Executed `HEAD:page-bridge.js` across 1,000 ms background-tab clamping (missing waveform and missing duration), 130/150/500/2000 ms foreground lag (missing waveform and missing duration), overlapping requests under 1,000 ms clamping, and forward/backward clock jumps | **Held** (all missing cases terminate in 3,500 to 4,500 ms < 8,000 ms with user-facing error and 0 orphaned timers; forward jump with loaded waveform succeeds immediately) |
| Regression check: `cac175a^` vs `HEAD` on ideal foreground timers and callers | Executed `cac175a^:page-bridge.js` and `HEAD:page-bridge.js` side by side in `mktemp -d` across 13 arrival times (`0..3501 ms`, `Infinity`), 4 missing-duration timings, 40,001-step chunked overlapping requests, intrinsic `Date` in `vm`, and pre-fix `cac175a^:tests/audio-analysis.test.js` against `HEAD:page-bridge.js` | **Held** (100% identical outputs and timings across all differential cells; 11/11 pre-fix tests pass on `HEAD`) |
| Finding 2 preserved repro status check | Ran `node --test docs/reviews/yt-ad-optimizer-56/repro/break-2-spa-navigation-reused-panel-waits-180ms.test.js` on `HEAD` | Open as documented (fails `630 !== 451`; Finding 2 LOW was intentionally deferred in `pre-pr-review-2.md`) |

**Overall:** Commit `cac175a` cleanly closes Finding 1 (MEDIUM) from `docs/reviews/yt-ad-optimizer-56/pre-pr-review-2.md` by bounding `handleEnvelope` retries with a 3,500 ms wall-clock deadline alongside the 36-attempt cap. Both the preserved repro and the two new regression tests fail before the fix (or when the attempt cap is removed) and pass on `HEAD`, all throttled and lagged trigger variants terminate well under `callBridge`'s 8,000 ms timeout with zero orphaned timers, and differential testing against `cac175a^` proves zero regressions. Finding 2 (LOW) remains untouched as an open follow-up per the prior closure table.

## Prior-review closure
- **Fully fixed (1 of 2):** Finding 1 (MEDIUM, `page-bridge.js` attempt-count polling exceeding the 3.5 s deadline and `callBridge`'s 8 s timeout under throttled or lagged timers) - closed by `cac175a2072d828de39d2c412d290faef8fe2fee`.
- **Partially fixed (0 of 2):** None.
- **Untouched (1 of 2):** Finding 2 (LOW, `resetEditorSession('navigation')` leaving `activePanelRef` set on reused panels) - open follow-up, not fixed in this round (matches `pre-pr-review-2.md` closure table).

## Confirmed Issues

None.

## Reviewed and Dismissed
- held: Finding 1 closure via preserved repro (`docs/reviews/yt-ad-optimizer-56/repro/break-1-envelope-retry-exceeds-deadline-when-throttled.test.js`) - fails 2/2 on `cac175a^:page-bridge.js` and passes 2/2 on `HEAD` with user-facing `/still loading/` errors and 0 remaining bridge timers.
- held: Finding 1 added regression tests in `tests/audio-analysis.test.js` - throttled/lagged test fails on `cac175a^:page-bridge.js` and passes on `HEAD`; backward-clock test fails when `++attempts < MAX_ATTEMPTS` is removed and passes on `HEAD`.
- held: Finding 1 extended trigger closure on `HEAD:page-bridge.js` - 1,000 ms background-tab clamping (missing waveform at 4,000 ms, missing duration at 4,000 ms, overlapping requests at 4,000 and 4,500 ms) and 130/150/500/2000 ms foreground lag (3,680 / 3,500 / 3,600 / 4,200 ms) all resolve before `callBridge`'s 8,000 ms timeout with user-facing messages and 0 orphaned timers; forward clock jump after waveform arrival still succeeds immediately on the pre-deadline check.
- held: Regression differential check (`cac175a^:page-bridge.js` vs `HEAD:page-bridge.js`) - 100% identical responses, timings, and turn counts across 13 ideal foreground arrival times (`0..3501 ms`, `Infinity`), 4 missing-duration timings, and 40,001-step chunked overlapping requests; intrinsic `vm` `Date` works without mocking; pre-fix `cac175a^:tests/audio-analysis.test.js` passes 11/11 against `HEAD:page-bridge.js`; full suite passes 156/156.

## Verdict
**No proven break** - Finding 1 (MEDIUM) from `docs/reviews/yt-ad-optimizer-56/pre-pr-review-2.md` is closed by `cac175a2072d828de39d2c412d290faef8fe2fee` with zero regressions proved by execution. Finding 2 (LOW, `resetEditorSession('navigation')` leaving `activePanelRef` set on reused panels) remains open as a non-blocking follow-up.
