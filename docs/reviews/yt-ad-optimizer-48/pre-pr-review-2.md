# Pre-PR review: yt-ad-optimizer#48 Stop the Studio bar from planning twice after each settings change (adversarial)

**Branch:** `yt-ad-optimizer-48-ignore-own-settings-echo` vs `main` (merge-base `08f78ec327ce4cab28d930004d7b975635dc6a0c`, `yt-ad-optimizer#45 Fix December 2026 audit bugs (#47)`)
**Reviewed at:** HEAD `1813b64ebf8644ef60384e8576a05ee6f8bae24d` (`yt-ad-optimizer#48 pre-PR review 1`), clean working tree, 3 files total, +152 / -15 (`content.js`, `tests/queue-launcher.test.js`, `docs/reviews/yt-ad-optimizer-48/pre-pr-review-1.md`)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#48` ("Stop the Studio bar from planning twice after each settings change")
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` | Passed (148/148) |
| Attack 1: Stale self-echo across the 250 ms save boundary (`onStorageChanged`, `persistSettingsSoon`) | Executed virtual-clock harness with real `content.js` + `lib/studio-ui.js` on HEAD and `$BASE` (`08f78ec`), clicking a second edit during the 20 ms async IPC window between `storage.sync.set` and `onChanged` | **Broke** (Confirmed Issue 1, LOW, pre-existing, untouched) |
| Attack 2: External storage update during the 250 ms debounce window (`onStorageChanged`, `persistSettingsSoon`) | Executed virtual-clock harness with real `content.js` + `lib/studio-ui.js` on HEAD and `$BASE` (`08f78ec`), delivering an external `onChanged` 100 ms after a bar edit | **Broke** (Confirmed Issue 2, LOW, pre-existing, untouched) |
| Attack 3: Forward-compatible `settingsV2` with nested array or object from a newer version (`sameSettings`) | Executed virtual-clock harness with real `content.js` + `lib/studio-ui.js` on HEAD and `$BASE` (`08f78ec`) with `newerRanges: [{ start: 10, end: 20 }]` | **Broke** (Confirmed Issue 3, LOW, introduced) |
| Attack 4: Four spaced Studio-bar edits and button DOM preservation on echo (`onStorageChanged`, `sameSettings`) | Executed virtual-clock harness with real `content.js` + `lib/studio-ui.js`, 4 clicks spaced 500 ms apart, asserting 4 plans and identical active `<button>` reference before and after the 250 ms echo | **Held** |
| Attack 5: Slow in-flight plan (> 130 ms) when 250 ms self-echo arrives (`onStorageChanged`) | Executed virtual-clock harness with 200 ms `snapshot` delay so `persistSettingsSoon` + echo fired mid-plan | **Held** (1 snapshot call, 1 plan, not cancelled) |
| Attack 6: Popup and Studio bar round-trip sync (`onStorageChanged`, `popup.js`) | Executed real `popup.js`, `content.js`, and `lib/studio-ui.js` against a shared `chrome.storage.sync` with alphabetical key reordering | **Held** (both surfaces stay in step in both directions) |
| Attack 7: Two Studio tabs open simultaneously (`onStorageChanged`) | Executed two real `content.js` + `lib/studio-ui.js` instances sharing `chrome.storage.sync` | **Held** (1 plan on Tab A, 1 plan on Tab B, 1 sync write total) |
| Attack 8: Legacy v1 settings migration echo (`loadStoredSettings`, `onStorageChanged`) | Executed real `content.js` + `lib/studio-ui.js` with only legacy `settings` in `chrome.storage.sync` | **Held** (1 write with `migratedFromV1: true`, echo ignored) |
| Attack 9: Storage echo after a failed Quiet Breaks plan (`onStorageChanged`) | Executed real `content.js` + `lib/studio-ui.js` with unavailable waveform envelope | **Held** (1 snapshot + 1 envelope call, no retry on echo) |
| Attack 10: External settings change while `executor` is running (`onStorageChanged`) | Executed real `content.js` + `lib/studio-ui.js` + `lib/executor.js` holding a `seek` mid-run while delivering an external `onChanged` | **Held** (0 extra plans during run, new settings planned after run finishes) |
| Attack 11: Malformed/non-sync `onChanged` events and `NaN`/`undefined` setting values (`onStorageChanged`, `sameSettings`) | Code trace of `content.js:81,116-118,725-726,1011-1016`, `lib/studio-ui.js:503-895`, `popup.js:240-283`, and `lib/planner.js:254-265,875-922` | **Cleared** |

**Overall:** The branch delivers all three acceptance criteria of `yt-ad-optimizer#48` for settled edits, slow in-flight plans, popup/bar sync, and two-tab sync, with 148/148 tests green. No CRITICAL, HIGH, or MEDIUM breaks were found. Three LOW breaks were proven by execution: two pre-existing untouched concurrency races in `persistSettingsSoon`/`onStorageChanged` (stale self-echo reverting a rapid second edit across the 250 ms IPC window, and an uncanceled save timer after an external update) and one introduced limitation in `sameSettings` (shallow `===` fails on hypothetical nested objects/arrays from a future extension version).

