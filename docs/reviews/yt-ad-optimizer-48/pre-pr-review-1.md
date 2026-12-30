# Pre-PR review: yt-ad-optimizer#48 Stop the Studio bar from planning twice after each settings change

**Branch:** `yt-ad-optimizer-48-ignore-own-settings-echo` vs `origin/main` (merge-base `08f78ec` — yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46))
**Reviewed at:** HEAD `f15f917` (yt-ad-optimizer#48 Stop the Studio bar from planning twice after each settings change), clean working tree (0 uncommitted files, 0 untracked files), 2 files total, +101 / −15 (`content.js`, `tests/queue-launcher.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#48`, commit `f15f917`, `README.md`, `docs/design-notes-v2.md`, `popup.js`, `lib/planner.js`, `lib/studio-ui.js`, `tests/studio-bar.test.js`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 148/148 pass across 12 test files (31 suites), 0 fail, 0 skipped (2.9 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Em-dash check in diff | `git diff 08f78ec \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Phase 4.5 tautology oracle | Extracted `$BASE` (`08f78ec`) via `git archive` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules), copied `tests/queue-launcher.test.js` into place, and ran `node --test` | 4/4 new tests failed with real `AssertionError`s against `$BASE` (`[5, 5]` vs `[5]`, `[5, 5, 2]` vs `[5, 2]`, `[5, 5]` vs `[5]`, `[5, 5, 5]` vs `[5]`); 23/23 existing tests in that file passed; 0 base-green new tests, 0 removal tests, 0 copy tests |
| Real `lib/studio-ui.js` + `content.js` echo probe | Ran real `content.js`, `lib/studio-ui.js`, `lib/timeline-overlay.js`, and `lib/planner.js` in `fake-dom.js` with chronological 120 ms / 250 ms timers and a 5 ms echoing `chrome.storage.sync.set` (in `mktemp -d`, removed after run) | 4 preset clicks (`Medium`, `Light`, `Every 1m`, `Aggressive`) built 4 plans and ran 4 envelope fetches across 4 saves and 4 echoes (not 8); the `.btn-primary` DOM element was not replaced when the 250 ms echo arrived; an external `storage.onChanged` event still rebuilt the plan and updated the bar to `Add 5 slots` |
| Shared computation core differential check | `lib/planner.js`, `lib/audio-analysis.js`, `lib/slot-model.js`, `lib/executor.js` untouched in diff | not needed (no computation core changes) |
| Live browser / YouTube Studio manual pass | not run | No live Chromium/Firefox or YouTube Studio session available in this environment (Needs Further Investigation A) |

**Overall:** Every acceptance criterion in `nick-vogel/yt-ad-optimizer#48` holds. `content.js:1007-1017` fills in `Planner.DEFAULT_SETTINGS` on incoming `chrome.storage.onChanged` payloads and returns before bumping `embeddedRefreshSeq`, updating `studioUI`, or scheduling a refresh whenever `sameSettings(merged, currentSettings)` is true, while real changes from the popup or another tab still update the bar and rebuild the plan. All 4 new tests in `tests/queue-launcher.test.js` fail with real assertion errors on `$BASE` (`08f78ec`) and pass at `HEAD` (`f15f917`), and a real-UI probe confirms 4 preset clicks build 4 plans without replacing bar buttons on the echo. Zero defects were confirmed, so the branch is ready to open a PR as-is.

## Confirmed Issues
None.

## Needs Further Investigation

### A. Live browser verification in Chrome and Firefox on YouTube Studio — manual browser pass
- **What remains unverified:** Both `tests/queue-launcher.test.js` and the real-UI echo probe run with stubbed `chrome.storage.sync` timing rather than a live browser storage service. Confirm in a real browser on YouTube Studio:
  1. Clicking several presets in the Studio bar does not flash the bar or drop a held click ~250 ms after a change.
  2. Changing a setting in the toolbar popup still updates the Studio bar and its plan, and changing a setting in the Studio bar still updates an open popup.

## Reviewed and Dismissed
- **1. Stale in-flight echo race between a second bar click and a first save's `onStorageChanged` (`content.js:93-105`, `content.js:725-730`, `content.js:1011-1021`)** — If a user pauses 250 ms so `persistSettingsSoon` calls `store.set(A)` and clicks a second setting `B` inside the ~2–20 ms IPC window before `onStorageChanged(A)` returns, `sameSettings(A, B)` is false and `onStorageChanged` restores `A`. Pre-existing on `$BASE` (`08f78ec`, where `onStorageChanged` unconditionally overwrote `currentSettings`), untouched by this branch, and outside `#48`'s scope.
- **2. `sameSettings(a, b)` shallow `===` comparison on nested objects/arrays or `NaN` (`content.js:1007-1009`)** — Every key in `Planner.DEFAULT_SETTINGS` and every writer across `content.js`, `lib/studio-ui.js`, `popup.js`, and `lib/planner.js` (`migrateLegacySettings`, `parseTimestampSec`) stores only strings, booleans, finite numbers, or `null`; no writer produces `NaN`, `undefined`, objects, or arrays.
- **3. `popup.js:1054` using `JSON.stringify(merged) === JSON.stringify(settings)` while `content.js:1016` uses `sameSettings(merged, currentSettings)`** — `popup.js` already had echo suppression on `$BASE`. For all 16 known keys, `Object.assign({}, Planner.DEFAULT_SETTINGS, next)` enforces `DEFAULT_SETTINGS` key order in both objects, so `popup.js` already ignores its own echo in both Chrome and Firefox; commit `f15f917` explicitly documents mirroring the popup's default-merge guard while comparing key by key to stay independent of key order.
- **4. Ordering of the `sameSettings` guard relative to an in-flight 120 ms plan (`content.js:1015-1020`)** — `if (sameSettings(merged, currentSettings)) return;` runs before `embeddedRefreshSeq++`, `studioUI.updateState(...)`, and `scheduleEmbeddedRefresh(150)`, so an echo arriving while a slow waveform plan is still awaiting neither aborts the in-flight plan nor triggers a second build.
- **5. Comment hygiene and test harness timer refactor (`tests/queue-launcher.test.js:187-202, 216-217, 299-310, 333, 406-407`)** — Switching `timers` from a spliced array to a monotonically keyed `Map` fixes timer-id reuse so `clearTimeout` on an expired id cannot cancel a new timer; all three new comments explain non-obvious browser/harness behaviour or state test limits (`comments-must-be-load-bearing`, `tests-state-a-rule`).

## Minor / nits
- `tests/queue-launcher.test.js:405-453`: The new `Saved settings reported back to the Studio bar` suite stubs `MidRollStudioUI` rather than mounting the real `lib/studio-ui.js` bar (the limit is explicitly noted at lines 406–407, and real-bar behaviour including button DOM identity across the echo was verified separately by execution).

## Test quality
tests added: 4 · green against `$BASE` (assert nothing new): 0 · tautology shapes found: 0 · removal tests found: 0 · copy tests found: 0. All 4 new tests in `tests/queue-launcher.test.js` (`Saved settings reported back to the Studio bar`) failed with real `AssertionError`s against `$BASE` (`08f78ec`) and passed at `HEAD` (`f15f917`). Each test states a concrete rule, asserts explicit expected plan counts rather than recomputing them, and declares its stubbing limits.

## Before opening the PR
- **CI readiness:** Green — both CI checks (`node --check` on every tracked `.js` file and `node --test tests/*.test.js` with 148/148 passing) succeed cleanly.
- **Commit hygiene:** Working tree is clean aside from this review doc (`docs/reviews/yt-ad-optimizer-48/pre-pr-review-1.md`); commit `f15f917` is cleanly scoped to `nick-vogel/yt-ad-optimizer#48`.
- **Likely reviewer asks:** Manual confirmation of Needs Further Investigation A in a live browser on YouTube Studio.

## Verdict
**Ready to open a PR as-is.** Zero confirmed findings block opening the PR. Complete the manual browser check in Needs Further Investigation A before releasing.
