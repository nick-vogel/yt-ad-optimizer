# Pre-PR review: yt-ad-optimizer#65 Keep the Guided Queue buttons in place when nothing changed (adversarial)

**Branch:** `yt-ad-optimizer-65-keep-queue-buttons` vs `main` (merge-base `88073ec59077ff58b86ade6990f03e6c7b8c7145`)
**Reviewed at:** HEAD `b4b9e1e1b3f5dc32a378b6017c28c1269bfc6181` (yt-ad-optimizer#65 pre-PR review 1) + 0 files with uncommitted changes, 3 files total (`lib/queue-ui.js`, `tests/queue-launcher.test.js`, `docs/reviews/yt-ad-optimizer-65/pre-pr-review-1.md`), +265 / −25
**Reviewed against:** `nick-vogel/yt-ad-optimizer#65` (no `AGENTS.md`, `CLAUDE.md`, or `.claude/rules/` in repo)
**Date:** 2026-12-30
**Reviewer:** Gemini Neon (high reasoning effort), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full test suite at HEAD | `node --test tests/*.test.js` | 182/182 passed |
| Attack 1: transient `updateTheme()` throw during remount after `hide()` or Studio detach | `node docs/reviews/yt-ad-optimizer-65/repro/remount-theme-throw.js` | **broke** — `setSubtitle()` throws `TypeError` on bar; launcher stays blank |
| Attack 2: `renderContentListLauncher(null)` poisons `drawn` before throwing | `node docs/reviews/yt-ad-optimizer-65/repro/null-info-poisons-cache.js` | **broke** — second call returns silently with empty mounted host |
| Attack 3: `renderContentListLauncher()` with identical fields in different property order | `node docs/reviews/yt-ad-optimizer-65/repro/launcher-key-order.js` | **broke** — cache misses and replaces every button |
| Attack 4: bar cache key delimiter injection (`videoId`/`title`), Unicode, empty title, `remaining` 2→1→0→2 | Node vm harness importing `lib/queue.js` + `lib/queue-ui.js` | **held** |
| Attack 5: SPA transitions launcher → overlapping bar → launcher without `hide()`, plus `top`/`bottom` reset | Node vm harness importing `lib/queue.js` + `lib/queue-ui.js` | **held** |
| Attack 6: video bar second-line transitions (`editorOpen`, `ineligibleReason` set/changed/empty/null/omitted) and `Skip` callback args | Node vm harness importing `lib/queue.js` + `lib/queue-ui.js` | **held** |
| Attack 7: overlapping async `chrome.storage.local.get` reads in `content.js` across unchanged mutations and SPA video switch | Node vm harness running full `content.js` with deferred storage reads | **held** |
| Attack 8: differential oracle comparing `$BASE:lib/queue-ui.js` (`88073ec`) vs HEAD across 19 launcher and bar state transitions + button clicks | Node vm harness comparing DOM state and callback args | **held** |
| Attack 9: caller mutating `info` object in place between `renderContentListLauncher()` calls | Node vm harness importing `lib/queue.js` + `lib/queue-ui.js` | **held** |
| Attack 10: `setSubtitle()` DOM write count when subtitle is unchanged | Node vm harness with `textContent` setter spy | **held** |
| Attack 11: `hide()` + identical re-render and two independent `createQueueUI()` instances sharing a realm | Node vm harness importing `lib/queue.js` + `lib/queue-ui.js` | **held** |
| Attack 12: external queue removal (`hide()`) followed by a fresh queue with the exact same video in `content.js` | Node vm harness running full `content.js` | **held** |

**Overall:** Every real user path through `content.js` held against all acceptance criteria, concurrency interleavings, and a 19-state differential oracle against `$BASE` (`88073ec`). Three edge-case and failure-path breaks were proved directly against `lib/queue-ui.js`'s cache lifecycle (`drawn` reset/commit timing and raw object key ordering), all capped at LOW because no production caller in `content.js` triggers them. No merge blockers were found.

## Confirmed Issues

### 1. A throw in `updateTheme()` during remount leaves an empty host paired with a stale `drawn` key — LOW
- **Location:** `lib/queue-ui.js:78-91`
- **Attribution:** Introduced — `drawn = null` at `lib/queue-ui.js:83`, `alreadyDrawn()` at `lib/queue-ui.js:95-100`, and `setSubtitle()` at `lib/queue-ui.js:102-106` do not exist in `$BASE` (`git show 88073ec59077ff58b86ade6990f03e6c7b8c7145:lib/queue-ui.js` has no matches; introduced by `6665126` `yt-ad-optimizer#65 Keep the Guided Queue buttons in place when nothing changed`).
- **Real-world trigger:** No plausible browser user path today (`manifest.json` and `popup.js` always load `lib/studio-ui.js` before `lib/queue-ui.js`, and live `detectStudioDarkTheme()` / `getBoundingClientRect()` do not throw transiently). LOW, capped: upgrade to MEDIUM only if a caller or host page can cause `updateTheme()` to fail transiently on remount (check by inspecting `lib/studio-ui.js:detectStudioDarkTheme` and script load order in `manifest.json` / `popup.js`).
**Evidence** —
```js
      shadow.appendChild(style);
      shadow.appendChild(box);
      document.body.appendChild(host);
      updateTheme(editorOpen);
      drawn = null;
    }

    function hide() {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = null;
      shadow = null;
      box = null;
    }
```
**Failure mode** — Render a pill (`drawn` is cached), then call `hide()` or detach `host` from `document.body` (`drawn` stays cached). On the next render, `ensureMounted()` mounts a fresh `host` with an empty `box` into `document.body` and calls `updateTheme(editorOpen)` before `drawn = null`. If `updateTheme()` throws once, `host.isConnected` is now `true`, `box` has no `.q-pill` or `.q-sub`, and `drawn` still holds the old key. Once `updateTheme()` succeeds on the next render with the same queue/info, `ensureMounted()` takes the connected fast path without clearing `drawn` and `alreadyDrawn()` returns `true`: `renderActiveQueueBar()` crashes in `setSubtitle()` (`TypeError: Cannot read properties of null (reading 'textContent')`) on every subsequent render until the key changes, and `renderContentListLauncher()` returns silently with an invisible empty pill. On `$BASE` (`88073ec`), the subsequent render rebuilt the pill cleanly.
**Recommended fix** —
```diff
--- a/lib/queue-ui.js
+++ b/lib/queue-ui.js
@@ -78,13 +78,14 @@
       shadow.appendChild(style);
       shadow.appendChild(box);
       document.body.appendChild(host);
+      drawn = null;
       updateTheme(editorOpen);
-      drawn = null;
     }
 
     function hide() {
       if (host && host.parentNode) host.parentNode.removeChild(host);
       host = null;
       shadow = null;
       box = null;
+      drawn = null;
     }
```
**Remediation brief**
- **Design intent:** `drawn` represents the state currently rendered inside `box`. Whenever `box` is destroyed (`hide()`) or newly created empty (`ensureMounted()`), `drawn` must be cleared before any fallible call (`updateTheme()`) runs, so `drawn` can never claim a pill is rendered when `box` is empty.
- **Full surface:** `lib/queue-ui.js:78-91` (`ensureMounted` and `hide`). No other function creates or destroys `host`/`box`.
- **Must preserve:** Theme and overlap positioning still update on every `ensureMounted()` call whether mounting fresh or already connected; `hide()` still detaches `host` and clears `host`, `shadow`, `box`; all 182 tests in `node --test tests/*.test.js` pass, including `Guided Queue pill after a page change` in `tests/queue-launcher.test.js`.
- **Do not touch:** `updateTheme()` (`lib/queue-ui.js:19-27`) and the `if (host && host.isConnected)` fast path at `lib/queue-ui.js:30` (verified in Attacks 5, 8, 11).
- **Proof:** `node docs/reviews/yt-ad-optimizer-65/repro/remount-theme-throw.js` (currently fails with `TypeError: Cannot read properties of null (reading 'textContent')` at `lib/queue-ui.js:104`; must exit 0 after the fix).

### 2. `alreadyDrawn()` commits `drawn` before rendering succeeds, poisoning the cache on failed renders — LOW
- **Location:** `lib/queue-ui.js:95-100`, `lib/queue-ui.js:136-139`, `lib/queue-ui.js:243-247`
- **Attribution:** Introduced — `alreadyDrawn()` was introduced by `6665126` (`yt-ad-optimizer#65 Keep the Guided Queue buttons in place when nothing changed`); `$BASE` (`88073ec59077ff58b86ade6990f03e6c7b8c7145`) had no cache state.
- **Real-world trigger:** Manufactured input only — both production callers (`content.js:341`, `content.js:467`) always pass a fresh object literal to `renderContentListLauncher()`, never `null` or `undefined`. LOW (manufactured input, no user path).
**Evidence** —
```js
    function alreadyDrawn(data) {
      var next = JSON.stringify(data);
      if (next === drawn) return true;
      drawn = next;
      return false;
    }
```
```js
    function renderContentListLauncher(info) {
      ensureMounted(false);
      if (alreadyDrawn(['list', info])) return;
      if (info.collecting) {
```
**Failure mode** — Calling `renderContentListLauncher(null)` (or `undefined`) writes `drawn = '["list",null]'` inside `alreadyDrawn()` before `if (info.collecting)` throws `TypeError`. A second call `renderContentListLauncher(null)` then hits `next === drawn`, skips the body, and returns silently with an empty mounted host instead of failing as `$BASE` did. More generally, any error thrown between `alreadyDrawn()` and appending the pill's actions leaves `drawn` set to an unrendered or partially rendered state.
**Recommended fix** — Clear `drawn = null` inside `createPill()` before `box.replaceChildren(pill)` and commit `drawn = key` only after the pill and its action buttons have been appended (combining cleanly with Finding 3's normalized launcher key):
```diff
--- a/lib/queue-ui.js
+++ b/lib/queue-ui.js
@@ -92,13 +92,6 @@
 
-    // A click counts only when the button it was pressed on is still there on release, so the
-    // buttons are replaced only when `data` differs from what the pill was last drawn from.
-    function alreadyDrawn(data) {
-      var next = JSON.stringify(data);
-      if (next === drawn) return true;
-      drawn = next;
-      return false;
-    }
-
     function setSubtitle(subtitle, warning) {
       var sub = box.querySelector('.q-sub');
       if (sub.textContent !== subtitle) sub.textContent = subtitle;
@@ -114,6 +107,7 @@
         '<div class="q-text"><span class="q-title"></span><span class="q-sub"></span></div>';
       var heading = pill.querySelector('.q-title');
       heading.title = heading.textContent = title;
+      drawn = null;
       box.replaceChildren(pill);
       setSubtitle(subtitle, warning);
       return pill;
@@ -135,7 +129,8 @@
 
     function renderContentListLauncher(info) {
       ensureMounted(false);
-      if (alreadyDrawn(['list', info])) return;
       if (info.collecting) {
+        var collectingKey = JSON.stringify(['list', 'collecting', info.pagesCollected, info.queuedEligible]);
+        if (collectingKey === drawn) return;
         var collecting = createPill('Collecting page ' + info.pagesCollected + ' · ' + info.queuedEligible + ' eligible',
           'Skipping videos under 8 minutes.');
@@ -150,12 +145,15 @@
         cActions.appendChild(stopBtn);
         appendDismissButton(cActions);
         collecting.appendChild(cActions);
+        drawn = collectingKey;
         return;
       }
 
       var selectedCount = info.selectedCount || 0;
       var eligibleVisible = info.eligibleVisibleCount || 0;
       var queuedEligible = info.queuedEligible || 0;
+      var listKey = JSON.stringify(['list', selectedCount, eligibleVisible, queuedEligible, !!info.hasActiveQueue, !!info.hasNextPage, info.statusNote || '']);
+      if (listKey === drawn) return;
@@ -220,6 +218,7 @@
 
       appendDismissButton(actions);
       pill.appendChild(actions);
+      drawn = listKey;
     }
 
     function renderActiveQueueBar(queue, context) {
@@ -239,8 +238,9 @@
       var nextText = summary.remaining > 1 ? 'Next Video' : 'Finish Queue';
       skipReason = context.ineligibleReason;
-      // With videoId, a press begun on one video never acts on the next one.
-      if (alreadyDrawn(['bar', current.videoId, titleText, nextText])) {
+      var barKey = JSON.stringify(['bar', current.videoId, titleText, nextText]);
+      if (barKey === drawn) {
         setSubtitle(subText, skipReason);
         return;
       }
@@ -276,6 +276,7 @@
       actions.appendChild(closeBtn);
 
       pill.appendChild(actions);
+      drawn = barKey;
     }
```
**Remediation brief**
- **Design intent:** `drawn` must only be committed after the pill DOM and its action buttons are completely constructed in `box`, and cleared right before `box.replaceChildren(pill)` mutates `box`. If input validation or DOM construction throws, `drawn` never records an unrendered state and never falsely matches a previous complete pill after `box` was partially replaced.
- **Full surface:** `lib/queue-ui.js:95-120` (`alreadyDrawn`, `createPill`), `lib/queue-ui.js:136-224` (`renderContentListLauncher`), `lib/queue-ui.js:226-281` (`renderActiveQueueBar`).
- **Must preserve:** Buttons remain identical on unchanged re-renders of both launcher and bar; `setSubtitle()` still updates `.q-sub` in place when only `editorOpen` or `ineligibleReason` changes on the video bar; `skipReason` still updates before the early return so `Skip` passes the latest reason; switching videos always replaces buttons via `current.videoId` in `barKey`. Pinned by `node --test tests/queue-launcher.test.js`.
- **Do not touch:** `setSubtitle()` (`lib/queue-ui.js:102-106`), `appendDismissButton()` (`lib/queue-ui.js:122-134`), and `content.js` callers (verified in Attacks 6, 7, 8, 10).
- **Proof:** `node docs/reviews/yt-ad-optimizer-65/repro/null-info-poisons-cache.js` (currently fails with `AssertionError: Missing expected exception (TypeError)` on the second call; must exit 0 after the fix).

### 3. `renderContentListLauncher()` cache key depends on `info`'s property insertion order — LOW
- **Location:** `lib/queue-ui.js:136-138`
- **Attribution:** Introduced — `if (alreadyDrawn(['list', info])) return;` was introduced by `6665126` (`yt-ad-optimizer#65 Keep the Guided Queue buttons in place when nothing changed`).
- **Real-world trigger:** Manufactured caller input — both production call sites (`content.js:341`, `content.js:467`) construct fresh object literals with fixed property order, so keys never reorder in `content.js` today. LOW (no current user path; upgrade to MEDIUM if a caller builds `info` from storage or merges properties dynamically).
**Evidence** —
```js
    function renderContentListLauncher(info) {
      ensureMounted(false);
      if (alreadyDrawn(['list', info])) return;
```
**Failure mode** — Calling `renderContentListLauncher()` twice with equivalent values in different property order (`{ selectedCount: 0, eligibleVisibleCount: 3, ... }` then `{ ..., eligibleVisibleCount: 3, selectedCount: 0 }`) produces distinct `JSON.stringify` strings, misses the cache, and replaces every button in the launcher even though nothing shown changed.
**Recommended fix** — Key the launcher on a fixed-order tuple of the exact normalized fields `renderContentListLauncher()` reads (shown in the unified diff under Finding 2: `['list', 'collecting', info.pagesCollected, info.queuedEligible]` when collecting, and `['list', selectedCount, eligibleVisible, queuedEligible, !!info.hasActiveQueue, !!info.hasNextPage, info.statusNote || '']` when idle). Note: if `info.pagesCollected` or `info.queuedEligible` could be `undefined` vs `null` while collecting, key on `'Collecting page ' + info.pagesCollected + ' · ' + info.queuedEligible + ' eligible'` directly so `JSON.stringify` cannot conflate them.
**Remediation brief**
- **Design intent:** Mirror `renderActiveQueueBar()` (`lib/queue-ui.js:243`), which keys on an explicit ordered tuple of the values it renders rather than serializing a raw caller object. That makes button preservation independent of property insertion order, omitted default fields (`0`/`false`/`''`), and unrelated extra properties.
- **Full surface:** `lib/queue-ui.js:136-224` (`renderContentListLauncher`). Every field read from `info` in that function is `collecting`, `pagesCollected`, `queuedEligible`, `selectedCount`, `eligibleVisibleCount`, `hasActiveQueue`, `hasNextPage`, and `statusNote`.
- **Must preserve:** Every launcher state change still rebuilds the pill (`selectedCount`, `eligibleVisibleCount`, `hasActiveQueue`, `queuedEligible`, `hasNextPage`, `statusNote`, `collecting`, and `pagesCollected`/`queuedEligible` while collecting), and unchanged state preserves all buttons. Pinned by `tests/queue-launcher.test.js` (`Guided Queue pill after a page change`).
- **Do not touch:** `content.js:341-346` and `content.js:467-474` (their object shapes already supply all fields cleanly; verified in Attacks 7, 8).
- **Proof:** `node docs/reviews/yt-ad-optimizer-65/repro/launcher-key-order.js` (currently fails with `AssertionError: + Add page was replaced on a key-order-only change`; must exit 0 after the fix).

## Reviewed and Dismissed
- held: Attack 4 — `JSON.stringify(['bar', current.videoId, titleText, nextText])` prevented delimiter-crafted `videoId`/`title` collisions (replacing all buttons between `vid='a","b', title='c'` and `vid='a', title='b","c'`) and updated `Next Video` / `Finish Queue` across `remaining` transitions `2 → 1 → 0 → 2`.
- held: Attack 5 — SPA transitions from Content list launcher to overlapping video bar (`top: 12px`, `bottom: auto`) and back to launcher without `hide()` rebuilt each pill accurately and reset positioning to `top: auto`, `bottom: 16px`.
- held: Attack 6 — Video bar second-line transitions (`editorOpen` toggle, `ineligibleReason` appearing, changing between reasons, clearing via `''`, `null`, and omitted `context`) kept the exact button nodes, toggled `.warn`, and passed the latest `skipReason` (or `'Skipped by user'`) to `callbacks.onSkip`.
- held: Attack 7 — Overlapping deferred `chrome.storage.local.get` reads in `content.js` preserved video bar buttons across unchanged mutations, replaced all buttons on SPA switch to a same-titled second video, and kept the new video's buttons when an earlier in-flight read completed late.
- held: Attack 8 — Differential oracle comparing `$BASE` (`88073ec`) and HEAD across 19 launcher and video bar transitions (idle, selected, active queue, status note, collecting, zero eligible, light theme, detached remount, editor open/closed, overlap, ineligible reason, video switch, inactive hide/remount) produced byte-identical DOM state and button callback arguments at every step.
- held: Attack 9 — Mutating the same `info` object reference in place (`info.selectedCount = 2`) between `renderContentListLauncher()` calls triggered a rebuild because `drawn` stores a serialized string rather than aliasing `info`.
- held: Attack 10 — `setSubtitle()` performed zero writes to `.q-sub.textContent` across repeated unchanged `renderActiveQueueBar()` calls (verified with a setter counter).
- held: Attack 11 — `hide()` followed by an identical re-render remounted and drew all buttons, and two `createQueueUI()` instances in the same realm kept isolated `drawn` and `skipReason` state.
- held: Attack 12 — External queue deletion in `content.js` hid the pill, and starting a new queue with the exact same video remounted and redrew the bar cleanly.

## Verdict
**Ready with follow-ups** — 0 CRITICAL, 0 HIGH, 0 MEDIUM, 3 LOW. Zero merge blockers: all three proven breaks are LOW with no real-world user path through `content.js` and can be taken as follow-ups.
