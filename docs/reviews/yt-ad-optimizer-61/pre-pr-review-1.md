# Pre-PR review: yt-ad-optimizer#61 Make the plan when the waveform arrives late

**Branch:** `yt-ad-optimizer-61-late-waveform` vs `origin/main` (merge-base `88073ec59077ff58b86ade6990f03e6c7b8c7145`, `yt-ad-optimizer#51 Speed up quiet detection with the same result (#57)`)
**Reviewed at:** HEAD `76e7a0c7cc4e93fc1eb039686ed15dd7a7b6b391` (`yt-ad-optimizer#61 Make the plan when the waveform arrives late`), clean working tree (0 uncommitted files, 0 untracked files), 2 files total vs `origin/main`, +356 / -2
**Reviewed against:** `nick-vogel/yt-ad-optimizer#61` ("Make the plan when the waveform arrives late"), `docs/design-notes-v2.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`), and prior review records (`docs/reviews/yt-ad-optimizer-56/pre-pr-review-2.md`, `docs/reviews/yt-ad-optimizer-30/pre-pr-review-2.md`)
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass (`--fresh`)

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| JavaScript syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Full unit test suite | `node --test tests/*.test.js` | Passed (175/175 across 34 suites) |
| Phase 4.5 base-checkout oracle (`tests/late-waveform.test.js` vs `88073ec:content.js`) | Copied repo into `mktemp -d`, replaced `content.js` with `git show 88073ec:content.js`, ran `node --test tests/late-waveform.test.js` | 13/16 failed red; **3/16 passed green on `$BASE`** (Finding 2) |
| Mutation audit of the 3 green-at-base tests and `Session reset` test | Mutated `HEAD:content.js` in `mktemp -d` to break each guarded condition (`wait.seq === embeddedRefreshSeq`, `resetEditorSession` wait/seq clearing, `executor.getState().state === 'idle'`, `embeddedRefreshSeq++`) | All 4 tests caught their mutated guard (proved real guard tests missing a `capabilities > 0` precondition) |
| Adversarial probe: `waveformWait.tried` across transient failures | Executed `docs/reviews/yt-ad-optimizer-61/repro/break-1-waveform-wait-tried-drops-late-plan.test.js` on `HEAD` and against patched copy in `mktemp -d` | **Failed 3/3 on `HEAD`** (Finding 1); passes 3/3 with recommended fix |
| Adversarial probe: `resetEditorSession('navigation')` with armed `embeddedRefreshTimer` | Executed `docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js` on `HEAD` and verified `BASE` vs `HEAD` stale-plan flash on reused panel | **Failed on `HEAD`** (Finding 3, pre-existing, exposed); passes with recommended fix |
| Adversarial probe: editor close (`panel.remove()`), `interval`/`cleanup` start, and 1 ms run-start window | Executed against `HEAD` in `mktemp -d` | Editor close stopped polling immediately; `interval` and `cleanup` started 0 `capabilities`/`envelope` calls; 1 ms run window dismissed (matches pre-existing 150-180 ms windows) |
| Recommended-fix full regression check | Applied all 3 recommended fixes to a `mktemp -d` copy and ran `tests/*.test.js` plus both repro files | Passed (178/178 passed, 0 failed; 1 `package.test.js` git-only check skipped without `.git`); patched `tests/late-waveform.test.js` failed 16/16 red against `88073ec:content.js` |
| Live YouTube Studio browser check (Chrome & Firefox) | Not run (no live Studio session in review harness) | Recorded under Needs Further Investigation |

**Overall:** The branch solves the core late-waveform stall cleanly for straightforward arrivals, keeps the bar and inspector completely quiet while polling `capabilities`, and stops polling on hidden/covered panels, strategy switches, extension replacement, and active runs. Two introduced MEDIUM issues block opening the PR: `waveformWait.tried` blindly carries `true` across missing-waveform, hidden-tab chunk-timeout, and settings-change failures and permanently abandons planning instead of only stopping on an unreadable loaded waveform; and three new guard tests in `tests/late-waveform.test.js` pass unchanged on `$BASE` because they omit the `capabilities > 0` precondition used by their sibling tests. One pre-existing LOW issue (`resetEditorSession` leaving `embeddedRefreshTimer` armed) was exposed right beside the branch's `resetEditorSession` edit and can be fixed alongside or deferred.

