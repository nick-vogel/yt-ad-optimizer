# Pre-PR review: yt-ad-optimizer#62 Plan at once after a click in the bar (adversarial)

**Branch:** `yt-ad-optimizer-62-plan-at-once` vs `main` (merge-base `88073ec59077ff58b86ade6990f03e6c7b8c7145`, `yt-ad-optimizer#51 Speed up quiet detection with the same result (#57)`)
**Reviewed at:** HEAD `b9f151b40048cce6e815aa48fe2df15bf1490341` (`yt-ad-optimizer#62 pre-PR review 1`), clean working tree, 4 files total (`content.js`, `tests/queue-launcher.test.js`, `tests/studio-bar.test.js`, `docs/reviews/yt-ad-optimizer-62/pre-pr-review-1.md`), +115 / -1 (+58 / -1 in code and tests)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#62` ("Plan at once after a click in the bar")
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` | Passed (163/163) |
| Attack 1: Real `StudioUI` held-click scenario (`$BASE` vs `HEAD`) | Executed real `content.js`, `lib/studio-ui.js`, and `lib/timeline-overlay.js` with `mousedown` -> 80 ms hold -> `mouseup` connection checks at `bridgeDelayMs` of `0`, `5`, `10`, and `20 ms`, 4 trials each, plus a click held across the 250 ms save echo | **Held** |
| Attack 2: `performance.now()` boundary values and edge timestamps | Executed `content.js` with `now === 0`, `dt = 119.999 ms`, `dt = 120.000 ms`, two synchronous changes at `dt = 0 ms`, and `now = 2.592e9 ms` (30-day tab) | **Held** |
| Attack 3: Slow and out-of-order bridge responses | Executed real `StudioUI` + `content.js` holding `snapshot` responses across rapid (`< 120 ms`) and spaced (`>= 120 ms`) changes, resolving newer snapshots before stale older ones | **Held** |
| Attack 4: `#48` save echo suppression and popup `storage.onChanged` interleaving | Executed real `StudioUI` + `content.js` counting `bar.innerHTML` redraws across the 250 ms alphabetically-reordered `chrome.storage.sync.set` echo, and interleaved a popup storage write at `50 ms` | **Held** |
| Attack 5: Realistic OS key-repeat cadence and continuous `119 ms` stream | Executed real `StudioUI` + `content.js` with a 400 ms initial OS repeat delay followed by 15 repeats at 33 ms, and a 10-change stream spaced `119 ms` apart | **Held** |
| Attack 6: Failure paths during and around the `1 ms` timer window | Executed real `StudioUI` + `content.js` with envelope errors + recovery, disabled editor, panel removal inside the `1 ms` window, and `chrome.runtime.id` invalidation inside the `1 ms` window | **Held** |
| Attack 7: `chrome.storage.sync` throwing or absent | Executed real `StudioUI` + `content.js` with `chrome.storage.sync.set` throwing and with `chrome.storage.sync` undefined | **Held** |
| Attack 8: `scheduleStatusBroadcast` mutation race and `urlTimer` SPA navigation | Executed real `StudioUI` + `content.js` firing `readinessDebounce` `0.5 ms` after `onSettingsChange` armed `1 ms`, and triggering `urlTimer` navigation reset before a fresh click | **Held** |
| Attack 9: `$BASE` vs `HEAD` differential run outcomes | Executed Quiet Breaks (`Light`), Intervals (`120 s`), and Cleanup (`Spacing`) full apply runs and premature `Add` clicks on both `$BASE:content.js` and `HEAD:content.js` | **Held** |
| Attack 10: Red-on-`$BASE` audit for all 4 new tests in `tests/queue-launcher.test.js` | Extracted `$BASE:content.js` into `mktemp -d` and ran `Settings changes in the Studio bar` against `$BASE` | **Held** |
| Attack 11: Firefox content-script realm (`globalThis !== window`) and all 13 `StudioUI` controls | Executed real `StudioUI` + `content.js` in a split `window`/`globalThis` realm across every bar and Customize drawer control | **Held** |
| Attack 12: Wall-clock `Date.now()` rollback (`-60 s`) and jump (`+60 s`) | Executed real `StudioUI` + `content.js` shifting `Date.now()` backwards and forwards while `performance.now()` remained monotonic | **Held** |
| Attack 13: Caller contract for `scheduleEmbeddedRefresh`, `popup.js`, and test sandboxes | Repo-wide `git grep` of `scheduleEmbeddedRefresh`, `onSettingsChange`, and `content.js` loaders | **Cleared** |

**Overall:** Every promise of `yt-ad-optimizer#62` holds under execution against the real Studio bar and content script. First bar changes plan in 1 ms, rapid changes under 120 ms keep their 120 ms debounce, the held second preset click at 150 ms is delivered 4/4 times (compared to 0/4 on `$BASE`), the `#48` save echo triggers zero extra plans or bar redraws, and final run outcomes match `$BASE` byte for byte. No proven breaks were found.

## Confirmed Issues
None.

