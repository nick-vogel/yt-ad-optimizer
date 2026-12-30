# Pre-PR review: yt-ad-optimizer#56 Show the first plan sooner when the mid-roll editor opens (adversarial)

**Branch:** `yt-ad-optimizer-56-first-plan-sooner` vs `main` (merge-base `1d14305fdca4c35d6e275c14b477cb25ff47bc31`, `yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53)`)
**Reviewed at:** HEAD `fc1fa7f9c6b84ddc7d0fd1a5518cd456e6965de6` (`yt-ad-optimizer#56 pre-PR review 1`), clean working tree, 5 files total (`content.js`, `page-bridge.js`, `tests/audio-analysis.test.js`, `tests/queue-launcher.test.js`, `docs/reviews/yt-ad-optimizer-56/pre-pr-review-1.md`), +123 / −11 (+69 / −11 in code and tests)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#56` ("Show the first plan sooner when the mid-roll editor opens")
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` | Passed (154/154) |
| Attack 1: Full `$BASE` vs `HEAD` waveform arrival matrix (`0..4500 ms` and `Infinity`) | Executed real `content.js`, `page-bridge.js`, and `lib/*` with simulated `studioUI.mount` and 16 ms rAF `timelineOverlay` DOM mutations across 35 arrival times | **Held** |
| Attack 2: Multi-mutation Studio hydration sequence (`$BASE` vs `HEAD`) | Executed real `content.js` and `page-bridge.js` with follow-up Studio mutations at `200`, `455`, `480`, `500`, and `600 ms` and waveforms at `0..850 ms` | **Held** |
| Attack 3: Overlapping `handleEnvelope` requests on a 40,001-hop chunked video | Executed `page-bridge.js` with request 1 at `451 ms`, request 2 at `1081 ms`, and waveform arriving at `1200 ms` | **Held** |
| Attack 4: `page-bridge.js` boundary arrivals (`3499`, `3500`, `3501 ms`) and edge inputs | Executed `page-bridge.js` with empty `Float32Array(0)`, zero duration, `null` payload, and negative `windowMs`/`hopMs` | **Held** |
| Attack 5: `page-bridge.js` retry loop under 1,000 ms background-tab clamping and 130 to 150 ms foreground lag | Executed real `content.js` and `page-bridge.js` (`$BASE` vs `HEAD`) and preserved `docs/reviews/yt-ad-optimizer-56/repro/break-1-envelope-retry-exceeds-deadline-when-throttled.test.js` | **Broke** (Confirmed Issue 1, MEDIUM) |
| Attack 6: SPA navigation via `urlTimer` when Studio reuses the same panel element | Executed `content.js` with `location.href` change and `urlTimer` tick against a reused panel node; preserved `docs/reviews/yt-ad-optimizer-56/repro/break-2-spa-navigation-reused-panel-waits-180ms.test.js` | **Broke** (Confirmed Issue 2, LOW) |
| Attack 7: Panel lifecycle transitions (`open`, follow-up, `close -> reopen`, direct remount, stacked dialog, SPA navigation with new panel) | Executed `content.js` with virtual clock measuring exact mutation-to-plan latency and `resetSession` count | **Held** |
| Attack 8: Concurrency with `onStorageChanged` and `onSettingsChange` around the 450 ms settle and 1 ms refresh | Executed `content.js` firing storage changes at `200 ms` and `400 ms`, and bar settings change at `451 ms` while first quiet plan awaited envelope | **Held** |
| Attack 9: Runtime invalidation in the 1 ms window between `450 ms` and `451 ms` | Executed `content.js` clearing `chrome.runtime.id` after `readinessDebounce` armed `scheduleEmbeddedRefresh(1)` | **Held** |
| Attack 10: Red-on-`$BASE` audit for both new tests | Extracted `$BASE:content.js` and `$BASE:page-bridge.js` via `git show` into `mktemp -d` and ran both new test cases against `$BASE` | **Held** |
| Attack 11: Popup `preview` + `content.js` + `page-bridge.js` with late waveforms (`0`, `350`, `850 ms`) | Executed real `content.js` message handler and `page-bridge.js` checking agreement between popup preview and embedded bar plan counts | **Held** |
| Attack 12: Active-executor remount and timer delay audit | Executed `content.js` remounting `panelA -> panelB` mid-seek (`executor` transitions to `'stopping'`) and recorded all scheduled refresh delays | **Held** |
| Attack 13: `scheduleEmbeddedRefresh` falsy-delay fallback (`0 \|\| 250`) and caller contract | Repo-wide `git grep` of `scheduleEmbeddedRefresh`, `activePanelRef`, and `embeddedRefresh` | **Cleared** |
| Attack 14: `handleEnvelope` and `MAX_ATTEMPTS`/`RETRY_MS` external callers | Repo-wide `git grep` across `*.js` | **Cleared** |

**Overall:** The first-plan speedup holds for ideal foreground timers, delivering the first plan 179 ms sooner when the waveform is ready and up to 279 ms sooner for waveforms arriving up to 850 ms, with byte-identical ad placements and no extra plans per editor open. However, replacing 7 waits of 500 ms with 35 waits of 100 ms in `page-bridge.js` exposes a MEDIUM break whenever browser timers are clamped in a background tab (35 s instead of 3.5 s) or delayed by at least 129 ms per tick under main-thread load, causing `callBridge` to hit its 8 s timeout with raw `"envelope timed out"` and leaving orphaned polling timers running. One LOW break also remains on SPA navigation with a reused panel element because `resetEditorSession` leaves `activePanelRef` set.

## Confirmed Issues

### 1. Attempt-count waveform polling exceeds the 3.5 s deadline and `callBridge`'s 8 s timeout under throttled or lagged timers — MEDIUM
- **Location:** `page-bridge.js:359-379` (interacting with `content.js:619-622,681`, `lib/studio-ui.js:518,1091`, `popup.js:455`)
- **Attribution:** pre-existing, exposed — `git show 1d14305fdca4c35d6e275c14b477cb25ff47bc31:page-bridge.js | grep -n -A8 'MAX_ATTEMPTS'` confirms `$BASE` already bounded `handleEnvelope` retries by attempt count (`MAX_ATTEMPTS = 8`, `RETRY_MS = 500`, 7 waits) instead of wall-clock elapsed time. With only 7 waits, `$BASE` finished inside `callBridge`'s 8,000 ms timeout even under 1,000 ms background-tab timer clamping (7,000 ms) and 150 ms per-tick event-loop lag (4,550 ms). Commit `3c68e4d45ac7261754ddad68fbf7c2c59a1632d8` (`yt-ad-optimizer#56 Show the first plan sooner when the mid-roll editor opens`, found via `git log -S'MAX_ATTEMPTS = 36'`) multiplied the wait count 5x to 35 waits (`MAX_ATTEMPTS = 36`, `RETRY_MS = 100`), pushing throttled or lagged runs across `content.js:681`'s 8,000 ms bridge timeout.
- **Real-world trigger:** User opens the mid-roll editor on a video whose waveform has not loaded yet or is still processing (e.g., freshly uploaded or muted video), and either switches tabs while waiting (Chromium and Firefox clamp `setTimeout` in hidden tabs to 1,000 ms) or opens the editor on a busy machine where Studio hydration delays 100 ms timers by 130 ms or more per tick.

**Evidence** — `page-bridge.js:359-379`
```js
    var attempts = 0;
    var MAX_ATTEMPTS = 36; // 35 waits of 100 ms: 3.5 s while Studio hydrates waveform data
    var RETRY_MS = 100;

    function attempt() {
      var panel = findActivePanel();
      var root = findEditorRoot(panel);
      var wf = queryInEditor(root, 'ytve-audio-waveform');
      var data = wf && wf.audioWaveformData;
      var durationMs = getScopedDurationMs(panel);

      if (!data || !data.length || !(durationMs > 0)) {
        if (++attempts < MAX_ATTEMPTS) {
          setTimeout(attempt, RETRY_MS);
          return;
        }
```

**Failure mode** — When `wf.audioWaveformData` remains unavailable:
- Under 1,000 ms background-tab timer clamping, `35 * 1000 = 35,000 ms` elapses (10x the promised 3.5 s), vs `7,000 ms` on `$BASE`. At `8,000 ms`, `content.js:621` times out `callBridge('envelope', ..., 8000)` and surfaces the raw internal error `"envelope timed out"` in the Studio bar (`lib/studio-ui.js:518,1091`) and popup (`popup.js:455`) instead of `"Audio waveform still loading. Wait a few seconds after opening the editor, then try again."` (or `"Could not determine video duration"`), while `page-bridge.js` keeps running orphaned polling timers for up to 27 more seconds (per in-flight request).
- Under 130 to 150 ms per-tick main-thread lag in a foreground tab, `35 * (100 + 130) = 8,050 ms` to `35 * (100 + 150) = 8,750 ms` exceeds `8,000 ms` (vs `4,410 ms` to `4,550 ms` on `$BASE`), producing the same `"envelope timed out"` failure.
- Proved by execution in `docs/reviews/yt-ad-optimizer-56/repro/break-1-envelope-retry-exceeds-deadline-when-throttled.test.js`: both tests fail on `HEAD` with `actual: 'envelope timed out', expected: /still loading/`, and background clamping leaves active bridge timers running past 15 s.

**Recommended fix**
```diff
--- a/page-bridge.js
+++ b/page-bridge.js
@@ -357,18 +357,20 @@
     var windowMs = payload && payload.windowMs > 0 ? payload.windowMs : DEFAULT_WINDOW_MS;
     var hopMs = payload && payload.hopMs > 0 ? payload.hopMs : DEFAULT_HOP_MS;
     var attempts = 0;
-    var MAX_ATTEMPTS = 36; // 35 waits of 100 ms: 3.5 s while Studio hydrates waveform data
+    var MAX_ATTEMPTS = 36;
+    var MAX_WAIT_MS = 3500;
     var RETRY_MS = 100;
+    var startedAt = Date.now();
 
     function attempt() {
       var panel = findActivePanel();
       var root = findEditorRoot(panel);
       var wf = queryInEditor(root, 'ytve-audio-waveform');
       var data = wf && wf.audioWaveformData;
       var durationMs = getScopedDurationMs(panel);
 
       if (!data || !data.length || !(durationMs > 0)) {
-        if (++attempts < MAX_ATTEMPTS) {
+        if (++attempts < MAX_ATTEMPTS && (Date.now() - startedAt) < MAX_WAIT_MS) {
           setTimeout(attempt, RETRY_MS);
           return;
         }
```

**Remediation brief**
- **Design intent:** `handleEnvelope` in `page-bridge.js` polls Studio's DOM every 100 ms while `ytve-audio-waveform.audioWaveformData` and video duration hydrate, and must give up after ~3.5 s wall-clock time so `content.js`'s 8,000 ms `callBridge('envelope', ..., 8000)` receives a clear user-facing error (`"Audio waveform still loading..."` or `"Could not determine video duration"`) and no orphaned polling timers remain. Keeping `++attempts < MAX_ATTEMPTS` alongside `(Date.now() - startedAt) < MAX_WAIT_MS` ensures both a real-time deadline under throttled/lagged timers and a hard attempt cap if the system clock steps backward or a test accelerates `setTimeout` without mocking `Date`.
- **Full surface:**
  - `page-bridge.js:356-380` (`handleEnvelope`: add `MAX_WAIT_MS = 3500`, `startedAt = Date.now()`, and guard the retry branch with `++attempts < MAX_ATTEMPTS && (Date.now() - startedAt) < MAX_WAIT_MS`).
  - `tests/audio-analysis.test.js` (add a unit test covering throttled/lagged `setTimeout` with a virtual `Date.now` clock alongside the existing `requestEnvelope` tests).
  - No changes needed in `content.js:681` (`callBridge` 8,000 ms timeout remains the outer safety net) or `lib/studio-ui.js:518,1091` / `popup.js:455`.
- **Must preserve:**
  - Exact 100 ms retry cadence and 3,500 ms wait budget for ideal foreground timers (`tests/audio-analysis.test.js`: `'answers within 100 ms of a late waveform arriving, and gives up after 3.5 seconds'`).
  - Existing `requestEnvelope` helper in `tests/audio-analysis.test.js:37-113` does not mock `Date`; keeping `++attempts < MAX_ATTEMPTS` ensures all 11 tests in `tests/audio-analysis.test.js` stay fast and green without modifying `requestEnvelope` for existing tests.
  - Clock-jump safety: if `Date.now()` moves backward, `++attempts < MAX_ATTEMPTS` still prevents infinite polling; if `Date.now()` jumps forward (e.g., after sleep), `attempt()` inspects `wf.audioWaveformData` and `durationMs` before checking the deadline so an already-loaded waveform still succeeds immediately.
  - Full existing test suite (`node --test tests/*.test.js`, 154 tests).
- **Do not touch:** Do not alter `CHUNK_HOPS` (`page-bridge.js:16`) or `computeEnvelopeChunked` (`page-bridge.js:301-354`); see dismissed Attacks 3 and 4. Do not remove the 8,000 ms timeout in `content.js:681`.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-56/repro/break-1-envelope-retry-exceeds-deadline-when-throttled.test.js` (fails on `HEAD` with `"envelope timed out"`; must pass after fix alongside `node --test tests/*.test.js`).

---

### 2. `resetEditorSession('navigation')` leaves `activePanelRef` set, so a reused panel after SPA navigation waits 180 ms — LOW
- **Location:** `content.js:875-892,943-951,973-980`
- **Attribution:** introduced — `git log --oneline --reverse -S'isNewPanel' 1d14305..HEAD` points to `3c68e4d45ac7261754ddad68fbf7c2c59a1632d8` (`yt-ad-optimizer#56 Show the first plan sooner when the mid-roll editor opens`). `resetEditorSession` never cleared `activePanelRef` on `$BASE`, which had no effect on plan delay when `scheduleStatusBroadcast` always passed `180` ms. Introducing `var isNewPanel = panel !== activePanelRef;` and `scheduleEmbeddedRefresh(isNewPanel ? 1 : 180)` made `activePanelRef` the sole discriminator for whether the next plan is a fresh session's first plan.
- **Real-world trigger:** An in-page SPA URL change caught by `urlTimer` (`content.js:973-980`), which calls `resetEditorSession('navigation')` and `scheduleStatusBroadcast()`, where Studio keeps or reuses the same `<ytve-ad-breaks-editor-options-panel>` DOM element across the URL change without an intermediate 450 ms absent-panel settle. **LOW, capped:** upgrade to MEDIUM only if YouTube Studio reuses the same `ytve-ad-breaks-editor-options-panel` DOM node across an in-editor SPA navigation without unmounting it (check in DevTools by comparing object identity of `document.querySelector('ytve-ad-breaks-editor-options-panel')` before and after an in-Studio SPA route change). Even when triggered, the only impact is an extra 179 ms delay matching `$BASE`, with identical placements and no errors.

**Evidence** — `content.js:875-892,943-951,973-980`
```js
  function resetEditorSession(reason) {
    ...
    cachedEnvelope = null;
    cachedAnalysis = null;
    lastSnapshot = null;
    lastAnalysis = null;
    lastPlan = null;
```
```js
      var panel = findActivePanel();
      var isNewPanel = panel !== activePanelRef;
      if (isNewPanel) {
        if (activePanelRef !== null) resetEditorSession('editor remounted');
        activePanelRef = panel;
      }
      if (panel) {
        if (executor.getState().state === 'idle') scheduleEmbeddedRefresh(isNewPanel ? 1 : 180);
```

**Failure mode** — `urlTimer` detects `location.href !== lastHref`, calls `resetEditorSession('navigation')` (clearing `cachedEnvelope`, `lastPlan`, unmounting `studioUI`, hiding `timelineOverlay`), and calls `scheduleStatusBroadcast()`. Because `activePanelRef` still points to the same panel element, `panel !== activePanelRef` is `false` 450 ms later, so `scheduleEmbeddedRefresh(180)` runs instead of `scheduleEmbeddedRefresh(1)` (`630 ms` total instead of `451 ms`). Proved by execution in `docs/reviews/yt-ad-optimizer-56/repro/break-2-spa-navigation-reused-panel-waits-180ms.test.js` (`actual: 630, expected: 451`).

**Recommended fix**
```diff
--- a/content.js
+++ b/content.js
@@ -879,6 +879,7 @@
     }
     cachedEnvelope = null;
     cachedAnalysis = null;
+    activePanelRef = null;
     lastSnapshot = null;
     lastAnalysis = null;
     lastPlan = null;
```

**Remediation brief**
- **Design intent:** `resetEditorSession` tears down all per-editor-session state (`cachedEnvelope`, `cachedAnalysis`, `lastSnapshot`, `lastAnalysis`, `lastPlan`, `studioUI`, `timelineOverlay`) so the next settled `scheduleStatusBroadcast` treats the editor as freshly opened. Clearing `activePanelRef = null` inside `resetEditorSession` keeps panel-identity tracking in sync with session reset and also avoids a redundant second `resetEditorSession('editor remounted')` call after `resetEditorSession('navigation')`.
- **Full surface:**
  - `content.js:875-892` (`resetEditorSession`: set `activePanelRef = null`).
  - All `activePanelRef` references verified by `git grep`: `content.js:652,943,945,946`.
  - All `resetEditorSession` call sites verified by `git grep`: `content.js:945` (immediately followed by `activePanelRef = panel` at `content.js:946`) and `content.js:977` (`urlTimer`).
- **Must preserve:**
  - Panel close (`panel === null`), reopen, direct remount (`panelA -> panelB`), and same-panel follow-up mutations (`450 + 180 = 630 ms`) verified by `tests/queue-launcher.test.js` (`'starts as soon as the page settles, while later page changes wait another 180 ms'`) and full `node --test tests/*.test.js`.
  - When `resetEditorSession('editor remounted')` runs at `content.js:945`, `content.js:946` still immediately records `activePanelRef = panel`, so subsequent mutations on the remounted panel still wait 180 ms.
- **Do not touch:** Do not change `scheduleEmbeddedRefresh(delayMs)`'s `delayMs || 250` fallback (`content.js:835`) or the `isNewPanel ? 1 : 180` expression (`content.js:951`); see dismissed Attacks 7 and 13.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-56/repro/break-2-spa-navigation-reused-panel-waits-180ms.test.js` (fails on `HEAD` with `630 !== 451`; must pass after fix alongside `node --test tests/*.test.js`).

## Reviewed and Dismissed
- held: Attack 1 (full `$BASE` vs `HEAD` waveform arrival matrix across 35 arrival times from `0` to `4500 ms` and `Infinity`, with real `studioUI.mount` and 16 ms rAF `timelineOverlay` DOM mutations) — for every arrival `0..850 ms`, `HEAD` delivered the first plan from `-279 ms` faster (`A = 850 ms`: `851` vs `1130`) to at most `+21 ms` (`A = 552..630 ms`: `651` vs `630`, within "a few tens of milliseconds"), produced byte-identical ad placements, and built `<=` as many plans as `$BASE` at every arrival time (`2` vs `2` for `0..630 ms`, `2` vs `3` at `850 ms`, `3` vs `3` for `880..1200 ms`).
- held: Attack 2 (realistic multi-mutation Studio hydration with follow-up mutations at `200`, `455`, `480`, `500`, and `600 ms` and waveforms at `0..850 ms`) — `HEAD` delivered the first plan between `-379 ms` faster and `+21 ms` vs `$BASE`, with identical plan counts (`2` vs `2`) and identical ad placements across all 9 scenarios.
- held: Attack 3 (overlapping `handleEnvelope` requests at `451 ms` and `1081 ms` on a 40,001-hop chunked video with waveform arriving at `1200 ms`) — both requests resolved cleanly at `1251 ms` and `1281 ms` with identical base64 envelopes, no double response, and no cache corruption.
- held: Attack 4 (`page-bridge.js` boundary arrivals and edge inputs) — `3499 ms` and `3500 ms` both succeeded on attempt 36 at `3500 ms`; `3501 ms` failed at `3500 ms` with `/still loading/`; empty `Float32Array(0)` and `durationMs = 0` recovered at `300 ms` when populated at `250 ms` and gave the expected `/still loading/` and `/video duration/` messages at `3500 ms` when absent; `null` payload and negative `windowMs`/`hopMs` fell back to defaults and succeeded on attempt 1.
- held: Attack 7 (panel lifecycle transitions without SPA reuse) — initial open (`451 ms`), follow-up mutation (`630 ms`), close (`null`, no plan), reopen of the same panel after close (`451 ms`), direct remount `panelA -> panelB` (`451 ms`, `resetSession` called once), stacked upload dialog staying on `panelB` (`630 ms`) then popping back to `panelA` (`451 ms`), and SPA navigation to new `panelB` (`451 ms`) all matched the contract.
- held: Attack 8 (concurrency with `onStorageChanged` and `onSettingsChange`) — storage change at `400 ms` was superseded by `scheduleEmbeddedRefresh(1)` at `450 ms` and built 1 plan at `451 ms` using the updated `120 s` interval; bar settings change at `451 ms` while the first quiet plan awaited a 200 ms envelope discarded the stale quiet plan via `embeddedRefreshSeq` and delivered only the new `interval` plan at `571 ms`; early storage change at `200 ms` produced consistent `5`-slot plans at `350 ms` and `451 ms`.
- held: Attack 9 (extension runtime invalidated between `450 ms` and `451 ms`) — setting `chrome.runtime.id = undefined` after `readinessDebounce` armed `scheduleEmbeddedRefresh(1)` blocked `refreshEmbeddedSurface` via `ensureRuntimeAlive()`, leaving `studioUI.mount` count at `0`.
- held: Attack 10 (differential red-on-`$BASE` audit for both new tests) — running `'answers within 100 ms'` (`tests/audio-analysis.test.js`) against `$BASE:page-bridge.js` and `'starts as soon as the page settles'` (`tests/queue-launcher.test.js`) against `$BASE:content.js` both exited with code `1` on `$BASE` and pass on `HEAD`.
- held: Attack 11 (popup `preview` message + `content.js` + `page-bridge.js` with late waveforms at `0`, `350`, and `850 ms`) — both popup preview and embedded bar returned `ok: true` with identical addition counts (`2` vs `2`).
- held: Attack 12 (active-executor remount and timer delay audit) — initial open scheduled only `[1]` ms (never `180` or `250`), remounting `panelA -> panelB` mid-seek transitioned executor to `'stopping'` so no `1 ms` or `180 ms` refresh ran during stopping, and `handleApply` scheduled its single `200 ms` post-run refresh once stopped.
- cleared: `content.js:831-836,951` (Attack 13) — `scheduleEmbeddedRefresh(delayMs)` uses `delayMs || 250`, so passing `1` evaluates truthy (`1`) while every other caller passes positive numbers (`120`, `150`, `180`, `200`); `git grep` confirmed no caller relies on `isNewPanel` or a 180 ms first-plan delay.
- cleared: `page-bridge.js:356-389` (Attack 14) — `MAX_ATTEMPTS` and `RETRY_MS` are private local variables inside `handleEnvelope`, and `git grep` confirmed `handleEnvelope` is only invoked from `onRequest` (`page-bridge.js:454`) for `operation === 'envelope'`.

## Verdict
**Not ready** — 2 proven breaks: **1 MEDIUM** (merge blocker: Finding 1, `page-bridge.js` attempt-count polling exceeds the 3.5 s deadline and `callBridge`'s 8 s timeout under background-tab clamping or main-thread lag) and **1 LOW** (follow-up: Finding 2, `resetEditorSession('navigation')` leaves `activePanelRef` set on reused panels). Fix Finding 1 before merging; Finding 2 can be fixed alongside it or deferred as a follow-up.

## Remediation — 2026-12-30

| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `cac175a` | Red before, green after: a new test in `tests/audio-analysis.test.js` (hidden tab and busy page) and both tests in `repro/break-1`. A second new test fails when the limit of 36 looks is removed | 2 | fixed, proved by execution |
| 2 (LOW) | none | Not fixed in this round | 0 | open |

Full suite after the fix: 156 of 156 pass. The 2 added comment lines describe the new options of the test helper `requestEnvelope`.

## Approach decisions

- Finding 1: the bridge stops on real time (`MAX_WAIT_MS`), as `content.js:309` already does with its own deadline. The count of looks stays as a second limit for a clock that is set back.
- Finding 1: each look checks for the waveform before the time. In a hidden tab with 1 second waits, a waveform that arrives at 3.6 seconds is still used at 4 seconds.
- Finding 1, accepted result: in a hidden tab the bridge now stops after about 4 seconds. On the base it stopped after about 7, so a waveform that arrives between those two times in a hidden tab now gives the "still loading" message.
- Finding 1: `requestEnvelope` in the tests now always has a clock that follows its waits, for the existing tests too. Their expected values did not change.
