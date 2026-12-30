# Pre-PR review: yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed

**Branch:** `yt-ad-optimizer-50-redraw-only-on-change` vs `origin/main` (merge-base `08f78ec327ce4cab28d930004d7b975635dc6a0c`, `yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46)`)
**Reviewed at:** HEAD `eb85a60521188acb7afee5e45cee6a06fc195f10` (`yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed`), clean working tree (0 uncommitted, 0 untracked at review start), 3 files total, +214 / −12
**Reviewed against:** `nick-vogel/yt-ad-optimizer#50`; `docs/design-notes-v2.md`; global review rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, high) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` | Passed (163/163 across 31 suites) |
| Real browser / live YouTube Studio check | Not run (no Chromium / live YouTube Studio harness in this environment) | Not run — DOM/event propagation and `ResizeObserver` verified in Node fake-DOM harness |
| Phase 4.5 tautology audit (base oracle) | Extracted `08f78ec` into `mktemp -d`, copied HEAD's `tests/studio-bar.test.js` and `tests/studio-ui.test.js`, ran `node --test` | 9 of 19 new tests red at `$BASE`; 10 green at `$BASE` (all 10 verified as genuine regression guards via mutation testing; 0 removal tests; 0 tautology shapes) |
| Phase 4.5 fault-injection check on base-green guards | Mutated each new guard in `lib/studio-ui.js` in `mktemp -d` (`isDark !== wasDark`, capture `change` listener, `width !== panelWidth`, `isTypingIn` deferral, `measurePanel()`/`fitBar()` in `!needsDraw`, clearing `needsDraw` before `!host.isConnected`) | Every guard's corresponding test(s) went red when that guard was broken |
| Attack 1: No-op page changes while focus remains in a stepped or typed Customize / bar input | Executed `node --test docs/reviews/yt-ad-optimizer-50/repro/break-1-typing-latched-needs-draw.test.js` against HEAD | **Broke** (0/3 passed) — `draw()` latches `needsDraw = true`, replacing `Add` on every no-op page change (and on focus move to `Add`) while a Customize input has focus, and replacing inspector rows on every no-op page change while a bar input has focus |
| Attack 2: Panel width changes with `measurePanel()` inside `draw()` and `ResizeObserver` | Executed `node --test docs/reviews/yt-ad-optimizer-50/repro/break-2-panel-width-spurious-redraw.test.js` against HEAD | **Broke** (0/3 passed) — `draw()` leaves `needsDraw = true` after rendering at the new width; closed-dock `ResizeObserver` panel resize triggers a spurious bar redraw on the next no-op page change; open-Inspect `ResizeObserver` panel resize does not redraw the waveform canvas immediately |
| Recommended fixes verification | Applied both recommended diffs to a `mktemp -d` copy of the repo and ran `tests/studio-bar.test.js`, `tests/studio-ui.test.js`, and both repro harnesses | **Passed** — all 47 studio tests and all 6 repro cases green |
| Static checks: `sameValue` determinism, `analysis` cache identity, `overlayStatus` diffing, comments audit | Inspected `lib/studio-ui.js`, `content.js`, `lib/planner.js`, `lib/slot-model.js`, `lib/executor.js`, `lib/timeline-overlay.js`, `page-bridge.js` | **Cleared** — `plan`/`snapshot`/`runState`/`settings` are deterministic plain JSON; `analyzeCached()` reuses `analysis` object identity; `overlayStatus` compares `aligned` and `reason`; all new comments are load-bearing |

**Overall:** The core change-detection mechanism in `lib/studio-ui.js` eliminates redundant redraws when nothing is focused, preserves keyboard focus, drops stale inspector rows on typed edits, tracks theme and position shifts without a resize, and lands with strong regression coverage (0 tautologies, 0 removal tests). However, one merge-blocking MEDIUM defect remains in how `draw()` defers redraws during typing: latching the single shared `needsDraw` flag whenever focus sits in a bar or Customize input causes every subsequent no-op Studio mutation to rebuild the *other* region twice (replacing `Add` after stepping a Customize field, and replacing inspector rows after stepping a bar field). One LOW defect also exists where `measurePanel()` mutates `needsDraw` as a side effect during `draw()` and closed-dock `ResizeObserver` callbacks. Fix Finding 1 before opening the PR (Finding 2 can be fixed alongside it or tracked as a follow-up).

## Approach decisions
- **Per-region deferred redraw flags instead of latching shared `needsDraw` during typing (`lib/studio-ui.js`):** Track deferred redraws for `els.bar` (`barStale`) and `els.dock` / `els.customize` (`customizeStale`) separately from `needsDraw`, and flush each region through a shared `keepFocus(fn)` helper only once typing in that region stops. This mirrors the existing per-region guard in `draw()` (`!isTypingIn(els.bar)` vs `!isTypingIn(els.customize)`).
- **Pure return value from `measurePanel()` (`lib/studio-ui.js`):** Return `{ width, compact }` from `measurePanel()` instead of mutating `needsDraw` as a side effect, so `draw()` cannot re-dirty `needsDraw` after rendering, `ResizeObserver` can immediately redraw an open inspector canvas on width change, and closed-dock panel width changes do not trigger a bar rebuild.

## Confirmed Issues

### 1. `draw()` latches `needsDraw = true` while focus sits in a bar or Customize input, rebuilding the other region twice on every no-op Studio page change — MEDIUM
- **Location:** `lib/studio-ui.js:1271-1292` (`draw`), `lib/studio-ui.js:1348-1352` (`updateState`), `lib/studio-ui.js:64` (`numberField` caller that leaves focus in the input)
- **Attribution:** Introduced — `needsDraw` was added in `eb85a605` (`yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed`). At `$BASE` (`08f78ec3`, `git show 08f78ec:lib/studio-ui.js | sed -n '1260,1268p'`), `draw()` had no `needsDraw` flag and `updateState()` unconditionally called `render()`.
- **Real-world trigger:** Any time a user adjusts a number input using its custom up/down step buttons (which call `input.focus()` at `lib/studio-ui.js:64`) or presses Enter in a number/text box without blurring it:
  1. In **Customize** (`Pacing (ms)`, `Min gap (s)`, `Min quiet (s)`, `Sponsor skip`, or compact `Every`/`Start`): stepping the input fires `change`, runs `draw()`, and latches `needsDraw = true` (`isTypingIn(els.dock)` is `true`). Every subsequent no-op YouTube Studio DOM mutation runs `refreshEmbeddedSurface()` (two `updateState()` calls), both of which call `render()` -> `renderBar()`, replacing `Add` and every bar button twice per page change. Furthermore, when the user clicks `Add` directly from Customize, `mousedown` moves focus to `Add` while `needsDraw` is still `true`, so a Studio mutation arriving before `mouseup` replaces `Add` under the held click and drops it.
  2. In the **bar** (`Every`, `Start`, or Cleanup `Min gap`) with **Inspect** open: stepping the input focuses the box (`isTypingIn(els.bar)` is `true`) and latches `needsDraw = true`. Every subsequent no-op Studio mutation calls `render()` -> `renderInspector()` twice per page change, replacing every inspector row, checkbox, and the 4-second waveform canvas (breaking issue #50 criterion 1).

**Evidence** — `lib/studio-ui.js:1271-1292`, `lib/studio-ui.js:1348-1352`
```js
    function draw() {
      needsDraw = isTypingIn(els.bar) || isTypingIn(els.dock);
      var busy = state.runState && state.runState.state !== 'idle';
      if (busy && !isTypingIn(els.dock)) openTool = null;
      if (!isTypingIn(els.bar)) renderBar();
      else if (!busy) updateApplyButton(els.bar.querySelector('.btn-primary'));
      ...
      if (!els.customize.hidden && !isTypingIn(els.customize)) renderCustomize();
      if (!els.inspector.hidden && !isTypingIn(els.inspector)) renderInspector();
    }