## Confirmed Issues

### 1. Stale self-echo during rapid Studio-bar edits across the 250 ms save boundary reverts the newer edit and double-plans the old setting — LOW
- **Location:** `content.js:93-106`, `content.js:1011-1021`
- **Attribution:** Pre-existing, untouched. `git show 08f78ec327ce4cab28d930004d7b975635dc6a0c:content.js | grep -n -A 12 'function onStorageChanged'` and `grep -n -A 16 'function persistSettingsSoon'` show neither function tracked in-flight self-saves on `$BASE`. Running the same repro against `$BASE` (`08f78ec`) produces the identical revert (`final input=120, stored=120`) and 3 plans instead of 2; `f15f917` added `sameSettings` for matching echoes without widening this race.
- **Real-world trigger:** A user in YouTube Studio's mid-roll editor clicks through presets or taps a number stepper at ~4 clicks/sec (~255 to 270 ms apart) so that a second edit lands inside the ~5 to 50 ms async IPC window after `persistSettingsSoon` calls `chrome.storage.sync.set()` at 250 ms and before the browser delivers the corresponding `chrome.storage.onChanged` event back to the content script. Rated LOW because it is pre-existing and untouched by this branch and requires hitting the narrow IPC window immediately after the 250 ms debounce.

**Evidence** — `content.js:93-106` and `content.js:1011-1021`:
```js
  function persistSettingsSoon() {
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(function () {
      var store = syncStorage();
      if (!store) return;
      var payload = {};
      payload[SETTINGS_V2_KEY] = currentSettings;
      try {
        store.set(payload, function () {
          if (selfRuntimeValid()) void chrome.runtime.lastError;
        });
      } catch (_) {}
    }, 250);
  }
```
```js
  function onStorageChanged(changes, area) {
    if (area !== 'sync' || !changes[SETTINGS_V2_KEY]) return;
    var next = changes[SETTINGS_V2_KEY].newValue;
    if (!next || typeof next !== 'object') return;
    var merged = Object.assign({}, Planner.DEFAULT_SETTINGS, next);
    if (sameSettings(merged, currentSettings)) return;
    currentSettings = merged;
    embeddedRefreshSeq++;
    if (studioUI) studioUI.updateState({ settings: currentSettings });
    if (executor.getState().state === 'idle') scheduleEmbeddedRefresh(150);
  }
```

