# Pre-PR review: yt-ad-optimizer#30 Reuse the waveform analysis while the audio and settings are unchanged (adversarial)

**Branch:** `yt-ad-optimizer-30-reuse-waveform-analysis` vs `main` (merge-base `96cfc63`)
**Reviewed at:** HEAD `1406258` (yt-ad-optimizer#30 pre-PR review 1), clean working tree, 3 files total vs `main`, +148 / −5 (`content.js` +15 / −3, `tests/queue-launcher.test.js` +76 / −2 from `699fc0c` yt-ad-optimizer#30 Reuse the waveform analysis while the audio and settings are unchanged; plus `docs/reviews/yt-ad-optimizer-30/pre-pr-review-1.md` +57)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#30`, commit `699fc0c` (yt-ad-optimizer#30 Reuse the waveform analysis while the audio and settings are unchanged), `content.js`, `page-bridge.js`, `lib/audio-analysis.js`, `lib/planner.js`, `lib/overlay-math.js`, `lib/studio-ui.js`, `lib/timeline-overlay.js`, `popup.js`, `manifest.json`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-29
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 66/66 tests pass across 14 suites |
| JS syntax check | `node --check content.js && node --check tests/queue-launcher.test.js` | passed (exit 0) |
| Attack A1: Differential equivalence vs `$BASE` across config, curve, strategy, slot, and waveform matrix | Executed HEAD `content.js` alongside `git show 96cfc63:content.js` in Node `vm` over 15 configs/transitions (same `minSilenceMs`, curve switches `aggressive`/`every_min`/`medium`/`light`, `minGapSec`/sponsor/endpoint changes, `quiet -> interval -> cleanup -> quiet`, snapshot slot updates, waveform `a -> b -> a`) | **held** (byte-identical preview outputs on all 15 steps; `analyzeEnvelope` calls dropped from 14 to 6) |
| Attack A2: Flat zero and flat constant waveform cached failure then hydration to valid waveform | Executed `preview` on an all-zero waveform twice, then flat constant, then a dynamic waveform with a new `key` | **held** (cached failure reused on repeated flat waveform, re-analyzed on key change to constant and then to real audio with valid placements) |
| Attack A3: Edge inputs for `minSilenceMs` and `null` config vs `$BASE` | Differential run against `git show 96cfc63:content.js` for `minSilenceMs` values `undefined`, `null`, `0`, `NaN`, `""`, `500`, `-100`, `750`, `"500"`, `Infinity`, `250`, `5000`, plus `config: null` | **held** (all 14 edge values and `config: null` match `$BASE` exactly) |
| Attack A4: Embedded bar refreshes via `studioMutation`, `StudioUI` settings changes, and `storage.onChanged` | Executed initial mount, 3 settled Studio DOM mutations, `onSettingsChange` for `quietMinGapSec` only, `onSettingsChange` for `quietMinSilenceMs`, and `chrome.storage.onChanged` for `quietMinSilenceMs` | **held** (1 initial analysis, 0 on 3 mutations, 0 on `minGapSec` change, 2 on `minSilenceMs` changes; identical plans) |
| Attack A5: Normal new editor session resets (panel close/reopen, direct panel replacement, SPA navigation) | Removed and remounted panel, replaced panel in place, and changed `location.href` with `urlTimer` tick while keeping the exact same waveform key and `minSilenceMs` | **held** (each normal session transition cleared `cachedAnalysis` and re-analyzed) |
| Attack A6: Real `page-bridge.js` + `content.js` end-to-end integration | Wired real `page-bridge.js` and `content.js` in one VM with virtual clock, 64 samples/sec raw waveforms, chunked envelope computation, Studio mutation, preview, waveform replacement, and panel remount | **held** (1 analysis across initial mount + mutation + preview; re-analyzed on waveform change and on panel remount) |
| Attack A7: Concurrent overlapping async previews and out-of-order envelope bridge responses | Deferred bridge `envelope` responses to overlap two identical previews and to resolve a newer waveform (`b2`) before an older in-flight waveform (`a2`), followed by a fresh preview | **held** (overlapping pair ran `analyzeEnvelope` once; out-of-order resolution self-healed on the next read) |
| Attack A8: `resetEditorSession` while `fetchEnvelope` is in flight | Triggered `urlTimer` navigation reset while an async `envelope` bridge request was pending, then delivered the stale response late | **held** (`clearPendingBridgeRequests()` dropped the pending request; 0 analyses populated) |
| Attack A9: Failure paths (bridge failure after cache hit; `Audio.analyzeEnvelope` throw recovery) | Forced `envelope` bridge failure after a valid cache hit, then injected an exception from `analyzeEnvelope` on a new `minSilenceMs` and retried | **held** (bridge failure returned error instead of stale cache; throw left previous cache entry intact and retry succeeded) |
| Attack A10: Caller contract (unmutated shared `analysis` / typed arrays) and promise check (no new permission, storage write, or message type) | Verified `analysis` identity and `runs`/`db`/`thresholds` snapshots across `Planner.buildPlan` and `OverlayMath.sliceWaveformWindow`, checked `git diff 96cfc63 -- manifest.json`, and asserted `writes` and `sendMessage` types | **held** (shared object and typed arrays completely unmutated; `manifest.json` untouched; `writes = []`; only `status` sent) |
| Attack A11: `resetEditorSession('navigation')` while `embeddedRefreshTimer` is already armed | Armed `embeddedRefreshTimer` (120 ms) via `onSettingsChange`, triggered `urlTimer` navigation reset before 120 ms, then fired the armed timer (`docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js`) | **broke** (`resetEditorSession` did not cancel `embeddedRefreshTimer`; the timer fired after navigation reset and repopulated `cachedEnvelope` and `cachedAnalysis`) |
| Attack A12: Popup `preview` before the first 450 ms `readinessDebounce` sets `activePanelRef`, then close and reopen editor | Ran popup `preview` before `readinessDebounce` fired, removed the panel, settled `readinessDebounce`, mounted a new panel with the same waveform key, and previewed again (`docs/reviews/yt-ad-optimizer-30/repro/preview-before-debounce.test.js`) | **broke** (`activePanelRef` stayed `null`, so `resetEditorSession` never ran and Session 2 reused Session 1's `cachedAnalysis`) |
| Attack A13: `resetEditorSession` while `fetchSnapshot` is in flight | Inspected `page-bridge.js:441-443` and `content.js:640-663` | **cleared** (`page-bridge.js` answers `snapshot` synchronously inside `dispatchEvent`, so `callBridge('snapshot')` is never pending while the bridge is loaded) |

**Overall:** The core caching logic in `analyzeCached` holds across every differential, edge-input, mutation, failure, and real-bridge check: ad placements are byte-identical to `$BASE`, repeated Studio refreshes and previews reuse the analysis, changing `minSilenceMs` or the waveform re-runs analysis, and normal session resets clear the cache. Two low-severity session-reset timing gaps (both pre-existing on `$BASE` for `cachedEnvelope` and widened by this branch to include `cachedAnalysis`) allow `cachedAnalysis` to survive or be repopulated around a session boundary without producing wrong ad placements. Neither is a merge blocker; both can be tracked as follow-ups.

## Confirmed Issues
### 1. `resetEditorSession` leaves a pending `embeddedRefreshTimer` armed, repopulating `cachedAnalysis` right after a navigation reset — LOW
- **Location:** `content.js:855-872` (interacts with `content.js:734-735`, `content.js:789-796`, `content.js:811-816`, `content.js:950-957`)
- **Attribution:** pre-existing, exposed (widened) — `git show 96cfc63:content.js` lines 842–858 show `resetEditorSession` already cleared `cachedEnvelope` without cancelling `embeddedRefreshTimer` or bumping `embeddedRefreshSeq`, so an armed refresh timer already fired after `resetEditorSession('navigation')` and re-decoded `cachedEnvelope`. Commit `699fc0c` (`git log --oneline --reverse -S'cachedAnalysis' 96cfc63..HEAD`) added `cachedAnalysis = null` to `resetEditorSession`, so the armed timer now also repopulates `cachedAnalysis` immediately after a navigation reset.
- **Real-world trigger:** While the mid-roll editor is open, a settings tweak (`onSettingsChange`, 120 ms) or Studio DOM mutation (`scheduleStatusBroadcast`, 180 ms) arms `embeddedRefreshTimer`. Before it fires, the user navigates to another video in the Studio SPA and `urlTimer` calls `resetEditorSession('navigation')` followed by `scheduleStatusBroadcast()` (450 ms). If the outgoing panel is still in the DOM (or reused by Studio's SPA router) when the pre-navigation 120–180 ms timer fires, `refreshEmbeddedSurface()` runs before the 450 ms broadcast and repopulates `cachedEnvelope` and `cachedAnalysis` with the outgoing video's waveform. Rated **LOW** because once the destination video's waveform hydrates, its `waveformKey` differs and invalidates both caches (and a replaced panel element triggers `resetEditorSession('editor remounted')`), so no wrong ad placements are delivered.
**Evidence** — `content.js:855-872`:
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
    executor.resetJournal();
    clearPendingBridgeRequests();
```
**Failure mode** — Editor settled (`analyses === 1`) → `studioCallbacks.onSettingsChange({ quietMinGapSec: 90 })` arms `embeddedRefreshTimer` (120 ms) → `location.href` changes to another video and `urlTimer` calls `resetEditorSession('navigation')` → the 120 ms timer remains un-cleared (`cleared: false`) and executes `refreshEmbeddedSurface()`, running `Audio.analyzeEnvelope` a second time and repopulating `cachedEnvelope`, `cachedAnalysis`, `lastSnapshot`, `lastAnalysis`, and `lastPlan` before the 450 ms `readinessDebounce` fires. Proved by `docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js` (exit 1: `resetEditorSession left the pre-navigation embeddedRefreshTimer armed`).
**Recommended fix** — Cancel any armed `embeddedRefreshTimer` and advance `embeddedRefreshSeq` inside `resetEditorSession`:
```diff
--- a/content.js
+++ b/content.js
@@ -857,6 +857,9 @@
       executor.stop();
       log('Session changed (' + reason + '); stopped active run', 'warn');
     }
+    clearTimeout(embeddedRefreshTimer);
+    embeddedRefreshTimer = null;
+    embeddedRefreshSeq++;
     cachedEnvelope = null;
     cachedAnalysis = null;
     lastSnapshot = null;
```
**Remediation brief**
- **Design intent:** `resetEditorSession(reason)` is the single boundary that tears down an editor session on navigation or panel remount so the next session starts with empty caches (`cachedEnvelope`, `cachedAnalysis`, `lastSnapshot`, `lastAnalysis`, `lastPlan`) and no leftover scheduled or in-flight embedded refresh from the prior session. `embeddedRefreshTimer` and `embeddedRefreshSeq` (declared at `content.js:734-735`) guard embedded refresh scheduling and stale async completion (`content.js:789-792`).
- **Full surface:** `content.js:855-872` (`resetEditorSession`), verified against all callers of `resetEditorSession` (`content.js:924` in `scheduleStatusBroadcast`, which calls `scheduleEmbeddedRefresh(180)` afterwards at `content.js:928`, and `content.js:954` in `urlTimer`, which calls `scheduleStatusBroadcast()` afterwards at `content.js:955`).
- **Must preserve:** Both `scheduleStatusBroadcast` (`content.js:923-928`) and `urlTimer` (`content.js:952-956`) must still schedule a fresh embedded refresh for the new session after `resetEditorSession` returns; `refreshEmbeddedSurface` (`content.js:789-792`) must continue dropping stale async responses when `seq !== embeddedRefreshSeq`. Pinned by `node --test tests/*.test.js` (specifically `tests/queue-launcher.test.js`).
- **Do not touch:** Do not alter `analyzeCached` (`content.js:687-696`) or `fetchEnvelope` (`content.js:665-684`), which held across A1–A10.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-30/repro/navigation-armed-refresh.test.js` (currently fails with `AssertionError: resetEditorSession left the pre-navigation embeddedRefreshTimer armed`; must pass after fix, along with `node --test tests/*.test.js`).

### 2. Popup preview before the first 450 ms `readinessDebounce` leaves `activePanelRef` null, so closing and reopening the editor never resets `cachedAnalysis` — LOW
- **Location:** `content.js:922-926` (and `content.js:774-780`, `content.js:1042-1054`)
- **Attribution:** pre-existing, exposed (widened) — `git show 96cfc63:content.js` lines 909–912 show `activePanelRef` was already only updated inside the 450 ms debounced `scheduleStatusBroadcast`, so `cachedEnvelope` already survived into a reopened editor session whenever Session 1 closed before `readinessDebounce` settled. Commit `699fc0c` added `cachedAnalysis` under the same `resetEditorSession` lifecycle, widening the leaked session state to include the analysis result (`db` and `thresholds` Float32Arrays) and causing Session 2 on the same video to reuse Session 1's cached analysis.
- **Real-world trigger:** The user opens the mid-roll editor while frequent Studio DOM mutations keep resetting the 450 ms `MutationObserver` debounce (or clicks Preview in the popup within 450 ms of opening the editor), closes the editor before `readinessDebounce` ever observes the panel, and later opens a new editor session. Because `activePanelRef` remained `null` when Session 1 closed, `panel !== activePanelRef` is `false` on close (`null !== null`) and `activePanelRef !== null` is `false` on reopen, so `resetEditorSession` never runs. Rated **LOW** because a different video has a different `waveformKey` and re-decodes/re-analyzes, a different `minSilenceMs` misses the cache, and the same video with the same `minSilenceMs` has the same deterministic analysis, so ad placements are never wrong; only memory retention across close and the literal "starts with nothing cached" invariant are affected.
**Evidence** — `content.js:920-926`:
```js
    readinessDebounce = setTimeout(function () {
      if (!ensureRuntimeAlive()) return;
      var panel = findActivePanel();
      if (panel !== activePanelRef) {
        if (activePanelRef !== null) resetEditorSession('editor remounted');
        activePanelRef = panel;
      }
```
**Failure mode** — Editor panel 1 mounts (`activePanelRef === null`) → popup sends `{ type: 'preview', config: { strategy: 'quiet', minGapSec: 75, minSilenceMs: 600, excludedKeys: [] } }` before `readinessDebounce` runs (`analyses === 1`, populating `cachedEnvelope` and `cachedAnalysis`) → panel 1 is removed and `readinessDebounce` settles with `findActivePanel() === null` (`resetEditorSession` skipped because `activePanelRef === null`) → panel 2 mounts for the same video and previews with `minSilenceMs: 600` → Session 2 reuses Session 1's `cachedAnalysis` (`analyses === 1` instead of `2`). Proved by `docs/reviews/yt-ad-optimizer-30/repro/preview-before-debounce.test.js` (exit 1: `session 2 reused session 1 cachedAnalysis instead of starting with nothing cached: 1 !== 2`).
**Recommended fix** — Extract `syncActivePanel(panel)` and call it in `scheduleStatusBroadcast`, at the top of `refreshEmbeddedSurface` (before `studioUI.mount(panel)` and `++embeddedRefreshSeq`), and at the top of `buildCurrentPlanDetailed`:
```diff
--- a/content.js
+++ b/content.js
@@ -772,7 +772,15 @@
     });
   }
 
+  function syncActivePanel(panel) {
+    if (panel !== activePanelRef) {
+      if (activePanelRef !== null) resetEditorSession('editor remounted');
+      activePanelRef = panel;
+    }
+  }
+
   async function refreshEmbeddedSurface() {
     var panel = findActivePanel();
+    syncActivePanel(panel);
     if (!panel) {
       if (studioUI) studioUI.unmount();
@@ -920,10 +928,7 @@
     readinessDebounce = setTimeout(function () {
       if (!ensureRuntimeAlive()) return;
       var panel = findActivePanel();
-      if (panel !== activePanelRef) {
-        if (activePanelRef !== null) resetEditorSession('editor remounted');
-        activePanelRef = panel;
-      }
+      syncActivePanel(panel);
       if (panel) {
         if (executor.getState().state === 'idle') scheduleEmbeddedRefresh(180);
       } else {
@@ -1040,6 +1045,7 @@
   }
 
   async function buildCurrentPlanDetailed(config) {
+    syncActivePanel(findActivePanel());
     var snap = await fetchSnapshot();
     if (!snap) return { snapshot: null, analysis: null, plan: { ok: false, reason: 'Mid-roll editor panel not found' } };
     if (snap.editorDisabled) return { snapshot: snap, analysis: null, plan: { ok: false, reason: 'Mid-roll editor is disabled for this video' } };
```
**Remediation brief**
- **Design intent:** `activePanelRef` tracks which mid-roll editor panel owns the current session's caches (`cachedEnvelope`, `cachedAnalysis`, `lastSnapshot`, `lastAnalysis`, `lastPlan`). Any planning entry point (`refreshEmbeddedSurface`, `handlePreview`, `handleApply`) that observes an editor panel before `readinessDebounce` fires must register it in `activePanelRef` (and trigger `resetEditorSession` if the panel has already changed) so closing or replacing that panel always resets the session.
- **Full surface:** `content.js:774-780` (`refreshEmbeddedSurface`, must call `syncActivePanel(panel)` before `studioUI.mount(panel)` and `++embeddedRefreshSeq` so a reset never unmounts the newly mounted UI or invalidates its own `seq`), `content.js:922-926` (`scheduleStatusBroadcast`), and `content.js:1042-1044` (`buildCurrentPlanDetailed`, which covers both `handlePreview` at `content.js:1112` and `handleApply` at `content.js:1142`).
- **Must preserve:** Calling `syncActivePanel(panel)` in `refreshEmbeddedSurface` before `studioUI.mount(panel)` preserves mounting the embedded UI on a newly replaced panel and keeps `seq === embeddedRefreshSeq` intact after a reset; when `panel` is unchanged, `syncActivePanel` is a no-op so repeated previews and Studio mutations still reuse `cachedAnalysis`. Pinned by `node --test tests/*.test.js` (including all 3 tests in `Waveform analysis in the mid-roll editor` in `tests/queue-launcher.test.js`).
- **Do not touch:** Do not clear `cachedEnvelope` or `cachedAnalysis` on every `preview` or `studioMutation` when `panel === activePanelRef`, and do not change `analyzeCached` (`content.js:687-696`) or `fetchEnvelope` (`content.js:665-684`), which held across A1–A10.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-30/repro/preview-before-debounce.test.js` (currently fails with `AssertionError: session 2 reused session 1 cachedAnalysis instead of starting with nothing cached: 1 !== 2`; must pass after fix, along with `node --test tests/*.test.js`).

## Reviewed and Dismissed
- `held:` A1 (differential equivalence vs `$BASE`): running HEAD `content.js` alongside `git show 96cfc63:content.js` across 15 configs and transitions (repeated `minSilenceMs`, curve switches, `minGapSec`/sponsor/endpoint edits, strategy round-trip `quiet -> interval -> cleanup -> quiet`, snapshot slot updates, and waveform `a -> b -> a`) returned byte-identical preview results on every step while reducing `analyzeEnvelope` calls from 14 to 6.
- `held:` A2 (flat waveform transition): an all-zero waveform returned `{ ok: false }` and reused its cached failure on a second preview; switching to a flat constant waveform and then to a real dynamic waveform with a new `key` re-analyzed each time and produced valid ad placements.
- `held:` A3 (`minSilenceMs` edge inputs and `null` config): all 14 values (`undefined`, `null`, `0`, `NaN`, `""`, `500`, `-100`, `750`, `"500"`, `Infinity`, `250`, `5000`) plus `config: null` matched `git show 96cfc63:content.js` identically.
- `held:` A4 (embedded bar refreshes): initial mount ran `analyzeEnvelope` once, 3 settled `studioMutation` cycles and a `quietMinGapSec`-only `onSettingsChange` ran 0 additional analyses with identical plans, and `quietMinSilenceMs` changes via `onSettingsChange` and `chrome.storage.onChanged` each triggered a fresh analysis.
- `held:` A5 (normal session resets): closing and reopening the panel after debounce, replacing the panel element directly, and navigating via `location.href` + `urlTimer` each cleared `cachedAnalysis` and re-analyzed even on the exact same waveform key and `minSilenceMs`.
- `held:` A6 (real `page-bridge.js` + `content.js` integration): wired together with virtual clock and 64 samples/sec raw waveforms, initial mount + Studio mutation + popup preview ran `analyzeEnvelope` once, changing `audioWaveformData` ran a second analysis, and remounting the panel ran a third.
- `held:` A7 (concurrent previews and out-of-order bridge responses): overlapping async previews with the same `minSilenceMs` ran `analyzeEnvelope` once; resolving a newer waveform before a stale older response self-healed cleanly on the next preview.
- `held:` A8 (`resetEditorSession` during in-flight `fetchEnvelope`): navigation reset invoked `clearPendingBridgeRequests()`, causing the late `envelope` response to be dropped with 0 analyses populated.
- `held:` A9 (failure paths): bridge `envelope` failure after a cache hit returned `{ ok: false }` without serving stale `cachedAnalysis`, and throwing inside `analyzeEnvelope` on a new `minSilenceMs` left the existing cache entry uncorrupted and recovered cleanly on retry.
- `held:` A10 (caller contract and promise check): the shared `analysis` reference and its `runs`, `db`, and `thresholds` arrays remained byte-identical across `Planner.buildPlan` and `OverlayMath.sliceWaveformWindow`; `manifest.json` was untouched, storage `writes` stayed `[]`, and no new message types were sent.
- `cleared:` A13 (`page-bridge.js:441-443`, `content.js:640-663`): `page-bridge.js` handles `snapshot` synchronously inside `dispatchEvent('ytadopt-request-v2')`, so `callBridge('snapshot')` cannot remain pending across turns while `page-bridge.js` is loaded, making a `resetEditorSession` mid-`fetchSnapshot` fall-through unreachable in practice.

## Verdict
**2 LOW breaks found (0 CRITICAL, 0 HIGH, 0 MEDIUM, 2 LOW).** No merge blockers; both confirmed LOW findings are pre-existing session-reset timing gaps widened to include `cachedAnalysis` and are follow-up items rather than PR blockers.
