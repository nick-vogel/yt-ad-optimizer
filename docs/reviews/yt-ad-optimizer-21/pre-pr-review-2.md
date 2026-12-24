# Pre-PR review: yt-ad-optimizer#21 Read lib globals from globalThis so content.js loads in Firefox (adversarial)

**Branch:** `yt-ad-optimizer-21-firefox-content-script-globals` vs `origin/main` (merge-base `2422be6`)
**Reviewed at:** HEAD `0d07820` (yt-ad-optimizer#21 pre-PR review 1), clean working tree (pre-existing untracked `docs/reviews/fix/`, `docs/reviews/v2.5-pre-pr-review-1.md`, `docs/reviews/v2.5-pre-pr-review-2.md` left untouched), 4 files total vs `origin/main`, +284 / −9 (2 code/test files changed in `cfc805f`: `content.js`, `tests/queue-launcher.test.js`, +31 / −9)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#21`, `manifest.json`, `docs/design-notes-v2.md`, global rules (`tests-can-go-red`, `whole-surface-of-a-change`), MDN WebExtensions "Chrome incompatibilities" and "Content scripts"
**Date:** 2026-12-24
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 63/63 tests pass across 8 files (13 suites) |
| JS syntax check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `lib/*.js`, `tests/*.js` | all 20 JS files pass |
| Attack A1: Full 11-script Firefox load and workflow | Node `vm.createContext(Object.create(pageWindow))` loading all 11 `manifest.json` `content_scripts[0].js` files in manifest order (`globalThis !== window`, `window.MidRoll* === undefined`), exercising `ping`, `checkReady`, `preview` (quiet/interval/cleanup), `StudioUI` mount, `TimelineOverlay` mount, `focusEmbedded`, and Content list `openQueueLauncher` | **held** |
| Attack A2: Chrome parity differential vs `$BASE` | Differential run comparing HEAD `content.js` against `git show 2422be6:content.js` in a Chrome realm (`globalThis === window`) across `ping`, `checkReady`, and `preview` (quiet/interval/cleanup) | **held** (byte-identical JSON responses) |
| Attack A3a: Double injection while alive (Firefox realm) | Loaded all 11 manifest scripts twice in the same Firefox VM realm while `chrome.runtime.id` was valid | **held** (1 `onMessage` listener) |
| Attack A3b: Orphan recovery after reload (Firefox realm) | Set incumbent `window.__midRollAlive` to return `false` and re-ran all 11 manifest scripts | **held** (incumbent cleaned up, replacement registered) |
| Attack A3c: Early crash before `onMessage` registration | Ran all 11 manifest scripts with `document.body === null` (early `executeScript` before body exists), then re-ran after `document.body` appeared (`repro-adv-early-init-lockout.js`) | **broke** (Finding 3, pre-existing untouched, LOW) |
| Attack A4: Poisoned `pageWindow` properties | Pre-populated `pageWindow.MidRollPlanner`, `pageWindow.MidRollSlots`, and `pageWindow.SEL` before loading all 11 manifest scripts in a Firefox realm | **held** (`globalThis` own properties and `window.SEL` shadow poisoned values) |
| Attack A5/A10: Whole-surface Firefox compatibility | Audited `popup.js:4-5`, `selectors.js:1`, `content.js:618`, `page-bridge.js:424`, and `manifest.json:11` against MDN WebExtensions docs | **cleared** |
| Attack A6: Base-checkout oracle on new test | Ran HEAD's `tests/queue-launcher.test.js` against `$BASE` (`2422be6`) production files in `mktemp -d` | **held** (13 pass, 1 fail on new Firefox test with `Cannot read properties of undefined (reading 'DEFAULT_SETTINGS')`) |
| Attack A7: 8-binding mutation check against new test | Mutated each `globalThis.MidRoll*` line in `content.js:20-27` individually back to `window.MidRoll*` and ran `tests/queue-launcher.test.js` (`repro-adv-bindings-mutation.js`) | **broke** (Finding 1, introduced, LOW: 6/8 survive green) |
| Attack A8: Fidelity of `firefoxRealm` mock | Captured the live sandbox built by `loadContentScript({ firefoxRealm: true })` and checked `window.window` identity and `selectors.js` bare `SEL` resolution (`repro-adv-firefox-realm-mock.js`) | **broke** (Finding 2, introduced, LOW) |
| Attack A9: `globalThis` absent in runtime | Checked `manifest.json:2,11` (`manifest_version: 3`, `strict_min_version: "128.0"`) | **cleared** (`globalThis` guaranteed in every supported runtime) |

**Overall:** The production change in `content.js:20-27` holds across every runtime attack: all 11 manifest content scripts load cleanly in a faithful Firefox `globalThis`-inherits-from-`window` realm, every editor and Guided Queue path succeeds, and Chrome responses are byte-identical to `$BASE` (`2422be6`). Zero CRITICAL, HIGH, or MEDIUM breaks were found. Three LOW breaks were proved by execution: two introduced test-coverage and test-harness defects in `tests/queue-launcher.test.js` (6 of 8 bindings untested; `firefoxRealm` leaks `window.window === globalThis` and omits prototype inheritance), plus one pre-existing untouched initialization-order lockout in `content.js:15`.

## Confirmed Issues

### 1. New Firefox regression test only guards 2 of the 8 `globalThis.MidRoll*` bindings — LOW
- **Location:** `tests/queue-launcher.test.js:290-296` (and `loadContentScript` at `tests/queue-launcher.test.js:165-254`)
- **Attribution:** introduced (`git log --oneline --reverse -S'firefoxRealm' 2422be6..HEAD` -> `cfc805f yt-ad-optimizer#21 Read lib globals from globalThis so content.js loads in Firefox`; `git show 2422be6:tests/queue-launcher.test.js` has no `firefoxRealm` or Firefox test)
- **Real-world trigger:** No user hits this on HEAD because all 8 bindings in `content.js:20-27` are fixed. The risk is a future regression or merge conflict reverting any of `MidRollSlots`, `MidRollAudio`, `MidRollTimelineOverlay`, `MidRollStudioUI`, `MidRollQueue`, or `MidRollQueueUI` back to `window.MidRoll*` and passing CI green while silently disabling the embedded Studio bar, timeline overlay, and Guided Queue or crashing on the editor page in Firefox. LOW, capped: no live user path on HEAD (upgrade to MEDIUM if any of those 6 bindings were reverted in `content.js:20-27`, check via `git grep 'window\.MidRoll' content.js`).

**Evidence** — `tests/queue-launcher.test.js:290-296` and `content.js:20-27`:
```js
describe('Content script in a Firefox realm', () => {
  it('loads and answers the popup ping when globalThis is not window', () => {
    let page;
    assert.doesNotThrow(() => { page = loadContentScript({ firefoxRealm: true }); });
    assert.equal(page.send({ type: 'ping' }).alive, true);
  });
});
```

**Failure mode** — Mutating any of `globalThis.MidRollSlots`, `globalThis.MidRollAudio`, `globalThis.MidRollTimelineOverlay`, `globalThis.MidRollStudioUI`, `globalThis.MidRollQueue`, or `globalThis.MidRollQueueUI` in `content.js:20-27` back to `window.MidRoll*` leaves `node --test tests/queue-launcher.test.js` passing 14/14 green. `TimelineOverlay`, `StudioUI`, `Queue`, and `QueueUI` are null-guarded at `content.js:278,360,687,696`, so `undefined` silently disables those subsystems without throwing; `Slots` and `Audio` are only dereferenced on editor operations (`checkReady` with a panel, `preview` with strategy `quiet`), which `ping` on `CONTENT_LIST_URL` never runs. Violates `tests-can-go-red` and `whole-surface-of-a-change`.

**Recommended fix** — Extend the Firefox realm test coverage in `tests/queue-launcher.test.js` (building on a faithful `firefoxRealm` from Finding 2) so it exercises all 8 bindings in a Firefox realm:
- On the Content list URL, send `{ type: 'openQueueLauncher' }` and assert `{ ok: true }` and that the queue pill mounts (guards `MidRollQueue` and `MidRollQueueUI`).
- On a monetization editor URL with a stubbed `ytve-ad-breaks-editor-options-panel` and bridge responses for `snapshot`, `envelope`, and `geometry` (plus tracking calls to `MidRollStudioUI.createStudioUI` and `MidRollTimelineOverlay.createTimelineOverlay`), assert `checkReady` succeeds with formatted duration, `preview` with `strategy: 'quiet'` returns `{ ok: true }`, and both `StudioUI` and `TimelineOverlay` factories are invoked (guards `MidRollSlots`, `MidRollAudio`, `MidRollStudioUI`, `MidRollTimelineOverlay`, in addition to `MidRollPlanner` and `MidRollExecutor`).

**Remediation brief**
- **Design intent:** `content.js:20-27` binds 8 modules exported onto `globalThis` by `lib/*.js`. In Firefox content scripts, `globalThis` is distinct from `window`, so every one of those 8 reads must stay on `globalThis`, including the 4 optional/null-guarded UI modules and the 2 editor-only modules (`Slots`, `Audio`).
- **Full surface:** `tests/queue-launcher.test.js:165-254` (`loadContentScript`), `tests/queue-launcher.test.js:290-296` (`Content script in a Firefox realm`).
- **Must preserve:** All 13 pre-existing tests in `tests/queue-launcher.test.js` (`Guided Queue launcher on the Content list`, `Guided Queue pill buttons`, `popup on the Content list`), the Chrome-realm default (`firefoxRealm = false`), and red-on-`$BASE` failure for the Firefox test.
- **Do not touch:** `content.js:20-27` (all 8 bindings already read from `globalThis`; verified by Attack A1 and Attack A2).
- **Proof:** `node docs/reviews/yt-ad-optimizer-21/repro/repro-adv-bindings-mutation.js` (currently exits 1 reporting 6 surviving bindings; must exit 0 with 0 surviving bindings after the fix) and `node --test tests/*.test.js` (must stay 100% green).

---

### 2. `firefoxRealm` mock leaks `window.window === globalThis` and omits `globalThis` prototype inheritance from `window` — LOW
- **Location:** `tests/queue-launcher.test.js:237-249`
- **Attribution:** introduced (`git log --oneline --reverse -S'firefoxRealm' 2422be6..HEAD` -> `cfc805f yt-ad-optimizer#21 Read lib globals from globalThis so content.js loads in Firefox`)
- **Real-world trigger:** Test-harness fidelity issue only; `content.js` never accesses `window.window`, and real Firefox content scripts do inherit from `window` so `selectors.js` works at runtime (verified in Attack A1). LOW, capped: no user path on HEAD (upgrade only if a test or script relies on `firefoxRealm` to validate `selectors.js` or `window.window` isolation).

**Evidence** — `tests/queue-launcher.test.js:237-249`:
```js
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (firefoxRealm) {
    const pageWindow = {};
    for (const key of Object.keys(sandbox)) {
      if (key !== 'chrome' && key !== 'SEL' && key.indexOf('MidRoll') !== 0) pageWindow[key] = sandbox[key];
    }
    sandbox.window = pageWindow;
  }
```

**Failure mode** — Because `sandbox.window = sandbox` and `sandbox.globalThis = sandbox` are assigned before the copy loop, the loop copies both keys onto `pageWindow`, leaving `window.window === globalThis` (so `window.window !== window` and `window.window.MidRollPlanner` is truthy). In addition, `pageWindow` is a plain object not on `sandbox`'s prototype chain, so loading the real `selectors.js` (`window.SEL = { ... }`) in `firefoxRealm` without pre-stubbing `sandbox.SEL` produces `typeof window.SEL === 'object'` while `typeof SEL === 'undefined'`, contradicting Firefox's real content-script prototype chain (`globalThis` inheriting from `window`).

**Recommended fix** — Build `pageWindow` before wiring `window`/`globalThis`, point `pageWindow.window = pageWindow`, and set `pageWindow` as `sandbox`'s prototype in `firefoxRealm`:
```js
  if (firefoxRealm) {
    const pageWindow = {};
    for (const key of Object.keys(sandbox)) {
      if (key !== 'chrome' && key !== 'SEL' && key.indexOf('MidRoll') !== 0) pageWindow[key] = sandbox[key];
    }
    pageWindow.window = pageWindow;
    Object.setPrototypeOf(sandbox, pageWindow);
    sandbox.window = pageWindow;
    sandbox.globalThis = sandbox;
  } else {
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
  }
```

**Remediation brief**
- **Design intent:** `loadContentScript({ firefoxRealm: true })` models Firefox's content-script realm (MDN "Chrome incompatibilities"), where `globalThis !== window`, `window.window === window`, `window` does not carry extension globals written to `globalThis`, and `globalThis` inherits page properties (including Xray expandos like `window.SEL`) from `window`.
- **Full surface:** `tests/queue-launcher.test.js:237-249` (`loadContentScript`).
- **Must preserve:** The `firefoxRealm = false` branch (`sandbox.window = sandbox; sandbox.globalThis = sandbox`) used by all 13 Chrome-realm tests in `tests/queue-launcher.test.js`, and `window.MidRoll* === undefined` in `firefoxRealm = true` so the test still fails red against `$BASE` (`2422be6`). Note: `Object.setPrototypeOf(sandbox, pageWindow)` was verified in Node `vm.runInNewContext` to keep `window !== globalThis`, `window.window === window`, `typeof window.MidRoll* === 'undefined'`, `typeof globalThis.MidRoll* === 'object'`, and `typeof SEL === 'object'` after running `selectors.js`.
- **Do not touch:** `selectors.js:1` (`window.SEL` resolves through `globalThis` prototype inheritance in Firefox; cleared in Attack A1 and Attack A5/A10).
- **Proof:** `node docs/reviews/yt-ad-optimizer-21/repro/repro-adv-firefox-realm-mock.js` (currently exits 1 with `winWinEqWin: false, winWinHasPlanner: true, bareSelType: 'undefined'`; must exit 0 after the fix) and `node --test tests/queue-launcher.test.js`.

---

### 3. `content.js:15` sets `window.__midRollAlive` before initialization completes, locking out retry after an early crash — LOW
- **Location:** `content.js:10-15`, `content.js:934`, `content.js:1195`
- **Attribution:** pre-existing, untouched (`git show 2422be6:content.js | grep -n -A5 'window.__midRollAlive = function'` shows identical line 15 on `$BASE`; `cfc805f` did not touch lines 10-15, 934, or 1195, and fixing lines 20-27 reduces the chance of hitting this path)
- **Real-world trigger:** A user clicks the extension popup on a YouTube Studio tab while the page is still loading (before `document.body` exists and before `run_at: "document_idle"` injects the manifest content script). After 3 failed pings, `popup.js:773` calls `tryReinjectThenPing`, which injects `content.js` immediately via `chrome.scripting.executeScript`. Line 15 sets `window.__midRollAlive` to return `true`, then line 934 (`observer.observe(document.body, ...)`) throws because `document.body` is `null`, before line 1195 registers `chrome.runtime.onMessage`. When `document_idle` fires moments later and injects the manifest `content.js`, line 10 sees `window.__midRollAlive() === true` and returns early at line 13, leaving the tab permanently unresponsive ("Editor closed") until a full page reload. Rated LOW as pre-existing, untouched follow-up work unrelated to this branch's diff.

**Evidence** — `content.js:10-15` and `content.js:933-934`:
```js
  if (typeof window.__midRollAlive === 'function') {
    var incumbentAlive = false;
    try { incumbentAlive = window.__midRollAlive(); } catch (_) { incumbentAlive = false; }
    if (incumbentAlive) return;
  }
  window.__midRollAlive = function () { return selfRuntimeValid(); };
```
```js
  var observer = new MutationObserver(scheduleStatusBroadcast);
  observer.observe(document.body, { childList: true, subtree: true });
```

**Failure mode** — When the first injection throws anywhere between `content.js:15` and `content.js:1195` (such as `document.body === null` at `content.js:934`), `window.__midRollAlive()` already returns `true` while `chrome.runtime.onMessage` has 0 listeners. Every subsequent manifest load or `tryReinjectThenPing` call hits `if (incumbentAlive) return;` at `content.js:13` and exits immediately, leaving `listenersRegisteredAfterRetry: 0` and `ping` unanswered.

**Recommended fix** — Move `window.__midRollAlive = function () { return selfRuntimeValid(); };` from `content.js:15` to immediately after `chrome.runtime.onMessage.addListener(...)` at `content.js:1290` so incumbency is claimed only once initialization and listener registration succeed:
```diff
--- a/content.js
+++ b/content.js
@@ -12,7 +12,6 @@
     try { incumbentAlive = window.__midRollAlive(); } catch (_) { incumbentAlive = false; }
     if (incumbentAlive) return;
   }
-  window.__midRollAlive = function () { return selfRuntimeValid(); };
 
   // The lib/ modules export onto globalThis. Read them from there, not window: in Firefox a
@@ -1288,4 +1287,5 @@
       return true;
     }
   });
+  window.__midRollAlive = function () { return selfRuntimeValid(); };
 })();
```

**Remediation brief**
- **Design intent:** `window.__midRollAlive` prevents a live content script instance from being duplicated on re-injection while allowing replacement when a prior instance's extension runtime was orphaned (`chrome.runtime.id` gone). Claiming incumbency only after `chrome.runtime.onMessage.addListener` completes guarantees that a crashed partial initialization never blocks a healthy retry or `document_idle` injection. Note: if a throw happens between `document.addEventListener('ytadopt-response-v2', onBridgeResponse)` (`content.js:599`) and `window.__midRollCleanup` (`content.js:985`), one inactive bridge listener (scoped to an unused `SESSION_ID` and empty `pendingRequests`) remains; optionally wrapping `observer.observe(document.body, ...)` or registering `__midRollCleanup` earlier eliminates even that listener leak, while moving `__midRollAlive` alone is sufficient to stop the lockout.
- **Full surface:** `content.js:10-15`, `content.js:1290` (grep-verified: no other file reads or writes `__midRollAlive`).
- **Must preserve:** Idempotency on double injection when alive (Attack A3a: 1 listener), orphan replacement when prior `__midRollAlive()` returns `false` (Attack A3b: `window.__midRollCleanup()` runs and replacement registers), and `node --test tests/*.test.js` (63/63 passing).
- **Do not touch:** `content.js:42-44,56,985` (`window.__midRollCleanup` stays on `window` alongside `__midRollAlive`).
- **Proof:** `node docs/reviews/yt-ad-optimizer-21/repro/repro-adv-early-init-lockout.js` (currently exits 1 with `listenersRegisteredAfterRetry: 0, pingResponse: null`; must exit 0 with `listenersRegisteredAfterRetry: 1, pingResponse: { alive: true, version: '2.0.2' }` after the fix).

## Reviewed and Dismissed
- `held:` A1 — Full 11-script Firefox-modeled load (`globalThis` inheriting from `pageWindow`, `window.MidRoll* === undefined`) and end-to-end Studio workflow (`ping`, `checkReady`, `preview` quiet/interval/cleanup, `StudioUI` mount, `TimelineOverlay` mount, `focusEmbedded`, and Content list `openQueueLauncher`) all ran cleanly and returned expected results.
- `held:` A2 — Chrome parity differential comparing HEAD `content.js` against `$BASE` (`2422be6`) in a `globalThis === window` realm produced byte-identical JSON responses across `ping`, `checkReady`, and `preview` (quiet/interval/cleanup), and all 63 unit tests pass.
- `held:` A3a — Double injection of all 11 manifest scripts in a Firefox realm while `chrome.runtime.id` is valid deferred at `content.js:10-13` and left exactly 1 `chrome.runtime.onMessage` listener.
- `held:` A3b — Orphan recovery in a Firefox realm when a prior `window.__midRollAlive()` returns `false` executed `window.__midRollCleanup()` (`content.js:42-44`) and registered the replacement listener cleanly.
- `held:` A4 — Poisoned `pageWindow` properties (`MidRollPlanner`, `MidRollSlots`, `SEL`) in a Firefox realm were shadowed by `lib/*.js` own properties on `globalThis` and `selectors.js` writing `window.SEL`, and `ping` plus `checkReady` succeeded.
- `held:` A6 — Base-checkout oracle running HEAD's `tests/queue-launcher.test.js` against `$BASE` (`2422be6`) failed red on the new Firefox test (`13 pass, 1 fail`, `TypeError: Cannot read properties of undefined (reading 'DEFAULT_SETTINGS')`), confirming the test is not tautological on `$BASE`.
- `cleared:` A5/A10 — Whole-surface Firefox check: `popup.js:4-5` runs in an extension popup document (`moz-extension://`) where `globalThis === window`; `selectors.js:1` (`window.SEL`) resolves through `globalThis` prototype inheritance from `window`; `content.js:618` and `page-bridge.js:424` pass JSON strings in `CustomEvent.detail` so Xray cloning is not required; `manifest.json:11` sets `strict_min_version: "128.0"` where `world: "MAIN"` and `chrome.scripting.executeScript` promises are supported (MDN WebExtensions docs).
- `cleared:` A9 — Missing `globalThis` in `content.js:20-27` cannot occur in any supported runtime: `manifest.json:2,11` targets MV3 and Firefox `>= 128.0` (and Chrome MV3), where `globalThis` is guaranteed.

## Verdict
**0 CRITICAL, 0 HIGH, 0 MEDIUM (no merge blockers); 3 LOW breaks (follow-ups).** The production fix in `content.js:20-27` holds against every runtime attack in both Firefox and Chrome realms. Findings 1 and 2 (introduced test coverage and `firefoxRealm` harness fidelity in `tests/queue-launcher.test.js`) and Finding 3 (pre-existing untouched early-init `__midRollAlive` lockout in `content.js:15`) are LOW follow-ups.