```
```js
      if (!needsDraw && host && host.isConnected) {
        measurePanel();
        fitBar();
      }
      if (needsDraw) render();
```

**Failure mode** — User opens Customize and clicks the up step button on `Pacing (ms)` -> settles -> `studioMutation()` fires with unchanged state -> `page.add() !== addBefore` (replaced on 3/3 no-op page changes; also replaced if focus moves to `Add` before `studioMutation()`). Symmetrically, with Inspect open and focus in `Every` after clicking its up step button, `studioMutation()` with unchanged state replaces `page.rows()[0]` on 3/3 no-op page changes. Proved by `node --test docs/reviews/yt-ad-optimizer-50/repro/break-1-typing-latched-needs-draw.test.js` (0/3 passed on HEAD `eb85a605`).

**Recommended fix**
```diff
--- a/lib/studio-ui.js
+++ b/lib/studio-ui.js
@@ -87,6 +87,8 @@
     var panelWidth = 0;
     // What is on screen no longer matches the state, the theme or the size.
     var needsDraw = false;
+    var barStale = false;
+    var customizeStale = false;
     var panelEl = null;
     var inspectorFilter = 'proposed'; // 'proposed' | 'skipped' | 'existing'
     var selectedKey = null;
@@ -1252,10 +1254,10 @@
 
     // Drawing replaces the controls, and the browser drops focus from a removed one. Focus moves to
     // the control with the same key. When that is gone, it stays in the open panel, so Escape works.
