# Pre-PR review: yt-ad-optimizer `fix/queue-launcher-opt-in`

**Branch:** `fix/queue-launcher-opt-in` vs `main` (merge-base `3af91c2` — Use a 1-frame start offset so start placements survive Studio Save (#16))
**Reviewed at:** HEAD `145b99b` (Open the Guided Queue launcher from the popup and make it closable), clean working tree (pre-existing untracked `dist/` and `docs/reviews/v2.5-pre-pr-review-*.md` left untouched and out of scope), 7 files total, +91 / −6
**Reviewed against:** inline spec from the requesting session (no GitHub issue), commit `145b99b` message, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-17
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 40/40 pass (6 suites) |
| Syntax check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `lib/*.js`, `tests/*.js` | all 19 files pass |
| Em-dashes in diff | `git diff 3af91c2 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Storage & surface grep | `grep -rnE 'localStorage\|sessionStorage\|chrome\.storage'` and grep over all launcher/queue symbols across `content.js`, `popup.js`, `popup.html`, `lib/`, `tests/`, `README.md`, `PRIVACY.md` | zero storage reads/writes for launcher open state; all 4 `launcherGate` call sites guarded by `queueUI`/`Queue` |
| Spec 1–4 execution harness | Node `vm.runInNewContext` loading real `lib/queue.js`, `lib/queue-ui.js`, `content.js`, and `popup.js` with minimal DOM + `chrome` stubs in `mktemp -d` | launcher stays hidden on initial Content list load (even with active queue in storage); opens only on `openQueueLauncher`; all 4 launcher states (idle, active queue, collecting, nothing eligible) render an enabled `×` (`Close Guided Queue`) invoking `onDismiss` without touching storage or deleting an active queue; active-queue `Clear` invokes `onClear`; in-video active queue bar keeps `×` (`End Guided Queue`) |
| Phase 4.5 tautology oracle | Extracted `$BASE` `lib/queue.js` via `git show 3af91c2:lib/queue.js` into `mktemp -d` and ran HEAD `tests/queue.test.js` against it (and against an always-open `createLauncherGate` stub); full `$BASE` checkout not run (no `git worktree add` per non-Claude runner rule) | throws `TypeError` on `$BASE` (fails before assertions); assertion fails on line 77 with always-open stub; however, test never exercises `content.js`, `lib/queue-ui.js`, or `popup.js` and has no limits statement (Finding 1) |
| Phase 5 repro: dismiss race | `node docs/reviews/fix/queue-launcher-opt-in/repro/repro-dismiss-race.js` | fails on HEAD — stale `loadGuidedQueue` callback re-mounts `#midroll-mgr-queue-host` after `onDismiss` (Finding 2) |
| Phase 5 repro: popup disabled state | `node docs/reviews/fix/queue-launcher-opt-in/repro/repro-popup-disabled-on-content.js` | fails on HEAD — disabled upload-dialog editor on Content list renders `Content list` / `Guided Queue` instead of `Editor disabled` (Finding 3) |
| Live YouTube Studio browser test | not run | no live browser or Studio session available; live popup-to-tab messaging, Shadow DOM pill width with 5 buttons, and in-place extension update on an open tab remain for a manual pass (Investigation A) |

**Overall:** All four core spec requirements hold in execution: the Content list launcher stays hidden by default (including with an existing active queue), opens only from the popup's "Open Guided Queue" button, renders an enabled close button in all four states without writing to any browser storage or deleting an active queue, and leaves the in-video active queue bar dismissable. Zero CRITICAL or HIGH defects were found. One MEDIUM finding blocks the PR: the only new test exercises an isolated 6-line boolean wrapper and leaves every live-reported behaviour in `content.js`, `lib/queue-ui.js`, and `popup.js` untested and its limits unstated (`tests-state-a-rule`). Two LOW defects (a narrow async dismiss-vs-storage-load flicker race in `content.js` and `popup.js` masking the disabled upload-dialog editor on the Content list URL) have minimal one-line fixes with preserved repros.

## Approach decisions
- **Testing browser-side extension modules in Node:** load the real scripts (`lib/queue-ui.js`, `content.js`, `popup.js`) via `vm.runInNewContext` with a lightweight DOM/`chrome` stub, mirroring the existing in-repo precedent in `tests/audio-analysis.test.js:150` (which runs `page-bridge.js` in a `vm` sandbox). State remaining browser-only limits (live Chrome/Firefox popup-to-tab IPC and live YouTube Studio DOM) in the test file per `tests-state-a-rule`.

## Confirmed Issues

### 1. New test exercises only the isolated boolean helper, leaving all four live-reported behaviours untested and its limits unstated — MEDIUM
- **Location:** `tests/queue.test.js:75-86` (uncovered production surfaces: `content.js:275,325,409-414,439-442,1224-1233`, `lib/queue-ui.js:106-118,135,185-192,205`, `popup.js:625-630,723,920-929`)
- **Attribution:** Introduced — `git show 3af91c2:tests/queue.test.js` has no `createLauncherGate` test; `git log --oneline --reverse -S'createLauncherGate' 3af91c2..HEAD` shows `145b99b`.
- **Real-world trigger:** Violates `tests-state-a-rule` ("Every failure found in a live environment becomes a test case before it is fixed" and "A test whose environment cannot observe the behaviour it names, with no statement of what it leaves uncovered"). If a future change breaks default-hidden gating in `content.js`, drops `appendDismissButton` in one of the four states in `lib/queue-ui.js`, makes `onDismiss` delete the stored queue, or persists the launcher open state in `chrome.storage` / `localStorage`, the entire suite stays green.

**Evidence** — `tests/queue.test.js:75-86`:
```js
  it('keeps the content list launcher closed until opened, closed once dismissed, and never persisted', () => {
    const gate = Queue.createLauncherGate();
    assert.equal(gate.isOpen(), false);

    gate.open();
    assert.equal(gate.isOpen(), true);
    // A fresh page load (a new gate) starts closed, even while another gate is open.
    assert.equal(Queue.createLauncherGate().isOpen(), false);

    gate.close();
    assert.equal(gate.isOpen(), false);
  });
```

**Failure mode** — The test name claims to verify that the Content list launcher stays closed until opened, closes when dismissed, and is never persisted, but it only calls `Queue.createLauncherGate()` (a 6-line closure over `var opened = false` at `lib/queue.js:218-225`). Reverting `content.js`, `lib/queue-ui.js`, and `popup.js` completely back to `3af91c2` leaves `node --test tests/queue.test.js` passing 5/5. Meanwhile, `tests/audio-analysis.test.js:150` establishes that this repo tests browser-side scripts directly in Node using `vm.runInNewContext` with a lightweight DOM stub, so `lib/queue-ui.js` and `content.js` are directly testable here.

**Recommended fix** — Expand `tests/queue.test.js` (mirroring the `vm.runInNewContext` pattern in `tests/audio-analysis.test.js:150`) to cover the real UI and content-script wiring directly, and add a concise note naming what still requires a live YouTube Studio check (Chrome/Firefox popup-to-tab messaging and live Studio DOM/CSS layout):
1. Load `lib/queue-ui.js` in a Node `vm` sandbox with a minimal DOM stub and assert that `renderContentListLauncher` renders an enabled `Close Guided Queue` (`×`) button in all four states (idle, active queue, collecting pages, nothing eligible), that clicking it invokes `onDismiss` and not `onClear`, that the active-queue state keeps a separate `Clear` button invoking `onClear`, and that `renderActiveQueueBar` keeps `End Guided Queue` (`×`) invoking `onClear`.
2. Load `lib/queue.js`, `lib/queue-ui.js`, and `content.js` in a Node `vm` sandbox with fake `chrome.storage` / `localStorage` / `sessionStorage` spies and assert that:
   - initial Content list load never mounts `#midroll-mgr-queue-host`, even when an active queue is already in `chrome.storage.local`;
   - receiving `{ type: 'openQueueLauncher' }` mounts the launcher with zero writes to `chrome.storage.local`, `chrome.storage.sync`, `localStorage`, or `sessionStorage`;
   - clicking `Close Guided Queue` hides the launcher without deleting or modifying the active queue in `chrome.storage.local` and without writing to any storage.
3. Keep the existing `createLauncherGate()` test (or fold it into the new test) and document in the test file the remaining live-browser verification limit (extension popup-to-tab messaging and visual layout in YouTube Studio).

**Remediation brief**
- **Design intent:** The opt-in launcher invariant lives across three layers: `lib/queue.js` holds the in-memory gate factory, `lib/queue-ui.js` renders the `×` dismiss button on every launcher state (separate from the text `Clear` button) while keeping `End Guided Queue` on the in-video bar, and `content.js` gates `renderContentListLauncher` on `launcherGate.isOpen()`, opens it only on `openQueueLauncher`, and closes/hides without deleting stored queues on `onDismiss`. Tests must fail when any of those three layers regresses.
- **Full surface:** `tests/queue.test.js:75-86` (adding `vm` tests covering `lib/queue-ui.js:106-257` and `content.js:275,325,409-414,435-459,1224-1233`). Precedent to mirror: `tests/audio-analysis.test.js:150-240`.
- **Must preserve:** All 4 existing queue logic tests (`tests/queue.test.js:8-74`), zero external dependencies (runs under plain `node --test tests/*.test.js` with no `npm install`), and the `createLauncherGate()` contract (`lib/queue.js:218-225`).
- **Do not touch:** `lib/queue.js:218-225` (the gate helper itself is clean), `tests/audio-analysis.test.js`.
- **Proof:** After adding the tests, verify both red and green:
  - Green on HEAD: `node --test tests/*.test.js` passes.
  - Red check (in a scratch copy or temporary revert, never leaving the tree dirty): removing `if (!launcherGate.isOpen())` in `content.js:439`, removing `appendDismissButton` in `lib/queue-ui.js:135` or `:205`, or calling `saveGuidedQueue(null)` inside `onDismiss` at `content.js:409` must each turn `node --test tests/queue.test.js` red.

---

### 2. Dismissing the launcher while an async queue load is in flight briefly re-mounts the pill — LOW
- **Location:** `content.js:447-457`
- **Attribution:** Introduced — `git show 3af91c2:content.js` lines 431–445 had no `launcherGate` or `onDismiss` (the launcher was always visible); `145b99b` added the `if (!launcherGate.isOpen())` guard at `content.js:439` before the async `loadGuidedQueue` call at `:447` but did not re-check inside the callback (`git log --oneline --reverse -S'launcherGate.isOpen()' 3af91c2..HEAD` → `145b99b`).
- **Real-world trigger:** On YouTube Studio's Content list with the launcher open, any Studio DOM mutation schedules `scheduleStatusBroadcast()` (450 ms debounce), which calls `refreshGuidedQueueUI()` and starts an async `chrome.storage.local.get`. If the user clicks `×` (`Close Guided Queue`) during that IPC round-trip (~1–15 ms), `onDismiss` closes `launcherGate` and calls `queueUI.hide()`, and then the in-flight `loadGuidedQueue` callback runs and re-mounts `#midroll-mgr-queue-host`. Because appending the host fires the `MutationObserver` on `document.body`, the pill flashes back on screen for ~450 ms before the next `scheduleStatusBroadcast()` hides it again. The same missing re-check lets an in-flight `loadGuidedQueue` overwrite the `"Collecting page..."` pill if the user clicks `Collect all pages` during the IPC window, or briefly mount the Content list pill after SPA navigation away from the Content list.

**Evidence** — `content.js:438-457`:
```js
    if (isOnContentListPage()) {
      if (!launcherGate.isOpen()) {
        queueUI.hide();
        return;
      }
      var rows = readContentListRows();
      var eligibleVisible = rows.all.filter(function (v) {
        return v.durationSec === null || v.durationSec >= Queue.MIN_MIDROLL_DURATION_SEC;
      }).length;
      loadGuidedQueue(function (q) {
        var sum = q ? Queue.getQueueSummary(q) : null;
        queueUI.renderContentListLauncher({
```

**Failure mode** — Proved by executing `node docs/reviews/fix/queue-launcher-opt-in/repro/repro-dismiss-race.js` against real `content.js` + `lib/queue-ui.js`: clicking `Close Guided Queue` while `loadGuidedQueue` is pending hides `#midroll-mgr-queue-host`, then resolving the pending `chrome.storage.local.get` callback re-mounts `#midroll-mgr-queue-host` despite `launcherGate.isOpen() === false` (`AssertionError: stale loadGuidedQueue callback re-mounted the dismissed launcher pill`).

**Recommended fix** — Re-check `launcherGate.isOpen()`, `isOnContentListPage()`, and `collectingPages` at the top of the `loadGuidedQueue` callback:
```diff
       loadGuidedQueue(function (q) {
+        if (!launcherGate.isOpen() || !isOnContentListPage() || collectingPages) return;
         var sum = q ? Queue.getQueueSummary(q) : null;
```

**Remediation brief**
- **Design intent:** `refreshGuidedQueueUI()` bridges synchronous page/gate state with asynchronous `chrome.storage.local` reads. Any state transition that occurs while `chrome.storage.local.get` is in flight (`onDismiss` closing `launcherGate`, `collectAllContentPages` setting `collectingPages = true`, or SPA navigation leaving the Content list) must suppress stale renders, matching the synchronous `launcherGate.isOpen()` check already used inside `collectAllContentPages()` at `content.js:325`.
- **Full surface:** `content.js:447` (`refreshGuidedQueueUI` Content-list `loadGuidedQueue` callback). Checked all other `renderContentListLauncher` callers: the only other call site is `content.js:325-331`, which already checks `if (queueUI && launcherGate.isOpen())` after awaiting `saveGuidedQueue`.
- **Must preserve:** Normal Content list rendering when `launcherGate.isOpen()` is true, `isOnContentListPage()` is true, and `collectingPages` is false; in-video active queue bar rendering on non-Content-list pages (`content.js:461-481`); all 40 tests in `node --test tests/*.test.js`.
- **Do not touch:** `content.js:325-331` (already guarded), `content.js:461-481` (monetization-page active queue bar is out of scope), `content.js:409-414` (`onDismiss`).
- **Proof:**
  - Fails before fix, passes after fix: `node docs/reviews/fix/queue-launcher-opt-in/repro/repro-dismiss-race.js`
  - Unit suite: `node --test tests/*.test.js`

---

### 3. Popup masks the "Editor disabled" state behind "Open Guided Queue" when the upload dialog is open on the Content list page — LOW
- **Location:** `popup.js:625-635`
- **Attribution:** Introduced — `git show 3af91c2:popup.js` lines 606–632 checked `if (!isOnStudioTab) ... else if (disabled) ... else ...`; `145b99b` inserted `else if (isOnContentList)` above `else if (disabled)` (`git log --oneline --reverse -S'isOnContentList' 3af91c2..HEAD` → `145b99b`).
- **Real-world trigger:** On YouTube Studio's Content list page (`/channel/<id>/videos/upload`), a creator opens the Upload dialog and opens its Monetization / Manage mid-rolls panel for a video whose mid-roll editor is disabled (`shouldDisableAdBreaksEditor: true`, e.g., an ineligible or under-8-minute upload), then opens the extension popup. `content.js:876` returns `{ ready: false, reason: 'Mid-roll editor is disabled for this video' }`. Because `else if (isOnContentList)` runs before `else if (disabled)`, the popup shows `Content list` / `Guided Queue` / `Open Guided Queue` instead of `Editor disabled` / `Mid-roll editor unavailable`. Violates `whole-surface-of-a-change` (silently loses the disabled-editor branch on upload-dialog Content-list URLs).

**Evidence** — `popup.js:625-636`:
```js
    } else if (isOnContentList) {
      statusEl.textContent = 'Content list';
      setText('offlineTitle', 'Guided Queue');
      setText('offlineBody', 'Queue your videos that are 8 minutes or longer, then add mid-rolls to each one in turn.');
      show('openStudio', false);
      show('openQueue', true);
    } else if (disabled) {
      statusEl.textContent = 'Editor disabled';
      setText('offlineTitle', 'Mid-roll editor unavailable');
      setText('offlineBody', statusReason);
      show('openStudio', false);
```

**Failure mode** — Proved by executing `node docs/reviews/fix/queue-launcher-opt-in/repro/repro-popup-disabled-on-content.js` against real `popup.js` (and comparing against `$BASE` `popup.js`): with tab URL `https://studio.youtube.com/channel/UC123/videos/upload` and `checkReady` returning `{ ready: false, reason: 'Mid-roll editor is disabled for this video' }`, `$BASE` rendered `status: 'Editor disabled'`, `offlineTitle: 'Mid-roll editor unavailable'`, `#openQueue` hidden; HEAD renders `status: 'Content list'`, `offlineTitle: 'Guided Queue'`, `#openQueue` visible (`AssertionError: 'Content list' !== 'Editor disabled'`).

**Recommended fix** — Check `else if (disabled)` before `else if (isOnContentList)` in `popup.js:625-636`:
```diff
-    } else if (isOnContentList) {
-      statusEl.textContent = 'Content list';
-      setText('offlineTitle', 'Guided Queue');
-      setText('offlineBody', 'Queue your videos that are 8 minutes or longer, then add mid-rolls to each one in turn.');
-      show('openStudio', false);
-      show('openQueue', true);
     } else if (disabled) {
       statusEl.textContent = 'Editor disabled';
       setText('offlineTitle', 'Mid-roll editor unavailable');
       setText('offlineBody', statusReason);
       show('openStudio', false);
+    } else if (isOnContentList) {
+      statusEl.textContent = 'Content list';
+      setText('offlineTitle', 'Guided Queue');
+      setText('offlineBody', 'Queue your videos that are 8 minutes or longer, then add mid-rolls to each one in turn.');
+      show('openStudio', false);
+      show('openQueue', true);
     } else {
```

**Remediation brief**
- **Design intent:** `renderOfflineView()` classifies non-ready states from most specific to least specific. `disabled` is only true when `content.js:876` found an active mid-roll editor panel (`findActivePanel() !== null`) whose `snap.editorDisabled` flag is true (including inside the upload dialog on a Content list URL). On a normal Content list page with no editor panel open, `content.js:865` returns `'Open the mid-roll ad slots editor'` (and connection errors return `'No active tab'`, `'Communication error'`, `'Status check failed'`, or `''`), none of which contain `'disabled'`.
- **Full surface:** `popup.js:625-636` (`renderOfflineView`). `show('openQueue', false)` is already executed unconditionally at `popup.js:612`, so the `disabled` branch keeps `#openQueue` hidden.
- **Must preserve:** On a normal Content list page without a disabled editor panel, popup still shows `Content list`, `Guided Queue`, and `#openQueue` visible; clicking `#openQueue` sends `openQueueLauncher` and closes the popup (`popup.js:920-929`); non-Studio tabs still show `Open YouTube Studio`.
- **Do not touch:** `popup.js:723` (Content list URL regex matches `content.js:182` — see Reviewed and Dismissed), `popup.js:920-929` (`openQueue` click handler).
- **Proof:**
  - Fails before fix, passes after fix: `node docs/reviews/fix/queue-launcher-opt-in/repro/repro-popup-disabled-on-content.js`
  - Unit suite: `node --test tests/*.test.js`

## Needs Further Investigation

### A. Live YouTube Studio manual verification
Node `vm` harnesses proved the JS logic and DOM mutations, but could not exercise a real Chrome/Firefox browser session against live YouTube Studio. Before releasing, verify once in a live browser:
1. Reloading and updating the extension on an already-open Studio Content list tab starts with no floating pill visible.
2. Opening the popup on the Content list shows **Open Guided Queue**, and clicking it mounts the pill and closes the popup.
3. With an active queue, all 5 buttons (`+ Add page`, `Collect all pages`, `Start (N)`, `Clear`, `×`) fit cleanly inside `.q-pill` (`max-width: min(620px, 100vw - 36px)` at `lib/queue-ui.js:42`) at normal desktop widths without awkward truncation.
4. Dismissing via `×` hides the pill while keeping an active queue intact when reopened, and the in-video active queue bar on a monetization page still dismisses via `×`.

## Reviewed and Dismissed
- `launcherGate` null-safety at `content.js:325`, `:412`, `:439`, `:1229` — every call site is guarded by `queueUI` or `Queue`, and `queueUI` is non-null only when `Queue && QueueUI`, so `launcherGate` cannot be null at any of them.
- Orphaned content script on extension update while a Studio Content list tab is already open (`content.js:7-15`, `:39-41`, `:980-999`; `popup.js:773-812`) — when the extension reloads, the prior instance's `selfRuntimeValid()` returns `false` and invokes `window.__midRollCleanup()` (calling `queueUI.hide()`) on the next DOM mutation, 1 s `urlTimer` tick, or popup-triggered re-injection; the new instance starts with a fresh closed `launcherGate`.
- Browser storage cleanliness (`content.js`, `popup.js`, `lib/queue.js`, `lib/queue-ui.js`) — grepped all `localStorage`, `sessionStorage`, and `chrome.storage` references and ran the VM harness; opening and dismissing the launcher perform zero writes or removes on any storage area.
- In-video active queue bar dismissability (`lib/queue-ui.js:245-254`, `content.js:402-408`, `:461-465`) — untouched by this branch and verified in execution; clicking `×` (`End Guided Queue`) calls `onClear`, deletes the stored queue, and hides the bar.
- Duplicated Content list URL regex at `popup.js:723` vs `content.js:182` — both use the identical pattern `/^https:\/\/studio\.youtube\.com\/channel\/[^/]+\/videos/`; `popup.html` intentionally does not load `lib/queue.js`, and the one-line regex mirrors `isOnStudioTab` right above it (`popup.js:722`).
- `clearQueue` message (`content.js:1234-1240`) not closing `launcherGate` — `clearQueue` is only sent from the `#connected` popup's `End` button (`popup.js:1023`), which ends the queue rather than dismissing the launcher, consistent with `onClear` (`content.js:402-408`).
- Re-opening the launcher within 1.2 s of clicking `×` while `collectAllContentPages()` is mid-sleep (`content.js:337`, `:437`) — `onDismiss` sets `collectStopRequested = true`, so the collector breaks out after its current pace wait and `finally` sets `collectingPages = false` and calls `refreshGuidedQueueUI()`, rendering the reopened launcher automatically.
- `.q-pill` horizontal fit with 5 buttons in active-queue state (`lib/queue-ui.js:42`, `:185-205`) — text wraps/ellipsizes gracefully and `@media (max-width:640px)` wraps `.q-actions` to a second row; flagged only as a quick visual check in Investigation A.

## Minor / nits
- **SPA navigation away from Content list keeps `launcherGate` open (`content.js:931-938`):** If a user clicks "Open Guided Queue" on the Content list, navigates via Studio's SPA sidebar to Dashboard or Analytics without clicking `×`, and navigates back to Content later in the same tab, the launcher reappears automatically because `urlTimer` resets only the editor session and not `launcherGate`. Arguably fine if "per page load" is the intended lifetime; if leaving Content list should reset the gate, close `launcherGate` inside `urlTimer` only when `!isOnContentListPage()` (so Content-list sub-tabs and pagination keep it open).
- **Dismissing mid-collect before page 1 resolves still sets a status note (`content.js:347-349`):** Clicking `×` while `collectAllContentPages()` is awaiting its initial `loadGuidedQueue` at `:312` clears `lastQueueStatusNote = ''` in `onDismiss` (`:411`), after which `:348` overwrites it with `'Collected 0 eligible videos across 0 pages.'` if the user later reopens the launcher.

## Test quality
tests added: 1 · green against `$BASE` (assert nothing new): 0 (throws `TypeError` against `$BASE` `lib/queue.js`; assertion fails against an always-open stub) · tautology shapes found: 1 (`tests/queue.test.js:75-86` tests only the isolated `createLauncherGate()` boolean wrapper instead of the live-reported `content.js` / `lib/queue-ui.js` / storage rules and states no environment limits — see Confirmed Issue 1; strengthen with `vm.runInNewContext` tests for `lib/queue-ui.js` and `content.js` plus a limits comment).

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes (40/40); `node --check` passes on all 19 JS files.
- **Commit hygiene:** Working tree is clean aside from pre-existing untracked `dist/` and `docs/reviews/`. Do not commit `dist/` into the PR.
- **Likely reviewer asks:** Real tests covering `lib/queue-ui.js` and `content.js` (Finding 1), plus a quick manual confirmation in live YouTube Studio (Investigation A).

## Verdict
**Not ready** to open the PR as-is. Gate: fix **Finding 1 (MEDIUM)** so the live-reported default-hidden, all-states-dismissable, queue-preserving, and no-storage rules are covered by real tests (with remaining live-browser limits stated). **Findings 2 and 3 (LOW)** are tiny one-line fixes with preserved repros and are cheap to include in the same remediation pass or track as follow-ups.