**Failure mode** — User edits `intervalSec` from `60` to `120` at `t = 2000 ms` (plan #1 builds at `t = 2120 ms`; `persistSettingsSoon` calls `storage.sync.set(120)` at `t = 2250 ms`, whose `onChanged` arrives at `t = 2270 ms`). At `t = 2255 ms`, user edits `intervalSec` to `180` (`currentSettings.intervalSec` becomes `180`, bar shows `180`, save timer rescheduled for `t = 2505 ms`). At `t = 2270 ms`, `onChanged(120)` arrives: `sameSettings(merged(120), currentSettings(180))` is `false`, so `onStorageChanged` reverts `currentSettings` and `studioUI` back to `120`, cancels the `180` refresh, and builds plan #2 for `120`. At `t = 2505 ms`, `persistSettingsSoon` reads the reverted `currentSettings` (`120`) and writes `120` to storage, permanently losing `180`. Executed proof failed with `AssertionError: the bar reverted the second edit back to 120 ('120' !== '180')`.

**Recommended fix** — Track in-flight self-saves in a FIFO queue with bounded expiry and clear `settingsSaveTimer` on accepted external changes:
```diff
--- a/content.js
+++ b/content.js
@@ -80,6 +80,15 @@
 
   var currentSettings = Object.assign({}, Planner.DEFAULT_SETTINGS);
   var settingsSaveTimer = null;
+  var pendingSelfSaves = [];
+
+  function dropPendingSelfSave(entry) {
+    var idx = pendingSelfSaves.indexOf(entry);
+    if (idx !== -1) pendingSelfSaves.splice(idx, 1);
+    if (entry.timer) {
+      clearTimeout(entry.timer);
+      entry.timer = null;
+    }
+  }
 
   function syncStorage() {
     if (!ensureRuntimeAlive()) return null;
@@ -93,15 +102,22 @@
   function persistSettingsSoon() {
     clearTimeout(settingsSaveTimer);
     settingsSaveTimer = setTimeout(function () {
+      settingsSaveTimer = null;
       var store = syncStorage();
       if (!store) return;
+      var snapshot = Object.assign({}, Planner.DEFAULT_SETTINGS, currentSettings);
+      var entry = { settings: snapshot, timer: null };
+      entry.timer = setTimeout(function () { dropPendingSelfSave(entry); }, 2000);
+      pendingSelfSaves.push(entry);
       var payload = {};
-      payload[SETTINGS_V2_KEY] = currentSettings;
+      payload[SETTINGS_V2_KEY] = snapshot;
       try {
         store.set(payload, function () {
-          if (selfRuntimeValid()) void chrome.runtime.lastError;
+          if (selfRuntimeValid() && chrome.runtime.lastError) {
+            dropPendingSelfSave(entry);
+          }
         });
-      } catch (_) {}
+      } catch (_) {
+        dropPendingSelfSave(entry);
+      }
     }, 250);
   }
@@ -1013,7 +1029,18 @@
     var next = changes[SETTINGS_V2_KEY].newValue;
     if (!next || typeof next !== 'object') return;
     var merged = Object.assign({}, Planner.DEFAULT_SETTINGS, next);
-    if (sameSettings(merged, currentSettings)) return;
+    if (sameSettings(merged, currentSettings)) {
+      if (pendingSelfSaves.length && sameSettings(merged, pendingSelfSaves[0].settings)) {
+        dropPendingSelfSave(pendingSelfSaves[0]);
+      }
+      return;
+    }
+    if (pendingSelfSaves.length && sameSettings(merged, pendingSelfSaves[0].settings)) {
+      dropPendingSelfSave(pendingSelfSaves[0]);
+      return;
+    }
+    while (pendingSelfSaves.length) dropPendingSelfSave(pendingSelfSaves[0]);
+    clearTimeout(settingsSaveTimer);
+    settingsSaveTimer = null;
     currentSettings = merged;
     embeddedRefreshSeq++;
     if (studioUI) studioUI.updateState({ settings: currentSettings });
```

**Remediation brief**
- **Design intent:** `content.js` debounces local Studio-bar edits for 250 ms before writing `settingsV2` to `chrome.storage.sync`. Because `storage.sync.set` is async IPC, an echo of save N can arrive after local edit N+1 has already advanced `currentSettings`. Matching `onChanged` payloads against a FIFO queue of in-flight self-saves distinguishes a stale self-echo from an external write by the popup or another tab. If the browser suppresses `onChanged` (for example on a no-op write whose value was already stored) or if `store.set` fails, the 2000 ms expiry timer and `lastError`/`catch` cleanup guarantee no stale entry stays queued to swallow a later genuine external change back to that value.
- **Full surface:** `content.js:81-82` (`currentSettings`, `settingsSaveTimer`), `content.js:93-106` (`persistSettingsSoon`), `content.js:1011-1021` (`onStorageChanged`). `popup.js:1050-1059` has its own independent listener (`JSON.stringify` echo check) and is unaffected unless mirrored later.
- **Must preserve:** Settled self-echo suppression, external updates from the popup or another tab (including reverting back to an earlier value after the 2000 ms window or after the earlier save's echo arrived), `chrome.runtime.lastError` consumption in the `store.set` callback, and timer settlement in `tests/studio-bar.test.js` (whose `settle()` drains all timers when `storage.sync.set` does not emit `onChanged`) and `tests/queue-launcher.test.js`. Note that this fix also closes Finding 2 by clearing `settingsSaveTimer` on accepted external changes.
- **Do not touch:** `onSettingsChange` (`content.js:725-730`), `loadStoredSettings` (`content.js:109-128`), and `lib/studio-ui.js:1300-1308` (all checked in Attacks 4 through 10).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-48/repro/break-1-stale-self-echo-reverts-edit.test.js` (fails on HEAD `1813b64`, must pass after fix, alongside `node --test tests/*.test.js`).

---

### 2. External `onStorageChanged` during the 250 ms debounce window leaves `settingsSaveTimer` armed and writes externally authored settings back to storage — LOW
- **Location:** `content.js:93-106`, `content.js:1011-1021`
- **Attribution:** Pre-existing, untouched. `git show 08f78ec327ce4cab28d930004d7b975635dc6a0c:content.js | grep -n -A 12 'function onStorageChanged'` confirms `onStorageChanged` did not call `clearTimeout(settingsSaveTimer)` on `$BASE`. Running the repro against `$BASE` (`08f78ec`) produces the identical redundant write at `t = 2250 ms`.
- **Real-world trigger:** User edits a setting in the Studio bar (`intervalSec: 120`, arming the 250 ms `settingsSaveTimer`), then saves a different setting (`intervalSec: 300`) from the popup or another Studio tab within 250 ms. `onStorageChanged` adopts `300`, but `settingsSaveTimer` fires at `t = 250 ms` and writes `300` back to `chrome.storage.sync` (consuming sync write quota, and overwriting a subsequent external edit if one is already in flight). Rated LOW because it is pre-existing, untouched, and requires cross-surface edits within 250 ms.

**Evidence** — `content.js:1011-1021`:
```js
  function onStorageChanged(changes, area) {
    if (area !== 'sync' || !changes[SETTINGS_V2_KEY]) return;
    var next = changes[SETTINGS_V2_KEY].newValue;
    if (!next || typeof next !== 'object') return;
    var merged = Object.assign({}, Planner.DEFAULT_SETTINGS, next);
    if (sameSettings(merged, currentSettings)) return;
    currentSettings = merged;
    embeddedRefreshSeq++;
    if (studioUI) studioUI.updateState({ settings: currentSettings });
    if (executor.getState().state === 'idle') scheduleEmbeddedRefresh(150);
  }
```

**Failure mode** — Bar changes `intervalSec` to `120` at `t = 2000 ms`; external writer saves `300` at `t = 2100 ms`; at `t = 2250 ms`, the still-armed `settingsSaveTimer` fires `chrome.storage.sync.set({ settingsV2: { ..., intervalSec: 300 } })`. Executed proof failed with `AssertionError: stale settingsSaveTimer still wrote to chrome.storage.sync` (`actual: [{ at: 2250, intervalSec: 300 }]`, `expected: []`).

**Recommended fix** — Cancel `settingsSaveTimer` whenever `onStorageChanged` adopts a non-matching external change (subsumed if Finding 1's diff is applied):
```diff
--- a/content.js
+++ b/content.js
@@ -1014,6 +1014,8 @@
     if (!next || typeof next !== 'object') return;
     var merged = Object.assign({}, Planner.DEFAULT_SETTINGS, next);
     if (sameSettings(merged, currentSettings)) return;
+    clearTimeout(settingsSaveTimer);
+    settingsSaveTimer = null;
     currentSettings = merged;
     embeddedRefreshSeq++;
     if (studioUI) studioUI.updateState({ settings: currentSettings });
```

**Remediation brief**
- **Design intent:** `settingsSaveTimer` exists only to persist unsaved local Studio-bar edits. Once an external `chrome.storage.onChanged` event supersedes `currentSettings`, there is no unsaved local edit left to persist; letting the timer fire re-writes settings that are already in `chrome.storage.sync` and can race a newer external write.
- **Full surface:** `content.js:82` (`settingsSaveTimer`), `content.js:93-106` (`persistSettingsSoon`), `content.js:1011-1021` (`onStorageChanged`).
- **Must preserve:** Local edits still debounce and persist after 250 ms when no external change supersedes them; subsequent local edits after an external change re-arm `settingsSaveTimer` via `persistSettingsSoon()`; `tests/queue-launcher.test.js` and `tests/studio-bar.test.js` remain green.
- **Do not touch:** `persistSettingsSoon` debounce duration (250 ms) and `onStorageChanged` early return on `sameSettings(merged, currentSettings)`.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-48/repro/break-2-external-change-leaves-save-timer.test.js` (fails on HEAD `1813b64`, must pass after fix, alongside `node --test tests/*.test.js`).

---

### 3. `sameSettings` uses shallow `===`, so forward-compatible `settingsV2` entries containing a nested array or object still double-plan on echo — LOW
- **Location:** `content.js:1007-1009`
- **Attribution:** Introduced (`git log --oneline --reverse -S'sameSettings' 08f78ec327ce4cab28d930004d7b975635dc6a0c..HEAD` points to `f15f917`, `yt-ad-optimizer#48 Stop the Studio bar from planning twice after each settings change`). The branch explicitly designed and tested `sameSettings` for unknown keys synced from a newer extension version (`tests/queue-launcher.test.js:438-442`), but shallow `===` fails when such a key holds an array or nested object. (On `$BASE`, all settings double-planned because no echo guard existed.)
- **Real-world trigger:** A user runs Chrome Sync across two machines where a newer version of the extension writes an array or nested object property into `settingsV2` (for example `newerRanges: [{ start: 10, end: 20 }]`), and then edits settings in the Studio bar on the older machine. **LOW, capped:** no writer in the current codebase produces a nested object or array in `settingsV2` (verified via `git grep -n "storage\.sync\|\.set(" -- '*.js'` and `Planner.DEFAULT_SETTINGS` in `lib/planner.js:76-93`), and the consequence is falling back to a redundant plan/redraw rather than wrong ad placements. Upgrade if a future schema adds an object or array field to `settingsV2` while older versions remain in Chrome Sync rotation.

**Evidence** — `content.js:1007-1009`:
```js
  function sameSettings(a, b) {
    return Object.keys(Object.assign({}, a, b)).every(function (key) { return a[key] === b[key]; });
  }
```

**Failure mode** — `settingsV2` contains `{ strategy: 'interval', intervalSec: 60, intervalStartSec: 60, newerRanges: [{ start: 10, end: 20 }] }`. User edits `intervalSec` to `120`; `persistSettingsSoon` writes `currentSettings` to `chrome.storage.sync`; the browser deserializes `newValue` into a fresh object whose `newerRanges` array is a new reference (`merged.newerRanges !== currentSettings.newerRanges`). `sameSettings(merged, currentSettings)` returns `false`, so `onStorageChanged` rebuilds the plan a second time (`[120, 120]`). Executed proof failed with `AssertionError: echo with deserialized nested array/object failed shallow sameSettings() and built a second plan`.

**Recommended fix** — Compare plain values recursively (arrays by element, plain objects by key union independent of key order):
```diff
--- a/content.js
+++ b/content.js
@@ -1004,8 +1004,23 @@
   document.addEventListener('input', onViewportShift, true);
   document.addEventListener('change', onViewportShift, true);
 
+  function sameValue(a, b) {
+    if (a === b) return true;
+    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
+    if (Array.isArray(a) !== Array.isArray(b)) return false;
+    if (Array.isArray(a)) {
+      if (a.length !== b.length) return false;
+      for (var i = 0; i < a.length; i++) {
+        if (!sameValue(a[i], b[i])) return false;
+      }
+      return true;
+    }
+    var keys = Object.keys(Object.assign({}, a, b));
+    return keys.every(function (key) { return sameValue(a[key], b[key]); });
+  }
+
   function sameSettings(a, b) {
-    return Object.keys(Object.assign({}, a, b)).every(function (key) { return a[key] === b[key]; });
+    return sameValue(a, b);
   }
```

**Remediation brief**
- **Design intent:** `sameSettings(merged, currentSettings)` compares two JSON-serializable settings trees (`Planner.DEFAULT_SETTINGS` merged with `chrome.storage.sync` data, which is always acyclic). Comparing primitives with `===`, arrays element-by-element, and plain objects by own-key union preserves key-order independence (Chromium sorts stored object keys alphabetically) and missing-vs-`undefined` key equivalence while also handling nested arrays or objects synced from a newer extension version.
- **Full surface:** `content.js:1007-1009` (`sameSettings`, only called from `content.js:1016`).
- **Must preserve:** Key-order independence for top-level and nested objects, default-omitted key equivalence (`Object.assign({}, Planner.DEFAULT_SETTINGS, next)`), distinguishing arrays from index-keyed objects (`[1]` vs `{ '0': 1 }`), distinguishing `null` from `{}`, and all existing tests in `tests/queue-launcher.test.js` (`Saved settings reported back to the Studio bar`).
- **Do not touch:** `onStorageChanged` merge order (`Object.assign({}, Planner.DEFAULT_SETTINGS, next)` at `content.js:1015`) and `popup.js:1054` (out of scope for this branch).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-48/repro/break-3-nested-newer-setting-double-plans.test.js` (fails on HEAD `1813b64`, must pass after fix, alongside `node --test tests/*.test.js`).

## Reviewed and Dismissed
- held: Attack 4 (`content.js:1007-1021`, `lib/studio-ui.js`) — ran real `content.js` + `lib/studio-ui.js` across 4 spaced Cleanup mode button clicks (500 ms apart); built exactly 4 plans (not 8) and the active `.seg button.active` DOM node stayed identical across every 250 ms storage echo.
- held: Attack 5 (`content.js:791-835,1011-1021`) — ran real `content.js` + `lib/studio-ui.js` with a 200 ms `snapshot` delay so `persistSettingsSoon` and its `onChanged` echo fired while the first plan was still in flight; `sameSettings` returned `true`, `embeddedRefreshSeq` was not bumped, and only 1 snapshot and 1 plan ran.
- held: Attack 6 (`content.js:1011-1021`, `popup.js:1050-1059`) — ran real `popup.js`, `content.js`, and `lib/studio-ui.js` against a shared `chrome.storage.sync` with alphabetical key reordering; a Studio-bar edit to `120` updated `popup.every` to `120` with 1 bar plan (plus popup's own preview request), and a popup edit to `180` updated the bar input to `180` with 1 bar plan.
- held: Attack 7 (`content.js:1011-1021`) — ran two real `content.js` + `lib/studio-ui.js` instances sharing `chrome.storage.sync`; editing `intervalSec` to `120` in Tab A triggered 1 plan in Tab A, 1 plan in Tab B (with Tab B's input updated to `120`), and 1 total `storage.sync.set` write.
- held: Attack 8 (`content.js:116-120,1011-1021`) — ran real `content.js` + `lib/studio-ui.js` with only legacy v1 `settings` in `chrome.storage.sync`; migration wrote `settingsV2` once (`migratedFromV1: true`, `intervalSec: 90`) and its echo matched `currentSettings` with no second plan.
- held: Attack 9 (`content.js:1011-1021`) — ran real `content.js` + `lib/studio-ui.js` in Quiet Breaks with an unavailable waveform envelope; clicking Medium made 1 snapshot call and 1 envelope call, and the 250 ms storage echo triggered no second attempt.
- held: Attack 10 (`content.js:1011-1021,1212-1224`) — ran real `content.js`, `lib/studio-ui.js`, and `lib/executor.js` holding `seek` mid-run while an external `onChanged` arrived (`intervalSec: 120`); 0 refreshes ran while busy, and `handleApply`'s post-run `scheduleEmbeddedRefresh(200)` planned with the new `120` setting once the run finished.
- cleared: Attack 11 (`content.js:1012-1015`, `lib/studio-ui.js:503-895`, `popup.js:240-283`, `lib/planner.js:254-265,875-922`) — `area !== 'sync'`, missing key, deletion (`newValue === undefined`), `null`, and primitives return early at `content.js:1012-1014`; every numeric/timestamp writer in `lib/studio-ui.js`, `popup.js`, and `lib/planner.js` guards writes with `Number.isFinite` or returns `null`, so `NaN` and `undefined` cannot reach `currentSettings` from any real UI or migration path.

## Verdict
**Ready to open the PR with follow-ups** — 0 CRITICAL, 0 HIGH, 0 MEDIUM merge blockers; 3 LOW breaks (two pre-existing untouched concurrency races and one introduced shallow-equality edge case on hypothetical future nested fields) are recorded above as follow-ups.