## Approach decisions
- Late-waveform polling uses the existing 1 s `urlTimer` and `callBridge('capabilities', {}, 2500)` rather than adding a new timer or refreshing the bar while waiting (`content.js:843-859`, `content.js:1005`).
- Distinguishing a loaded-but-unreadable waveform from a missing waveform, missing duration, or hidden-tab timeout must use a structured flag from `page-bridge.js` (`{ unreadable: true }` on `computeEnvelopeChunked` failure), never string matching on error wording (honouring `yt-ad-optimizer#61` criterion 3).
- `resetEditorSession` cancels both in-flight refreshes (`embeddedRefreshSeq++`) and pending scheduled refreshes (`clearTimeout(embeddedRefreshTimer)`), extending the approach recorded in `docs/reviews/yt-ad-optimizer-30/pre-pr-review-2.md`.
- Every try sets `waveformWait.tried` again from the page's `unreadable` flag. It is never copied from the wait before it (finding 1, `8e4cc9f`).
- A late-waveform test checks that the page was asked (`capabilities`) before it tests what stops the asking, as its sibling tests do (finding 2, `e5964e9`).

## Confirmed Issues

### 1. `waveformWait.tried` permanently stops waiting after a transient missing-waveform, hidden-tab timeout, or settings-change failure — MEDIUM
- **Location:** `content.js:815`, `content.js:843-859`, `content.js:1108-1115`, `page-bridge.js:295-391`
- **Attribution:** introduced — `git show 88073ec59077ff58b86ade6990f03e6c7b8c7145:content.js` has no `waveformWait` or `checkForWaveform`; `git log --oneline --reverse -S'waveformWait' 88073ec..HEAD` identifies `76e7a0c` (`yt-ad-optimizer#61 Make the plan when the waveform arrives late`).
- **Real-world trigger:** Occurs through three user paths: (a) on a long video (`>= 3` chunks of `CHUNK_HOPS = 40000`, e.g. a 70+ minute podcast/VOD) in a hidden tab whose nested chunk timers are throttled so `callBridge('envelope', ..., 8000)` times out before chunk 3 finishes, after which the user returns to the foreground tab; (b) Studio drops and re-delivers the waveform (or `durationMs`) so the retry fails with missing data and the waveform returns within the `< 1 s` window before the next `urlTimer` tick; (c) the user clicks a Quiet Breaks preset or edits a setting while a `tried: true` retry is pending and the new refresh fails before the waveform returns. In all three, `waveformWait` is cleared to `null` and the bar stays permanently stuck on disabled `Apply` until a DOM mutation or another setting edit.

**Evidence** — `content.js:812-816` and `content.js:851-858`:
```js
    var built = await buildCurrentPlanDetailed(cfg);
    if (seq !== embeddedRefreshSeq) return;

    waveformWait = built.needsWaveform ? { panel: panel, seq: seq, tried: !!waveformWait && waveformWait.tried } : null;
```
```js
    var res = await callBridge('capabilities', {}, 2500);
    if (!canRefresh()) return;
    if (!res.data || !res.data.waveformReady || !(res.data.durationMs > 0)) {
      wait.tried = false;
    } else if (wait.tried) {
      waveformWait = null; // both were there for the last try too, so another would fail the same way
    } else {
      wait.tried = true;
      scheduleEmbeddedRefresh(1);
    }
```

**Failure mode** — `checkForWaveform()` sets `wait.tried = true` before calling `scheduleEmbeddedRefresh(1)`. If that retry fails for any reason other than an unreadable loaded waveform (waveform transiently removed and returned in `< 1 s`, `snap.durationMs === 0` during `fetchSnapshot`, a chunked envelope timing out at 8,000 ms under background-tab throttling, or a preset change starting a new refresh while `waveformWait.tried` was still `true`), `refreshEmbeddedSurface()` copies `tried: !!waveformWait && waveformWait.tried` (`true`) onto the new `waveformWait`. On the next `urlTimer` tick where `capabilities` reports `waveformReady: true` and `durationMs > 0`, `else if (wait.tried)` clears `waveformWait = null`, permanently abandoning planning even though both inputs are now ready. Proved by `node --test docs/reviews/yt-ad-optimizer-61/repro/break-1-waveform-wait-tried-drops-late-plan.test.js` (3/3 fail on `HEAD` with actual `'Apply'` instead of `/^Add \d+ slots$/`).

