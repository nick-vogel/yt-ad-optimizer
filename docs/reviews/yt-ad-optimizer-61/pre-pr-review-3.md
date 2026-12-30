# Pre-PR review: yt-ad-optimizer#61 Make the plan when the waveform arrives late (adversarial)

**Branch:** `yt-ad-optimizer-61-late-waveform` vs `main` (merge-base `88073ec59077ff58b86ade6990f03e6c7b8c7145`)
**Reviewed at:** HEAD `1fbdb6413f7a3c1a5cbf5370eeb8300573e3fb28` (yt-ad-optimizer#61 pre-PR review 2), 6 files total (+937 / -5; code and test files: `content.js`, `page-bridge.js`, `tests/late-waveform.test.js`), clean working tree at start
**Reviewed against:** `nick-vogel/yt-ad-optimizer#61`
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Existing test suite on branch HEAD | `node --test tests/*.test.js` | passed (179/179 tests, 34 suites) |
| JS syntax check on branch HEAD | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed |
| Attack 1: Queued refresh timer surviving `resetEditorSession('navigation')` on reused panel | Executed repro against `content.js` + `page-bridge.js` (`repro/break-reset-session-stale-timer.test.js`) | broke (old video plan shown on reused panel after navigation) |
| Attack 2: `checkForWaveform()` refresh running or finishing during an active executor run | Executed repro against `content.js` + `page-bridge.js` (`repro/break-refresh-during-run.test.js`) | broke (3/3 scenarios refreshed during active/paused runs) |
| Attack 3: Panel hidden/covered during `await callBridge('capabilities')` | Code trace of `page-bridge.js:445-470` and `content.js:847-863` | cleared |
| Attack 4: Non-finite `durationMs` via `ytve-framestamp-input` and throwing `audioWaveformData.length` getter | Executed script in `mktemp -d` against real `content.js` + `page-bridge.js` | held |
| Attack 5: `buildCurrentPlanDetailed` rejecting `!(snap.durationMs > 0)` for popup callers when length arrives mid-`fetchEnvelope` | Code trace of `content.js:1102-1122`, `1178-1252` and `lib/planner.js` vs `$BASE` | cleared |
| Attack 6: Unreadable waveform throwing inside `processChunk` (index 5, past `waveformKey`) | Executed script in `mktemp -d` against real `content.js` + `page-bridge.js` | held |
| Attack 7: 6-hour video (11 chunks) in a 60s-throttled background tab | Executed script in `mktemp -d` over 15 simulated minutes | held |
| Attack 8: Missing page bridge (`capabilities` 2500ms timeout) redraw and stability check | Executed script in `mktemp -d` with `page-bridge.js` unloaded | held |
| Attack 9: Extension replaced (`chrome.runtime.id = undefined`) mid-`buildCurrentPlanDetailed` | Executed script in `mktemp -d` invalidating runtime during `fetchEnvelope` | held |
| Attack 10: Opening editor in `interval` or `cleanup` with missing duration and waveform | Executed script in `mktemp -d` for both strategies | held |
| Attack 11: Popup `chrome.storage.sync.onChanged` switching `quiet` to `interval` while waiting | Executed script in `mktemp -d` firing `storage.onChanged` | held |
| Attack 12: Editor closed (`panel.remove()` + DOM mutation) while `waveformWait` is active | Executed script in `mktemp -d` removing panel during wait | held |

**Overall:** The branch's core polling loop, unreadable-waveform backoff, visibility checks, strategy checks, and extension-replacement cleanup hold under execution. Two concurrency breaks landed by execution, both MEDIUM merge blockers: a waveform-wait refresh can execute or complete during an active executor run (introduced by this branch), and `resetEditorSession()` fails to cancel a queued `embeddedRefreshTimer`, allowing the prior video's plan to appear on a reused panel after navigation (pre-existing, exposed beside this branch's panel-reuse guards). Both must be fixed before merging.

## Confirmed Issues

### 1. Waveform-wait refresh runs or finishes during an active executor run — MEDIUM
- **Location:** `content.js:797-835`, `content.js:847-863`
- **Attribution:** Introduced — `git show 88073ec59077ff58b86ade6990f03e6c7b8c7145:content.js` has no `checkForWaveform()` or `waveformWait`; `git log --oneline --reverse -S'checkForWaveform' 88073ec59077ff58b86ade6990f03e6c7b8c7145..HEAD` points to `76e7a0c` ("yt-ad-optimizer#61 Make the plan when the waveform arrives late"). Running the Quiet Breaks apply repro against `$BASE` produces `0` `envelope` and `0` `geometry` calls during the run, whereas `HEAD` produces `1` `envelope` call, `1` `snapshot` call, and `1` `geometry` call during the run.
- **Real-world trigger:** While the editor is waiting for a late waveform (`waveformWait` active), the user starts a Quiet Breaks run from the popup (`applyPlan` awaits `fetchEnvelope()` for up to 3.5s while `executor.getState().state` is still `'idle'`), and the waveform arrives in the 100ms window before a 1-second `urlTimer` tick; or the user starts an Intervals run from the popup right as `checkForWaveform()` arms `scheduleEmbeddedRefresh(1)` or while a multi-chunk long-video refresh triggered by `checkForWaveform()` is yielding between chunks.
**Evidence** — `content.js:797-821` and `content.js:847-863`:
```js
  async function refreshEmbeddedSurface() {
    if (!ensureRuntimeAlive()) return;
    var panel = findActivePanel();
    ...
    var seq = ++embeddedRefreshSeq;
    var cfg = configFromSettings(currentSettings);
    var built = await buildCurrentPlanDetailed(cfg);
    if (seq !== embeddedRefreshSeq) return;
```
```js
  async function checkForWaveform() {
    var wait = waveformWait;
    function canRefresh() {
      return wait && wait === waveformWait && wait.seq === embeddedRefreshSeq && executor.getState().state === 'idle';
    }
    ...
    } else {
      wait.tried = true;
      scheduleEmbeddedRefresh(1);
    }
  }
```
**Failure mode** — `checkForWaveform()` checks `executor.getState().state === 'idle'` only when scheduling `scheduleEmbeddedRefresh(1)`. `refreshEmbeddedSurface()` never checks `executor.getState().state === 'idle'` on entry or after `await buildCurrentPlanDetailed(cfg)`. When a run starts before the 1ms timer fires (as happens when `applyPlan`'s `fetchEnvelope()` and `checkForWaveform()` both observe the arriving waveform on the same tick, or when an Intervals run starts immediately) or while a multi-chunk refresh is awaiting `buildCurrentPlanDetailed(cfg)`, `refreshEmbeddedSurface()` runs during the active/paused run, issuing `snapshot`, `envelope`, and `geometry` requests to the page bridge, overwriting `lastSnapshot`/`lastAnalysis`/`lastPlan` with mid-run state, calling `studioUI.updateState(...)`, and updating `timelineOverlay`. Executed proof (`repro/break-refresh-during-run.test.js`) fails all 3 cases (`1 !== 0` envelope during Quiet run, `2 !== 1` envelope during paused Intervals run, `2 !== 1` geometry during paused Intervals run), directly breaking #61's criterion "It never refreshes during a run."
**Recommended fix**
```diff
--- a/content.js
+++ b/content.js
@@ -796,6 +796,7 @@
   async function refreshEmbeddedSurface() {
     // After an update this can be the old script, which must not put its bar back.
     if (!ensureRuntimeAlive()) return;
+    if (executor.getState().state !== 'idle') return;
     var panel = findActivePanel();
     if (!panel) {
       if (studioUI) studioUI.unmount();
@@ -814,7 +815,7 @@
     var seq = ++embeddedRefreshSeq;
     var cfg = configFromSettings(currentSettings);
     var built = await buildCurrentPlanDetailed(cfg);
-    if (seq !== embeddedRefreshSeq) return;
+    if (seq !== embeddedRefreshSeq || executor.getState().state !== 'idle') return;
 
     waveformWait = built.needsWaveform ? { panel: panel, seq: seq, tried: !!built.unreadable } : null;
     lastSnapshot = built.snapshot || null;
```
**Remediation brief**
- **Design intent:** `refreshEmbeddedSurface()` owns mounting the bar, building the preview plan, setting `waveformWait`, and refreshing the timeline overlay while idle. Active run progress updates belong exclusively to `executor`'s `onProgress` callback (`content.js:896-899`). Every run exit path (`handleApply` at `content.js:1264` and `handleRevert` at `content.js:1281`) unconditionally calls `scheduleEmbeddedRefresh(200)` after `executor` returns to `'idle'`, so aborting `refreshEmbeddedSurface()` whenever `executor.getState().state !== 'idle'` (both before starting work and after `await buildCurrentPlanDetailed(cfg)`) never drops the post-run plan refresh even if `checkForWaveform()` already set `wait.tried = true` or `seq` was incremented.
- **Full surface:** `content.js:797-835` (`refreshEmbeddedSurface`). All callers of `scheduleEmbeddedRefresh` (`content.js:733`, `861`, `980`, `1053`, `1264`, `1281`) flow through `refreshEmbeddedSurface()`.
- **Must preserve:** Post-run plan rebuild after `apply` and `revert` (`tests/late-waveform.test.js` "waits for a run to end before it makes the plan", `tests/studio-bar.test.js` "Inspect during a run started from the popup" and "a run with nothing to do"); live run progress updates via `executor.onProgress` (`tests/executor.test.js`); all 179 tests in `tests/*.test.js`.
- **Do not touch:** `checkForWaveform()`'s `tried` reset/stop state machine (`content.js:856-862`), `refreshOverlayOnly()` viewport-shift handler (`content.js:1022-1030`), and `handleApply`/`handleRevert` post-run `scheduleEmbeddedRefresh(200)` calls (`content.js:1264`, `1281`).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-61/repro/break-refresh-during-run.test.js` (fails 3/3 at `1fbdb64`; must pass 3/3 after the fix, along with `node --test tests/*.test.js`).

### 2. Navigation session reset leaves a queued refresh timer armed, showing the previous video's plan on a reused panel — MEDIUM
- **Location:** `content.js:902-920`
- **Attribution:** Pre-existing, exposed — `git show 88073ec59077ff58b86ade6990f03e6c7b8c7145:content.js` lines 875-892 show `resetEditorSession` already lacked `clearTimeout(embeddedRefreshTimer)` on `$BASE` (and lacked `embeddedRefreshSeq++`). Commit `76e7a0c` ("yt-ad-optimizer#61 Make the plan when the waveform arrives late") modified `resetEditorSession` to add `waveformWait = null;` and `embeddedRefreshSeq++;` to protect reused panels, and added `checkForWaveform()` as a new caller of `scheduleEmbeddedRefresh()`, leaving queued timers uncancelled during the 450ms settle window after navigation.
- **Real-world trigger:** While viewing Video A in YouTube Studio, a Studio DOM mutation (`scheduleStatusBroadcast` -> `scheduleEmbeddedRefresh(180)`), preset click (`onSettingsChange` -> `scheduleEmbeddedRefresh(120)`), or popup settings sync (`onStorageChanged` -> `scheduleEmbeddedRefresh(150)`) arms `embeddedRefreshTimer`, and Studio navigates via SPA to Video B reusing the same `<ytve-ad-breaks-editor-options-panel>` element while Video A's waveform/duration are still attached for ~200ms. `urlTimer` detects `location.href !== lastHref`, calls `resetEditorSession('navigation')` (which unmounts the bar), and calls `scheduleStatusBroadcast()` (450ms debounce). The uncancelled `embeddedRefreshTimer` fires inside that 450ms window, remounts the bar on Video B's URL, and displays Video A's plan with an enabled Apply button.
**Evidence** — `content.js:902-920`:
```js
  function resetEditorSession(reason) {
    if (executor.getState().state !== 'idle') {
      executor.stop();
      log('Session changed (' + reason + '); stopped active run', 'warn');
    }
    cachedEnvelope = null;
    cachedAnalysis = null;
    lastSnapshot = null;
    lastAnalysis = null;
    lastPlan = null;
    waveformWait = null;
    embeddedRefreshSeq++; // a plan still being built is for the old session
    executor.resetJournal();
    clearPendingBridgeRequests();
```
**Failure mode** — After `urlTimer` detects navigation to `xyz98765` (Video B, real plan `Add 6 slots`) and runs `resetEditorSession('navigation')`, the uncancelled `embeddedRefreshTimer` fires 80ms later (before Studio replaces Video A's data on the reused panel and before `scheduleStatusBroadcast()`'s 450ms debounce expires), remounting the bar and rendering Video A's enabled `Add 10 slots` plan on Video B. Executed proof (`repro/break-reset-session-stale-timer.test.js`) fails with `actual: [ 'Add 10 slots', 'Add 6 slots' ]` vs `expected: [ 'Add 6 slots' ]`, violating #61's "Must stay true: A panel that Studio reuses for another video never shows a plan for the wrong one."
**Recommended fix**
```diff
--- a/content.js
+++ b/content.js
@@ -910,6 +910,8 @@
     lastAnalysis = null;
     lastPlan = null;
     waveformWait = null;
+    clearTimeout(embeddedRefreshTimer);
+    embeddedRefreshTimer = null;
     embeddedRefreshSeq++; // a plan still being built is for the old session
     executor.resetJournal();
     clearPendingBridgeRequests();
```
**Remediation brief**
- **Design intent:** `resetEditorSession()` tears down all state and pending work from the previous video or panel session before the new session starts. Both callers (`scheduleStatusBroadcast` at `content.js:974` and `urlTimer` at `content.js:1006`) immediately schedule the new session's refresh after `resetEditorSession()` returns (directly via `scheduleEmbeddedRefresh(1)` when a new panel is present, or via `scheduleStatusBroadcast()`'s 450ms settle debounce on navigation). Cancelling `embeddedRefreshTimer` inside `resetEditorSession()` ensures neither in-flight (`embeddedRefreshSeq++`) nor queued (`embeddedRefreshTimer`) refreshes from the old session can fire on the new session.
- **Full surface:** `content.js:902-920` (`resetEditorSession`). Callers verified by grep: `content.js:974` (`scheduleStatusBroadcast`) and `content.js:1006` (`urlTimer`).
- **Must preserve:** Panel-reuse tests in `tests/late-waveform.test.js` ("never shows the plan of the last video when Studio reuses the panel for another", "does not say \"Session reset\" when the panel is reused while a plan is being made"); editor remount and navigation flows in `tests/studio-bar.test.js` and `tests/late-waveform.test.js`; all 179 tests in `tests/*.test.js`.
- **Do not touch:** `scheduleStatusBroadcast()`'s 450ms debounce (`content.js:995`) and `urlTimer`'s 1000ms navigation check (`content.js:1002-1010`), which remain unchanged.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-61/repro/break-reset-session-stale-timer.test.js` (fails at `1fbdb64`; must pass after the fix, along with `node --test tests/*.test.js`).

## Reviewed and Dismissed
- cleared: `content.js:847-863` and `page-bridge.js:445-470`, panel hidden/covered during `await callBridge('capabilities')` — `capabilities` is answered synchronously inside `dispatchEvent`, so `await` yields only a single microtask, and `isVisible(wait.panel)` and `findActivePanel() !== wait.panel` already guard entry.
- held: non-finite `durationMs` (`Infinity` on `ytve-framestamp-input`, serialized to `null` by JSON) and a throwing `audioWaveformData.length` getter — executed in `mktemp -d`; neither crashes the script or triggers an `envelope` retry loop (manufactured inputs).
- cleared: `content.js:1112`, `buildCurrentPlanDetailed` rejecting `!(snap.durationMs > 0)` when video length arrives during `fetchEnvelope` — `handlePreview` (`content.js:1178`) and `applyPlan` (`content.js:1213`) match `$BASE`'s rejection in `Planner.buildPlan`, while `refreshEmbeddedSurface` sets `needsWaveform: true` and succeeds on the next check.
- held: unreadable waveform throwing inside `processChunk` (index 5, past `waveformKey`) — executed in `mktemp -d`; `page-bridge.js:393` sets `{ unreadable: true }`, `checkForWaveform()` retries once (`envTries: 1, envExtra: 0`) and stops polling (`capExtra: 0`).
- held: 6-hour video (`21600000` ms, 11 chunks) in a 60s-throttled tab — executed in `mktemp -d` over 15 simulated minutes; retrying after 8s timeouts is intentional for hidden tabs and converges to the expected plan (`Add 46 slots`) once the first pass populates `envelopeCache`.
- held: missing page bridge (`capabilities` 2500ms timeout) — executed in `mktemp -d` without `page-bridge.js`; after the initial refresh settles (`t > 12.5s`), `checkForWaveform()` neither throws nor redraws the bar across 10 timeout ticks (`sameBtn: true, capsDelta: 10`).
- held: extension replaced (`chrome.runtime.id = undefined`) mid-`buildCurrentPlanDetailed` — executed in `mktemp -d`; `__midRollCleanup()` unmounts the bar (`hostPresent: false`) and stops `urlTimer`, leaving no UI drawn (one stray `geometry` request from `refreshOverlayOnly` is pre-existing from `$BASE`).
- held: opening the editor in `interval` or `cleanup` with `durationMs: 0` and `waveform: null` — executed in `mktemp -d`; both strategies make `0` `capabilities` and `0` `envelope` calls.
- held: popup `chrome.storage.sync.onChanged` switching strategy from `quiet` to `interval` while waiting — executed in `mktemp -d`; `embeddedRefreshSeq++` and the subsequent refresh stop `capabilities` polling immediately (`capsExtra: 0`).
- held: closing the editor (`panel.remove()` + Studio mutation) while `waveformWait` is active — executed in `mktemp -d`; `capabilities` polling stops immediately and the bar unmounts (`capsExtra: 0, hostPresent: false`).

## Verdict
**Not ready to merge.** Two proven MEDIUM breaks block the merge:
1. Waveform-wait refresh runs or finishes during an active executor run (MEDIUM, introduced — merge blocker).
2. Navigation session reset leaves a queued refresh timer armed, showing the previous video's plan on a reused panel (MEDIUM, pre-existing/exposed — merge blocker).

## Remediation — 2026-12-30

| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `8d8afb0` yt-ad-optimizer#61 pre-PR review 3 finding 1: Keep the plan refresh out of a run | red→green: `node --test docs/reviews/yt-ad-optimizer-61/repro/break-refresh-during-run.test.js` (3 of 3 pass), and 3 new tests in `tests/late-waveform.test.js` that fail without the fix | 0 | fixed, proved by execution |
| 2 (MEDIUM) | `4b9e537` yt-ad-optimizer#61 pre-PR review 3 finding 2: Drop a due plan refresh when Studio opens another video | red→green: `node --test docs/reviews/yt-ad-optimizer-61/repro/break-reset-session-stale-timer.test.js`, and 1 new test in `tests/late-waveform.test.js` that fails without the fix | 0 | fixed, proved by execution |

After both fixes `node --test tests/*.test.js` passes 183 of 183, and `node --check` passes on every tracked `.js` file.

Each of the two checks in finding 1 is needed. With only the check at the start, the long-video test fails. With only the check after the plan is built, the other two fail.

### Open, not fixed
- A run that a navigation stops still shows the last video's plan on a reused panel. `resetEditorSession('navigation')` stops the run, then `handleApply` ends and calls `scheduleEmbeddedRefresh(200)`, which is after the reset cancelled the timer and before the 450 ms settle time is over. Executed with the harness of `tests/late-waveform.test.js`: pause an Intervals run, change `location.href` with the old video's data still on the page, and wait 500 ms. The bar shows `Add 9 slots` of the last video, then `Add 6 slots` when the new data is there. `content.js` from `88073ec` does the same, so this branch did not introduce it. Not fixed because the finding 2 brief lists that call under Do not touch.

## Approach decisions
- A plan refresh runs only while the executor is idle, checked in `refreshEmbeddedSurface()` before it starts and after the plan is built. Its callers stay as they are, and the refresh that every run and revert schedules at its end makes up for a dropped one (finding 1, `8d8afb0`).
- `resetEditorSession()` cancels the scheduled refresh beside `embeddedRefreshSeq++`, as review 1 recorded (finding 2, `4b9e537`).