## Reviewed and Dismissed
- held: Attack 1 (real `StudioUI` + `content.js` + `timelineOverlay` held-click repro, `$BASE` vs `HEAD`) — with click 1 held `0..80 ms` and click 2 held `150..230 ms`, `$BASE` lost click 2 in `4/4` trials across `0`, `5`, `10`, and `20 ms` bridge latencies (and also lost `4/4` trials for instant click 1 + `150..230 ms` click 2 at `20 ms`), whereas `HEAD` delivered `4/4` in every case and also delivered a click held across the `250 ms` `persistSettingsSoon` save echo (`210..290 ms`). (An artificial `40 ms` per-call bridge delay pushes two sequential `snapshot` + `envelope` calls to `80 ms` total, past `150 ms`, but real `page-bridge.js` answers `snapshot` and cached `envelope` synchronously via `CustomEvent` and runs `Audio.analyzeEnvelope` synchronously before the next event-loop turn.)
- held: Attack 2 (`performance.now()` boundary inputs in `content.js:724,733-735`) — first change at `performance.now() === 0` planned at `1 ms` (`-Infinity` init); `dt = 119.999 ms` waited the full `120 ms`; `dt = 120.000 ms` planned at `1 ms`; two synchronous changes at `dt = 0 ms` cancelled the `1 ms` timer, waited `120 ms`, and built one plan for the last setting; a 30-day timestamp (`2.592e9 ms`) behaved identically.
- held: Attack 3 (slow and out-of-order bridge responses while a `1 ms` refresh is in flight) — holding `snapshot` responses for both rapid (`< 120 ms`) and spaced (`>= 120 ms`) changes and resolving newer responses before older ones discarded stale plans via `embeddedRefreshSeq`, kept `Add` disabled while pending, and always showed the last setting's plan.
- held: Attack 4 (`#48` settings save echo and popup storage interleaving) — after a `1 ms` bar plan, the `250 ms` `chrome.storage.sync.set` echo with alphabetically sorted keys produced `0` extra plans and `0` extra `bar.innerHTML` redraws; a popup write at `50 ms` overrode `currentSettings` cleanly and the `250 ms` timer persisted the updated value (`300 s`) rather than reverting it.
- held: Attack 5 (realistic OS key repeat and continuous `119 ms` stream) — keydown + `400 ms` OS repeat delay + 15 repeats at `33 ms` built only 3 plans (initial, post-delay first repeat, final `120 ms` after release); 10 changes spaced `119 ms` apart built only 2 plans (first and last), matching the last setting.
- held: Attack 6 (failure paths around the `1 ms` window) — envelope failure disabled `Add` with `'Plan issue'` and recovered on the next click; removing the panel or clearing `chrome.runtime.id` inside the `1 ms` window unmounted/cleaned up the bar cleanly with no unhandled rejections.
- held: Attack 7 (`chrome.storage.sync` throwing or absent) — `persistSettingsSoon()` caught sync storage failures and `onSettingsChange` still planned in `1 ms` and updated `lastSettingsChangeAt`.
- held: Attack 8 (`readinessDebounce` mutation race and `urlTimer` SPA navigation) — a Studio DOM mutation firing `0.5 ms` after `onSettingsChange` still produced the right final plan (`Add 5 slots`), and a click after `urlTimer` navigation reset planned in `1 ms` (`Add 2 slots`).
- held: Attack 9 (`$BASE` vs `HEAD` differential run outcomes) — Quiet Breaks (`Light`), Intervals (`120 s`), and Cleanup (`Spacing`) produced identical CTA text, premature-`Add` rejections, and final `renderData` slot timestamps on `$BASE` and `HEAD`.
- held: Attack 10 (red-on-`$BASE` audit for the 4 new tests in `tests/queue-launcher.test.js:493-539`) — running `Settings changes in the Studio bar` against `$BASE:content.js` failed all 4 tests (`0/4 pass`, exit code `1`), confirming every new test is red on `$BASE` and green on `HEAD`.
- held: Attack 11 (Firefox realm `globalThis !== window` and all 13 `StudioUI` controls) — every control (`preset`, `Min gap`, `Min quiet`, `Sponsor start/end/clear`, `Add endpoints`, `Pacing`, `strategy select`, `Every`, `Start`, `Avoid existing`, `Cleanup mode`, and `Cleanup Min gap`) planned cleanly in `1 ms` without accessing `window.performance`.
- held: Attack 12 (wall-clock `Date.now()` rollback and jump) — shifting `Date.now()` by `-60 s` did not delay a click after a `120 ms` monotonic pause, and shifting `Date.now()` by `+60 s` did not bypass the `120 ms` debounce after `30 ms`.
- cleared: `content.js:837-842,957,1029,1233,1250`, `popup.js:820-878`, `tests/` (Attack 13) — `git grep` confirmed every caller of `scheduleEmbeddedRefresh` passes a positive integer (`1`, `120`, `150`, `180`, `200`), so `delayMs || 250` never triggers on `1`; `popup.js` already calls `requestPreview()` immediately without rebuilding buttons; `tests/queue-launcher.test.js` and `tests/studio-bar.test.js` are the only test sandboxes that execute `content.js`, and both now supply `performance.now`.

## Verdict
**No proven break** — 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. Ready to merge.