**Recommended fix** — Have `page-bridge.js` flag only `computeEnvelopeChunked` failures (including `waveformKey` throws) with `{ unreadable: true }`, propagate `unreadable` through `fetchEnvelope` and `buildCurrentPlanDetailed`, and set `waveformWait.tried` from `!!built.unreadable` instead of copying `waveformWait.tried`:
```diff
--- a/page-bridge.js
+++ b/page-bridge.js
@@ -292,7 +292,12 @@
   }
 
   function computeEnvelopeChunked(data, durationMs, windowMs, hopMs, onDone) {
-    var key = waveformKey(data, durationMs, windowMs, hopMs);
+    var key;
+    try {
+      key = waveformKey(data, durationMs, windowMs, hopMs);
+    } catch (err) {
+      onDone(err);
+      return;
+    }
     if (envelopeCache && envelopeCache.key === key) {
       onDone(null, envelopeCache);
       return;
@@ -385,7 +390,7 @@
 
       computeEnvelopeChunked(data, durationMs, windowMs, hopMs, function (err, env) {
         if (err) {
-          done(false, (err && err.message) || 'Envelope computation failed');
+          done(false, (err && err.message) || 'Envelope computation failed', { unreadable: true });
           return;
         }
         done(true, 'ok', env);
--- a/content.js
+++ b/content.js
@@ -680,7 +680,11 @@
   async function fetchEnvelope() {
     var res = await callBridge('envelope', { windowMs: Audio.DEFAULT_WINDOW_MS, hopMs: Audio.DEFAULT_HOP_MS }, 8000);
     if (!res || !res.success || !res.data || !res.data.b64) {
-      return { ok: false, reason: (res && res.info) || 'Audio waveform unavailable' };
+      return {
+        ok: false,
+        reason: (res && res.info) || 'Audio waveform unavailable',
+        unreadable: !!(res && res.data && res.data.unreadable),
+      };
     }
     var d = res.data;
     if (cachedEnvelope && cachedEnvelope.key === d.key) {
@@ -812,7 +816,7 @@
     var built = await buildCurrentPlanDetailed(cfg);
     if (seq !== embeddedRefreshSeq) return;
 
-    waveformWait = built.needsWaveform ? { panel: panel, seq: seq, tried: !!waveformWait && waveformWait.tried } : null;
+    waveformWait = built.needsWaveform ? { panel: panel, seq: seq, tried: !!built.unreadable } : null;
     lastSnapshot = built.snapshot || null;
     lastAnalysis = built.analysis || null;
     lastPlan = built.plan || null;
@@ -1109,6 +1113,7 @@
         return {
           snapshot: snap,
           analysis: null,
           needsWaveform: true,
+          unreadable: !!envRes.unreadable,
           plan: { ok: false, strategy: strategy, reason: envRes.reason || 'Video duration unavailable' },
         };
       }
```