-    function render() {
-      needsDraw = true;
-      if (!host || !host.isConnected) return;
+    function keepFocus(fn) {
       var focused = shadow.activeElement;
       var wasInDock = !!focused && els.dock.contains(focused);
-      draw();
+      fn();
       if (!focused || focused.isConnected) return;
       var target = Array.from(els.root.querySelectorAll('[data-focus-key]')).find(function (el) {
         return el.dataset.focusKey === focused.dataset.focusKey && !el.disabled && !el.hidden;
@@ -1266,12 +1268,26 @@
       if (target) target.focus({ preventScroll: true });
     }
 
+    function render() {
+      needsDraw = true;
+      if (!host || !host.isConnected) return;
+      keepFocus(draw);
+    }
+
     function draw() {
-      needsDraw = isTypingIn(els.bar) || isTypingIn(els.dock);
+      needsDraw = false;
       var busy = state.runState && state.runState.state !== 'idle';
-      if (busy && !isTypingIn(els.dock)) openTool = null;
-      if (!isTypingIn(els.bar)) renderBar();
-      else if (!busy) updateApplyButton(els.bar.querySelector('.btn-primary'));
+      if (busy) {
+        if (isTypingIn(els.dock)) customizeStale = true;
+        else openTool = null;
+      }
+      if (isTypingIn(els.bar)) {
+        barStale = true;
+        if (!busy) updateApplyButton(els.bar.querySelector('.btn-primary'));
+      } else {
+        barStale = false;
+        renderBar();
+      }
 
       fitBar();
       els.dock.hidden = !openTool;
-      if (!openTool) return;
+      if (!openTool) {
+        customizeStale = false;
+        return;
+      }
       measurePanel();
       els.heading.textContent = {
         customize: 'Customize',
@@ -1281,7 +1297,12 @@
       els.customize.hidden = openTool !== 'customize';
       els.inspector.hidden = openTool !== 'inspect';
       els.legend.hidden = openTool !== 'legend';
-      if (!els.customize.hidden && !isTypingIn(els.customize)) renderCustomize();
+      if (!els.customize.hidden) {
+        if (isTypingIn(els.customize)) customizeStale = true;
+        else { customizeStale = false; renderCustomize(); }
+      } else if (!busy) {
+        customizeStale = false;
+      }
       if (!els.inspector.hidden && !isTypingIn(els.inspector)) renderInspector();
     }
 
@@ -1349,7 +1370,22 @@
         measurePanel();
         fitBar();
       }
-      if (needsDraw) render();
+      if (needsDraw) {
+        render();
+      } else if (host && host.isConnected) {
+        if (barStale && !isTypingIn(els.bar)) {
+          keepFocus(function () { barStale = false; renderBar(); fitBar(); });
+        }
+        if (customizeStale && !isTypingIn(els.dock)) {
+          keepFocus(function () {
+            customizeStale = false;
+            var busy = state.runState && state.runState.state !== 'idle';
+            if (busy) { openTool = null; els.dock.hidden = true; }
+            else if (!els.customize.hidden) renderCustomize();
+          });
+        }
+      }
     }
```

**Remediation brief**
- **Design intent:** `lib/studio-ui.js` keeps two independent text-input regions (`els.bar` and `els.customize` inside `els.dock`) plus `els.inspector`. When `draw()` must skip rebuilding a region because the user is typing in it, only that skipped region is stale; the other regions were already drawn up to date and must not be rebuilt on subsequent no-op `updateState()` calls. Once focus leaves the skipped region, the next `updateState()` flushes only that region (and closes the dock if `busy` became true while typing in it) while preserving keyboard focus via `keepFocus(fn)`.
- **Full surface:**
  - `lib/studio-ui.js:89` (declare `barStale` and `customizeStale` beside `needsDraw`)
  - `lib/studio-ui.js:1255-1292` (extract `keepFocus(fn)`, clear `needsDraw` in `draw()`, set/clear `barStale` and `customizeStale` per region, clear `customizeStale` when `!openTool` or when `!els.customize.hidden` is false and `!busy`)
  - `lib/studio-ui.js:1348-1352` (flush `barStale` when `!isTypingIn(els.bar)` and `customizeStale` when `!isTypingIn(els.dock)` inside `keepFocus`, guarded by `host && host.isConnected`)
  - `tests/studio-bar.test.js` (add permanent regression tests covering no-op page changes while focus stays in Customize / bar inputs and focus moving from Customize to `Add`)
- **Must preserve:**
  - Popup setting change arriving while typing in the bar or Customize still updates that input on the next page change once the user leaves the box (`tests/studio-bar.test.js`: `shows a popup change that came in while the user was typing in the bar, once they leave the box` and `...in Customize, once they leave the box`).
  - Typing a refused value in the bar or Customize still restores the in-use value on the next page change after leaving (`tests/studio-bar.test.js`: `shows the value in use again after a refused one`).
  - Typing a new value in the bar with Inspect open still drops the old list until the new plan arrives (`tests/studio-bar.test.js`: `drops the old list after a typed value, until the new plan arrives`).
  - Keyboard focus restoration across bar/dock redraws and Escape closing (`tests/studio-bar.test.js`: `keyboard focus in the Studio bar` suite, 6 tests).
  - If a run becomes `busy` while the user is typing in Customize, the dock stays open while typing and closes once typing stops (same protection as `if (busy && !isTypingIn(els.dock)) openTool = null;`).
  - If `host` is detached (`!host.isConnected`) when a region is stale, `barStale`/`customizeStale` are not cleared until `host` reconnects and flushes.
- **Do not touch:** `rootEl.addEventListener('change', ...)` capture listener at `lib/studio-ui.js:305` (needed for refused inputs and mutated-in-place settings); `sameValue()` and `state.analysis !== patch.analysis` in `updateState()` (Reviewed and Dismissed below).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-50/repro/break-1-typing-latched-needs-draw.test.js` (0/3 pass on `eb85a605`; 3/3 pass with fix) and `node --test tests/*.test.js` (163/163 pass).

---

### 2. `measurePanel()` mutates `needsDraw = true` as a side effect during `draw()` and closed-dock `ResizeObserver` callbacks, causing a spurious redraw on the next no-op page change (and leaving `ResizeObserver` panel resizes un-redrawn in Inspect) — LOW
- **Location:** `lib/studio-ui.js:322-326` (`ResizeObserver`), `lib/studio-ui.js:343-344` (`measurePanel`), `lib/studio-ui.js:1281` (`draw`), `lib/studio-ui.js:1348-1352` (`updateState`)
- **Attribution:** Introduced (spurious `needsDraw = true` leak from `draw()` and closed-dock `ResizeObserver`) + Pre-existing, untouched (`ResizeObserver` not calling `render()` when `panel.width` changes while `Inspect` is open). At `$BASE` (`08f78ec3`, `git show 08f78ec:lib/studio-ui.js | sed -n '314,340p'`), `measurePanel()` had no `needsDraw` side effect and `ResizeObserver` only checked `if (wasCompact !== compact) render();`.
- **Real-world trigger:** User resizes the browser window so Studio's options panel width changes within 330..480px without crossing the 780px bar compact threshold:
  1. If the dock is closed, `ResizeObserver` calls `measurePanel()`, which sets `needsDraw = true` even though `panelWidth` only affects the waveform canvas inside Inspect; the next no-op Studio mutation unnecessarily replaces `Add`.
  2. If the user opens Inspect after `panel.width` changed while closed, `draw()` clears `needsDraw` at line 1272, then calls `measurePanel()` at line 1281 (which sets `needsDraw = true`), then immediately renders Inspect at the new width, exiting with `needsDraw === true` so the next no-op Studio mutation unnecessarily replaces `Add` and all inspector rows once.
  3. If Inspect is already open when `ResizeObserver` fires for a panel width change, CSS updates `--panel-width` and stretches the `<canvas>` without calling `render()` until a Studio DOM mutation occurs.
  Severity is LOW because the spurious redraw fires once after a resize (then clears) rather than looping on every mutation, and the un-redrawn canvas on `ResizeObserver` is pre-existing.

**Evidence** — `lib/studio-ui.js:322-326`, `lib/studio-ui.js:340-346`, `lib/studio-ui.js:1280-1281`
```js
      resizeObserver = new ResizeObserver(function () {
        var wasCompact = compact;
        measurePanel();
        if (wasCompact !== compact) render();
        else fitBar();
      });
```
```js
      var width = Math.max(330, Math.min(480, panel && panel.width || 360));
      els.root.style.setProperty('--panel-width', width + 'px');
      els.root.style.setProperty('--panel-height', Math.max(0, strip.top - top + 1) + 'px');
      if (width !== panelWidth || compact !== strip.width < 780) needsDraw = true;
      panelWidth = width;
      compact = strip.width < 780;
```

**Failure mode** — `panel.width` changes to 400 -> user opens Inspect (already renders at 400) -> no-op `studioMutation()` replaces `Add` and inspector rows. Or with dock closed, `ResizeObserver` fires at `panel.width = 440` -> no-op `studioMutation()` replaces `Add`. Or with Inspect open, `ResizeObserver` fires at `panel.width = 400` -> `<canvas>` is not redrawn. Proved by `node --test docs/reviews/yt-ad-optimizer-50/repro/break-2-panel-width-spurious-redraw.test.js` (0/3 passed on HEAD `eb85a605`).

**Recommended fix**
```diff
--- a/lib/studio-ui.js
+++ b/lib/studio-ui.js
@@ -320,9 +320,9 @@
       renderLegend();
       measurePanel();
       resizeObserver = new ResizeObserver(function () {
-        var wasCompact = compact;
-        measurePanel();
-        if (wasCompact !== compact) render();
+        var changed = measurePanel();
+        if (changed && (changed.compact || (changed.width && openTool === 'inspect'))) render();
         else fitBar();
       });
       resizeObserver.observe(host);
@@ -340,11 +340,14 @@
       var width = Math.max(330, Math.min(480, panel && panel.width || 360));
       els.root.style.setProperty('--panel-width', width + 'px');
       els.root.style.setProperty('--panel-height', Math.max(0, strip.top - top + 1) + 'px');
-      if (width !== panelWidth || compact !== strip.width < 780) needsDraw = true;
+      var widthChanged = width !== panelWidth;
+      var nextCompact = strip.width < 780;
+      var compactChanged = compact !== nextCompact;
       panelWidth = width;
-      compact = strip.width < 780;
+      compact = nextCompact;
       els.root.classList.toggle('compact', compact);
       els.root.classList.toggle('tight', strip.width < 920);
+      return { width: widthChanged, compact: compactChanged };
     }
```
And in `updateState()` (`lib/studio-ui.js:1348-1351`):
```diff
       if (!needsDraw && host && host.isConnected) {
-        measurePanel();
+        var changed = measurePanel();
+        if (changed && (changed.compact || (changed.width && openTool === 'inspect'))) needsDraw = true;
         fitBar();
       }
```

**Remediation brief**
- **Design intent:** `measurePanel()` measures geometry, updates CSS custom properties (`--panel-width`, `--panel-height`) and responsive classes (`compact`, `tight`), and returns `{ width, compact }` booleans without mutating `needsDraw`. Only callers outside `draw()` (`ResizeObserver` and `updateState()`) decide whether those changes require a DOM redraw: `compact` always requires one (quick controls move between bar and Customize), while `width` only requires one when `openTool === 'inspect'` (for the 4-second waveform `<canvas>`).
- **Full surface:**
  - `lib/studio-ui.js:322-326` (`ResizeObserver` callback)
  - `lib/studio-ui.js:336-348` (`measurePanel` return value, removing `needsDraw = true` mutation)
  - `lib/studio-ui.js:1348-1351` (`updateState` `!needsDraw` measurement check)
  - `lib/studio-ui.js:321` (`mount`) and `lib/studio-ui.js:1281` (`draw`) call `measurePanel()` and ignore its return value cleanly because they are already rendering
- **Must preserve:**
  - Panel stays lined up when the bar moves without a resize (`tests/studio-bar.test.js`: `keeps the panel lined up when the bar moved without a resize`).
  - Quick controls move out of a bar that narrows below 780px (`tests/studio-bar.test.js`: `moves the quick controls out of a bar that got narrow`).
  - Waveform canvas redraws when the panel widens while Inspect is open (`tests/studio-bar.test.js`: `draws the waveform again for a panel that got wider`).
- **Do not touch:** `fitBar()` in `updateState()` and `ResizeObserver` (`fits the bar again when its text got wider without a resize` depends on `fitBar()` running on no-op updates).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-50/repro/break-2-panel-width-spurious-redraw.test.js` (0/3 pass on `eb85a605`; 3/3 pass with fix) and `node --test tests/*.test.js` (163/163 pass).

## Needs Further Investigation
None.

## Reviewed and Dismissed
- `sameValue(a, b)` using `JSON.stringify` (`lib/studio-ui.js:1309-1311`) — checked `lib/planner.js`, `lib/slot-model.js`, `lib/executor.js`, and `content.js`: `settings`, `plan`, `snapshot`, `runState`, and `errorText` are deterministic plain JSON objects/arrays/primitives with no timestamps, random values, `Set`/`Map`, circular refs, or typed arrays (`plan.revision` is a deterministic string of duration and sorted slots).
- `state.analysis !== patch.analysis` identity check (`lib/studio-ui.js:1335-1338`) — checked `content.js:682-710` and `page-bridge.js:335-344`: `fetchEnvelope()` caches by stable `d.key` and `analyzeCached()` returns the exact same `cachedAnalysis.result` reference while envelope and `minSilenceMs` are unchanged; unit test confirms redraw only on a new object.
- `rootEl.addEventListener('change', ..., true)` capture listener (`lib/studio-ui.js:305`) — checked all inputs inside `rootEl`; capture phase catches every `change` event (both native user edits and `numberField`'s `{ bubbles: true }` synthetic `change`), covering both refused values and in-place `state.settings` mutations that `sameValue()` cannot see.
- `mount(panel)` theme detection setting `needsDraw = true` (`lib/studio-ui.js:270-275`) — `content.js:802-806` always calls `studioUI.updateState(...)` immediately after `studioUI.mount(panel)`, so the flag triggers a single redraw on theme change (updating the `<canvas>` colors) and never loops.
- `needsDraw = true` at top of `render()` (`lib/studio-ui.js:1256`) — preserves pending draws when `render()` is called while `!host || !host.isConnected` (for both `updateState()` and direct UI callers like `selectMarkerFromOverlay()` or `closeDock()`).
- 10 new tests passing green against `$BASE` (`tests/studio-bar.test.js`, `tests/studio-ui.test.js`) — verified via fault-injection mutations in `mktemp -d`: all 9 base-green tests in `tests/studio-bar.test.js` guard the exact edge behaviours issue #50 flagged as at risk when removing unconditional redraws, and each fails red when its guard in `lib/studio-ui.js` is broken; the 1 base-green case in `tests/studio-ui.test.js` (`pin status`) guards the pre-existing `overlayStatus` dedup path alongside the 5 new fields.
- Comment hygiene across all 3 changed files — every added comment explains a non-obvious invariant or cross-module/browser constraint (`comments-must-be-load-bearing` satisfied).

## Minor / nits
- `tests/studio-ui.test.js:225-259`: the 7 new `updateState` redraw-deduplication tests are nested inside `describe('Studio bar number boxes', ...)`. Consider lifting `mountBar()` and placing them in their own `describe('Studio bar redraws', ...)` block so the suite name matches what the tests assert (`tests-state-a-rule`).

## Test quality
tests added: 19 (12 in `tests/studio-bar.test.js`, 7 in `tests/studio-ui.test.js`) · red against `$BASE`: 9 · green against `$BASE` (verified regression guards, not vacuous): 10 · removal tests: 0 · tautology shapes found: 0.
- The 9 base-green tests in `tests/studio-bar.test.js` protect behaviours that previously relied on unconditional redraws on `$BASE` (popup changes during typing, dropping old inspector rows on typed edit, restoring refused values, panel repositioning without resize, bar overflow refit, panel widening, theme change, and detached-bar reconnection). Fault injection confirmed every one goes red if its corresponding guard in `lib/studio-ui.js` is removed or broken.
- The 1 base-green test in `tests/studio-ui.test.js` (`draws a new pin status, and draws nothing when the same one comes again`) exercises the existing `overlayStatus` dedup path in the same parameterized loop as the 5 new state keys.
- Gap to add during remediation: regression cases for no-op page changes while focus sits in a Customize or bar number box (from `repro/break-1-typing-latched-needs-draw.test.js`).

## Before opening the PR
- **CI readiness:** `node --check` passes on all `.js` files; `node --test tests/*.test.js` passes 163/163.
- **Commit hygiene:** Do not include throwaway scratch files; keep the review doc and `docs/reviews/yt-ad-optimizer-50/repro/` files under `docs/reviews/` if committing the review trail.
- **Likely reviewer asks:** Manual Chromium verification on YouTube Studio confirming that clicking step buttons in Customize and the bar does not trigger repeated redraws on Studio DOM mutations, and that panel resize with Inspect open redraws the waveform cleanly.

## Verdict
**Not ready** — fix **Finding 1 (MEDIUM)** before opening the PR. Finding 2 (LOW) and the `tests/studio-ui.test.js` `describe` grouping nit can be fixed in the same pass or tracked as follow-ups.

## Remediation — 2026-12-30
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `a3400f5` yt-ad-optimizer#50 pre-PR review 1 finding 1: a number box in use made every page change rebuild the other controls | red→green: `node --test docs/reviews/yt-ad-optimizer-50/repro/break-1-typing-latched-needs-draw.test.js` (0/3 → 3/3); `node --test tests/*.test.js` 170/170 | 0 | fixed |
| 2 (LOW) | not worked | not run | n/a | deferred: below MEDIUM, outside this pass |

One `pr-review-finder` agent verified finding 1. No rework was needed. All checks ran on the fake DOM, not in Chrome.

### Known regressions, deferred
None introduced by `a3400f5`.

### Open, already on `eb85a60`
- MEDIUM (verifier's rating): a value typed in a box and committed by leaving it still rebuilds every region once. The browser fires `change` as the user presses the next control, and the capture `change` listener in `mount()` sets the shared `needsDraw`. The refresh that `content.js` schedules after a setting change then replaces `Add` under a held click. Confirmed on `a3400f5`: type `500` in Pacing, move focus to Add, let the page settle, and Add is a new element. Not fixed, because finding 1's brief puts that listener under Do not touch. The verifier suggests marking only the region that holds the edited box as stale, and setting `needsDraw` in `notifySettingsChanged()`.
- LOW: no test fails when `fitBar()` is removed from `drawStaleRegions()`, or when any of these is removed from `draw()`: the `customizeStale = true` in its busy branch, or either `customizeStale = false` reset.

### Approach decisions, as built
- The two redraws of a skipped region live in `drawStaleRegions()`, called from `updateState()` when `needsDraw` is false, rather than inline as in the recommended diff. The behaviour is the same.
