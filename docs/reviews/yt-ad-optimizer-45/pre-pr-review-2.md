# Pre-PR review: yt-ad-optimizer#45 Fix December 2026 audit bugs (adversarial)

**Branch:** `yt-ad-optimizer-45-audit-bugs` vs `origin/main` (merge-base `97f663a862d83a493435f13e449683e871820945`)
**Reviewed at:** HEAD `b9932d7685d5ba5178c20851277f0923981b8f2a` (`yt-ad-optimizer#45 pre-PR review 1`), clean working tree, 15 files total, +1386 / −399
**Reviewed against:** `nick-vogel/yt-ad-optimizer#45` and sub-issues `#37`, `#38`, `#39`, `#40`, `#41`, `#42`, `#43`, `#44`; `PRIVACY.md`
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` | Passed (139/139) |
| Attack 1: Extension update during in-flight refresh (`content.js`, #42) | Executed Node harness loading old + new `content.js` with MAIN-world bridge delay | **Broke** — dead old script mounts a second `#midroll-mgr-overlay-host` (2 overlays) |
| Attack 2: Two-tab Guided Queue redraw ping-pong and cleared-queue resurrection (`content.js`, #40) | Executed Node harness with two tabs on different queued videos sharing `chrome.storage.local` | **Broke** — 6 storage writes across 3 alternating redraws; in-flight redraw resurrects cleared queue |
| Attack 3: `buildIntervalPlan` start-slot allowance vs second existing slot (`lib/planner.js`, #44) | Executed Node script calling `Planner.buildPlan` with slots at `45ms` and `119970ms` | **Broke** — places `01:00` even though `01:59.97` is `59.97s < 60s` away |
| Attack 4: Double-clicking `Add` in Studio bar while planning awaits bridge (`content.js`, #39) | Executed Node harness clicking `.btn-primary` twice while `snapshot` bridge call is pending | **Broke** — starts 2 concurrent `handleApply` runs, clears logs, logs `Added undefined/undefined slots` |
| Attack 5: Popup-started run while Studio bar number input retains `shadow.activeElement` (`lib/studio-ui.js`, #44) | Executed Node harness focusing `Every` input, then pushing `runState.state = 'running'` | **Broke** — bar skips `renderBar()` and shows no progress bar or Pause/Stop controls |
| Attack 6: Scientific notation `1e2` in Studio bar number inputs (`lib/studio-ui.js`, #44) | Executed Node harness setting `everyIn.value = '1e2'` and dispatching `change` | **Broke** — `parseInt` saves `intervalSec = 1` instead of `100` |
| Attack 7: Guide curves in long/medium silences and blocked-pause Inspect reasons (`lib/audio-analysis.js`, `lib/planner.js`, #37, #44) | Executed matrix across 4 curves, 4 synthetic audio modes, 10 start times, 21 pause offsets, and blocked pause at `1:09-1:11` | **Held** — 0 false `no_silence` skips; blocked pause reports `auto_conflict` |
| Attack 8: Custom minimum gap in long silences with and without obstacles (`lib/audio-analysis.js`, `lib/planner.js`, #38) | Executed matrix across 5 gaps (`5s–300s`), 4 audio modes, plus auto slot and sponsor zone inside silence | **Held** — 0 spacing violations and 0 dropped cadence slots |
| Attack 9: Studio bar `Add` disabled across setting changes and stale slot counts (`lib/studio-ui.js`, `content.js`, #39) | Verified via code trace and existing suite `tests/studio-bar.test.js` | **Held** — `dropPlan()`, `embeddedRefreshSeq++`, and `countChanged()` block stale runs |
| Attack 10: Keyboard focus restoration and Escape containment in Studio bar and Inspect (`lib/studio-ui.js`, #43, #44) | Executed Node harness across row click, checkbox untick, Exclude, filter tab, preset, Seek, Customize endpoints, and plan drop | **Held** — focus restored and Escape never leaks to Studio |
| Attack 11: `getQueueSummary` on revisited finished videos and `popup.js` tab isolation, `readWholeNumber`, late preview, and `done` notice (`lib/queue.js`, `popup.js`, #41, #44) | Executed Node harness across `Queue.getQueueSummary` and `popup.js` DOM/chrome stubs | **Held** — all five behaviors held as specified |
| Attack 12: `PRIVACY.md` claims on expired queue deletion and waveform cache lifetime (`PRIVACY.md`, `content.js`, `page-bridge.js`, #44) | Executed `content.js` on Content list with expired queue (before and after `getQueue`) and inspected `page-bridge.js` `envelopeCache` | **Held** — both statements match live behavior |
| Static check A: `popup.js:1036` `sender.tab` when `sender` is `undefined` | Code inspection against Chrome/Firefox `chrome.runtime.onMessage` contract | **Cleared** — browser always supplies a `MessageSender` object |
| Static check B: `lib/studio-ui.js:577` `state.plan` dereference inside `cta` click handler | Code inspection of `updateApplyButton`, `dropPlan`, `resetSession`, `updateState` | **Cleared** — `cta.disabled` is `true` whenever `!state.plan \|\| !state.plan.ok` |

**Overall:** The silence planning fixes (`#37`, `#38`), popup isolation and input fixes (`#41`, `#44`), Inspect keyboard focus restoration (`#43`), and `PRIVACY.md` updates all held under adversarial execution. Two merge-blocking MEDIUM breaks remain where the fixes for `#42` and `#40` have async/multi-tab holes: an extension update during an in-flight refresh still lets the dead content script mount a duplicate timeline overlay, and two open Studio tabs on different queued videos still ping-pong storage writes on every DOM redraw and can resurrect a cleared queue. Four LOW breaks (one introduced in `buildIntervalPlan`, three pre-existing) are also proved for follow-up.

## Confirmed Issues

### 1. Dead content script re-mounts a second timeline overlay (`#midroll-mgr-overlay-host`) when an extension update lands during an in-flight refresh — MEDIUM
- **Location:** `content.js:746-821` (`refreshOverlayOnly`, `refreshEmbeddedSurface`), `content.js:728-731` (`onSeek`), `content.js:1012-1035` (`window.__midRollCleanup`)
- **Attribution:** Pre-existing, exposed (incomplete fix for `#42`) — commit `b5f028f` (`yt-ad-optimizer#42 Clear what an old version left in the open editor`) added `if (!ensureRuntimeAlive()) return;` at `content.js:787` and startup removal of `#midroll-mgr-*` hosts at `content.js:47-48`, leaving the post-`await` continuation of `refreshEmbeddedSurface` and all of `refreshOverlayOnly` unguarded. On `$BASE` (`97f663a`: `content.js:737-792`), neither function checked runtime validity.
- **Real-world trigger:** In Chrome, the extension updates or reloads while the mid-roll editor is open and `refreshEmbeddedSurface()` is awaiting `buildCurrentPlanDetailed()` (or a viewport event triggered `refreshOverlayOnly()` awaiting `callBridge('geometry')`). The new content script loads in a fresh isolated world, removes the old `#midroll-mgr-*` hosts, and mounts its own bar and pins. Because `page-bridge.js` runs in the page's MAIN world, it still answers the old script's in-flight `ytadopt-request-v2` message; the old script resumes after `await`, calls `timelineOverlay.update()`, and `ensureMounted()` sees its old `host` was detached and appends a second `#midroll-mgr-overlay-host` on top of the live pins. This breaks `#42`'s requirement of one bar and one working set of pins after an update in Chrome.

**Evidence** — `content.js:746-757`, `content.js:801-821`
```js
  async function refreshOverlayOnly() {
    if (!timelineOverlay) return;
    var panel = findActivePanel();
    if (!panel || !lastPlan || !lastSnapshot || lastSnapshot.editorDisabled) {
      timelineOverlay.hide('inactive');
      return;
    }
    var geoRes = await callBridge('geometry', {}, 1500);
```
```js
    var seq = ++embeddedRefreshSeq;
    var cfg = configFromSettings(currentSettings);
    var built = await buildCurrentPlanDetailed(cfg);
    if (seq !== embeddedRefreshSeq) return;
    ...
    await refreshOverlayOnly();
```

**Failure mode** — Old content script starts `refreshEmbeddedSurface()` and awaits `snapshot` → extension updates (`chrome.runtime.id` becomes `undefined` in old world) and new script mounts 1 bar + 1 overlay → MAIN-world bridge answers old script's `snapshot` and `geometry` requests → `doc.querySelectorAll('#midroll-mgr-overlay-host').length` becomes `2` instead of `1`.

**Recommended fix**
```diff
--- a/content.js
+++ b/content.js
@@ -744,12 +744,14 @@
   var embeddedRefreshTimer = null;
 
   async function refreshOverlayOnly() {
+    if (!ensureRuntimeAlive()) return;
     if (!timelineOverlay) return;
     var panel = findActivePanel();
     if (!panel || !lastPlan || !lastSnapshot || lastSnapshot.editorDisabled) {
       timelineOverlay.hide('inactive');
       return;
     }
     var geoRes = await callBridge('geometry', {}, 1500);
+    if (!ensureRuntimeAlive()) return;
     if (!geoRes || !geoRes.success || !geoRes.data) {
       timelineOverlay.hide('no_geometry');
       return;
@@ -801,6 +803,7 @@
     var seq = ++embeddedRefreshSeq;
     var cfg = configFromSettings(currentSettings);
     var built = await buildCurrentPlanDetailed(cfg);
+    if (!ensureRuntimeAlive()) return;
     if (seq !== embeddedRefreshSeq) return;
 
     lastSnapshot = built.snapshot || null;
@@ -1012,6 +1015,11 @@
   window.__midRollCleanup = function () {
     try { observer.disconnect(); } catch (_) {}
     try { clearInterval(urlTimer); } catch (_) {}
+    try { clearTimeout(embeddedRefreshTimer); } catch (_) {}
+    try { clearTimeout(readinessDebounce); } catch (_) {}
+    try { clearTimeout(geoTickTimer); } catch (_) {}
+    try { clearTimeout(settingsSaveTimer); } catch (_) {}
+    embeddedRefreshSeq++;
     try { document.removeEventListener('ytadopt-response-v2', onBridgeResponse); } catch (_) {}
     try { document.removeEventListener('visibilitychange', onVisibilityChange); } catch (_) {}
     try { window.removeEventListener('resize', onViewportShift); } catch (_) {}
```

**Remediation brief**
- **Design intent:** `content.js` runs in an isolated world that loses `chrome.runtime.id` on extension update, while `page-bridge.js` stays alive in the MAIN world and keeps answering `ytadopt-request-v2` events. Every async continuation in `content.js` that can mount or update DOM must re-check `ensureRuntimeAlive()` after each `await`, and `__midRollCleanup` must cancel all pending timers and bump `embeddedRefreshSeq` so an orphaned instance can never re-mount UI or overlay hosts after the new instance strips them.
- **Full surface:** `content.js:746-757` (`refreshOverlayOnly`), `content.js:801-821` (`refreshEmbeddedSurface`), `content.js:1012-1035` (`window.__midRollCleanup`). `onSeek` (`content.js:728-731`) and `onViewportShift` (`content.js:981-988`) both route through `refreshOverlayOnly()`, so guarding `refreshOverlayOnly()` at entry and post-`await` covers them as well.
- **Must preserve:** Live refreshes, overlay alignment on seek/scroll/resize, and single-instance update cleanup in `tests/studio-bar.test.js` (`after an extension update with the editor open`) and `tests/queue-launcher.test.js`. When `selfRuntimeValid()` is `true`, `ensureRuntimeAlive()` returns `true` with no side effects.
- **Do not touch:** `content.js:47-48` startup host removal (needed for Firefox where the old script stops running immediately).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-45/repro/break-1-update-duplicate-overlay.test.js`

---

### 2. Two open Studio tabs on different queued videos ping-pong `guidedQueueV2` writes on every DOM redraw and can resurrect a cleared queue — MEDIUM
- **Location:** `content.js:477-483` (`refreshGuidedQueueUI`), `content.js:419-424` (`onClear`), `content.js:970-976` (`urlTimer`), `content.js:1268-1273` (`clearQueue`)
- **Attribution:** Pre-existing, exposed (incomplete fix for `#40`) — commit `8e2ce6d` (`yt-ad-optimizer#40 Keep two Studio tabs from changing each other's queue video`) made `Queue.syncQueueToVideo` return the same reference when unchanged and updated `refreshGuidedQueueUI` to `if (q !== stored) saveGuidedQueue(q)`. On `$BASE` (`97f663a`: `content.js:471-473`), `if (synced !== q) saveGuidedQueue(synced)` wrote on every redraw in both single-tab and two-tab sessions; `8e2ce6d` stops single-tab writes, but two tabs on different queued videos still overwrite storage on every Studio DOM mutation.
- **Real-world trigger:** The two-tab scenario of `#40`: Tab A is open on video 1 and Tab B on video 2 of the same Guided Queue. Studio mutates the DOM frequently (hover, timers, playback), triggering `MutationObserver` → `scheduleStatusBroadcast()` → `refreshGuidedQueueUI()`. Tab A sees Tab B's `currentIndex` in storage (`q !== stored`) and writes video 1 back; Tab B sees Tab A's write and writes video 2 back. If Tab A's async `chrome.storage.local.get` reads the queue just before the user clicks End Queue in Tab B, Tab A's callback sees `q !== stored` and writes the deleted queue back into `chrome.storage.local`.

**Evidence** — `content.js:477-483`
```js
    loadQueueForPage(function (q, stored) {
      if (!q || !q.active) {
        queueUI.hide();
        return;
      }
      if (q !== stored) saveGuidedQueue(q);
```

**Failure mode** — Tab A settled on `vid00001` and Tab B settled on `vid00002` → 3 alternating DOM mutations produce `6` writes to `guidedQueueV2` instead of `0`; when a DOM redraw in Tab A starts its `local.get` just before Tab B handles `clearQueue`, Tab A's callback re-writes `guidedQueueV2` so storage holds the resurrected queue instead of `undefined`.

**Recommended fix**
```diff
--- a/content.js
+++ b/content.js
@@ -276,6 +276,7 @@
   var collectingPages = false;
   var launcherGate = Queue ? Queue.createLauncherGate() : null;
   var collectStopRequested = false;
+  var lastSyncedQueueVideoId = null;
   var lastQueueStatusNote = '';
 
   function findNextPageButton() {
@@ -417,6 +418,7 @@
     },
     onClear: function () {
       collectStopRequested = true;
+      lastSyncedQueueVideoId = null;
       lastQueueStatusNote = '';
       saveGuidedQueue(null, function () {
         refreshGuidedQueueUI();
@@ -474,12 +476,17 @@
       return;
     }
 
+    var pageVideoId = Queue.extractVideoIdFromHref(location.href);
     loadQueueForPage(function (q, stored) {
       if (!q || !q.active) {
+        lastSyncedQueueVideoId = null;
         queueUI.hide();
         return;
       }
-      if (q !== stored) saveGuidedQueue(q);
+      if (q !== stored && pageVideoId !== lastSyncedQueueVideoId) {
+        saveGuidedQueue(q);
+      }
+      lastSyncedQueueVideoId = pageVideoId;
 
       var panel = findActivePanel();
       var ineligibleReason = null;
@@ -970,6 +977,7 @@
   var urlTimer = setInterval(function () {
     if (!ensureRuntimeAlive()) return;
     if (location.href !== lastHref) {
       lastHref = location.href;
+      lastSyncedQueueVideoId = null;
       resetEditorSession('navigation');
       scheduleStatusBroadcast();
     }
@@ -1266,6 +1274,7 @@
       return;
     }
     if (msg.type === 'clearQueue') {
+      lastSyncedQueueVideoId = null;
       saveGuidedQueue(null, function () {
         if (queueUI) queueUI.hide();
         sendResponse({ ok: true });
```

**Remediation brief**
- **Design intent:** `loadQueueForPage` already syncs the queue to the current tab's video on read for rendering (`refreshGuidedQueueUI`), advancing (`advanceAndNavigate`), and popup queries (`getQueue`). Persisting that sync to storage is only needed once when a tab first lands on a queued video (so resuming from the Content list follows a manual jump), never repeatedly on passive Studio DOM redraws after the tab has already settled on that video. Resetting `lastSyncedQueueVideoId` on URL change, queue clear, or inactive queue ensures navigating to a new video or starting a new queue still persists once.
- **Full surface:** `content.js:279` (state declaration), `content.js:419-424` (`onClear`), `content.js:477-485` (`refreshGuidedQueueUI`), `content.js:970-976` (`urlTimer`), `content.js:1268-1273` (`clearQueue`). Note that if an initial page load on a newly navigated video still overlaps an exact-millisecond `clearQueue` in another tab, `lastSyncedQueueVideoId` does not block that single initial sync; this closes the recurring MutationObserver ping-pong and settled-tab resurrection.
- **Must preserve:** `tests/queue-launcher.test.js` (`writes nothing on a redraw with nothing changed, and saves a video the user jumped to once`, `Next finishes the video on this page after another tab made its own video current`, `tells the popup about the video on this page after another tab made its own video current`) and `tests/queue.test.js`.
- **Do not touch:** `lib/queue.js:80-94` (`syncQueueToVideo` pure reference-identity semantics — verified by `tests/queue.test.js`).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-45/repro/break-2-two-tab-queue-resurrect.test.js`

---

### 3. `buildIntervalPlan` start-slot allowance skips checking a second existing slot that is closer than `intervalMs` — LOW
- **Location:** `lib/planner.js:665-677` (`buildIntervalPlan`)
- **Attribution:** Introduced by `8ef29fb` (`yt-ad-optimizer#44 Place the first interval when a start slot is already there`). On `$BASE` (`97f663a`: `lib/planner.js:639-641`), `threshold` was always `intervalMs` with no start-slot subtraction.
- **Real-world trigger:** A video has an existing start slot within `exactTolMs` (`500ms`) of zero (such as `45ms` at 30fps, or a manual slot at `400ms`) and a second existing slot just before `2 × intervalSec` (e.g., an auto slot at `01:59.97`, `119,970ms`, with `intervalSec = 60` and `avoidExisting = true`). Because `nearestSlot(existing, 60000)` returns only the single closest slot (`45ms`, distance `59,955ms`) and relaxes `nearThreshold` to `60000 - 45 = 59,955ms`, the second slot at `119,970ms` (distance `59,970ms < 60,000ms`) is never checked and `01:00` is proposed anyway. Rated LOW because the overlap window is at most `45ms` for a 30fps start slot (up to `499ms` for a manual slot near zero).

**Evidence** — `lib/planner.js:665-670`
```js
      var near = nearestSlot(existing, roundedMs);
      var threshold = avoidExisting ? intervalMs : exactTolMs;
      // A start slot sits a few milliseconds after zero. Count the interval from zero.
      var isNearStart = near && avoidExisting && near.slot.timeMs < exactTolMs;
      var nearThreshold = isNearStart ? Math.max(exactTolMs, threshold - near.slot.timeMs) : threshold;
      if (near && near.distMs < nearThreshold) {
```

**Failure mode** — `Planner.buildPlan({ durationMs: 600000, slots: [{ timeMs: 45, type: 'manual' }, { timeMs: 119970, type: 'auto' }] }, null, { strategy: 'interval', intervalSec: 60, startSec: 60, avoidExisting: true })` includes `60000ms` in `plan.additions` even though `119970 - 60000 = 59970 < 60000`.

**Recommended fix**
```diff
--- a/lib/planner.js
+++ b/lib/planner.js
@@ -662,12 +662,21 @@
         continue;
       }
 
-      var near = nearestSlot(existing, roundedMs);
       var threshold = avoidExisting ? intervalMs : exactTolMs;
-      // A start slot sits a few milliseconds after zero. Count the interval from zero.
-      var isNearStart = near && avoidExisting && near.slot.timeMs < exactTolMs;
-      var nearThreshold = isNearStart ? Math.max(exactTolMs, threshold - near.slot.timeMs) : threshold;
-      if (near && near.distMs < nearThreshold) {
+      var near = null;
+      for (var ei = 0; ei < existing.length; ei++) {
+        var ex = existing[ei];
+        var exDist = Math.abs(ex.timeMs - roundedMs);
+        var exThreshold = (avoidExisting && ex.timeMs < exactTolMs)
+          ? Math.max(exactTolMs, threshold - ex.timeMs)
+          : threshold;
+        if (exDist < exThreshold && (!near || exDist < near.distMs)) {
+          near = { slot: ex, distMs: exDist };
+        }
+      }
+      if (near) {
         skipped.push({
           timeMs: roundedMs,
           reason: avoidExisting
```

**Remediation brief**
- **Design intent:** The start-slot allowance is meant to relax spacing only against a start slot sitting a few milliseconds past zero, never to suppress conflict detection against any other existing slot in `existing`. Evaluating each existing slot against its own effective threshold preserves the exact nearest-conflict skip message while checking every slot.
- **Full surface:** `lib/planner.js:665-678` (`buildIntervalPlan`). Check the symmetric `endpointAdds` check right below (`lib/planner.js:679-684`): `endpointAdds` holds at most two endpoints (start and end), and on videos long enough to place intervals (`durationMs > 2 * intervalMs`) the end slot cannot sit within `exactTolMs` of `2 * intervalMs` without being closer than `startOffsetMs` only on tiny videos; applying the same per-slot check to `endpointAdds` keeps both paths identical.
- **Must preserve:** `tests/planner.test.js` (including the start-slot interval placement test added in `8ef29fb` and existing `avoidExisting` skip reason formatting).
- **Do not touch:** `buildQuietPlan` and `buildGuidedCurvePlan` (verified in Attacks 7 and 8).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-45/repro/break-3-interval-second-neighbor.test.js`

---

### 4. Double-clicking `Add` in the Studio bar while planning awaits the bridge starts a second concurrent `handleApply`, wipes logs, and logs `Added undefined/undefined slots` — LOW
- **Location:** `content.js:733-738` (`studioUI.onApply`), `content.js:1160-1208` (`applyPlan`, `handleApply`), `content.js:1281-1291` (`apply` message handler)
- **Attribution:** Pre-existing, untouched — on `$BASE` (`97f663a`: `content.js:723-727`, `:1138-1186`), `onApply` called `handleApply` directly with no in-flight guard while `buildCurrentPlanDetailed` awaited the bridge. Commits `a04b23a`/`518001f` extracted `applyPlan` and added `expectedCount` without adding an apply lock.
- **Real-world trigger:** User clicks `Add` twice quickly in the Studio bar before `buildCurrentPlanDetailed` finishes awaiting `snapshot`/`envelope` from `page-bridge.js` (especially noticeable in Quiet Breaks on long videos). The second `handleApply` clears `logHistory`, calls `executor.runInsertions` after the first run has set `state = 'running'`, receives `{ ok: false, reason: 'already_running' }`, and logs `Added undefined/undefined slots. Review and click Continue/Save in Studio.`. Rated LOW because `executor.runInsertions` rejects the second call so no duplicate slots are inserted.

**Evidence** — `content.js:733-738`, `content.js:1192-1208`
```js
    onApply: function (opts) {
      var cfg = configFromSettings(currentSettings);
      cfg.excludedKeys = (opts && opts.excludedKeys) || [];
      cfg.expectedCount = opts && opts.expectedCount;
      handleApply(cfg);
    },
```
```js
      var insRes = await executor.runInsertions(filteredPlan, { pacingMs: config.pacingMs });
      log('Added ' + insRes.confirmed + '/' + insRes.total + ' slots. Review and click Continue/Save in Studio.');
```

**Failure mode** — Clicking `.btn-primary` twice while `snapshot` bridge reply is pending logs `=== Starting interval run` twice and logs `Added undefined/undefined slots. Review and click Continue/Save in Studio.`.

**Recommended fix**
```diff
--- a/content.js
+++ b/content.js
@@ -1156,6 +1156,8 @@
     return true;
   }
 
+  var applyingRun = false;
+
   async function applyPlan(config) {
     var built = await buildCurrentPlanDetailed(config);
     var plan = built.plan;
@@ -1195,16 +1197,22 @@
   }
 
   async function handleApply(config) {
+    if (applyingRun || executor.getState().state !== 'idle') return;
+    applyingRun = true;
     clearLogs();
     log('=== Starting ' + (config.strategy || 'quiet') + ' run (v' + VERSION + ') ===');
     try {
       await applyPlan(config);
     } catch (err) {
       log('Unexpected error: ' + ((err && err.message) || String(err)), 'error');
+    } finally {
+      applyingRun = false;
     }
     log('=== Complete ===');
     safeSendMessage({ type: 'done', runState: executor.getState() });
     scheduleEmbeddedRefresh(200);
   }
```

**Remediation brief**
- **Design intent:** `handleApply` performs async bridge calls (`buildCurrentPlanDetailed`) before `executor.runInsertions` or `executor.runDeletions` transitions `executor` out of `'idle'`. A synchronous `applyingRun` guard released in `finally` prevents a second click from entering `handleApply` during that async planning window.
- **Full surface:** `content.js:1197-1212` (`handleApply`) and `content.js:1281` (`apply` message handler: `if (applyingRun || executor.getState().state !== 'idle')`). `handleRevert` (`content.js:1210`) immediately enters `executor.revertLastRun` synchronously without prior awaits, so it is already protected by `executor`'s state check.
- **Must preserve:** `tests/studio-bar.test.js` (`a run with nothing to do still tells the popup that it ended`, `starts nothing when the slots in Studio changed since the count was shown`). The `finally` block guarantees `applyingRun` is cleared on every exit path, including `countChanged` early return and thrown errors.
- **Do not touch:** `lib/executor.js` (`runInsertions` / `runDeletions` `state !== 'idle'` guard remains as a backstop).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-45/repro/break-4-double-click-add.test.js`

---

### 5. Popup-started run while a Studio bar number input retains `shadow.activeElement` leaves the Studio bar stuck in configuration mode — LOW
- **Location:** `lib/studio-ui.js:1264-1266` (`draw`)
- **Attribution:** Pre-existing, untouched — on `$BASE` (`97f663a`: `lib/studio-ui.js:1211-1214`), `if (!hasFocusedInput(els.bar)) renderBar(); else if (!busy) updateApplyButton(...)` skipped `renderBar()` during a run whenever an input in the bar was focused. Commit `a04b23a` renamed `hasFocusedInput` to `isTypingIn` so checkboxes would not block redraws while keeping number inputs gated.
- **Real-world trigger:** User edits a number box in the Studio bar (e.g., `Every` in Intervals), then opens the extension toolbar popup (blurring the browser window leaves `shadow.activeElement` pointing at the input in Chrome and Firefox) and starts a run from the popup. Because `busy` is `true` and `isTypingIn(els.bar)` is `true`, `draw()` skips both `renderBar()` and `updateApplyButton()`, so the Studio bar never displays progress or Pause/Stop controls during the run. Rated LOW because the user is already viewing progress and Pause/Stop inside the popup.

**Evidence** — `lib/studio-ui.js:1264-1266`
```js
      var busy = state.runState && state.runState.state !== 'idle';
      if (busy && !isTypingIn(els.dock)) openTool = null;
      if (!isTypingIn(els.bar)) renderBar();
      else if (!busy) updateApplyButton(els.bar.querySelector('.btn-primary'));
```

**Failure mode** — With `everyIn` focused in `els.bar`, `ui.updateState({ runState: { state: 'running', mode: 'insert', done: 0, total: 1, ... } })` leaves `shadow.querySelector('.progress-wrap')` as `null`.

**Recommended fix**
```diff
--- a/lib/studio-ui.js
+++ b/lib/studio-ui.js
@@ -1261,7 +1261,7 @@
     function draw() {
       var busy = state.runState && state.runState.state !== 'idle';
       if (busy && !isTypingIn(els.dock)) openTool = null;
-      if (!isTypingIn(els.bar)) renderBar();
+      if (busy || !isTypingIn(els.bar)) renderBar();
       else if (!busy) updateApplyButton(els.bar.querySelector('.btn-primary'));
 
       fitBar();
```

**Remediation brief**
- **Design intent:** Skipping `renderBar()` while `isTypingIn(els.bar)` exists so background plan refreshes do not wipe a half-typed number while the editor is idle. Once a run is active (`busy === true`), the bar must replace configuration inputs with progress, Pause, and Stop controls regardless of which input previously held `shadow.activeElement`.
- **Full surface:** `lib/studio-ui.js:1264-1266` (`draw`).
- **Must preserve:** Idle typing preservation in `els.bar` (`!busy && isTypingIn(els.bar)` still skips `renderBar()` and calls `updateApplyButton(...)`), and all tests in `tests/studio-bar.test.js` and `tests/studio-ui.test.js`.
- **Do not touch:** `isTypingIn` (`lib/studio-ui.js:1236-1241`) and `render()` focus restoration (`lib/studio-ui.js:1245-1258`) — verified in Attack 10.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-45/repro/break-5-popup-run-bar-stuck.test.js`

---

### 6. Studio bar number inputs parse `1e2` as `1` instead of `100` — LOW
- **Location:** `lib/studio-ui.js:658`, `lib/studio-ui.js:676`, `lib/studio-ui.js:730`, `lib/studio-ui.js:761`, `lib/studio-ui.js:890`
- **Attribution:** Pre-existing, untouched — `97f663a`: `lib/studio-ui.js:632`, `:653`, `:710`, `:745`, `:864` used `parseInt(..., 10)` on all five integer inputs. `#44` fixed `popup.js:234-262` with `readWholeNumber` but left the Studio bar inputs using `parseInt`.
- **Real-world trigger:** User types scientific notation such as `1e2` (accepted by HTML `<input type="number">`) into `Every`, `Start`, `Min gap`, or `Pacing` in the Studio bar. `parseInt('1e2', 10)` returns `1` instead of `100`, planning 540 slots (every 1s) instead of 5 slots (every 100s). Rated LOW because entering scientific notation in the Studio bar is rare and the bar displays the updated slot count before `Add` enables.

**Evidence** — `lib/studio-ui.js:657-664`
```js
        everyIn.addEventListener('change', function () {
          var v = parseInt(everyIn.value, 10);
          if (Number.isFinite(v) && v >= 1) {
            state.settings.intervalSec = v;
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
```

**Failure mode** — Setting `everyIn.value = '1e2'` and dispatching `change` invokes `onSettingsChange` with `intervalSec: 1` instead of `100`.

**Recommended fix**
```diff
--- a/lib/studio-ui.js
+++ b/lib/studio-ui.js
@@ -43,6 +43,12 @@
     return Number(next.toFixed(6));
   }
 
+  function readWholeNumber(raw) {
+    var s = String(raw).trim();
+    var n = Number(s);
+    return s !== '' && Number.isInteger(n) ? n : NaN;
+  }
+
   // Wraps a number input with our own up/down buttons. Chrome's built-in spin button stops
   // stepping only when its mouseup reaches it, and YouTube Studio swallows that mouseup, so one
   // click on the native arrow kept stepping forever. These buttons step once per click.
@@ -655,7 +661,7 @@
         everyIn.step = '1';
         everyIn.value = String(s.intervalSec);
         everyIn.addEventListener('change', function () {
-          var v = parseInt(everyIn.value, 10);
+          var v = readWholeNumber(everyIn.value);
           if (Number.isFinite(v) && v >= 1) {
             state.settings.intervalSec = v;
             state.excludedKeys.clear();
@@ -673,7 +679,7 @@
         startIn.step = '1';
         startIn.value = String(s.intervalStartSec);
         startIn.addEventListener('change', function () {
-          var v = parseInt(startIn.value, 10);
+          var v = readWholeNumber(startIn.value);
           if (Number.isFinite(v) && v >= 0) {
             state.settings.intervalStartSec = v;
             state.excludedKeys.clear();
@@ -727,7 +733,7 @@
           cGapIn.step = '5';
           cGapIn.value = String(s.cleanupMinGapSec);
           cGapIn.addEventListener('change', function () {
-            var v = parseInt(cGapIn.value, 10);
+            var v = readWholeNumber(cGapIn.value);
             if (Number.isFinite(v) && v >= 1) {
               state.settings.cleanupMinGapSec = v;
               state.excludedKeys.clear();
@@ -758,7 +764,7 @@
         qGapIn.step = '5';
         qGapIn.value = String(s.quietMinGapSec);
         qGapIn.addEventListener('change', function () {
-          var v = parseInt(qGapIn.value, 10);
+          var v = readWholeNumber(qGapIn.value);
           if (Number.isFinite(v) && v >= 1) {
             state.settings.quietMinGapSec = v;
             state.settings.preset = 'custom';
@@ -887,7 +893,7 @@
       paceIn.step = '50';
       paceIn.value = String(s.pacingMs);
       paceIn.addEventListener('change', function () {
-        var v = parseInt(paceIn.value, 10);
+        var v = readWholeNumber(paceIn.value);
         if (Number.isFinite(v) && v >= 50) {
           state.settings.pacingMs = Math.min(2000, v);
           sendSettings(); // pacing does not change the plan
```

**Remediation brief**
- **Design intent:** Integer number inputs in the Studio bar should parse values the same way `popup.js:234-238` (`readWholeNumber`) does: accepting valid integer notation like `1e2` as `100` and rejecting fractional values like `60.5` rather than silently truncating at the first non-digit character.
- **Full surface:** `lib/studio-ui.js:658` (`everyIn`), `lib/studio-ui.js:676` (`startIn`), `lib/studio-ui.js:730` (`cGapIn`), `lib/studio-ui.js:761` (`qGapIn`), `lib/studio-ui.js:890` (`paceIn`). (`qDurIn` at `lib/studio-ui.js:781` intentionally allows decimals via `parseFloat`.)
- **Must preserve:** `tests/studio-ui.test.js` and `tests/studio-bar.test.js` (normal integers, arrow steppers, and bounds handling).
- **Do not touch:** `popup.js:234-268` (already fixed with `readWholeNumber`).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-45/repro/break-6-studio-bar-1e2.test.js`

## Reviewed and Dismissed
- held: Attack 7 — executed all 4 guide curves (`aggressive`, `medium`, `light`, `every_min`) across 4 synthetic audio modes (digital zero, constant level, room tone, room tone with clicks), 10 silence start times, 21 positions of a 40s pause around `3:45`, and a blocked pause at `1:09-1:11` with an auto slot at `1:50`; zero targets inside fully quiet windows failed or reported `no_silence`, and the blocked pause reported `auto_conflict`.
- held: Attack 8 — executed `buildQuietPlan` custom gap across `5s`, `45s`, `75s`, `120s`, and `300s` on 60m videos in all 4 audio modes plus an auto slot at `20:00` and sponsor range at `30:00–31:40`; zero spacing violations and zero skipped cadence slots beyond the `searchAheadMs` window.
- held: Attack 9 — verified `dropPlan()`, `embeddedRefreshSeq++`, and `countChanged()` in `lib/studio-ui.js` and `content.js` plus `tests/studio-bar.test.js` (`Add in the Studio bar`); `Add` stays disabled after typed edits, arrow clicks, checkboxes, presets, strategy changes, and popup settings sync, and aborts without changing Studio if slot counts drifted.
- held: Attack 10 — executed Studio bar and Inspect focus restoration across row select, checkbox untick, `Exclude from run`, `Skipped` filter tab, `Medium` preset, `Seek playhead here`, Customize `endpoints` toggle, and mid-panel plan drop; focus moved to the replacement control or Close button and Escape closed the dock without leaking to Studio.
- held: Attack 11 — executed `Queue.getQueueSummary` on revisited finished videos (shows `1 of 3`, never `0 of 3`) and `popup.js` with cross-tab messages before and after `activeTabId` resolution, `1e2` in `every` (saved as `100`), late preview over invalid `0` (Apply stayed disabled and error stayed shown), and `progress: idle` arriving before `done` (end-of-run notice displayed).
- held: Attack 12 — executed `content.js` on the Content list with a 25h-expired queue and verified it was not deleted until `getQueue` (popup open) ran, and verified `page-bridge.js:17` `envelopeCache` stays in tab memory until overwritten or tab reload/close, matching `PRIVACY.md:14-15`.
- cleared: Static check A — `popup.js:1036`, `chrome.runtime.onMessage` in Chrome and Firefox always passes a `MessageSender` object, so `sender.tab` cannot throw on `undefined` in real browser execution.
- cleared: Static check B — `lib/studio-ui.js:577`, `updateApplyButton` sets `cta.disabled = true` whenever `!state.plan || !state.plan.ok`, and `dropPlan()` calls `updateApplyButton` immediately, so a browser click cannot reach `state.plan.strategy` while `state.plan` is `null`.

## Verdict
**Not ready to merge** — 2 MEDIUM merge blockers (`#1` duplicate timeline overlay after extension update during in-flight refresh, `#2` two-tab Guided Queue redraw ping-pong and cleared-queue resurrection) and 4 LOW follow-ups (`#3` `buildIntervalPlan` start-slot allowance masking a second existing slot, `#4` double-click `Add` concurrency, `#5` Studio bar stuck in config view when popup starts a run with bar input focused, `#6` `1e2` parsed as `1` in Studio bar number inputs). Fix `#1` and `#2` before opening/merging the PR; `#3`–`#6` can follow up.

## Remediation — 2026-12-30

| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `f877e0d` | Red before, green after: two new tests in `tests/studio-bar.test.js` (late `snapshot`, late `geometry`) and `repro/break-1` | 0 | fixed, proved by execution |
| 2 (MEDIUM) | `acebbcf` | Red before, green after: two new tests in `tests/queue-launcher.test.js` (two tabs redrawing, queue ended during a redraw) and `repro/break-2`. A third test fails when the Content list reset is removed | 2 | fixed, proved by execution |
| 3 to 6 (LOW) | none | Not fixed in this round | 0 | open |

Full suite after both fixes: 144 of 144 pass. No file under `lib/` changed in this round.

## Approach decisions

- Finding 1: one check, after the `geometry` answer in `refreshOverlayOnly`. `refreshEmbeddedSurface` always ends there, so a check after its own wait added nothing: both new tests pass without it. The timer clearing in the brief is left out too, since a late timer enters `refreshEmbeddedSurface`, which already checks at the top.
- Finding 2: a tab saves its video in the queue once, when it lands on the page (`landedVideoId`). The value resets on the Content list, which is where a new queue starts, so `onClear`, `clearQueue` and the URL timer need no reset of their own.
- Finding 2: the landing is recorded even when there is no active queue, so a queue that another tab starts later is not changed by a tab that was already open.
- Finding 2, known limit from the brief: if a tab opens a queue video at the moment another tab ends the queue, that first save can still bring the queue back.