**Remediation brief**
- **Design intent:** `waveformWait.tried` exists solely to break an infinite retry loop when the page reports `waveformReady: true` and `durationMs > 0` yet `computeEnvelopeChunked` throws while reading the waveform object. That distinction must come from a structured page flag (`unreadable: true`), not error wording, so missing-data failures, `snap.durationMs === 0` races, settings changes, and hidden-tab `callBridge` timeouts never set `tried: true`. Wrapping `waveformKey` inside `computeEnvelopeChunked`'s `try/catch` also prevents a getter throw on `data[0]` from bypassing `onDone(err)` on retry ticks. Note the fix's own fallback case: if an older MAIN-world `page-bridge.js` without `{ unreadable: true }` is still live after an extension update before `popup.js:797` re-injects it or the tab reloads, `unreadable` defaults to `false`, which degrades safely by continuing to check once per second rather than falsely abandoning a valid late waveform.
- **Full surface:** `page-bridge.js:295-301` (`computeEnvelopeChunked` `waveformKey` guard), `page-bridge.js:386-392` (`handleEnvelope` error callback passing `{ unreadable: true }`), `content.js:680-684` (`fetchEnvelope` propagating `unreadable`), `content.js:815` (`refreshEmbeddedSurface` setting `tried: !!built.unreadable`), `content.js:1108-1115` (`buildCurrentPlanDetailed` propagating `unreadable: !!envRes.unreadable`). Verified via `git grep -n "envelope"` that `content.js:681` is the sole production caller of `callBridge('envelope', ...)`.
- **Must preserve:**
  - All 16 tests in `tests/late-waveform.test.js`, especially `'tries a loaded waveform that cannot be read once more, then stops until Studio changes'` (late unreadable waveform triggers 1 `envelope` attempt and then clears `waveformWait` on the next `capabilities` tick) and `'makes the plan when Studio took the waveform away again and it comes back'`.
  - All 14 tests in `tests/audio-analysis.test.js` (envelope round-trip, chunking, 3.5 s deadline, backward clock).
  - Intentional behaviour change: if an unreadable waveform is already present on initial editor open, Refresh #1 itself already attempted and threw on it, so `tried: true` stops polling on the first 1 s tick instead of running a redundant second identical throw (while still resetting `tried = false` if Studio removes the bad waveform before that tick).
