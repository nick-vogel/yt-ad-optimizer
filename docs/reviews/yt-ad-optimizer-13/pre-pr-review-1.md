# Pre-PR review: yt-ad-optimizer v2.5 engine and planner

**Branch:** `feat/v2-engine-and-planner` vs `main` (merge-base `2b252d8`, "Remember popup settings between uses (v1.4.0)")
**Reviewed at:** HEAD `7aa0ea1` ("Keep Queue + Customize popup height under 600px"), 0 files with uncommitted changes, 28 files total, +8509 / -1461, 22 commits. One untracked entry, `dist/`, holds old release builds (1.1.3 to 1.4.0) that predate this branch; it was excluded from review and must not be committed.
**Reviewed against:** no issue (the branch name carries no issue number, and the repo's only issue is #9, the MIT license). No `AGENTS.md` or `CLAUDE.md` in the repo. Judged against the product constraints in the review request (buildless, zero deps, zero new permissions, zero data collection, UI-paced single-slot edits only, read-only bridge plus `setPlayheadMs`, human clicks Continue and Save), `docs/design-notes-v2.md`, the claims in `README.md` and `PRIVACY.md`, and the global rules `tests-can-go-red`, `comments-must-be-load-bearing`, `test-every-fallback-path`, `whole-surface-of-a-change`.
**Date:** 2026-12-15
**Reviewer:** 3 code-review agents + 1 test-audit agent + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 31/31 pass |
| Syntax | `node --check` on `lib/*.js content.js page-bridge.js popup.js tests/*.js` | all pass |
| Permissions and manifest | read `manifest.json` | unchanged permissions (`activeTab`, `scripting`, `storage`, host `https://studio.youtube.com/*`); no CSP change; Gecko `strict_min_version` 128.0 and `data_collection_permissions.required: ["none"]`; description 126 chars (Chrome limit 132) |
| No network or dynamic code | grep `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `importScripts`, `eval(`, `new Function`, `innertube`, `youtubei` across shipped files | none |
| No internal Studio mutation handlers | grep `onAddAdBreakButtonTap`, `onDeleteAdBreak` | none; the only `.click()` calls are Studio's own Insert and Delete buttons (`content.js:795`, `:804`) and the Content list Next page button (`content.js:331`); nothing clicks Save |
| Bridge read-only rule | read `page-bridge.js` request handler (`:407-444`) | operations are `capabilities`, `snapshot`, `geometry`, `envelope`, `seek` (`setPlayheadMs` only) |
| XSS / `innerHTML` | grep and read every `innerHTML` site in `lib/*.js`, `content.js`, `popup.js` | all literals or `Slots.formatMs` digits; titles, IDs and storage values go through `textContent` / `title` |
| Em-dashes in shipped files | grep U+2014 across manifest, `lib/`, `content.js`, `page-bridge.js`, popup files, `README.md`, `PRIVACY.md`, design notes, tests | none (only in `silence-probe.js`, untouched by this branch and not loaded by the manifest) |
| Icons | `sips` pixel sizes | 16, 48, 128 match names |
| Planner defects | Node repros run from repo root (commands in each brief) | findings 1, 4, 5, 13, 14 reproduced |
| Executor defects | fake-clock Node harness in the scratchpad | findings 9, 10, 11, 12 reproduced |
| Bridge forgery | `vm` harness running the real `page-bridge.js` with a pre-registered forging listener | forged snapshot accepted; dismissed as accepted risk (see Dismissed) |
| Test quality | mutation oracle: 47 single-line mutants of `lib/*.js` in a scratch copy, full suite per mutant | 25 survive; see Test quality and findings 6, 7, 8 |
| Base-checkout oracle | not run | every unit under test is new, so every test fails to import at base, which proves nothing |
| Live Studio behaviour | not run | no Studio session; every claim that depends on Studio DOM is in Needs Further Investigation |
| `web-ext lint` / AMO validator | not run | not installed; AMO `innerHTML` warnings left as an investigation item |
| Repro preservation | not saved under `repro/` | the request forbids scratch files in the repo; every proof is an inline command that runs from the repo root |

**Overall:** The hard constraints hold: no network, no private APIs, no bulk handlers, no new permissions, the bridge stays read-only plus seek, no Save is ever clicked, and no Studio string reaches markup. One HIGH: Spacing cleanup deletes slots awaiting YouTube review, which the README and a test title both promise never happens. Seven MEDIUMs cover exclusions that leak between videos and are ignored by popup Apply, an inaccurate privacy policy, two planner spacing and sponsor defects, and test coverage that does not guard the executor's safety rules. Fix the HIGH and the MEDIUMs before opening the PR.

## Approach decisions
- **Pending-review protection** lives in the cleanup planner, not the executor. The executor's Revert must keep deleting just-inserted slots, which are `pending`. Pending manual slots join the protected set, the same way auto slots do (precedent: `buildCleanupPlan`'s `protectedSlots` at `lib/planner.js:730`).
- **Exclusions** are session state owned by `lib/studio-ui.js`. They reset only on a real editor-session change (`resetEditorSession`), never on a remount. Every Apply entry point reads them from the strip.
- **Endpoint spacing and sponsor checks** live in `buildEndpointCandidates`, the single owner of the 00:01 and end-minus-1s endpoints (precedent: the 1000 ms inset already lives there).
- **Settings bounds** come from one table shared by the popup and the strip. Until that exists, the strip mirrors `popup.js:203-207` and `:250-274`.

## Confirmed Issues

### 1. Spacing cleanup deletes manual slots that are still pending YouTube review (HIGH)
- **Location:** `lib/planner.js:728-736` (classification), `lib/slot-model.js:286-289` (`isProtectedSlot` is type-only)
- **Attribution:** introduced (`lib/planner.js` and `lib/slot-model.js` are new on this branch; `README.md:32` adds the promise "Automatic slots and pending reviews are always protected").
- **Real-world trigger:** a creator adds slots with Quiet Breaks or Intervals, or saved recently so YouTube still shows the slots as pending review, then picks Cleanup > Spacing to thin older manual slots. Every pending slot within the minimum gap of an auto slot, or losing the spacing tie, is planned for removal and deleted on Apply. Per the design notes, slots stay `pending_review` until YouTube evaluates them after Save, so this also hits saved slots. The removals list shows them, but the README tells the user they are protected, so a user has no reason to read each row.

**Evidence**
```js
if (Slots.isProtectedSlot(sl)) {          // type !== 'manual' only
  protectedSlots.push(sl);
  keep.push(sl);
} else if (Slots.isVerifiedWarning(sl)) {
  ...
} else {
  candidateManuals.push(sl);              // pending manual slots land here
}
```
**Failure mode**: executed from the repo root:
```
node -e 'const P=require("./lib/planner.js");const p=P.buildPlan({slots:[{timeMs:100000,type:"auto",quality:"unknown"},{timeMs:130000,type:"manual",quality:"pending"},{timeMs:300000,type:"manual",quality:"pending"},{timeMs:320000,type:"manual",quality:"good"}],durationMs:900000,complete:true},null,{strategy:"cleanup",flaggedOnly:false,minGapSec:60});console.log(JSON.stringify(p.removals.map(r=>[r.timeMs,r.slot.quality,r.category])))'
```
prints `[[130000,"pending","protected_conflict"],[300000,"pending","spacing_conflict"]]`. `tests/planner.test.js:88` is titled "never removes auto, unknown-type, or pending_review slots during cleanup", but passes only because its pending slot sits 65 s from the auto slot.

**Recommended fix**
```diff
-      if (Slots.isProtectedSlot(sl)) {
+      if (Slots.isProtectedSlot(sl) || sl.quality === 'pending') {
```
**Remediation brief**
- **Design intent:** cleanup has two modes. Flagged-only removes only `isVerifiedWarning` manual slots. Spacing keeps every protected slot (currently auto and unknown type), removes manual slots within `minGapMs` of a protected slot, and runs weighted interval scheduling over the remaining manual slots. Pending manual slots must be kept in both modes. They then act as protected anchors in Spacing mode, so an older manual slot within the gap of a pending slot is removed as `protected_conflict`. That matches the README's "protected" and how auto slots already behave.
- **Full surface:** `lib/planner.js:730` (the condition); `lib/planner.js:751-760` (the `qualityBonus` branch for `pending` becomes dead and should go); `tests/planner.test.js:88-115` (add a pending slot inside the gap of the auto slot, and assert it is kept and absent from `removals`).
- **Must preserve:** `Slots.isProtectedSlot` semantics (asserted by `tests/slot-model.test.js:29` and `:57`). The flagged-only branch (`lib/planner.js:690-700`) is unchanged, because pending is never `warning`. The executor's `runDeletions` must still delete pending manual slots, because Revert (`lib/executor.js:436-446`) deletes the just-inserted slots, which are pending. Do not add a pending guard to the executor or to `verifySingleDelete`.
- **Do not touch:** `lib/executor.js:354-361` liveSlot type check (it correctly allows pending manual slots for Revert).
- **Proof:** the `node -e` command above must print `[[320000,"good","protected_conflict"]]` after the fix, plus the strengthened `tests/planner.test.js:88` case red before and green after.

### 2. Excluded placements carry over to the next video and are ignored by popup Apply (MEDIUM)
- **Location:** `lib/studio-ui.js:302-312` (`unmount` keeps `state`), `content.js:816-829` (`resetEditorSession`), `content.js:1168-1175` (popup `apply` passes no `excludedKeys`), `popup.js:929-930`
- **Attribution:** introduced (exclusions and the embedded strip are new).
- **Real-world trigger:** (a) a creator excludes the 1:00 proposal on video A in the Inspect drawer, then navigates inside Studio (no page reload) to video B's ad editor. Interval plans produce the same timestamps on every video, so `add:60000` is still excluded on B and is skipped on Apply. (b) A creator excludes proposals in the strip, then clicks Apply in the toolbar popup: the excluded slots are inserted.

**Evidence**
```js
function unmount() {
  if (resizeObserver) resizeObserver.disconnect();
  ...
  els = {};            // state.excludedKeys, state.plan, selectedKey untouched
}
```
```js
chrome.tabs.sendMessage(activeTabId, { type: 'apply', config: config }, ...)   // popup.js:930, no excludedKeys
```
**Failure mode**: proved by trace, not executed (needs Studio DOM). `state` is created once per content script (`content.js:670`) and `state.excludedKeys` is cleared only by setting changes inside the strip (`grep -n excludedKeys lib/studio-ui.js content.js`). `resetEditorSession('navigation')` runs from the URL poll (`content.js:907-913`) and calls only `unmount()`. `handleApply` filters with `config.excludedKeys` (`content.js:1064`), which the popup path never sets.

**Recommended fix**
```diff
--- lib/studio-ui.js
+    function resetSession() {
+      state.excludedKeys.clear();
+      state.plan = null;
+      state.snapshot = null;
+      state.analysis = null;
+      state.errorText = null;
+      selectedKey = null;
+      inspectorFilter = 'proposed';
+    }
 ...
       unmount: unmount,
+      resetSession: resetSession,
--- content.js (resetEditorSession)
-    if (studioUI) studioUI.unmount();
+    if (studioUI) { studioUI.resetSession(); studioUI.unmount(); }
--- content.js (popup apply branch)
       sendResponse({ started: true });
-      handleApply(msg.config || {});
+      var applyCfg = msg.config || {};
+      if (studioUI && !Array.isArray(applyCfg.excludedKeys)) applyCfg.excludedKeys = Array.from(studioUI.getExcludedKeys());
+      handleApply(applyCfg);
```
**Remediation brief**
- **Design intent:** exclusions are per-editor-session choices keyed `add:<ms>` / `rem:<ms>`. They must survive a remount of the strip on the same video, because `mount()` calls `unmount()` on every anchor change (`lib/studio-ui.js:218`) and `content.js:738`, `:887` unmount transiently. They must reset when the editor session changes. Any Apply must honour the strip's current exclusions.
- **Full surface:** `lib/studio-ui.js:302-312`, `:1201-1210` (returned API); `content.js:828`; `content.js:1173-1174`. `content.js:971` (`__midRollCleanup`) needs no reset, because the instance is discarded.
- **Must preserve:** exclusions across `mount()` remounts on the same panel; the strip's `onApply` path (`content.js:684-688`) unchanged; settings changes still clear exclusions (`lib/studio-ui.js:424` and the other `.clear()` sites).
- **Do not touch:** `unmount()` itself. Clearing state there would wipe exclusions on every transient remount.
- **Proof:** no unit harness exists for `studio-ui.js` (it needs a DOM). Manual check in Studio: exclude 1:00 on video A, navigate to video B through Studio's own links, confirm the Inspect drawer shows 1:00 included and Apply inserts it; separately, exclude a proposal and Apply from the popup, confirm the log's "Planned N additions" is one lower than the strip count.

### 3. `PRIVACY.md` says only preferences are stored, but Guided Queue stores video IDs and titles (MEDIUM)
- **Location:** `PRIVACY.md:13`, `PRIVACY.md:24`; storage write at `content.js:210-224`; item shape at `lib/queue.js:52-53`
- **Attribution:** introduced (Guided Queue is new; `PRIVACY.md` was edited on this branch without covering it).
- **Real-world trigger:** any Guided Queue use writes `{videoId, title, durationSec, status}` per video to `chrome.storage.local` (24 h TTL). A Chrome Web Store or AMO reviewer, or a user, compares the policy with the code. Nothing leaves the device, so this is a disclosure accuracy issue, not data collection. MEDIUM cap (store compliance and docs).

**Evidence**
```
- **Only your extension preferences are stored.** The extension saves your placement preferences (strategy, presets, spacing, endpoints, and pacing) ...
- **storage**: Saves your preferences locally (or via browser sync) between uses.
```
**Recommended fix**: add a bullet after `PRIVACY.md:13`: "If you use Guided Queue, the IDs, titles and durations of the videos you queue are kept in local extension storage on this device only, never synced or sent anywhere, and are cleared when the queue ends or after 24 hours." Change the `storage` line to "Saves your preferences (locally or via browser sync) and any active Guided Queue (locally only)." Optionally note that the Support link opens Stripe in a new tab and the extension sends nothing to it.
- **Design intent:** the policy must enumerate every category the extension stores, even locally.
- **Full surface:** `PRIVACY.md:13`, `:24`; cross-check `README.md` ("active Guided Queue locally") so both agree; no em-dashes.
- **Must preserve:** the "No network requests" and "zero data collection" claims (true of the code).
- **Do not touch:** `manifest.json` `data_collection_permissions` (correctly `["none"]`; local storage is not collection).
- **Proof:** `grep -n "Guided Queue" PRIVACY.md` returns the new bullet; `grep -n $'\u2014' PRIVACY.md` (zsh or bash) returns nothing.

### 4. Interval plans with start/end slots binary-search an unsorted list, so slots land 200 ms apart (MEDIUM)
- **Location:** `lib/planner.js:637` (with `:602-608` and `nearestSlot` at `:96-116`)
- **Attribution:** introduced.
- **Real-world trigger:** Intervals with the start/end toggle on, where the last tick lands within a second of the end endpoint (any video whose length minus start is within about 1 s of a multiple of the interval). `avoidExisting` on also fails to keep ticks an interval away from the end endpoint.

**Evidence**
```js
var epNear = nearestSlot(additions, roundedMs);   // additions = [1000, D-1000, 60000, 120000, ...]
if (epNear && epNear.distMs < threshold) continue;
```
**Failure mode**:
```
node -e 'const P=require("./lib/planner.js");for(const a of [false,true])console.log(a,JSON.stringify(P.buildPlan({slots:[],durationMs:600800,revision:"r"},null,{strategy:"interval",intervalSec:60,startSec:60,addEndpoints:true,avoidExisting:a}).additions.map(x=>x.timeMs).slice(-3)))'
```
prints `[540000,599800,600000]` for both: two slots 200 ms apart, and with `avoidExisting` a slot 59.8 s from the end endpoint.

**Recommended fix**
```diff
     var addedTimes = new Set(additions.map(function (a) { return a.timeMs; }));
+    var endpointAdds = additions.slice().sort(function (a, b) { return a.timeMs - b.timeMs; });
 ...
-      var epNear = nearestSlot(additions, roundedMs);
+      var epNear = nearestSlot(endpointAdds, roundedMs);
```
**Remediation brief**
- **Design intent:** endpoints are reserved first; each interval tick must keep `exactTolMs` (500 ms) from an endpoint, or `intervalMs` when `avoidExisting`. `nearestSlot` requires ascending input. Ticks among themselves are exactly `intervalMs` apart, so comparing a tick only with endpoints drops no intended check.
- **Full surface:** `lib/planner.js:608`, `:637`. All other `nearestSlot` callers already pass sorted input (checked: guided and quiet `protectedInventory`, cleanup `protectedSlots`, `snapshot.slots` sorted by `normalizeSnapshot`).
- **Must preserve:** `tests/planner.test.js:58` (carpet-bomb expectations) and `:180` (00:01 endpoint and 0:00 dedupe).
- **Do not touch:** `nearestSlot` itself.
- **Proof:** the command above must print `[480000,540000,599800]` for `false` and `[420000,480000,599800]`, or another list with every gap of at least 60000 ms ending at 599800, for `true`. Add a planner test with `durationMs: 600800` that asserts no two additions are closer than 500 ms.

### 5. Start and end slots ignore the sponsor exclusion zone (MEDIUM)
- **Location:** `lib/planner.js:184-239` (`buildEndpointCandidates`), callers `:313`, `:475`, `:603`
- **Attribution:** introduced.
- **Real-world trigger:** a sponsor read in the first minute (start 0:00, end 0:30, so with the 35 s buffer the zone is 0 to 1:05) with start/end slots on: a slot is placed at 0:01, inside the zone the user asked to keep clear. Same for a sponsor in the last minute and the end slot.

**Evidence**: interior candidates call `isInSponsorZone`; endpoints never do.

**Failure mode**:
```
node -e 'const P=require("./lib/planner.js");const p=P.buildPlan({slots:[],durationMs:600000},null,{strategy:"interval",intervalSec:60,startSec:60,addEndpoints:true,sponsorStartSec:0,sponsorEndSec:30});console.log(JSON.stringify(p.sponsorRange),JSON.stringify(p.additions.slice(0,2).map(a=>a.timeMs+":"+a.kind)))'
```
prints zone `startMs:0,endMs:65000` and additions `["1000:endpoint","120000:interval"]`.

**Recommended fix**
```diff
-  function buildEndpointCandidates(existingSlots, durationMs, minGapMs, checkSpacing) {
+  function buildEndpointCandidates(existingSlots, durationMs, minGapMs, checkSpacing, sponsorRange) {
 ...
       if (ep.timeMs < 0 || ep.timeMs >= durationMs) continue;
+      if (isInSponsorZone(ep.timeMs, sponsorRange)) {
+        skipped.push({
+          timeMs: ep.timeMs,
+          reason: 'Endpoint skipped: inside sponsor exclusion zone (' + fmt(sponsorRange.startMs, false) + ' to ' + fmt(sponsorRange.endMs, false) + ')',
+          category: 'sponsor_exclusion',
+        });
+        continue;
+      }
```
and pass `sponsorRange` at `:313`, `:475` and `:603` (each already has `sponsorRange` in scope: `:308`, `:451`, `:593`).
- **Design intent:** the sponsor zone (raw range padded by `sponsorBufferSec`, clamped to duration) is a hard exclusion for every added slot. Skipped items carry a `category` so the inspector can explain them.
- **Full surface:** `lib/planner.js:184`, `:208-210`, `:313`, `:475`, `:603`.
- **Must preserve:** the 1000 ms inset and 1500 ms dedupe (`tests/planner.test.js:180`); behaviour when no sponsor range is set (`isInSponsorZone(x, null)` is false).
- **Do not touch:** `lib/planner.js:812` (the `endpoints` strategy gets no sponsor fields from `content.js` and stays as is).
- **Proof:** the command above must print additions starting `"120000:interval"`; add planner tests for start-zone and end-zone sponsors in the interval and quiet paths.

### 6. The executor's safety rules are not guarded by tests (MEDIUM)
- **Location:** `tests/executor.test.js:92-119`, `:36-46`; `tests/slot-model.test.js:68-96`
- **Attribution:** introduced (all tests new).
- **Real-world trigger:** none directly; a future edit that breaks a safety rule ships green. Kind `tests`.

**Evidence** (mutation oracle, each a single-line change under the full suite, all survived):
- `lib/executor.js:270` `continue;` changed to `i--; continue;` (re-click after a confirmation timeout). The test "never blindly retries a click when confirmation times out" calls `exec.stop()` inside its pause handler, so the run ends before a retry could occur and `getInsertClicks() === 1` holds by construction.
- `lib/executor.js:357` dropped `candidate.type === 'manual' &&` (delete auto or unknown slots). `grep -n runDeletions tests/` finds nothing, and the fake `clickDelete` (`tests/executor.test.js:42`) enforces `type === 'manual'` itself, hiding the executor's own guard.
- `lib/executor.js:389` delete verifier always `{ok:true}`; `lib/executor.js:236` hidden-tab check before the click disabled.
- `lib/slot-model.js:277` `verifySingleDelete` accepts an auto removal; `:253` and `:243` `verifySingleInsert` accepts a non-manual addition or an extra removal; `:210` multiset diff collapsed to a set. `tests/slot-model.test.js:73` says "same timestamp as an auto slot" but uses 60120 vs 60000, so the duplicate path never runs.

**Recommended fix**: add tests, delete nothing.
- **Design intent:** every click is preceded by a fresh snapshot, followed by a single-change verification, never retried, and paused on tab hide or external drift. Deletions target manual slots only.
- **Full surface:** `tests/executor.test.js` (retry test resumes instead of stopping, two items, assert exactly 2 clicks, `skipped === 2`, and give the test `{ timeout: 5000 }` because the mutant loops; new `runDeletions` tests with a fake `clickDelete` that deletes whatever it is pointed at, asserting 0 clicks for auto and unknown targets and `confirmed 0, skipped 1` when a delete changes nothing; hidden-during-pacing test asserting the pause reason matches `/before insert/`); `tests/slot-model.test.js` (exact duplicate at 60000; `non_manual_removal`, `non_manual_addition`, `unexpected_removal` reasons).
- **Must preserve:** the existing four executor tests' assertions.
- **Do not touch:** `lib/executor.js` behaviour (this finding is coverage only).
- **Proof:** each new test goes red under its mutation above (apply in a scratch copy, never in the repo) and green on HEAD.

### 7. Planner sponsor, spacing and migration paths are untested (MEDIUM)
- **Location:** `tests/planner.test.js`
- **Attribution:** introduced.
- **Real-world trigger:** none directly; kind `tests`.

**Evidence** (survived mutants): sponsor checks disabled at `lib/planner.js:501` (quiet DP), `:614` (interval), `:358` (curve candidates); curve path ignoring spacing to its own placements (`:366`); cleanup ignoring protected proximity (`:751`); migration guard `|| merged.migratedFromV1` dropped (`:835`, re-migration overwrites v2 settings); pacing clamp dropped (`:873`). The comment at `tests/planner.test.js:158` credits the pause skip, but the anchor-level check is what skips it.
- **Design intent:** the sponsor zone and minimum gap are hard constraints in every strategy; migration runs once.
- **Full surface:** `tests/planner.test.js` new cases: quiet DP with a pause inside the buffer gives 0 additions there; interval skips the zone; curve anchor outside the zone whose only pause is inside places nothing; `every_min` with pauses at about 74 s and 106 s gives one addition; manual slot 30 s from an auto slot gives `protected_conflict`; `migrateLegacySettings` over `{migratedFromV1:true, intervalSec:120}` keeps 120; `'insert-speed':'9000'` gives `pacingMs 2000`.
- **Must preserve:** existing planner tests.
- **Do not touch:** planner code (coverage only; findings 4 and 5 add their own tests).
- **Proof:** each new test red under its mutation in a scratch copy, green on HEAD.

### 8. Audio tests exercise a copy of the envelope code; the shipped encoder in the bridge is untested (MEDIUM)
- **Location:** `lib/audio-analysis.js` `computeRmsEnvelope` / `encodeRmsToBase64` (exported at `:462`, `:465`); shipped copy `page-bridge.js:235-330` (`computeEnvelopeChunked`, `encodeRmsBase64`)
- **Attribution:** introduced.
- **Real-world trigger:** none directly; a change to the bridge's envelope or encoder ships with green tests. Kind `tests`.

**Evidence**: `git grep -n "computeRmsEnvelope\|encodeRmsToBase64" -- '*.js'` finds only the export lines and `tests/audio-analysis.test.js:42,57,74,87,93,111,139`. Production builds the envelope in `page-bridge.js` and decodes it with `Audio.decodeRmsFromBase64` (`content.js:647`).
- **Design intent:** the MAIN world computes RMS and base64-encodes it; the isolated world decodes and analyses. The round trip must be tested on the code that ships.
- **Full surface:** either test `page-bridge.js` by loading it in a Node `vm` context (it is an IIFE that attaches to `document`; a fake `document` with `addEventListener`/`dispatchEvent` suffices), or delete the lib copies and their tests and add bridge-level tests. Decide which with Nick; no shared module is possible without a MAIN-world load of `lib/audio-analysis.js`.
- **Must preserve:** `Audio.decodeRmsFromBase64` and `analyzeEnvelope` tests.
- **Do not touch:** the content-script load order in `manifest.json`.
- **Proof:** a round-trip test that feeds samples through the bridge's `envelope` operation and `decodeRmsFromBase64`, red when `encodeRmsBase64` is broken in a scratch copy.

### 9. Pause does not stop the click already in flight (LOW)
- **Location:** `lib/executor.js:234-236` (insert), `:369-370` (delete)
- **Attribution:** introduced.
- **Real-world trigger:** the user presses Pause while a seek or the pacing sleep is running; one more Insert or Delete is clicked while the run reports Paused. The extra change is verified and journaled, and nothing is saved, so LOW.

**Evidence**
```js
await enforcePacing(pacingMs);
if (state === 'stopping') break;      // no 'paused' check before the click
```
**Failure mode**: fake-clock harness (scratchpad, not preserved) where `seek` calls `ex.pause()` on the second item logged `click@running, click@paused`.

**Recommended fix**
```diff
           await enforcePacing(pacingMs);
           if (state === 'stopping') break;
+          if (state === 'paused') { i--; continue; }
```
at both sites.
- **Design intent:** Pause means no further Studio mutation until Resume; the top of the loop re-checks state and, for inserts, re-baselines the revision on resume.
- **Full surface:** `lib/executor.js:235`, `:370`.
- **Must preserve:** the hidden-tab re-check that follows (`:236-240`, `:371-375`) and its `i--`; `tests/executor.test.js:121` and `:152`.
- **Proof:** an executor test whose fake `seek` calls `exec.pause()` on item 2, then asserts 1 click while paused and 2 after `resume()`.

### 10. An insert that lands after the confirmation timeout is not journaled, so Revert misses it (LOW)
- **Location:** `lib/executor.js:261-271`
- **Attribution:** introduced.
- **Real-world trigger:** Studio is slow (more than 8 s) to show the new slot. The item is logged "unconfirmed" and skipped (correctly, no re-click), but the slot exists and Revert later says nothing to revert for it. On the last item there is also no pause. Mid-run, the next item's revision check pauses the run, so the user is told.

**Evidence**: harness case where the slot appears at 9 s with `confirmTimeoutMs` 8000: `confirmed 0 skipped 1 journal 0 live slots 1`, then `revertLastRun()` gives `nothing_to_revert`.
- **Recommended fix:** at the end of `runInsertions`, take one snapshot, diff it against the run's first snapshot with `Slots.diffSnapshots`, and journal any manual addition within `seekToleranceMs` of a skipped item's target as `{action:'insert', unconfirmed:true}`.
- **Design intent:** the journal is the Revert source; it must include every slot this run created.
- **Full surface:** `lib/executor.js:150-290`, `:436-446`.
- **Must preserve:** never re-click after a timeout; the pause after an unconfirmed item.
- **Proof:** executor test with a delayed insert asserting `revertLastRun()` deletes it.

### 11. Revert is offered after a delete-only run, then reports nothing to revert (LOW)
- **Location:** `lib/executor.js:48`, `:449` vs `:438-440`
- **Attribution:** introduced.
- **Real-world trigger:** after a Cleanup run the Revert control is enabled; clicking it logs "Revert skipped: nothing_to_revert".
- **Recommended fix:** compute `canRevert` as `journal.some(function (j) { return j.action === 'insert'; }) && state === 'idle'` at both sites.
- **Design intent:** Revert undoes confirmed additions only.
- **Full surface:** `lib/executor.js:48`, `:449`; any UI reading `canRevert` (`lib/studio-ui.js`, `popup.js`).
- **Must preserve:** `tests/executor.test.js:63` Revert flow.
- **Proof:** `runDeletions` of one manual slot, then `getState().canRevert === false`.

### 12. Delete targets the first manual slot within 100 ms, not the nearest (LOW)
- **Location:** `lib/executor.js:354-361`; `content.js:504-525` (`findManualRowDeleteBtn`, nearest row with a delete button within 1500 ms)
- **Attribution:** introduced.
- **Real-world trigger:** two manual slots within 100 ms of each other (rare, created by dense carpet-bomb runs). The wrong one is deleted and reported confirmed. Unsaved, so LOW.

**Evidence**: harness with manual slots at 59950 and 60030, `runDeletions([{timeMs:60030}])` deleted 59950 and counted it confirmed.
- **Recommended fix:** choose the candidate with the smallest `Math.abs(candidate.timeMs - targetMs)`; in `findManualRowDeleteBtn` cap the tolerance at one frame plus rounding (for example 100 ms) once the framestamp fps question (Needs Further Investigation C) is settled.
- **Full surface:** `lib/executor.js:354-361`, `content.js:519`.
- **Must preserve:** the `type === 'manual'` requirement (finding 1's Revert note).
- **Proof:** the two-slot harness case as an executor test.

### 13. An interval start of 0 schedules a slot at 0:00, which Studio strips on Save (LOW)
- **Location:** `lib/planner.js:589-590`, `:611`
- **Attribution:** introduced.
- **Real-world trigger:** Intervals with Start 0 (accepted by `popup.js:253` and `lib/studio-ui.js:589`). The run reports the slot added; after Save, Studio drops it (design notes; the endpoint code applies a 1000 ms inset for this reason).
- **Failure mode:** `node -e 'const P=require("./lib/planner.js");console.log(P.buildPlan({slots:[],durationMs:600000},null,{strategy:"interval",intervalSec:60,startSec:0}).additions.slice(0,2).map(a=>a.timeMs))'` prints `[ 0, 60000 ]`.
- **Recommended fix:** `var roundedMs = Math.max(1000, Math.round(t));` at `:611`, so only the first tick moves to 00:01 and the rest of the schedule keeps its grid.
- **Design intent:** no planned slot may sit below 1000 ms.
- **Must preserve / decision:** `tests/planner.test.js:58-85` asserts `[0, 30000, ...]` and its comment says "start=0 preserved". That contradicts the design notes. Nick decides; if the fix goes in, update both expectations to start at 1000.
- **Proof:** the command above prints `[ 1000, 60000 ]`.

### 14. Strip number inputs save values the popup rejects (LOW)
- **Location:** `lib/studio-ui.js:567-573` (Every), `:588-594` (Start), `:645-651`, `:680-688`, `:701-707`
- **Attribution:** introduced.
- **Real-world trigger:** typing 1 in Every saves `intervalSec = 1`; a 1 h video then plans 3540 slots (`node -e 'const P=require("./lib/planner.js");console.log(P.buildPlan({slots:[],durationMs:3600000},null,{strategy:"interval",intervalSec:1,startSec:60}).additions.length)'` prints 3540), and the popup then shows "Check the value for interval." The count is visible before Apply, so LOW.
- **Recommended fix:** validate each strip input against its own `min`/`max` (and integer where the popup requires it), restore the input on rejection, mirroring `popup.js:203-207`, `:250-261`.
- **Full surface:** the five handlers above; README's "down to 15s intervals".
- **Must preserve:** `state.excludedKeys.clear()` and `notifySettingsChanged()` on accepted changes.
- **Proof:** manual: type 1 in Every, value reverts to the previous one and storage is unchanged.

### 15. Strip sponsor fields save half-valid or reversed ranges with no error (LOW)
- **Location:** `lib/studio-ui.js:724-740`
- **Attribution:** introduced.
- **Real-world trigger:** typing an invalid or reversed sponsor range in the strip saves it; `getSponsorExclusionRangeMs` returns null and the exclusion silently does nothing. The popup only writes valid ordered pairs (`popup.js:269-274`).
- **Recommended fix:** parse both inputs on either change; write both only when both parse and end > start; otherwise set `aria-invalid="true"` on both and keep the stored values.
- **Must preserve:** clearing both fields clears the range.
- **Proof:** manual: enter `2:00` to `1:00`, both inputs flagged invalid, stored values unchanged.

### 16. A second Apply during planning garbles the log (LOW)
- **Location:** `content.js:684-688`, `:1052-1054`, `:1091-1092`
- **Attribution:** introduced.
- **Real-world trigger:** clicking Apply twice (or strip then popup) during the up-to-8 s plan build. The second call clears the first run's log; whichever reaches the executor second gets `already_running` and logs "Added undefined/undefined slots". No double mutation (the executor refuses, and the insert revision guard at `lib/executor.js:211-215` catches stale plans).
- **Recommended fix:** a module-level `applyInFlight` flag set at the top of `handleApply`, cleared in `finally`, checked by both entry points; handle `!insRes.ok` and `!delRes.ok` explicitly in the log.
- **Proof:** manual double click; log shows one run and a "run already in progress" line.

### 17. Content-script cleanup does not stop an active executor or its timers (LOW)
- **Location:** `content.js:956-975`
- **Attribution:** introduced.
- **Real-world trigger:** the extension is reloaded or updated during a Cleanup run. The old instance's `ensureRuntimeAlive` calls cleanup, which removes the bridge listener but not the executor; `fetchSnapshot` falls back to DOM rows and the deletions continue with no UI. They are the user's own planned removals and unsaved, so LOW. Insertions stop on their own because seek fails.
- **Recommended fix:** in `__midRollCleanup` add `try { executor.stop(); } catch (_) {}` and clear `embeddedRefreshTimer`, `settingsSaveTimer` and the readiness debounce timer; add `if (!ensureRuntimeAlive()) return;` at the top of `refreshEmbeddedSurface`.
- **Proof:** manual: start a Cleanup run, reload the extension, no further rows are deleted.

### 18. Guided presets store and show a minimum gap the curve does not use (LOW)
- **Location:** `lib/planner.js:62-67` (`PRESETS` 75/120/180/60 s) vs `CURVES` (45/60/90/40 s) used at `:305`; `lib/studio-ui.js:539`; `popup.js:834-836`
- **Attribution:** introduced.
- **Real-world trigger:** with Aggressive selected, Customize shows "Min gap (s) 75", but placements can be 45 s apart. Display only (the overlay at `content.js:715` uses the curve value), so LOW.
- **Recommended fix:** set each `PRESETS[k].minGapSec` equal to `CURVES[k].minGapSec`, so the displayed value is the enforced one; check `detectPreset` (`lib/planner.js:880`) still maps stored v1 values.
- **Proof:** `node -e 'const P=require("./lib/planner.js");for(const k in P.PRESETS)console.log(k,P.PRESETS[k].minGapSec===P.CURVES[k].minGapSec)'` prints `true` four times.

### 19. README describes UI that is not there and links a branch archive (LOW)
- **Location:** `README.md:11`, `:31`, `:33`, `:41`
- **Attribution:** introduced.
- **Real-world trigger:** `:11` links `archive/refs/heads/feat/v2-engine-and-planner.zip`, which 404s once the branch is deleted after merge; `:33` "Click the summary pill" (the strip has an Inspect button, `lib/studio-ui.js:467`); `:41` "Mid-Roll Queue bar" (the pill reads "Guided Queue", `lib/queue-ui.js:129`); `:31` "down to 15s intervals" (finding 14).
- **Recommended fix:** point `:11` at `main` or a release asset; correct the three labels. No em-dashes.
- **Proof:** read-through against the strip and pill labels.

### 20. Queue model edge cases on corrupt or odd storage (LOW)
- **Location:** `lib/queue.js:30-32`, `:53`, `:137`
- **Attribution:** introduced.
- **Real-world trigger:** a hand-edited or partially written `guidedQueueV2`: missing or NaN `createdAt` never expires; a `null` item makes `getQueueSummary` throw; a non-string title throws in `createQueue`. No normal UI path writes these, so LOW.
- **Recommended fix:** treat non-finite `createdAt` as expired; filter non-object items on load; `String(v.title || v.videoId).trim()`.
- **Proof:** `node -e 'const Q=require("./lib/queue.js");console.log(Q.isQueueExpired({active:true,items:[{}]},Date.now()))'` prints `true` after the fix (prints `false` now).

### 21. Comment hygiene (LOW, aggregated)
- `lib/executor.js:12-15`: "pauses cleanly on tab hide or unexpected external edits" → "pauses on tab hide; insertions also pause on unexpected external edits (deletions re-verify each target instead)".
- `lib/executor.js:311`: "Delete newest-first so row positions above do not shift." → "Delete newest-first (rows are located by timestamp, so order is cosmetic)." or delete.
- `page-bridge.js:4-9`: "replace its v2 listener cleanly" and the unread `window.__ytAdoptBridgeLoaded = true;` → drop the flag; comment "Replaces a previous v2 listener; a v1 bridge already in the page keeps running until reload."
- `tests/planner.test.js:158`: comment credits the candidate skip → "the anchor-level sponsor check skips this pause".
- `tests/slot-model.test.js:73`: "same timestamp as an auto slot" → "near an auto slot (60120 vs 60000)", or change the fixture to 60000 (finding 6).
- `tests/planner.test.js:67`: "start=0 preserved" → update with finding 13's decision.
- `lib/studio-ui.js:1023-1027`: `exclBtn` used before its `var` declaration and immediately overwritten by `render()`; delete the block.

## Needs Further Investigation
### A. Bridge lookups fall back to the whole document (`page-bridge.js:40-49`): could read a background editor's timeline when an upload dialog stacks over it. Confirm by opening the upload dialog's ad editor over a video page and comparing `snapshot.durationMs` with the dialog video's length.
### B. DOM fallback classifies any icon as a warning and any delete button as manual (`content.js:478-480`, `lib/slot-model.js:151-158`): with flagged-only cleanup (the default) this could remove good slots when the bridge snapshot lacks `renderData`. Confirm by inspecting `.manual-midroll-quality-container` on a good, a pending and a flagged slot, and whether auto rows render `ytcp-icon-button.delete-button`. Base already used a loose `textContent` test.
### C. Framestamps assume 30 fps (`lib/slot-model.js:52-67`, `content.js:516`): a 60 fps video's frame field parses up to about 1 s off, which feeds the 1500 ms row match (finding 12). Confirm Studio's frame field range on a 60 fps upload.
### D. Envelope cache key samples four values (`page-bridge.js:259-279`): stale envelope if Studio fills `audioWaveformData` in place. Confirm whether Studio replaces the array object or mutates it while hydrating.
### E. Storage echo can drop a setting changed within the write window (`content.js:85-98`, `:944-952`): needs a timing probe in a real tab.
### F. Short videos: the planner plans for videos under 8 minutes (only the queue skips them). Studio's `shouldDisableAdBreaksEditor` likely blocks this; confirm on a 5-minute video, or decide whether the planner should refuse.
### G. AMO validator warnings for non-literal `innerHTML` (`lib/studio-ui.js:379, 416, 449, 913, 1071`, `lib/queue-ui.js:93`): run `web-ext lint`; not XSS (all constants or `formatMs`).
### H. Popup height: measured 591 px with Customize open; a two-line `#diff` reached 607 px with synthetic text. Confirm with the longest real `res.reason` strings.
### I. Overlay pins and the queue pill may cover Studio controls (`lib/timeline-overlay.js:93-95`, `lib/queue-ui.js:21-31`); "Seek playhead here" is not blocked during a run (`content.js:676-680`); the body-wide MutationObserver debounce may starve during playback (`content.js:869-905`). All need a live Studio session.
### J. Spacing cleanup over pending slots (finding 1) assumes Nick wants pending slots as anchors. The alternative, keep pending slots but do not space others against them, is a one-line variant; confirm before remediation if anchors are not wanted.

## Reviewed and Dismissed
- Bridge response forgery by another MAIN-world script (`content.js:556-572`): reproduced in a `vm` harness, but any script able to forge it can already click Studio's buttons directly, and Save stays manual. Accepted risk; worth one sentence in the design notes.
- XSS: every `innerHTML` site is literal markup or `Slots.formatMs` output; titles, IDs, status notes and storage values use `textContent` / `title`.
- Network, remote code, CSP: none.
- Private APIs and bulk handlers: none; `page-bridge.js` is read-only plus `setPlayheadMs`.
- Unattended auto-save: nothing clicks Continue or Save; queue navigation is user-clicked.
- Stripe support link (`popup.html:192-200`, README): plain user-clicked anchor, `target="_blank" rel="noopener noreferrer"`, no tracking parameters, no script.
- Firefox Xray: both directions pass JSON strings in `CustomEvent.detail`, so no `cloneInto` is needed.
- Request correlation: per-session ID and sequence; timeouts delete pending entries; late responses ignored; bridge `done` guard prevents double responses.
- Insert re-click on timeout: the item is skipped, never re-clicked (`lib/executor.js:261-270`); a late landing mid-run triggers the revision pause.
- Apply rebuilding the plan instead of reusing the preview (`content.js:1056`): the insert path's revision guard pauses on drift, and rebuilding against the live snapshot is safer for deletions.
- Revert deleting pending slots: intended; Revert removes this run's own insertions (see finding 1's Must preserve).
- 12 h videos: 864,000 hops analysed in 266 ms, plans in 14 to 22 ms, base64 payload 2.3 MB within the 8 s timeout (Node timings, not browser).
- `diffSnapshots` multiset logic, `formatMs` carry and 12 h output, weighted interval scheduling DP: correct by execution.
- Duplicate content-script injection: the live instance wins; a stale one runs `__midRollCleanup`; `mount()` is idempotent.
- Settings storage: `settingsV2` in sync, merged over defaults; legacy `settings` migrated once; queue in local; `lastError` read in callbacks.
- Manifest re-injection list matches `popup.js:770-783`; icons sized correctly.

## Minor / nits
- `lib/executor.js:286`, `:426`: progress shows `done = total` after a stop.
- `lib/planner.js:259`: `sponsorBufferSec: ''` becomes 0 s, not 35 (no UI writes it today).
- `lib/overlay-math.js:110`: clusters merge only with the previous marker of the same kind; `:129-157` NaN `targetMs` returns `ok: true`.
- `lib/timeline-overlay.js:278`: `Slots &&` guard is dead (line 283 uses `Slots` unguarded).
- `content.js:928-942`: pin clicks also trigger the viewport-shift geometry refresh.
- `lib/studio-ui.js:1149-1150`: the progress bar does not replace the controls while a strip input has focus.
- `popup.js:932`, `:975`: "Failed to start: undefined" if a reply ever omits `reason` (unreachable today).
- `docs/design-notes-v2.md:1`: titled "2.0 ... for Astra Design Pass" while the version is 2.5.0.
- `silence-probe.js`: untouched by this branch, contains em-dashes, and ships in the README's source zip.
- `guidedQueueV2` has no schema version field.

## Test quality
Tests added: 31 across 6 files. Green against `$BASE`: not applicable (all units new). Tautology shapes: none (no assertion-free, removal, prose, snapshot or self-computed tests; no unit under test mocked). Mutation oracle: 47 meaningful mutants, 22 killed, 25 survived. The survivors that matter are in findings 6, 7 and 8. The rest:
- `tests/overlay-math.test.js:81`: the filmstrip fixture (`x: 183, width: 785`) equals the default-inset fallback, so the filmstrip branch can be disabled without a failure; use `x: 190, width: 700`. Drift is tested only at about 237 px; add 25 px.
- `tests/audio-analysis.test.js`: edge margin (`:319`) unasserted; assert `edgeMarginMs >= 150` for every candidate as a literal.
- `tests/queue.test.js`: the 480 s boundary (`<` vs `<=`) and wraparound to earlier pending items are untested; no corruption tests (finding 20).
- `tests/executor.test.js:92` is call-shaped in effect: the click count is forced by the test's own `stop()` (finding 6).

## Before opening the PR
- **CI readiness:** no CI config in the repo; `node --test tests/*.test.js` (31/31) and `node --check` are the gate. Keep both green after each fix.
- **Commit hygiene:** do not commit `dist/`. Commit this review doc only if wanted, under `docs/reviews/`.
- **Likely reviewer asks:** a store-listing privacy disclosure matching finding 3; a manual Studio smoke test of insert, cleanup, revert and queue on Chrome and Firefox 128; `web-ext lint` output (G).

## Verdict
**Not ready.** Gate before the PR: finding 1 (HIGH) and findings 2 to 8 (MEDIUM). Findings 9 to 21 can ship as follow-up tickets, though 9 to 12 are small executor fixes worth batching with the tests in finding 6. No prior review findings to close; this is the first review of the branch.


## Remediation (2026-12-15)
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (HIGH) | `d40dca6` v2.5 pre-PR review 1 finding 1: protect pending_review slots in spacing cleanup | red -> green: `node -e` proof + `node --test tests/planner.test.js` | 0 | fixed |
| 2 (MEDIUM) | `33ea074` + rework `31b94d7` v2.5 pre-PR review 1 finding 2: reset exclusions on session change, scope popup preview/apply exclusions to matching plan, clear on setting changes | `node -e` state/config probes + `node --check` + `node --test tests/*.test.js` | 0 | fixed (after scoped re-verify of `31b94d7`) |
| 3 (MEDIUM) | `69cd7be` v2.5 pre-PR review 1 finding 3: disclose local Guided Queue storage in PRIVACY.md | `grep -n "Guided Queue" PRIVACY.md` + em-dash check | 0 | proved by execution |
| 4 (MEDIUM) | `0c153f3` v2.5 pre-PR review 1 finding 4: binary-search sorted endpoints in interval planner | red -> green: `node -e` proof + `node --test tests/planner.test.js` | 0 | fixed |
| 5 (MEDIUM) | `0cddd9e` v2.5 pre-PR review 1 finding 5: exclude start and end slots inside sponsor zone | red -> green: `node -e` proof + `node --test tests/planner.test.js` | 0 | fixed |
| 6 (MEDIUM) | `93e2791` v2.5 pre-PR review 1 finding 6: guard executor and slot-model safety rules with tests | `node --test tests/executor.test.js tests/slot-model.test.js` | 0 | proved by execution |
| 7 (MEDIUM) | `ddd65a2` v2.5 pre-PR review 1 finding 7: add planner sponsor, spacing, and migration tests | `node --test tests/planner.test.js` | 0 | proved by execution |
| 8 (MEDIUM) | `575e37c` v2.5 pre-PR review 1 finding 8: test shipped page-bridge.js envelope round-trip | `node --test tests/audio-analysis.test.js` | 0 | proved by execution |
| 9 to 21 (LOW) | deferred | n/a | 0 | deliberately deferred per remediation scope |

### Known regressions, deferred
None.

### Rework briefs
- **Finding 2 rework (`31b94d7`):** Scope popup preview and apply exclusion inheritance (`activeExcludedKeysForConfig`) so exclusions only apply when `config.strategy !== 'endpoints'` and plan-affecting fields match `configFromSettings(currentSettings)`; clear `state.excludedKeys` and `selectedKey` in `studioUI.updateState` whenever any of the 14 plan-affecting setting keys change. Must preserve exclusions on `pacingMs`-only changes, identical-settings refreshes, transient `mount()`/`unmount()`, and embedded strip `onApply`. Proof: Node harness over `lib/studio-ui.js` and `content.js` plus `node --test tests/*.test.js`.

### Additional approach decisions
- **Bridge audio envelope testing:** Keep `lib/audio-analysis.js` pure helpers intact for existing unit callers, and test the shipped `page-bridge.js` chunked envelope encoder end-to-end inside a Node `vm` sandbox round-tripped through `Audio.decodeRmsFromBase64` and `Audio.analyzeEnvelope`.
- **Popup/strip exclusion scoping:** Popup `preview` and `apply` share one `activeExcludedKeysForConfig` helper so displayed counts and executed counts stay symmetric, standalone `endpoints` never inherits strategy exclusions, and plan-affecting edits racing ahead of `chrome.storage.onChanged` cannot leak stale exclusion keys.
