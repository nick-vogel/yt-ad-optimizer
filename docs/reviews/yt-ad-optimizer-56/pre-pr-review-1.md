# Pre-PR review: yt-ad-optimizer#56 Show the first plan sooner when the mid-roll editor opens

**Branch:** `yt-ad-optimizer-56-first-plan-sooner` vs `origin/main` (merge-base `1d14305` - yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53))
**Reviewed at:** HEAD `3c68e4d` (yt-ad-optimizer#56 Show the first plan sooner when the mid-roll editor opens), clean working tree (0 uncommitted files, 0 untracked files), 4 files total, +69 / -11 (`content.js`, `page-bridge.js`, `tests/audio-analysis.test.js`, `tests/queue-launcher.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#56`, commit `3c68e4d`, `content.js`, `page-bridge.js`, `docs/design-notes-v2.md`, prior `Approach decisions` in `docs/reviews/`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 154/154 pass across 12 test files (33 suites), 0 fail, 0 skipped (7.9 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Repeatability of modified test files | Ran `node --test tests/audio-analysis.test.js tests/queue-launcher.test.js` 3 times consecutively | 3/3 passed (0 flakes) |
| Em-dash check in diff | `git diff 1d14305 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Phase 4.5 tautology oracle | Extracted `$BASE` (`1d14305`) via `git archive` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules), copied HEAD `tests/audio-analysis.test.js` and `tests/queue-launcher.test.js` into place, and ran `node --test` on both files | 2/2 new tests failed with real `AssertionError`s against `$BASE` (`tests/audio-analysis.test.js:308`: `arrives at 50 ms`, `500 !== 100`; `tests/queue-launcher.test.js:436`: `630 !== 451`); all existing tests in both files stayed green; 0 removal tests, 0 copy tests, 0 tautology shapes |
| Targeted mutant checks on HEAD | Ran modified test files against 5 single-edit mutants of HEAD in `mktemp -d`: `isNewPanel ? 0 : 180` (hits `delayMs \|\| 250` fallback), always `1` (drops 180 ms on later refreshes), `MAX_ATTEMPTS = 35`, `MAX_ATTEMPTS = 37`, `RETRY_MS = 200` | 5/5 mutants caught with real `AssertionError`s |
| Differential harness on real `content.js` + `page-bridge.js` + `lib/*.js` | Wired `$BASE` (`1d14305`) and `HEAD` (`3c68e4d`) side by side on a virtual ms clock with Quiet Breaks (`aggressive`), simulated `studioUI.mount` and `timelineOverlay.update` DOM mutations triggering `MutationObserver`, across 35 waveform arrival times (`W = 0..4131 ms` and `Infinity`), extra Studio mutations at `[100, 300, 500]`, and `initialOpen = true` | Ad placements 100% identical across every cell where a plan succeeded; for `W <= 850 ms`, HEAD is 79 to 479 ms faster everywhere except `[552, 630] ms` where it is +21 ms (within "a few tens of milliseconds"); plan count per editor open is `<= BASE` in every cell (`maxPlanCountExcess = 0`, 2 vs 2 up to 1050 ms and 1 vs 2 in `[1080, 1130] ms`) |
| Live YouTube Studio browser check | not run | No live browser or YouTube Studio session available in this environment (Needs Further Investigation A) |

**Overall:** The branch meets every acceptance criterion and invariant in `nick-vogel/yt-ad-optimizer#56`. Skipping the extra 180 ms refresh delay only on a newly opened editor panel (`isNewPanel ? 1 : 180`) while polling the waveform every 100 ms up to the same 3.5 s ceiling (`MAX_ATTEMPTS = 36`, `RETRY_MS = 100`) delivers the first plan 179 ms sooner when the waveform is ready immediately and up to 479 ms sooner when it arrives in the 631 to 850 ms window (with at most +21 ms in the narrow 552 to 630 ms window), with identical ad placements and no extra plans per editor open. Both new tests fail cleanly against `$BASE` and against all 5 targeted mutations, zero defects were confirmed, and the branch is ready to open a PR as-is.

## Confirmed Issues

None.

## Needs Further Investigation

### A. Live YouTube Studio timing and plan-count check - manual browser pass
- **What remains unverified:** The Node virtual-clock harness proves the scheduling and polling behaviour of real `content.js` and `page-bridge.js` across 35 synthetic arrival times and mutation schedules, and both test files explicitly note their simulated-clock / fake-bridge limits (`tests/audio-analysis.test.js:34-36`, `tests/queue-launcher.test.js:426`). Real YouTube Studio hydration timing and bursty DOM mutations during editor open can only be observed in a live browser session.

## Reviewed and Dismissed
- **1. `content.js:949-951` passing `1` instead of `0` to `scheduleEmbeddedRefresh` and carrying a 2-line comment** - Load-bearing under `comments-must-be-load-bearing`: `scheduleEmbeddedRefresh` at `content.js:835` uses `delayMs || 250`, so passing `0` silently turns into a 250 ms delay (verified by the `zero_delay_bug` mutant, which fails `tests/queue-launcher.test.js:436` with `700 !== 451`). Passing `1` preserves `clearTimeout(embeddedRefreshTimer)` and behaves identically to `0` in browsers and in the test runner; the comment prevents a future reader from "cleaning up" `1` to `0`.
- **2. `page-bridge.js:360-361` `MAX_ATTEMPTS = 36` and `RETRY_MS = 100` math and timeout interaction** - Verified exact: attempt 1 runs synchronously at `0 ms`, followed by 35 retries of `100 ms` (`++attempts < 36` schedules retries for `attempts = 1..35` and gives up on `attempts = 36`), matching `$BASE`'s 7 retries of `500 ms` = `3,500 ms` and staying well within `content.js:681`'s `8,000 ms` bridge timeout. The inline comment explains why `36` produces 35 waits (preventing an off-by-one "fix" to `35`).
- **3. Plan count and ready time when `studioUI.mount` and `timelineOverlay.update` trigger `MutationObserver`** - Verified by end-to-end differential execution against `$BASE` across 35 arrival times (`W = 0..4131 ms`, `Infinity`), extra mid-open Studio mutations, and `initialOpen = true`: `HEAD` never builds more plans per editor open than `$BASE` (`maxPlanCountExcess = 0`), produces identical ad placements in every cell, and is at most `+21 ms` slower in `[552, 630] ms` while 79 to 479 ms faster across the rest of `[0, 850] ms`.
- **4. Concurrent `handleEnvelope` retry loops if a second debounced refresh fires while the first is still awaiting a slow waveform** - Pre-existing behaviour (on `$BASE`, the second refresh at `1,260 ms` also overlapped the first refresh's 3.5 s retry window); each `attempt()` performs only 3 to 4 lightweight DOM queries, `embeddedRefreshSeq` discards the stale first plan when the second supersedes it, and `envelopeCache` deduplicates computation once the waveform arrives.
- **5. `activePanelRef` lifecycle across initial page load, close/reopen, direct panel remount, and `urlTimer` SPA navigation** - Verified on initial load (`activePanelRef` starts `null`, so `isNewPanel` is `true` -> `451 ms`), close then reopen (`null` -> `panel` -> `451 ms`), and direct remount (`panelA` -> `panelB` resets session and triggers `451 ms`). When `urlTimer` resets a session on SPA navigation (`content.js:973-980`), YouTube Studio mounts a fresh panel element for the new video so `isNewPanel` is `true`; even if a panel node were ever reused, it falls back to the pre-existing `180 ms` wait.
- **6. `tests/audio-analysis.test.js:76-79` wrapping `sandbox.setTimeout` with `setTimeout(() => { waitedMs += ms; fn(); }, 0)`** - Checked against all existing tests in `tests/audio-analysis.test.js`: chunked-yield counts (`turns`) and macrotask ordering (`lets a waiting page task run before the envelope of a long video is done`) remain deterministic (3/3 consecutive runs green, all 11 tests pass).
- **7. Whole-surface search for other editor-open refresh or waveform-polling sites** - `git grep` across all `.js` files confirmed `content.js:951` is the only newly-opened-editor refresh call (the other `scheduleEmbeddedRefresh` sites are settings changes at `120 ms` / `150 ms` and post-run refreshes at `200 ms`) and `page-bridge.js:360-361` is the only waveform retry loop.

## Minor / nits
- `content.js:835` (`delayMs || 250`): switching to `delayMs == null ? 250 : delayMs` would allow `scheduleEmbeddedRefresh(isNewPanel ? 0 : 180)` at `content.js:951` and drop the workaround sentence from the comment (no behavioural impact).
- `content.js:887-904` (`resetEditorSession`): does not clear `activePanelRef = null`, so if Studio ever reused the same `<ytve-ad-breaks-editor-options-panel>` DOM node across a `urlTimer` SPA navigation, the new video's first refresh would keep the `180 ms` wait instead of `1 ms`.

## Test quality
tests added: 2 · green against `$BASE` (assert nothing new): 0 · tautology shapes found: 0 · removal tests found: 0 · copy tests found: 0. Both new tests fail with real `AssertionError`s against `$BASE` (`tests/audio-analysis.test.js:308`: `500 !== 100`; `tests/queue-launcher.test.js:436`: `630 !== 451`) and catch all 5 targeted mutations (`zero_delay_bug`, `always_1ms`, `max_attempts_35`, `max_attempts_37`, `retry_ms_200`). The retry-exhaustion fallback path (`arrivesAtMs = Infinity` -> `response.success === false`, `/still loading/`, `waitedMs === 3500`) is explicitly covered per `test-every-fallback-path`, and both files state their simulated-clock / fake-bridge limits per `tests-state-a-rule`.

## Before opening the PR
- **CI readiness:** Green - both CI checks (`node --check` on every tracked `.js` file and `node --test tests/*.test.js` with 154/154 passing) pass cleanly.
- **Commit hygiene:** Working tree is clean aside from this untracked review doc; commit `3c68e4d` is tightly scoped to `#56`.
- **Likely reviewer asks:** Optional live YouTube Studio smoke check confirming the first plan appears noticeably sooner without extra refreshes (Needs Further Investigation A).

## Verdict
**Ready to open a PR as-is.** Zero CRITICAL, HIGH, MEDIUM, or LOW findings block opening the PR.
