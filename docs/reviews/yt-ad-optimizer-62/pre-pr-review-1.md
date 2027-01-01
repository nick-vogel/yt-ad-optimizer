# Pre-PR review: yt-ad-optimizer#62 Plan at once after a first click in the Studio bar

**Branch:** `yt-ad-optimizer-62-plan-at-once` vs `origin/main` (merge-base `88073ec` - yt-ad-optimizer#51 Speed up quiet detection with the same result (#57))
**Reviewed at:** HEAD `c9e8148` (yt-ad-optimizer#62 Plan at once after a first click in the Studio bar), clean working tree (0 uncommitted files, 0 untracked files), 3 files total, +58 / -1 (`content.js`, `tests/queue-launcher.test.js`, `tests/studio-bar.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#62`, commit `c9e8148`, `content.js`, `lib/studio-ui.js`, `popup.js`, prior `Approach decisions` in `docs/reviews/`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon (High)) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 163/163 pass across 12 test files (34 suites), 0 fail, 0 skipped (2.1 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Repeatability of modified test files | Ran `node --test tests/queue-launcher.test.js tests/studio-bar.test.js` 3 times consecutively | 3/3 passed (0 flakes) |
| Em-dash check in diff | `git diff 88073ec \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Phase 4.5 tautology oracle | Extracted `$BASE` (`88073ec`) via `git archive` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules), copied HEAD `tests/queue-launcher.test.js` and `tests/studio-bar.test.js` into place, and ran `node --test` on both files | 4/4 new tests in `tests/queue-launcher.test.js` failed with real `AssertionError`s against `$BASE` (`[]` vs `[5]`, `[5]` vs `[5, 2]`, and `0 !== 1` on both held-key tests); all 28 existing tests in `tests/queue-launcher.test.js` and all 19 tests in `tests/studio-bar.test.js` passed; 0 removal tests, 0 copy tests, 0 tautology shapes |
| Mutation oracle on `content.js` | Ran 11 targeted mutants of `content.js:724,733-735,1025` in `mktemp -d` against `tests/queue-launcher.test.js` (`revert-to-base`, `init-zero`, `le-120`, `always-1`, `zero-delay`, `date-now`, `debounce-119`, `debounce-121`, `no-update-last-on-debounce`, `drop-echo-guard`, `threshold-61`) | 10/11 killed with real `AssertionError`s; only `threshold-61` (`< 61` instead of `< 120`) survived because the unit tests exercise 30 ms, 60 ms, and 120 ms gaps (logged in Minor / nits; 119 ms boundary verified by Probe A below) |
| Real Studio UI second-click probe (`$BASE` vs `HEAD`) | Executed real `content.js`, `lib/studio-ui.js`, `lib/timeline-overlay.js`, `lib/planner.js`, `lib/audio-analysis.js`, and `lib/slot-model.js` in `tests/helpers/fake-dom.js` with Quiet Breaks presets (`Aggressive` -> `Medium` -> `Light`), echoing `chrome.storage.sync.set` at 250 ms + 5 ms, second preset mousedown at 150 ms held for 80 ms, across bridge latencies `0, 5, 10, 20, 40 ms` | At `20 ms` and `40 ms` bridge latency, `$BASE` destroyed the `Light` button mid-hold and lost the second click (`delivered=false`, stayed on `Medium`, `plans=1`); `HEAD` finished the first redraw well before 150 ms and delivered the second click across all 5 latencies (`delivered=true`, switched to `Light`, `plans=2`, identical slot counts) |
| Timing and concurrency edge probes on `HEAD` | Executed `content.js` on a 1 ms virtual clock for: (A) 119 ms gap waits a full 120 ms before planning; (B) slow 40 ms in-flight first plan superseded by a second change at 30 ms is discarded via `embeddedRefreshSeq` and only the final plan renders; (C) realistic OS key-repeat (initial press at 0 ms, 400 ms repeat delay, 10 repeats at 33 ms) | All 3 probes passed |
| Whole-surface search | `git grep -n "scheduleEmbeddedRefresh\|performance\.now\|lastSettingsChangeAt\|onSettingsChange\|embeddedRefresh\|persistSettingsSoon"` across production JS and inspection of `popup.js:820-878` and `lib/studio-ui.js:405-780` | All Studio bar controls route through `callbacks.onSettingsChange` (`content.js:727-736`), and `popup.js` already calls `requestPreview()` immediately on preset/tab/method clicks without tearing down its buttons |
| Shared computation core differential check | `lib/planner.js`, `lib/audio-analysis.js`, `lib/slot-model.js`, `lib/executor.js` untouched in diff | not needed (no computation core changes) |
| Live browser / YouTube Studio manual pass | not run | No live Chromium/Firefox or YouTube Studio session available in this environment (Needs Further Investigation A) |

**Overall:** Every acceptance criterion and invariant in `nick-vogel/yt-ad-optimizer#62` holds. The first settings change in the Studio bar schedules `scheduleEmbeddedRefresh(1)` immediately via monotonic `performance.now()` (initialized with `lastSettingsChangeAt = -Infinity`), any follow-up change arriving less than 120 ms after the previous one waits 120 ms, the `#48` storage-echo guard still suppresses any second plan after the 250 ms save, and a real-UI probe confirms the second preset click at 150 ms (held 80 ms) is no longer lost when bridge round trips put the old 120 ms redraw inside the hold window. All 4 new tests in `tests/queue-launcher.test.js` fail with real assertion errors against `$BASE` (`88073ec`) and pass at `HEAD` (`c9e8148`). Zero defects were confirmed, so the branch is ready to open a PR as-is.

## Confirmed Issues
None.

## Needs Further Investigation

### A. Live browser verification in Chrome and Firefox on YouTube Studio - manual browser pass
- **What remains unverified:** Both `tests/queue-launcher.test.js` and the real-UI probe run in Node with a stubbed DOM and synthetic bridge latency rather than a live YouTube Studio tab. Confirm manually in Chrome and Firefox on a YouTube Studio mid-roll editor page:
  1. Clicking one preset and then clicking a second preset ~150 ms later reliably switches to the second preset without dropping the click.
  2. Holding an arrow key in a Studio bar number input (Intervals `Every` / `Start` or Customize inputs) does not build a plan on every repeat tick and settles on the final value.

## Reviewed and Dismissed
- **1. Passing `1` instead of `0` to `scheduleEmbeddedRefresh` and carrying the 2-line explanatory comment (`content.js:731-734`)** - Mirrors the recorded precedent in `content.js:955-957` (`yt-ad-optimizer#56`, `docs/reviews/yt-ad-optimizer-56/pre-pr-review-2.md` Do-not-touch). `scheduleEmbeddedRefresh(delayMs)` at `content.js:837-842` uses `delayMs || 250`, so passing `0` silently turns into a 250 ms wait (verified by the `zero-delay` mutant, which kills all 4 new tests). All three clauses of the comment at `content.js:731-732` are load-bearing under `comments-must-be-load-bearing` (why rapid changes wait, why `Date.now()` was rejected, and why `1` is used instead of `0`).
- **2. Initializing `lastSettingsChangeAt = -Infinity` and using `performance.now()` (`content.js:724,733-735`)** - Verified `0 - (-Infinity) < 120` evaluates to `false`, so even a first change at `performance.now() === 0` plans at once (unlike initializing to `0`, which fails the `init-zero` mutant). `performance.now()` is monotonic and available in both Chrome and Firefox MV3 content-script realms, avoiding wall-clock rollback bugs.
- **3. Stale in-flight first plan when a second change arrives within 120 ms (`content.js:729,815-818`)** - Verified by Probe B: when the 1 ms first plan is still awaiting `fetchSnapshot()` / `fetchEnvelope()` and a second change arrives at 30 ms, `embeddedRefreshSeq++` discards the stale first plan when it resolves and only the final debounced plan updates `studioUI`.
- **4. Interaction with `persistSettingsSoon()` (250 ms) and `#48` echo suppression (`content.js:93-105,730,1019-1030`)** - Verified by `one click plans at once, and its own save builds no second plan` (which fails if the `sameSettings` guard is removed) and by the real-UI probe: a first click's 250 ms save echo builds no second plan and triggers no bar redraw, and a second click before 250 ms resets `settingsSaveTimer`.
- **5. Whole-surface check across all Studio bar controls and `popup.js`** - Every bar control (`select`, preset buttons, number inputs, checkboxes, cleanup mode buttons, Customize drawer controls, and `Pacing`) calls `callbacks.onSettingsChange` (`lib/studio-ui.js:414`). In `popup.js:820-878`, preset, strategy, cleanup mode, and clear clicks already call `requestPreview()` immediately without rebuilding button DOM nodes.
- **6. Test harness update in `tests/studio-bar.test.js:79` (`performance: { now: () => clock }`)** - Necessary because `tests/studio-bar.test.js` runs real `content.js` inside `vm.runInNewContext`; `clock` starts at `1e12` and advances on timer execution, keeping all 19 existing tests deterministic and green without modifying their assertions.
- **7. Overlap check between `Saved settings reported back to the Studio bar` (`tests/queue-launcher.test.js:443-491`) and `Settings changes in the Studio bar` (`tests/queue-launcher.test.js:493-539`)** - Not a duplicate under `tests-state-a-rule`: the `#48` suite uses `settlePlans()` (which drains timers without checking elapsed milliseconds and passes on `$BASE`), whereas the new suite uses `advance(ms)` on the 1 ms virtual clock to verify immediate 1 ms planning and 120 ms repeat debouncing (4/4 fail on `$BASE`).

## Minor / nits
- `tests/queue-launcher.test.js:516-537`: The new suite tests repeat gaps of `30 ms` and `60 ms` and a pause of `120 ms`, leaving gaps in `61..119 ms` untested (so a `< 61` mutant survived the unit suite; the `119 ms` boundary was verified independently by Probe A). Adding a single `119 ms` check would close that gap, but is not required.

## Test quality
tests added: 4 · green against `$BASE` (assert nothing new): 0 · tautology shapes found: 0 · removal tests found: 0 · copy tests found: 0. All 4 new tests in `tests/queue-launcher.test.js` (`Settings changes in the Studio bar`) failed with real `AssertionError`s against `$BASE` (`88073ec`), kill 10 of 11 targeted mutants of `content.js`, assert explicit expected slot counts rather than recomputing them, and state their stand-in bar / instant-bridge limits at line 494 (`tests-state-a-rule`).

## Before opening the PR
- **CI readiness:** Green - both CI checks (`node --check` on every tracked `.js` file and `node --test tests/*.test.js` with 163/163 passing) succeed cleanly.
- **Commit hygiene:** Working tree is clean aside from this untracked review doc (`docs/reviews/yt-ad-optimizer-62/pre-pr-review-1.md`); commit `c9e8148` is cleanly scoped to `nick-vogel/yt-ad-optimizer#62`.
- **Likely reviewer asks:** Manual browser confirmation in Chrome and Firefox on YouTube Studio (Needs Further Investigation A).

## Verdict
**Ready to open a PR as-is.** Zero confirmed findings block opening the PR. Complete the manual browser check in Needs Further Investigation A before releasing.
