# Pre-PR review: yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed (adversarial)

**Branch:** `yt-ad-optimizer-50-redraw-only-on-change` vs `main` (merge-base `1d14305fdca4c35d6e275c14b477cb25ff47bc31`)
**Reviewed at:** HEAD `c364fdb7d0d73c3d5fa8fa24918373be399a04aa` (yt-ad-optimizer#50 Nudge the bar with a changed setting in two tests, since an unchanged one is now ignored) + 0 files with uncommitted changes, 7 files total, +1045 / −20
**Reviewed against:** `nick-vogel/yt-ad-optimizer#50` ("Redraw the Studio bar only when something in it changed")
**Date:** 2026-12-30
**Reviewer:** Gemini Neon (High), adversarial pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Existing test suite on branch head | `node --test tests/*.test.js` | 178 passed, 0 failed |
| Attack 1: Narrowing bar without ResizeObserver + state change while Customize is open | Executed script + preserved repro `r3-break-1-measure-panel-latches-needs-draw.test.js` | **Broke** (duplicate `.quick` controls in bar and Customize, plus `needsDraw` latched `true`) |
| Attack 2: Narrowing/moving bar without ResizeObserver + state change while dock is closed (`pageChange` vs single `updateState` / `storageChange`) | Executed script + preserved repro `r3-break-1-measure-panel-latches-needs-draw.test.js` | **Broke** on single `updateState` (`storageChange`: `compact` and `--panel-height` stayed stale); held on `pageChange` (two `updateState` calls) |
| Attack 3: Panel width changes before `draw()`, then user opens Inspect, then unchanged page change | Executed script + preserved repro `r3-break-1-measure-panel-latches-needs-draw.test.js` | **Broke** (`draw()` cleared `needsDraw` before `measurePanel()` re-latched it, replacing Add and Inspector rows on next unchanged page change) |
| Attack 4: `ResizeObserver` reports panel width change while dock is closed (and while Inspect is open) | Executed script + preserved repro `r3-break-1-measure-panel-latches-needs-draw.test.js` | **Broke** (`needsDraw` stayed latched while closed, replacing Add on next unchanged page change; open Inspect canvas was not redrawn on resize) |
| Attack 5: Refused Customize input (`Pacing = 0`) blurred to Add (real-browser blur-then-change order), then unchanged page change | Executed script + preserved repro `r3-break-2-blur-change-replaces-other-region.test.js` | **Broke** (blanket `rootEl` capture `'change'` set global `needsDraw = true`, replacing Add) |
| Attack 6: `updateState({ settings: { sponsorStartSec: NaN } })` when current value is `null` | Executed script + preserved repro `r3-break-3-same-value-nan-drops-plan-without-redraw.test.js` | **Broke** (`planSettingsChanged` dropped the plan and disabled Add while `sameValue` treated `NaN` and `null` as equal, leaving stale Inspector rows) |
| Attack 7: `+` step button and `Avoid existing` checkbox drop old Inspector rows before new plan arrives | Executed script in scratch directory | **Held** (rows dropped to 0 during held snapshot, then populated to 9) |
| Attack 8: Popup change while typing in bar across host detach/re-insert (with browser focus drop), in compact Customize, and paused-run close via `drawStaleRegions()` | Executed scripts in scratch directory | **Held** (all three updated or closed once focus left the input) |
| Attack 9: Theme change dark to light while typing in bar, then leaving box, then unchanged page change | Executed script in scratch directory | **Held** (canvas redrew in `#666`, `.light` applied, follow-up unchanged page change kept Add and rows) |
| Attack 10: `unmount()` + `mount()` with `barStale` set; `null` patch; `overlayStatus: null`; identical error plan twice | Executed script in scratch directory | **Held** (remount cleared stale flags cleanly; repeated identical error kept Add button) |
| Attack 11: Valid `Pacing (ms)` (`500`) in Customize committed on blur to Add (real-browser blur-then-change order) | Executed script + preserved repro `r3-break-2-blur-change-replaces-other-region.test.js` | **Broke** (120ms refresh saw global `needsDraw = true` from `rootEl` capture `'change'` and replaced Add) |
| Attack 12: Refused `Every` (`0`) in bar blurred to an Inspector row, then unchanged page change | Executed script + preserved repro `r3-break-2-blur-change-replaces-other-region.test.js` | **Broke** (global `needsDraw = true` replaced all Inspector rows just to restore `Every`) |

**Overall:** Two MEDIUM breaks and one LOW break were proved by execution. Both MEDIUM breaks violate the primary acceptance criterion of `yt-ad-optimizer#50` ("A page change with nothing new keeps the same buttons in the bar and the same rows in the inspector") on realistic user paths: resizing Studio's panel (or narrowing the bar during an update) latches `needsDraw` or renders with stale `compact`, and committing/blurring a number input onto a control in the other region triggers a whole-UI redraw instead of refreshing only the input's own region. Fix both MEDIUM findings before merging.

## Confirmed Issues

### 1. `measurePanel()` unconditionally latches `needsDraw` and runs after `needsDraw = false` and `renderBar()` in `draw()` — MEDIUM
- **Location:** `lib/studio-ui.js:318-323`, `lib/studio-ui.js:337-350`, `lib/studio-ui.js:1277-1315`, `lib/studio-ui.js:1369-1376`
- **Attribution:** Introduced (with pre-existing ordering exposed). `git log --oneline --reverse -S'panelWidth' 1d14305..HEAD` shows `eb85a60` ("yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed") introduced `panelWidth`, `if (width !== panelWidth || compact !== strip.width < 780) needsDraw = true;` in `measurePanel()`, and the `if (!needsDraw && host && host.isConnected)` guard in `updateState()`. `git show 1d14305:lib/studio-ui.js` confirms `draw()` previously called `measurePanel()` after `renderBar()` and `if (!openTool) return;`, and `ResizeObserver` previously only called `render()` on `wasCompact !== compact`; latching `needsDraw` inside `measurePanel()` turns both into spurious redraws and stale-layout bugs on this branch.
- **Real-world trigger:** Resize the browser window or toggle YouTube Studio's left navigation rail while the mid-roll editor is open (`ytve-ad-breaks-editor-options-panel` changes width while the bar stays >= 780px). `ResizeObserver` fires, `measurePanel()` latches `needsDraw = true`, and `ResizeObserver` only calls `fitBar()`, so the next unrelated Studio page change with nothing new replaces every button in the bar (including a held click on `Add`). Similarly, opening `Inspect` after a panel width change before `ResizeObserver` settles leaves `needsDraw` latched `true` after `draw()` finishes, causing the next unchanged page change to replace both bar buttons and Inspector rows; narrowing the bar before a state update mounts duplicate quick controls in both the bar and Customize or leaves `compact` and `--panel-height` stale when the dock is closed.

**Evidence** — `lib/studio-ui.js:318-350` and `lib/studio-ui.js:1277-1376`:
```js
      resizeObserver = new ResizeObserver(function () {
        var wasCompact = compact;
        measurePanel();
        if (wasCompact !== compact) render();
        else fitBar();
      });
```
```js
      if (width !== panelWidth || compact !== strip.width < 780) needsDraw = true;
      panelWidth = width;
      compact = strip.width < 780;
```
```js
    function draw() {
      needsDraw = false;
      ...
      if (isTypingIn(els.bar)) { ... } else { barStale = false; renderBar(); }
      fitBar();
      els.dock.hidden = !openTool;
      if (!openTool) { customizeStale = false; return; }
      measurePanel();
```

**Failure mode** — Four proved execution failures in `docs/reviews/yt-ad-optimizer-50/repro/r3-break-1-measure-panel-latches-needs-draw.test.js` (5/5 tests fail on HEAD):
1. Dock closed (`openTool === null`), `panel.width` changes `1200 -> 400`, `ResizeObserver` fires -> `measurePanel()` sets `needsDraw = true`, `ResizeObserver` runs `fitBar()` only -> next unchanged `pageChange()` sees `needsDraw === true` and replaces `Add`.
2. `Inspect` open, `panel.width` changes `1200 -> 400`, `ResizeObserver` fires -> `ResizeObserver` sees `wasCompact === compact`, runs `fitBar()` only, leaving the Inspector waveform canvas drawn at the old width.
3. Dock closed, `panel.width` changes `1200 -> 400`, user clicks `Inspect` -> `draw()` clears `needsDraw = false` (line 1278), calls `measurePanel()` (line 1296) which sets `needsDraw = true`, renders Inspector at 400px, and returns with `needsDraw === true` -> next unchanged `pageChange()` replaces `Add` and all Inspector rows.
4. `Customize` open (`compact === false`), `host.width` becomes `700`, `storageChange({ pacingMs: 100 })` arrives -> `updateState()` skips `measurePanel()` because `needsDraw === true`; `draw()` runs `renderBar()` with stale `compact === false` (mounting `#main-bar .quick`), then `measurePanel()` flips `compact = true` and latches `needsDraw = true`, then `renderCustomize()` mounts a second `#customize-drawer .quick` (`barQuick === 1, custQuick === 1`), and next unchanged `pageChange()` replaces `Add`. When the dock is closed on the same `storageChange`, `draw()` returns before `measurePanel()`, leaving quick controls in the narrow bar and `--panel-height` unset.

**Recommended fix** — Have `measurePanel()` return whether a DOM redraw is required (without mutating `needsDraw`), only treat `width !== panelWidth` as needing a redraw when `openTool === 'inspect'`, and call `measurePanel()` at the top of `draw()` before `needsDraw = false` and `renderBar()`:
```diff
--- a/lib/studio-ui.js
+++ b/lib/studio-ui.js
@@ -315,10 +315,8 @@
       renderLegend();
       measurePanel();
       resizeObserver = new ResizeObserver(function () {
-        var wasCompact = compact;
-        measurePanel();
-        if (wasCompact !== compact) render();
+        if (measurePanel()) render();
         else fitBar();
       });
       resizeObserver.observe(host);
@@ -335,16 +333,18 @@
 
     // Match Studio's options column without resizing it or the timeline.
     function measurePanel() {
-      if (!host) return;
+      if (!host) return false;
       var strip = host.getBoundingClientRect();
       var panel = panelEl && panelEl.getBoundingClientRect();
       var top = panel && panel.top < strip.top ? Math.max(0, panel.top) : Math.max(0, strip.top - 390);
       var width = Math.max(330, Math.min(480, panel && panel.width || 360));
       els.root.style.setProperty('--panel-width', width + 'px');
       els.root.style.setProperty('--panel-height', Math.max(0, strip.top - top + 1) + 'px');
-      if (width !== panelWidth || compact !== strip.width < 780) needsDraw = true;
+      var nextCompact = strip.width < 780;
+      var redraw = nextCompact !== compact || (openTool === 'inspect' && width !== panelWidth);
       panelWidth = width;
-      compact = strip.width < 780;
+      compact = nextCompact;
       els.root.classList.toggle('compact', compact);
       els.root.classList.toggle('tight', strip.width < 920);
+      return redraw;
     }
@@ -1275,6 +1275,7 @@
     }
 
     function draw() {
+      measurePanel();
       needsDraw = false;
       var busy = state.runState && state.runState.state !== 'idle';
       if (busy) {
@@ -1293,7 +1294,6 @@
         customizeStale = false;
         return;
       }
-      measurePanel();
       els.heading.textContent = {
         customize: 'Customize',
         inspect: 'Inspect slots',
@@ -1368,7 +1368,7 @@
       }
       // The bar can move without a resize, which the ResizeObserver does not report.
       if (!needsDraw && host && host.isConnected) {
-        measurePanel();
+        if (measurePanel()) needsDraw = true;
         fitBar();
       }
       if (needsDraw) render();
```

**Remediation brief**
- **Design intent:** `measurePanel()` updates CSS variables (`--panel-width`, `--panel-height`) and layout classes (`.compact`, `.tight`) from current bounding rects and reports whether DOM structure or canvas sizing actually needs a redraw. Only `compact` flipping (which moves `.quick` between `#main-bar` and `#customize-drawer`) or `panelWidth` changing while `openTool === 'inspect'` (which sizes the 4-second waveform canvas) requires DOM redraw; Customize and Legend resize via CSS `--panel-width` alone, and opening Inspect always runs `draw()`. Running `measurePanel()` at the start of `draw()` before clearing `needsDraw` ensures `renderBar()` and `renderCustomize()` agree on `compact`, keeps layout fresh even when `!openTool`, and guarantees `draw()` never exits with `needsDraw` still `true`.
- **Full surface:**
  - `lib/studio-ui.js:318-323` (`ResizeObserver` callback in `mount`)
  - `lib/studio-ui.js:337-350` (`measurePanel`)
  - `lib/studio-ui.js:1277-1297` (`draw`)
  - `lib/studio-ui.js:1369-1376` (`updateState`)
  - No other callers of `measurePanel()` exist (`git grep measurePanel` hits only `lib/studio-ui.js`).
- **Must preserve:**
  - Updating `--panel-height` and `--panel-width` on every `updateState` when the bar moves without a resize (`tests/studio-bar.test.js`: `'keeps the panel lined up when the bar moved without a resize'`).
  - Moving `.quick` out of a narrowed bar (`tests/studio-bar.test.js`: `'moves the quick controls out of a bar that got narrow'`).
  - Redrawing the Inspect waveform when panel width changes (`tests/studio-bar.test.js`: `'draws the waveform again for a panel that got wider'`).
  - Keeping the bar and Inspector untouched on unchanged page changes (`tests/studio-bar.test.js` and `tests/studio-ui.test.js`).
  - Focus preservation when `isTypingIn(els.bar)` is true during a panel resize (`draw()` sets `barStale = true` and still redraws Inspect).
  - Full suite: `node --test tests/*.test.js`.
- **Do not touch:** `fitBar()` (`lib/studio-ui.js:352-358`), theme check in `mount()` (`lib/studio-ui.js:272-276`), and `drawStaleRegions()` (`lib/studio-ui.js:1378-1397`) (all held in Attacks 8, 9, and 10).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-50/repro/r3-break-1-measure-panel-latches-needs-draw.test.js` (currently 5/5 red on `c364fdb`, must pass 5/5 green alongside `node --test tests/*.test.js`).

### 2. Blanket `rootEl` capture `'change'` listener sets global `needsDraw = true`, replacing buttons or rows in the other region when an input commits on blur — MEDIUM
- **Location:** `lib/studio-ui.js:307` (and input handlers at `lib/studio-ui.js:421-424`, `lib/studio-ui.js:684-691`, `lib/studio-ui.js:701-708`, `lib/studio-ui.js:759-766`, `lib/studio-ui.js:784-792`, `lib/studio-ui.js:801-808`, `lib/studio-ui.js:891-897`)
- **Attribution:** Introduced. `git log --oneline --reverse -S'needsDraw = true;' 1d14305..HEAD -- lib/studio-ui.js` shows `eb85a60` ("yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed") added `rootEl.addEventListener('change', function () { needsDraw = true; }, true);` at line 307.
- **Real-world trigger:** Open Customize, type a new `Pacing (ms)` (such as `500`, or a mistyped refused value such as `0`), and click or tab directly to `Add` (without pressing Enter first). In Chromium, `<input type="number">` fires `change` on blur *after* `shadow.activeElement` has moved to `Add`. The capture listener sets global `needsDraw = true`, so the 120ms settings refresh (for valid `Pacing`) or the next unchanged Studio page change (for refused input) calls `render()` -> `renderBar()` and replaces the `Add` button, dropping a held click. Symmetrically, typing a refused value (`0`) into `Every` in the bar and clicking an Inspector row replaces every row in the Inspector on the next unchanged page change just to restore `Every`.

**Evidence** — `lib/studio-ui.js:305-307` and `lib/studio-ui.js:891-897`:
```js
      // The box can now show a refused value, or state.settings already holds the new one. Neither is
      // a difference that updateState can see.
      rootEl.addEventListener('change', function () { needsDraw = true; }, true);
```
```js
      paceIn.addEventListener('change', function () {
        var v = parseInt(paceIn.value, 10);
        if (Number.isFinite(v) && v >= 50) {
          state.settings.pacingMs = Math.min(2000, v);
          sendSettings(); // pacing does not change the plan
        }
      });
```

**Failure mode** — Three proved execution failures in `docs/reviews/yt-ad-optimizer-50/repro/r3-break-2-blur-change-replaces-other-region.test.js` (3/3 tests fail on HEAD):
1. Open Customize, set `paceIn.value = '500'`, blur to `Add` (focus moves to `Add`, then `change` fires on `paceIn`), `await settle()` -> `updateState()` sees `needsDraw === true` and replaces `Add`.
2. Open Customize, set `paceIn.value = '0'` (refused), blur to `Add`, `await pageChange()` -> `updateState()` sees `needsDraw === true` and replaces `Add`.
3. Open Inspect, set `everyIn.value = '0'` (refused), blur to `rows()[0]`, `await pageChange()` -> `updateState()` sees `needsDraw === true` and replaces all Inspector rows.

**Recommended fix** — Remove the blanket `rootEl` capture `'change'` listener. Mark `needsDraw = true` in `notifySettingsChanged()` (when a plan-affecting setting changed and `dropPlan()` ran), and mark only the input's own region (`barStale` or `customizeStale`) in each number input's `'change'` listener:
```diff
--- a/lib/studio-ui.js
+++ b/lib/studio-ui.js
@@ -302,9 +302,6 @@
       shadow.appendChild(style);
       shadow.appendChild(rootEl);
       stopKeyBubble(rootEl);
-      // The box can now show a refused value, or state.settings already holds the new one. Neither is
-      // a difference that updateState can see.
-      rootEl.addEventListener('change', function () { needsDraw = true; }, true);
 
       target.parent.insertBefore(host, target.before);
       mountedAnchor = target.before;
@@ -418,7 +415,13 @@
       if (els.bar) updateApplyButton(els.bar.querySelector('.btn-primary'));
     }
 
+    function markInputRegionStale(input) {
+      if (els.bar && els.bar.contains(input)) barStale = true;
+      else if (els.customize && els.customize.contains(input)) customizeStale = true;
+    }
+
     function notifySettingsChanged() {
+      needsDraw = true;
       dropPlan();
       sendSettings();
     }
@@ -682,6 +685,7 @@
         everyIn.step = '1';
         everyIn.value = String(s.intervalSec);
         everyIn.addEventListener('change', function () {
+          markInputRegionStale(everyIn);
           var v = parseInt(everyIn.value, 10);
           if (Number.isFinite(v) && v >= 1) {
             state.settings.intervalSec = v;
@@ -699,6 +703,7 @@
         startIn.step = '1';
         startIn.value = String(s.intervalStartSec);
         startIn.addEventListener('change', function () {
+          markInputRegionStale(startIn);
           var v = parseInt(startIn.value, 10);
           if (Number.isFinite(v) && v >= 0) {
             state.settings.intervalStartSec = v;
@@ -757,6 +762,7 @@
           cGapIn.step = '5';
           cGapIn.value = String(s.cleanupMinGapSec);
           cGapIn.addEventListener('change', function () {
+            markInputRegionStale(cGapIn);
             var v = parseInt(cGapIn.value, 10);
             if (Number.isFinite(v) && v >= 1) {
               state.settings.cleanupMinGapSec = v;
@@ -782,6 +788,7 @@
         qGapIn.step = '5';
         qGapIn.value = String(s.quietMinGapSec);
         qGapIn.addEventListener('change', function () {
+          markInputRegionStale(qGapIn);
           var v = parseInt(qGapIn.value, 10);
           if (Number.isFinite(v) && v >= 1) {
             state.settings.quietMinGapSec = v;
@@ -799,6 +806,7 @@
         qDurIn.step = '0.25';
         qDurIn.value = String(s.quietMinSilenceMs / 1000);
         qDurIn.addEventListener('change', function () {
+          markInputRegionStale(qDurIn);
           var v = parseFloat(qDurIn.value);
           if (Number.isFinite(v) && v >= 0.25) {
             state.settings.quietMinSilenceMs = Math.round(v * 1000);
@@ -889,6 +897,7 @@
       paceIn.step = '50';
       paceIn.value = String(s.pacingMs);
       paceIn.addEventListener('change', function () {
+        markInputRegionStale(paceIn);
         var v = parseInt(paceIn.value, 10);
         if (Number.isFinite(v) && v >= 50) {
           state.settings.pacingMs = Math.min(2000, v);
```

**Remediation brief**
- **Design intent:** Plan-affecting edits (`notifySettingsChanged()`) clear `state.plan` and must redraw the full UI (`needsDraw = true`) so the open Inspector drops its old list until the new plan arrives and Quiet Breaks preset pills update. Refused number inputs and `Pacing (ms)` (which does not affect the plan or anything in `#main-bar`) only dirty the region containing that input (`barStale` or `customizeStale`), so `drawStaleRegions()` refreshes only that region once focus leaves its inputs, leaving controls in the other region mounted. Checking `els.bar.contains(input)` vs `els.customize.contains(input)` handles `createQuickControls` living in either `#main-bar` (wide) or `#customize-drawer` (compact) and works identically in Chromium and in `tests/helpers/fake-dom.js` (which does not bubble or capture events across parent nodes). Any future input that can refuse or clamp a value without calling `notifySettingsChanged()` must call `markInputRegionStale(input)`.
- **Full surface:**
  - `lib/studio-ui.js:305-307` (remove blanket capture `'change'` listener on `rootEl`)
  - `lib/studio-ui.js:421-424` (`notifySettingsChanged`, add `markInputRegionStale`)
  - `lib/studio-ui.js:684-691` (`everyIn`), `701-708` (`startIn`), `759-766` (`cGapIn`), `784-792` (`qGapIn`), `801-808` (`qDurIn`), `891-897` (`paceIn`)
  - Verified all other `'change'` emitters in `lib/studio-ui.js`: `select` (`513`, calls `notifySettingsChanged` + `render`), `avoidCb` (`717`, calls `notifySettingsChanged`), `spStartIn` (`822`, calls `notifySettingsChanged`), `spEndIn` (`834`, calls `notifySettingsChanged`), `epCb` (`875`, calls `notifySettingsChanged`), Inspector slot `cb` (`1106`, calls `render`).
- **Must preserve:**
  - Dropping the old Inspector list after typing a plan-affecting value until the new plan arrives (`tests/studio-bar.test.js`: `'drops the old list after a typed value, until the new plan arrives'`).
  - Restoring refused values in both bar and Customize while keeping focus on adjacent checkboxes (`tests/studio-bar.test.js`: `'shows the value in use again after a refused one'`, `'keeps focus on a Customize checkbox when the refused value beside it is put back'`).
  - Keeping `Add` mounted while typing in Customize and after moving to `Add` (`tests/studio-bar.test.js`: `'with nothing new keeps the same Add button while the user is in a Customize box'`, `'with nothing new keeps the same Add button when the user goes to it from a Customize box'`).
  - Clamping `Pacing (ms)` values above `2000` back to `'2000'` once the user leaves the box.
  - Full suite: `node --test tests/*.test.js`.
- **Do not touch:** `drawStaleRegions()` (`lib/studio-ui.js:1378-1397`), `isTypingIn()` (`lib/studio-ui.js:1249-1254`), and `keepFocus()` (`lib/studio-ui.js:1257-1269`).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-50/repro/r3-break-2-blur-change-replaces-other-region.test.js` (currently 3/3 red on `c364fdb`, must pass 3/3 green alongside `node --test tests/*.test.js`).

### 3. `sameValue()` diverges from `planSettingsChanged()` on `NaN` vs `null` in `patch.settings` — LOW
- **Location:** `lib/studio-ui.js:1331-1350`
- **Attribution:** Introduced. `git log --oneline --reverse -S'function sameValue' 1d14305..HEAD` shows `eb85a60` ("yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed") introduced `sameValue()` and gated `needsDraw = true` behind `!sameValue(state.settings, nextSettings)`.
- **Real-world trigger:** None known (manufactured input). All writers in `popup.js`, `content.js`, `lib/planner.js`, and `lib/studio-ui.js` guard numeric settings with `Number.isFinite(...)` or `Planner.parseTimestampSec(...)`, and `chrome.storage.sync` JSON-serializes stored settings so `NaN` cannot survive storage. Capped at LOW as a manufactured input; upgrade to MEDIUM only if a direct caller of `studioUI.updateState({ settings })` passes an unvalidated `NaN` or `Infinity` setting (check via `git grep -n 'updateState'`).

**Evidence** — `lib/studio-ui.js:1331-1350`:
```js
    function sameValue(a, b) {
      return a === b || JSON.stringify(a) === JSON.stringify(b);
    }
```
```js
      if (patch.settings) {
        var nextSettings = Object.assign({}, state.settings, patch.settings);
        if (planSettingsChanged(state.settings, nextSettings)) {
          state.excludedKeys.clear();
          selectedKey = null;
          dropPlan();
        }
        if (!sameValue(state.settings, nextSettings)) {
          state.settings = nextSettings;
          needsDraw = true;
        }
      }
```

**Failure mode** — `state.settings.sponsorStartSec` is `null` and Inspect is open showing 2 rows. Calling `ui.updateState({ settings: { sponsorStartSec: NaN } })` causes `planSettingsChanged` to return `true` (`null !== NaN`), clearing `excludedKeys`, `selectedKey`, and `state.plan = null` (disabling `Add` to `"Apply"`), while `sameValue` compares `JSON.stringify` (`NaN` and `null` both serialize as `null`) and returns `true`, skipping `needsDraw = true`. Inspect continues showing the 2 stale rows while `state.plan` is `null`.

**Recommended fix** — Treat `planSettingsChanged` returning `true` as sufficient to update `state.settings` and set `needsDraw = true`:
```diff
--- a/lib/studio-ui.js
+++ b/lib/studio-ui.js
@@ -1338,12 +1338,13 @@
       if (!patch) return;
       if (patch.settings) {
         var nextSettings = Object.assign({}, state.settings, patch.settings);
-        if (planSettingsChanged(state.settings, nextSettings)) {
+        var planChanged = planSettingsChanged(state.settings, nextSettings);
+        if (planChanged) {
           state.excludedKeys.clear();
           selectedKey = null;
           dropPlan();
         }
-        if (!sameValue(state.settings, nextSettings)) {
+        if (planChanged || !sameValue(state.settings, nextSettings)) {
           state.settings = nextSettings;
           needsDraw = true;
         }
```

**Remediation brief**
- **Design intent:** Whenever `planSettingsChanged()` triggers `dropPlan()` (mutating `state.plan = null`, `state.excludedKeys`, and `selectedKey`), `updateState()` must also set `needsDraw = true` so the open Inspector cannot remain out of sync with `state.plan === null`.
- **Full surface:** `lib/studio-ui.js:1339-1350` (`updateState`).
- **Must preserve:** Skipping redraws when `patch.settings` is equal to `state.settings` (`tests/studio-ui.test.js`: `'draws a new setting, and draws nothing when the same one comes again'`). Full suite: `node --test tests/*.test.js`.
- **Do not touch:** `sameValue()` itself for `plan`, `snapshot`, `runState`, `errorText` (`lib/studio-ui.js:1351-1355`).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-50/repro/r3-break-3-same-value-nan-drops-plan-without-redraw.test.js` (currently 1/1 red on `c364fdb`, must pass 1/1 green alongside `node --test tests/*.test.js`).

## Reviewed and Dismissed

- held: Attack 2 (`pageChange` path) — narrowing/moving the bar without `ResizeObserver` alongside a new Studio slot updated `compact` and `--panel-height` during `refreshEmbeddedSurface()`'s first unchanged `updateState({ settings, runState })` call (the single-`updateState` path broke and is folded into Confirmed Issue 1).
- held: Attack 7 — clicking the `+` step button on `Every` (with bubbling `change`) and toggling the `Avoid existing` checkbox both dropped the Inspector rows to 0 while `snapshot` was held, then rendered the 9 new rows once `snapshot` resolved.
- held: Attack 8 — popup changes while typing in the bar survived host detachment/re-insertion (once focus dropped as in a browser) and flushed on the next page change without a second storage event; compact-mode Customize inputs flushed after focus left; and `drawStaleRegions()` closed Customize during a paused run on an unchanged `updateState`.
- held: Attack 9 — switching from dark to light theme while typing in the bar redrew the Inspector canvas in `#666`, applied `.light`, and after leaving the box a subsequent unchanged page change kept the same `Add` button and Inspector rows.
- held: Attack 10 — `unmount()` followed by `mount()` with `barStale` set cleared stale flags without a spurious redraw on the next unchanged `updateState`; `updateState(null)`, `updateState({ overlayStatus: null })`, and repeated identical `{ ok: false, reason }` plans all held without throwing or replacing bar buttons.

## Verdict

**Not ready to merge.** Two MEDIUM breaks (merge blockers) and one LOW break (follow-up) were proved by execution:

- **Merge blockers (MEDIUM):** Findings 1 and 2.
- **Follow-up (LOW):** Finding 3.

## Remediation — 2026-12-30
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `9765f7e` yt-ad-optimizer#50 pre-PR review 3 finding 1: a new panel width made the next page change replace every button | red→green: `node --test docs/reviews/yt-ad-optimizer-50/repro/r3-break-1-measure-panel-latches-needs-draw.test.js` (0/5 → 5/5), and 5 new tests in `tests/studio-bar.test.js`; `node --test tests/*.test.js` 183/183 | 0 | fixed |
| 2 (MEDIUM) | `347d68f` yt-ad-optimizer#50 pre-PR review 3 finding 2: leaving a number box replaced the controls in the other region | red→green: `node --test docs/reviews/yt-ad-optimizer-50/repro/r3-break-2-blur-change-replaces-other-region.test.js` (0/3 → 3/3), and 4 new tests in `tests/studio-bar.test.js`; `node --test tests/*.test.js` 192/192 | 1, in the tests: a browser moves focus before it fires `change` | fixed |
| 3 (LOW) | not worked | not run | n/a | deferred: below MEDIUM, outside this pass |

One `pr-review-finder` agent verified findings 1 and 2. No rework was needed. All checks ran on the fake DOM, not in Chrome.

Finding 2 also has 5 tests that were green before the fix. They guard the restore of a refused value in Start, the Cleanup gap, both Quiet Breaks boxes, and Every in a narrow bar, which the removed listener used to cover. Each of the 6 `markInputRegionStale()` calls, the `needsDraw` in `notifySettingsChanged()` and the Customize branch turned at least one test red when removed.

This pass also closes finding 2 (LOW) of `pre-pr-review-1.md`, the same `measurePanel()` side effect: `repro/break-2-panel-width-spurious-redraw.test.js` passes 3/3.

### Known regressions, deferred
None introduced by `9765f7e` or `347d68f`.

### Open, already on `f41c235`
- Not rated, needs a decision: a value typed in a bar box still leaves `barStale` set after the plan for it has arrived. Type `120` in Every, wait for "Add 5 slots", move focus to Add, and the next unchanged page change replaces Add once. A click held at that moment is lost. Confirmed by execution on `f41c235` and `347d68f`. Not fixed, because the draw that sets the flag and `drawStaleRegions()` are both outside this brief.
- LOW: when the bar crosses 780px while the user is in a number box, the quick controls show in the bar and in Customize until the user leaves the box and the page changes.
- LOW: a number truncated to the value in use (`60.5` in Every at `60`) still drops the plan and redraws everything.
- LOW: a refused value stays on screen until the next `updateState()`.

### Approach decisions, as built
- `measurePanel()` returns whether a redraw is needed and never sets `needsDraw`. Its callers decide.
- A box that can refuse or clamp a value marks its own region with `markInputRegionStale()`, and `drawStaleRegions()` redraws it. Only a change to the plan settings redraws everything, through `notifySettingsChanged()`.