- **Do not touch:** `content.js:840-859` (`checkForWaveform` hidden-panel retention and `wait.tried = false` reset when `!waveformReady || !(durationMs > 0)`), `content.js:1104-1115` (do not re-fetch `snapshot` inside `buildCurrentPlanDetailed`; `tests/late-waveform.test.js:154-164` expects the duration-arrives-mid-plan case to trigger 1 retry `envelope` call).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-61/repro/break-1-waveform-wait-tried-drops-late-plan.test.js` (currently fails 3/3 on `HEAD`; must pass 3/3 after fix, alongside `node --test tests/*.test.js`).

### 2. Three new guard tests in `tests/late-waveform.test.js` pass unchanged against `$BASE` because they do not assert polling started — MEDIUM
- **Location:** `tests/late-waveform.test.js:222-232`, `tests/late-waveform.test.js:234-249`, `tests/late-waveform.test.js:264-278`
- **Attribution:** introduced — `tests/late-waveform.test.js` was added in `76e7a0c` (`yt-ad-optimizer#61 Make the plan when the waveform arrives late`); none of the three is an earlier review finding's proof.
- **Real-world trigger:** Rule violation (`tests-can-go-red`, `tautology-audit.md`). All three tests guard real invariants of `checkForWaveform()` (confirmed by mutation against `HEAD:content.js`), but because none asserts `page.count('capabilities') > 0` before exercising the guard, all three pass vacuously if waveform polling is disabled or never enters the wait state (including against `$BASE:content.js`).

**Evidence** — `tests/late-waveform.test.js:222-226`, `239-243`, and `264-268` (compare sibling tests at lines 198, 284, and 299 which all include `assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform')`):
```js
  it('leaves the plan to a refresh that is already waiting for the waveform', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(6000);
    const before = page.count('envelope');
```
```js
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(9900); // the next look at the page is 100 ms away
    page.location.href = 'https://studio.youtube.com/video/xyz98765/monetization/ads';
```
```js
  it('waits for a run to end before it makes the plan', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(6000);
    page.send({ type: 'apply', config: { strategy: 'interval', intervalSec: 300, startSec: 300, pacingMs: 50 } });
```

**Failure mode** — Running `tests/late-waveform.test.js` against `88073ec:content.js` passes all three tests (3/16 pass, 13/16 fail), claiming coverage of late-waveform polling guards without proving the poller was ever running.

**Recommended fix** — Add the same `assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');` precondition already used by the three sibling stop-condition tests:
```diff
--- a/tests/late-waveform.test.js
+++ b/tests/late-waveform.test.js
@@ -222,6 +222,7 @@
   it('leaves the plan to a refresh that is already waiting for the waveform', async () => {
     const page = await openEditor({ durationMs: VIDEO.durationMs });
     await page.wait(6000);
+    assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');
     const before = page.count('envelope');
     page.studioMutation();
     await page.wait(1950); // the refresh has asked, and the timer is due before its next look
@@ -239,6 +240,7 @@
 
     const page = await openEditor({ durationMs: VIDEO.durationMs });
     await page.wait(9900); // the next look at the page is 100 ms away
+    assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');
     page.location.href = 'https://studio.youtube.com/video/xyz98765/monetization/ads';
     page.deliver(VIDEO);
     await page.wait(200);
@@ -264,6 +266,7 @@
   it('waits for a run to end before it makes the plan', async () => {
     const page = await openEditor({ durationMs: VIDEO.durationMs });
     await page.wait(6000);
+    assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');
     page.send({ type: 'apply', config: { strategy: 'interval', intervalSec: 300, startSec: 300, pacingMs: 50 } });
     await page.wait(20);
     page.send({ type: 'pause' });
```

**Remediation brief**
- **Design intent:** Every negative-invariant test in `tests/late-waveform.test.js` must prove the late-waveform poller was actually active (`capabilities` > 0) before triggering the condition that suppresses or cancels it, matching the precedent already established at `tests/late-waveform.test.js:198`, `284`, and `299`. Do not delete these three tests: mutation testing confirmed each guards a distinct live check in `content.js`.
- **Full surface:** `tests/late-waveform.test.js:224`, `tests/late-waveform.test.js:241`, `tests/late-waveform.test.js:266`.
- **Must preserve:** All existing assertions in the three tests (1 `envelope` call during in-flight refresh, only `OTHER_VIDEO`'s plan ever shown on reused panel, 0 `envelope` calls during paused run followed by 3 insertions, `done` message, and final plan after resume).
- **Do not touch:** The remaining 13 tests in `tests/late-waveform.test.js`, all of which already fail red against `88073ec:content.js`.
- **Proof:** Copy the repo to a temp directory, replace `content.js` with `git show 88073ec59077ff58b86ade6990f03e6c7b8c7145:content.js`, and run `node --test <tmp>/tests/late-waveform.test.js` (currently 13 fail / 3 pass; must be 16 fail / 0 pass against `$BASE`, and 16 pass / 0 fail on `HEAD`).

### 3. `resetEditorSession` advances `embeddedRefreshSeq` without cancelling an armed `embeddedRefreshTimer` — LOW
- **Location:** `content.js:898-915`
- **Attribution:** pre-existing, exposed — `git show 88073ec59077ff58b86ade6990f03e6c7b8c7145:content.js` lines 880-896 already omitted `clearTimeout(embeddedRefreshTimer)` (previously filed as LOW in `docs/reviews/yt-ad-optimizer-30/pre-pr-review-2.md` with repro `docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js`). Commit `76e7a0c` edited `resetEditorSession` to drop stale refreshes (`waveformWait = null; embeddedRefreshSeq++;`) and added a new `scheduleEmbeddedRefresh(1)` caller in `checkForWaveform`, but left armed `embeddedRefreshTimer` callbacks uncancelled (`whole-surface-of-a-change`).
- **Real-world trigger:** While Video A is open, a DOM mutation (`scheduleStatusBroadcast`, 180 ms), setting edit (`onSettingsChange`, 120 ms), or finished run (`handleApply`, 200 ms) arms `embeddedRefreshTimer`. Before it fires, the user navigates via Studio SPA to Video B on a reused panel element; `urlTimer` calls `resetEditorSession('navigation')` and `scheduleStatusBroadcast()` (450 ms debounce), but the uncancelled `embeddedRefreshTimer` fires ~120-180 ms later while Studio still holds Video A's data in the reused panel, briefly mounting the bar with Video A's slot count before the 450 ms refresh replaces it. Rated **LOW** because it is pre-existing, requires a narrow ~180 ms navigation timing window while Studio has not swapped the panel data yet, and self-corrects once the destination video settles.

**Evidence** — `content.js:904-911`:
```js
    lastSnapshot = null;
    lastAnalysis = null;
    lastPlan = null;
    waveformWait = null;
    embeddedRefreshSeq++; // a plan still being built is for the old session
    executor.resetJournal();
    clearPendingBridgeRequests();
```

**Failure mode** — `embeddedRefreshTimer` is not cancelled in `resetEditorSession`, so its callback invokes `refreshEmbeddedSurface()`, allocates a fresh `seq = ++embeddedRefreshSeq`, bypasses the `embeddedRefreshSeq++` guard, remounts the bar, and renders Video A's plan (`Add 10 slots`) on Video B's URL before Video B loads. Proved by `node --test docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js` (exits 1 on `HEAD`: `AssertionError: resetEditorSession left the pre-navigation embeddedRefreshTimer armed`).

**Recommended fix** — Cancel any armed `embeddedRefreshTimer` inside `resetEditorSession`:
```diff
--- a/content.js
+++ b/content.js
@@ -906,6 +906,8 @@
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
- **Design intent:** `resetEditorSession(reason)` is the single teardown boundary for panel remounts (`content.js:970`) and SPA navigations (`content.js:1002`). It already cancels in-flight refreshes (`embeddedRefreshSeq++`), pending bridge calls (`clearPendingBridgeRequests()`), and late-waveform polling (`waveformWait = null`); cancelling `embeddedRefreshTimer` closes the remaining scheduled-but-not-yet-started refresh gap.
- **Full surface:** `content.js:908-910` (`resetEditorSession`). Verified via `git grep -n "resetEditorSession"` and `git grep -n "embeddedRefreshTimer"` that both callers (`content.js:970` and `content.js:1002`) schedule their own fresh refresh afterward when a panel is present.
- **Must preserve:** `tests/late-waveform.test.js`, `tests/studio-bar.test.js`, `tests/queue-launcher.test.js`, and the normal post-navigation 450 ms settle via `scheduleStatusBroadcast()` at `content.js:1003`.
- **Do not touch:** `scheduleEmbeddedRefresh` (`content.js:833-838`) and `activePanelRef` (tracked separately in `docs/reviews/yt-ad-optimizer-56/pre-pr-review-2.md` Finding 2).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js` (currently fails on `HEAD`; must pass after fix, alongside `node --test tests/*.test.js`).

## Needs Further Investigation

### A. Live YouTube Studio verification in Chrome and Firefox — manual browser pass
`tests/late-waveform.test.js` runs against `tests/helpers/fake-dom.js` with an in-order synthetic timer queue and cannot observe when real YouTube Studio attaches `audioWaveformData` / `videoDurationMs` or how Chrome and Firefox throttle background-tab timers in practice (noted in `tests/late-waveform.test.js:3-5`). Confirm manually in Chrome and Firefox on a real Studio mid-roll editor that a delayed waveform builds the plan once without redrawing the bar or inspector while waiting.

## Reviewed and Dismissed
- `content.js:798-803` (`refreshEmbeddedSurface` returning early on `!panel` without clearing `waveformWait`) — dismissed because `checkForWaveform()` checks `!isVisible(wait.panel)`, which returns `false` as soon as `wait.panel.isConnected` is `false`, and `scheduleStatusBroadcast` calls `resetEditorSession` after 450 ms.
- `content.js:843-859` (concurrent `checkForWaveform` calls when `page-bridge.js` is absent and `capabilities` times out after 2,500 ms) — dismissed because in-flight requests are bounded at 3 and resolve with `{ data: null }` which only sets `wait.tried = false`, while a live `page-bridge.js` answers `capabilities` synchronously on the next microtask.
- `content.js:843-859` (1 ms window between `checkForWaveform` calling `scheduleEmbeddedRefresh(1)` and `refreshEmbeddedSurface` running if a popup `apply` starts in that millisecond) — dismissed because `scheduleStatusBroadcast` (180 ms) and `onStorageChanged` (150 ms) already share the same pre-existing pattern and `studioUI.renderBar()` preserves the progress bar whenever `runState.state !== 'idle'`.
- `content.js:1104-1115` (`handlePreview` / `applyPlan` returning `'Video duration unavailable'` when `durationMs` arrives mid-`fetchEnvelope`) — dismissed because `$BASE` (`88073ec`) already returned `{ ok: false, reason: 'Video duration unavailable' }` via `Planner.buildQuietPlan`, and re-fetching `snapshot` inside `buildCurrentPlanDetailed` would violate the single-retry contract tested at `tests/late-waveform.test.js:154-164`.
- `content.js:848` (closing the editor via `panel.remove()` without a `MutationObserver` event) — verified by execution: `capabilities` calls stopped immediately (`3` before, `3` after 10 s).
- `content.js:1104-1132` (`interval` and `cleanup` opened directly with missing waveform/duration) — verified by execution: 0 `capabilities` and 0 `envelope` calls over 15 s for both strategies.
- `content.js:753, 840-842, 909, 1107` (`comments-must-be-load-bearing` check on new comments) — all four carry non-obvious shape or rejected-alternative rationale; line 854's stale claim is evidence for Finding 1 rather than standalone comment hygiene.

## Minor / nits
- `tests/late-waveform.test.js` covers switching from Quiet Breaks to Intervals/Cleanup (line 280) and hiding/covering the editor (lines 194-207), but does not include explicit test cases for closing the editor (`panel.remove()`) or opening directly in `interval`/`cleanup` (both verified by execution above).
- Commit `76e7a0c`'s message says a duration arriving while the plan is being made gave `"No slots to add"` before; execution against `88073ec:content.js` showed `buildQuietPlan` returned `{ ok: false, reason: 'Video duration unavailable' }` and rendered disabled `Apply`.

## Test quality
Tests added: 16 (`tests/late-waveform.test.js`) · green against `$BASE` (assert nothing new without precondition): 3 (Finding 2 — all 3 confirmed by mutation to guard real invariants; strengthen with `assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform')`, do not delete) · removal tests: 0 · tautology shapes found: 0 · environment limits stated at `tests/late-waveform.test.js:3-5` per `tests-state-a-rule`.

## Before opening the PR
- **CI readiness:** Both `.github/workflows/ci.yml` steps (`node --check` on all `.js` files and `node --test tests/*.test.js`, 175/175) pass cleanly.
- **Commit hygiene:** Working tree had 0 uncommitted files at review start; commit the review doc and repro under `docs/reviews/yt-ad-optimizer-61/` only when ready.
- **Likely reviewer asks:** Fix Findings 1 and 2, add regression cases from `docs/reviews/yt-ad-optimizer-61/repro/break-1-waveform-wait-tried-drops-late-plan.test.js` into `tests/late-waveform.test.js`, and optionally include the 2-line Finding 3 fix in `resetEditorSession`.

## Verdict
**Not ready** — 2 introduced **MEDIUM** blockers (Finding 1: `waveformWait.tried` permanently abandoning late-waveform planning after transient missing-data, hidden-tab chunk-timeout, or settings-change failures; Finding 2: 3 new guard tests in `tests/late-waveform.test.js` passing unchanged against `$BASE`) and 1 pre-existing, exposed **LOW** finding (Finding 3: `resetEditorSession` leaving `embeddedRefreshTimer` armed). Fix Findings 1 and 2 before opening the PR; Finding 3 can be fixed alongside them or deferred as a follow-up ticket.

## Remediation — 2026-12-30

| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `8e4cc9f` | red→green: `node --test docs/reviews/yt-ad-optimizer-61/repro/break-1-waveform-wait-tried-drops-late-plan.test.js` (3 of 3 pass), and 4 new tests in `tests/late-waveform.test.js` that fail on `76e7a0c` | 0 | fixed, proved by execution |
| 2 (MEDIUM) | `e5964e9` | red→green: `tests/late-waveform.test.js` with `content.js` from `88073ec` now fails 20 of 20 | 0 | fixed, proved by execution |
| 3 (LOW) | skipped | none | none | out of this pass, still open |

After both fixes `node --test tests/*.test.js` passes 179 of 179, and `node --check` passes on every tracked `.js` file. The file has 20 tests where the finding 2 brief counts 16, because finding 1 added 4.

The new catch around `waveformKey` and the `unreadable` flag were each removed in a copy of the repo. Both times 2 tests failed: `tries a loaded waveform that cannot be read once more, then stops until Studio changes` and `says why a waveform cannot be read when it arrives during the try, and does not try it again`.

In `tests/late-waveform.test.js`, a timer of 0 ms now waits for the next slow tick when the test slows the timers, as the repro does. Without that the hidden-tab test could not run out of time.
