# Pre-PR review: yt-ad-optimizer#21 Read lib globals from globalThis so content.js loads in Firefox

**Branch:** `yt-ad-optimizer-21-firefox-content-script-globals` vs `origin/main` (merge-base `2422be6` — Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2 (#19))
**Reviewed at:** HEAD `cfc805f` (yt-ad-optimizer#21 Read lib globals from globalThis so content.js loads in Firefox), clean working tree (pre-existing untracked `docs/reviews/fix/`, `docs/reviews/v2.5-pre-pr-review-1.md`, `docs/reviews/v2.5-pre-pr-review-2.md` left untouched and out of scope), 2 files total, +31 / −9 (`content.js`, `tests/queue-launcher.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#21`, commit `cfc805f`, `manifest.json`, `README.md`, `docs/design-notes-v2.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`), MDN WebExtensions Chrome incompatibilities documentation
**Date:** 2026-12-24
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 63/63 pass (13 suites, including the new `Content script in a Firefox realm` test in `tests/queue-launcher.test.js`) |
| Syntax & JSON check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `silence-probe.js`, `debug-selectors.js`, `lib/*.js`, `tests/*.js` + `JSON.parse(manifest.json)` | all 22 JS files pass; `manifest.json` valid JSON (`version: "2.0.2"`, `strict_min_version: "128.0"`) |
| Em-dashes in diff | `git diff 2422be6 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Whole-surface grep | `grep -rnE '\b(window\|globalThis\|self\|browser\|SEL\|MidRoll[A-Za-z]*)\b' content.js popup.js page-bridge.js selectors.js lib/` | all 8 `MidRoll*` bindings in `content.js:20-27` now read from `globalThis`; all 9 `lib/*.js` modules read/write `MidRoll*` via `root` (`globalThis`); `selectors.js`, `popup.js`, `page-bridge.js`, and `content.js` idempotency hooks verified and cleared (see Reviewed and Dismissed) |
| Full 11-script Firefox-modeled load | Node `vm.createContext(Object.create(pageWindow))` loading all 11 `manifest.json` `content_scripts[0].js` files in manifest order (`selectors.js`, all 9 `lib/*.js`, `content.js`) with `globalThis` inheriting from `pageWindow` | all 11 scripts load cleanly; `pageWindow.SEL` and inherited `sandbox.SEL` resolve; `pageWindow.MidRollSlots` is `undefined` while `sandbox.MidRollSlots` is an object; `ping` returns `{ alive: true, version: '2.0.2' }` |
| Phase 4.5 base-checkout oracle | Copied `git show 2422be6:<path>` for `content.js`, `popup.js`, `selectors.js`, `page-bridge.js`, and all 9 `lib/*.js` plus `HEAD`'s `tests/queue-launcher.test.js` into `mktemp -d` (no `git worktree add` per non-Claude runner rule) and ran `node --test` | 13/14 existing tests pass, **1/1 new test fails red at `$BASE`** (`Cannot read properties of undefined (reading 'DEFAULT_SETTINGS')` at `content.js:74`) |
| Phase 4.5 removal-test & tautology-shape read | Read `tests/queue-launcher.test.js:165-296` against `tautology-audit.md`, `tests-can-go-red`, and `tests-state-a-rule` | 0 removal tests, 0 base-green tests, 0 tautology shapes; 1 comment-hygiene gap on the file-top limit note (Finding 2) |
| Phase 5 8-binding mutation matrix & preserved repro | `node docs/reviews/yt-ad-optimizer-21/repro/repro-firefox-globals-coverage.js` (reverts each `globalThis.MidRoll*` in `content.js:20-27` individually to `window.MidRoll*` in `mktemp -d`) | 2/8 caught (`MidRollPlanner`, `MidRollExecutor`), **6/8 survive green** (`MidRollSlots`, `MidRollAudio`, `MidRollTimelineOverlay`, `MidRollStudioUI`, `MidRollQueue`, `MidRollQueueUI` — Finding 1) |
| Recommended-diff verification | Applied Finding 1's recommended diff in `mktemp -d` and ran against `HEAD`, `$BASE` (`2422be6`), and all 8 single-line reverts | 14/14 pass on `HEAD`, red on `$BASE`, 8/8 single-line reverts caught |
| Live Firefox & YouTube Studio execution | not run | no live authenticated YouTube Studio session or automated Firefox extension runner in this environment; real Firefox Xray/sandbox behaviour remains for a manual browser pass |

**Overall:** The production fix in `content.js:20-27` is complete, minimal, and matches every acceptance criterion in `nick-vogel/yt-ad-optimizer#21`: all 8 `MidRoll*` module reads now target `globalThis`, Chrome behaviour is unchanged, all 11 manifest content scripts load cleanly in a Firefox-modeled realm, all 63 unit tests pass, and the new regression test fails red on `$BASE` (`2422be6`) with the exact crash from the issue. Zero CRITICAL, HIGH, or MEDIUM defects were found. Two LOW items are recorded for optional follow-up or a quick polish pass: the new Firefox realm test only trips on 2 of the 8 `globalThis.MidRoll*` lines (`Planner` and `Executor`), leaving the other 6 unguarded against a partial revert, and the file-top limit comment in `tests/queue-launcher.test.js:6-7` does not yet note that Firefox's real content-script sandbox and Xray wrappers are not exercised in Node.

## Approach decisions
- **Reading `lib/` module exports in content scripts:** read every `MidRoll*` module global from `globalThis` (`content.js:20-27`), matching `lib/*.js`'s `root = typeof globalThis !== 'undefined' ? globalThis : window` export target. Leave `window.__midRollAlive`, `window.__midRollCleanup`, `selectors.js`'s `window.SEL`, and `popup.js`'s `window.MidRoll*` as-is (each is valid in Firefox; see Reviewed and Dismissed).
- **Modelling Firefox's content-script realm in Node tests:** extend `loadContentScript` in `tests/queue-launcher.test.js` with a `firefoxRealm` flag that separates `sandbox.window` from `sandbox.globalThis` rather than introducing a browser dependency.

## Confirmed Issues

### 1. Firefox realm test only catches reverts on 2 of the 8 `globalThis.MidRoll*` bindings — LOW
- **Location:** `tests/queue-launcher.test.js:290-296` (helper at `tests/queue-launcher.test.js:165-275`; guards `content.js:20-27`)
- **Attribution:** Introduced — `git show 2422be6:tests/queue-launcher.test.js | grep -n 'firefoxRealm'` returns nothing; `git log --oneline --reverse -S'firefoxRealm' 2422be6..HEAD` returns `cfc805f` (`yt-ad-optimizer#21 Read lib globals from globalThis so content.js loads in Firefox`).
- **Real-world trigger:** No current user-facing bug exists because all 8 lines at `content.js:20-27` already read from `globalThis`. **LOW, capped:** upgrade to HIGH if any of the 6 lines (`MidRollSlots`, `MidRollAudio`, `MidRollTimelineOverlay`, `MidRollStudioUI`, `MidRollQueue`, `MidRollQueueUI`) in `content.js:20-27` is ever changed back to `window.MidRoll*` (check via `git grep -n 'window\.MidRoll' content.js`). Four of those six (`TimelineOverlay` at `content.js:686`, `StudioUI` at `content.js:695`, `Queue` at `content.js:272,344`, and `QueueUI` at `content.js:344`) are null-guarded at init, so reading them from `window` in Firefox would not fail on load or `ping`, and would instead silently disable the embedded Studio bar, timeline waveform overlay, or Guided Queue; `Slots` and `Audio` would throw only when the editor opens (`checkReady`/`preview`) or Quiet Breaks runs.

**Evidence** — `tests/queue-launcher.test.js:290-296`:
```js
describe('Content script in a Firefox realm', () => {
  it('loads and answers the popup ping when globalThis is not window', () => {
    let page;
    assert.doesNotThrow(() => { page = loadContentScript({ firefoxRealm: true }); });
    assert.equal(page.send({ type: 'ping' }).alive, true);
  });
});
```

**Failure mode** — Proved by executing `node docs/reviews/yt-ad-optimizer-21/repro/repro-firefox-globals-coverage.js`:
```
FAIL: 6/8 globalThis.MidRoll* reverts survived the Firefox realm test: MidRollSlots, MidRollAudio, MidRollTimelineOverlay, MidRollStudioUI, MidRollQueue, MidRollQueueUI
```
Only `MidRollPlanner` (dereferenced at `content.js:80`) and `MidRollExecutor` (dereferenced at `content.js:791`) fail the test when individually reverted from `globalThis` back to `window`.

**Recommended fix** — Exercise the remaining 6 bindings in the Firefox realm test (`openQueueLauncher` for `Queue` + `QueueUI`, `focusEmbedded` for `StudioUI`, `overlayReason()` for `TimelineOverlay`, and a `quiet` `preview` with a panel present for `Slots` + `Audio`):
```diff
--- a/tests/queue-launcher.test.js
+++ b/tests/queue-launcher.test.js
@@ -136,7 +136,7 @@ function createDocument() {
       return find(doc.body);
     },
     querySelector: () => null,
-    querySelectorAll: () => [],
+    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
     addEventListener() {},
     removeEventListener() {},
     dispatchEvent() {},
@@ -162,7 +162,7 @@ function activeQueue() {
 }
 
 // Loads the real content script on a Studio page. Every write to any browser storage is recorded.
-function loadContentScript({ url = CONTENT_LIST_URL, storedQueue = null, deferLocalGets = false, firefoxRealm = false } = {}) {
+function loadContentScript({ url = CONTENT_LIST_URL, storedQueue = null, deferLocalGets = false, firefoxRealm = false, hasPanel = false } = {}) {
   const doc = createDocument();
   const writes = [];
   const local = storedQueue ? { [QUEUE_KEY]: storedQueue } : {};
@@ -170,6 +170,8 @@ function loadContentScript({ url = CONTENT_LIST_URL, storedQueue = null, deferLo
   const timers = [];
   const observers = [];
   let onMessage = null;
+  let overlayReason = null;
+  if (hasPanel) doc.body.appendChild(doc.createElement('ytve-ad-breaks-editor-options-panel'));
 
   function webStorage(name) {
     return {
@@ -204,11 +206,13 @@ function loadContentScript({ url = CONTENT_LIST_URL, storedQueue = null, deferLo
     MidRollStudioUI: {
       detectStudioDarkTheme: () => true,
       createStudioUI: () => ({
-        mount() {}, unmount() {}, updateState() {}, resetSession() {}, focus: () => false,
+        mount() {}, unmount() {}, updateState() {}, resetSession() {}, focus: () => true,
         isDarkTheme: () => true, getExcludedKeys: () => new Set(), getSelectedKey: () => null,
       }),
     },
-    MidRollTimelineOverlay: { createTimelineOverlay: () => ({ update() {}, hide() {}, destroy() {} }) },
+    MidRollTimelineOverlay: {
+      createTimelineOverlay: () => ({ update() {}, hide(reason) { overlayReason = reason; }, destroy() {} }),
+    },
     chrome: {
       runtime: {
         id: 'test-extension',
@@ -270,11 +274,20 @@ function loadContentScript({ url = CONTENT_LIST_URL, storedQueue = null, deferLo
     pendingGets,
     settle,
     pill: () => doc.getElementById(HOST_ID),
+    overlayReason: () => overlayReason,
     send: (msg) => {
       let response;
       onMessage(msg, {}, (res) => { response = res; });
       return JSON.parse(JSON.stringify(response));
     },
+    sendAsync: (msg) => new Promise((resolve) => {
+      onMessage(msg, {}, (res) => resolve(JSON.parse(JSON.stringify(res))));
+      const drain = () => {
+        if (!timers.some(Boolean)) return;
+        settle();
+        setImmediate(drain);
+      };
+      setImmediate(drain);
+    }),
     studioMutation: () => { observers.forEach((cb) => cb([])); settle(); },
   };
 }
@@ -288,10 +301,18 @@ function closeButton(pill) {
 }
 
 describe('Content script in a Firefox realm', () => {
-  it('loads and answers the popup ping when globalThis is not window', () => {
+  it('loads and answers the popup ping when globalThis is not window', async () => {
     let page;
     assert.doesNotThrow(() => { page = loadContentScript({ firefoxRealm: true }); });
     assert.equal(page.send({ type: 'ping' }).alive, true);
+    assert.deepEqual(page.send({ type: 'openQueueLauncher' }), { ok: true });
+    assert.deepEqual(page.send({ type: 'focusEmbedded' }), { ok: true });
+    assert.equal(page.overlayReason(), 'no_panel');
+
+    const editorPage = loadContentScript({ firefoxRealm: true, hasPanel: true });
+    const preview = await editorPage.sendAsync({ type: 'preview', config: { strategy: 'quiet' } });
+    assert.equal(preview.ok, false);
+    assert.equal(preview.reason, 'envelope timed out');
   });
 });
```

**Remediation brief**
- **Design intent:** `content.js:20-27` binds all 8 `lib/` modules from `globalThis`. In a Firefox content script, `window` is separate from `globalThis`, so reading any of the 8 from `window` yields `undefined` (crashing on load for `Planner`/`Executor`, silently disabling UI/queue features for `TimelineOverlay`/`StudioUI`/`Queue`/`QueueUI`, or throwing on editor open/preview for `Slots`/`Audio`). The Firefox realm test in `tests/queue-launcher.test.js` should fail if any single one of those 8 lines reverts to `window.MidRoll*`.
- **Full surface:** `tests/queue-launcher.test.js:139,165,172,207-213,273-279,290-296`. No production files change (`content.js:20-27` is already correct).
- **Must preserve:** All 13 existing Guided Queue / popup tests in `tests/queue-launcher.test.js` (note: `doc.querySelectorAll` delegating to `doc.body.querySelectorAll` still returns `[]` for `popup.js`'s attribute selectors and for content-list tests without a panel; changing the `MidRollStudioUI` stub's `focus` from `false` to `true` affects no existing test because `grep -rn focusEmbedded tests/` has 0 matches), zero external dependencies, and all 63 tests in `node --test tests/*.test.js`. The `preview` assertion intentionally expects `'envelope timed out'` because the vm sandbox has no `page-bridge.js` responding to `ytadopt-request-v2`: `fetchSnapshot` falls back to `Slots.normalizeSnapshot(...)`, then `fetchEnvelope` reads `Audio.DEFAULT_WINDOW_MS` before timing out (so if either `Slots` or `Audio` is `undefined`, `preview.reason` becomes a `TypeError` message instead of `'envelope timed out'`).
- **Do not touch:** `content.js:10-15,42-44,56,985` (`window.__midRollAlive`, `window.__midRollCleanup`), `selectors.js:1`, `popup.js:4-5`, `lib/*.js` — all cleared in Reviewed and Dismissed below.
- **Proof:**
  - Fails before fix, passes after fix: `node docs/reviews/yt-ad-optimizer-21/repro/repro-firefox-globals-coverage.js`
  - Unit suite passes after fix: `node --test tests/*.test.js`

---

### 2. Comment hygiene — LOW (aggregated)
- `tests/queue-launcher.test.js:6-7` — `// Not covered here, and left to a manual pass in a real browser on YouTube Studio: real\n// popup-to-tab messaging, Studio's own DOM and pagination, and the pill's CSS layout.` → `// Not covered here, and left to a manual pass in a real browser on YouTube Studio: real\n// popup-to-tab messaging, Studio's own DOM and pagination, the pill's CSS layout, and\n// Firefox's real content-script sandbox and Xray wrappers.` (states the Node vm test's limit for the new `firefoxRealm` test per `tests-state-a-rule`)

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **`content.js:10-15,42-44,56,985` (`window.__midRollAlive`, `window.__midRollCleanup`) left on `window`** — Read and write both target `window` symmetrically; in Firefox content scripts, expandos assigned on the Xray-wrapped `window` persist on that sandbox's wrapper and remain readable on re-injection, confirmed in our 11-script Firefox-modeled load.
- **`selectors.js:1` (`window.SEL = { ... }`) read as bare `SEL` in `content.js`** — In Firefox content scripts, `globalThis` inherits from `window` (MDN, Chrome incompatibilities / Firefox bug 1208775), so `window.SEL` resolves through bare `SEL` lookup; verified in our prototype-chained 11-script load and unchanged since `bc1e264`.
- **`popup.js:4-5` (`window.MidRollPlanner`, `window.MidRollSlots`) left on `window`** — `popup.js` runs in `popup.html` (an extension page, not a content script), where `globalThis === window` in both Chrome and Firefox.
- **`lib/*.js` cross-module references** — Audited all 9 modules under `lib/`: every IIFE binds `root` to `typeof globalThis !== 'undefined' ? globalThis : window` and reads and writes every `MidRoll*` global through `root`.
- **`content.js:20-27` using bare `globalThis` without a `typeof globalThis !== 'undefined'` guard** — `manifest.json` targets MV3 and Firefox `strict_min_version: "128.0"`; `globalThis` has been built-in since Chrome 71, Firefox 65, and Node 12.
- **`content.js:618` (`new CustomEvent('ytadopt-request-v2', { detail: reqStr })`) without Firefox `cloneInto()`** — Unlike v1.3.0's object `detail` (fixed in `c4eef05`), v2 serializes `reqStr` via `JSON.stringify` to a primitive string, which crosses the Firefox content-script/MAIN-world boundary without Xray permission errors.
- **`content.js:17-19` inline comment on `globalThis` vs `window`** — Load-bearing per `comments-must-be-load-bearing`: documents an external Firefox realm constraint that prevents a future cleanup from reverting `globalThis.MidRoll*` back to `window.MidRoll*` beside `window.__midRollAlive`; accurate and free of em-dashes.

## Minor / nits
- `tests/queue-launcher.test.js:237-249`: `sandbox.window = sandbox; sandbox.globalThis = sandbox;` runs before the `if (firefoxRealm)` key-copy loop, so `pageWindow.window` and `pageWindow.globalThis` point back to `sandbox` (which owns `chrome`, `SEL`, and `MidRoll*`) instead of `pageWindow`. Nothing in `content.js` reads `window.window` or `window.globalThis`, so it causes no current failure; setting `pageWindow.window = pageWindow; pageWindow.globalThis = pageWindow;` (or excluding `'window'` and `'globalThis'` from the copy) makes the model cleaner if the helper is touched.

## Test quality
tests added: 1 (`loads and answers the popup ping when globalThis is not window`, `tests/queue-launcher.test.js:291-295`) · green against `$BASE` (assert nothing new): 0 (fails red at `$BASE` `2422be6` with `TypeError: Cannot read properties of undefined (reading 'DEFAULT_SETTINGS')`) · tautology shapes found: 0 · removal tests found: 0 · 2/8 single-line `globalThis.MidRoll*` reverts in `content.js:20-27` fail the test (`Planner`, `Executor`) while 6/8 survive (Finding 1, LOW; optional strengthening brief provided).

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 63/63; `node --check` passes on all 22 JS files; `manifest.json` parses cleanly; 0 em-dashes in diff.
- **Commit hygiene:** Working tree had no modified files before review; only `docs/reviews/yt-ad-optimizer-21/` was added by this review, alongside pre-existing untracked `docs/reviews/fix/`, `docs/reviews/v2.5-pre-pr-review-1.md`, and `docs/reviews/v2.5-pre-pr-review-2.md` which must stay out of the PR.
- **Likely reviewer asks:** Manual smoke check in Firefox on YouTube Studio confirming the popup connects, the embedded Studio bar mounts, and Guided Queue opens; optional follow-up on the two LOW items above.

## Verdict
**Ready with follow-ups** (ready to open the PR as-is; zero CRITICAL, HIGH, or MEDIUM blockers). Commit `cfc805f` cleanly fixes all 8 `MidRoll*` global reads in `content.js:20-27` for Firefox without changing Chrome behaviour, passes all 63 unit tests, and includes a regression test that fails red against `$BASE` (`2422be6`). Both confirmed items — Finding 1 (LOW: strengthening the Firefox realm test to catch partial reverts of the other 6 `MidRoll*` bindings) and Finding 2 (LOW: Comment hygiene on `tests/queue-launcher.test.js:6-7`) — are non-blocking and can either be addressed before opening the PR or skipped.
