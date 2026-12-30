# Pre-PR review: yt-ad-optimizer#59 Load the scripts sooner on a finished tab (adversarial)

**Branch:** `yt-ad-optimizer-59-load-scripts-sooner` vs `main` (merge-base `1d14305` `yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53)`)
**Reviewed at:** HEAD `3b211a4` (`yt-ad-optimizer#59 pre-PR review 1`), 0 files with uncommitted changes, 3 files total (`popup.js`, `tests/popup.test.js`, `docs/reviews/yt-ad-optimizer-59/pre-pr-review-1.md`), +81 / -3
**Reviewed against:** `nick-vogel/yt-ad-optimizer#59` (no repo `AGENTS.md`, `CLAUDE.md`, or `.claude/rules/` present; `tabs.Tab.status` and `run_at: "document_idle"` grounded in Chrome Extensions and MDN WebExtensions docs)
**Date:** 2026-12-30
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Full test suite at HEAD | `node --test tests/*.test.js` | Passed: 154/154 tests across 32 suites (including `tests/popup.test.js`, `tests/manifest.test.js`, `tests/package.test.js`) |
| Attack 1: Non-exact `tab.status` edge inputs (`popup.js:818`) | Executed Node vm harness against `popup.js` + `popup.html` with `'loading'`, `'unloaded'`, `'COMPLETE'`, `'complete '`, `' complete'`, `''`, `null`, `undefined`, `true`, `false`, `1`, `0`, `{ toString: () => 'complete' }`, and omitted `status` key | Held: every non-exact value ran 3 pre-load pings, two 300 ms timers, and 2 `executeScript` calls (`ISOLATED` + `MAIN`) |
| Attack 2: Non-Studio, missing URL, or empty tabs with `status: 'complete'` (`popup.js:812-818`) | Executed Node vm harness with YouTube watch URL, `chrome://extensions`, missing `url`, `[]`, and `null` tabs | Held: 0 pings, 0 timers, 0 `executeScript` calls, status set to `Not on Studio` |
| Attack 3: `'complete'` Studio tab with live scripts (`popup.js:818-820`) | Executed Node vm harness answering ping #1 with `{ alive: true }` (steady-state Chrome and Firefox) | Held: 1 ping, 0 retry timers, 0 `executeScript` calls, status `Editor open` |
| Attack 4: Malformed/falsy ping responses without `lastError` on `'complete'` tab (`popup.js:733-736, 818-822`) | Executed Node vm harness returning `undefined`, `null`, `{}`, `{ alive: false }`, `{ alive: 0 }`, `{ alive: '' }` with `lastError: null` | Held: each treated as failed check, 1 ping, 0 pre-load timers, single injection (`ISOLATED` + `MAIN`) |
| Attack 5: Async `sendMessage` and out-of-order `executeScript` resolution (`popup.js:798-822`) | Executed Node vm harness with `setImmediate`-delayed `sendMessage`, resolving `MAIN` before `ISOLATED` and `ISOLATED` before `MAIN`, succeeding on post-load ping #1, #2, or #3 | Held: 1 pre-load ping with 0 pre-load timers, waited for both worlds, connected on post-load attempt 1/2/3 with exactly 2 `executeScript` calls total |
| Attack 6: Double-injection race with manifest `document_idle` (`popup.js:779-801`, `content.js:10-15`, `page-bridge.js:6-9`) | Executed all 11 isolated scripts twice in one vm world and `page-bridge.js` twice in one MAIN world | Held: no syntax or runtime error, single `onMessage` listener and single `ytadopt-request-v2` listener, ping answered `{ alive: true }` |
| Attack 7: Loading tab connects on ping #2 or #3 (`popup.js:818-822`) | Executed Node vm harness with `status: 'loading'` answering ping on attempt 2 or 3 | Held: connected without calling `executeScript` (`loads.length === 0`), preserved 300 ms retry gaps |
| Attack 8: `executeScript` rejections and missing `chrome.scripting` on `'complete'` tab (`popup.js:773-808`) | Executed Node vm harness for `ISOLATED` rejection, `MAIN` rejection with `ISOLATED` success, both rejecting, and absent `chrome.scripting` (monitoring `unhandledRejection`) | Held: zero unhandled rejections; `ISOLATED` rejection or absent `chrome.scripting` renders `Editor closed`; `MAIN` rejection still runs post-load pings and connects |
| Attack 9: Post-load failures and `checkReady` error on `'complete'` tabs (`popup.js:760-769, 801-805`) | Executed Node vm harness on video and Content list URLs with all pings failing, and with `checkReady` returning `lastError` | Held: stopped at 1+3=4 pings and 2 `executeScript` calls (no second injection), rendered `Editor closed` / `Content list` / `Communication error` |
| Attack 10: `chrome.storage` unavailable on `'complete'` tab (`popup.js:334-340, 1066`) | Executed Node vm harness with `chrome.storage` undefined | Held: fell through synchronously to `pingContentScript`, 1 pre-load ping, 0 timers, single injection |
| Attack 11: Exact timer schedule on `'complete'` vs `'loading'` (`popup.js:802, 818`) | Executed Node vm harness recording every `setTimeout` delay before and after `executeScript` | Held: `'complete'` scheduled `[]` pre-load and `[300, 300]` post-load (4 pings); `'loading'` scheduled `[300, 300]` pre-load and `[300, 300]` post-load (6 pings) |
| Attack 12: Manifest permissions and caller contract (`manifest.json:5-6`, `popup.js:802, 818`, `tests/popup.test.js`) | Executed Node assertion on `manifest.json` and `git grep` over all callers of `pingContentScript`, `pingWithRetries`, `tryReinjectThenPing`, and `openPopup` | Held: permissions unchanged (`['activeTab', 'scripting', 'storage']`, no `tabs`), host permissions unchanged, post-load `PING_ATTEMPTS` and all existing callers preserved |

**Overall:** Every acceptance criterion and constraint in `nick-vogel/yt-ad-optimizer#59` held across 12 executed adversarial attacks covering edge `tab.status` values, non-Studio tabs, async messaging, out-of-order and duplicate script injection, `executeScript` failures, timer schedules, and manifest permissions. No defect was proved against `HEAD` (`3b211a4`). The branch is ready to merge with no adversarial blockers.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: Attack 1 (edge inputs on `tab.status`): ran `popup.js` with 14 non-exact `tab.status` values (`'loading'`, `'unloaded'`, `'COMPLETE'`, `'complete '`, `' complete'`, `''`, `null`, `undefined`, booleans, numbers, custom `toString`, and omitted `status` key); strict equality at `popup.js:818` kept 3 pre-load pings and two 300 ms timers for every one.
- held: Attack 2 (non-Studio or missing active tab with `status: 'complete'`): ran `popup.js` with non-Studio URLs, missing `url`, `[]`, and `null` tabs; `queryActiveTab` and the `!isOnStudioTab` guard at `popup.js:812` prevented any pings or `executeScript` calls.
- held: Attack 3 (already-live scripts on a `'complete'` tab): ran `popup.js` with ping #1 returning `{ alive: true }`; connected immediately with 0 retry timers and 0 `executeScript` calls, leaving normal Chrome and Firefox behavior unchanged.
- held: Attack 4 (malformed/falsy ping responses without `lastError` on a `'complete'` tab): ran `popup.js` returning `undefined`, `null`, `{}`, `{ alive: false }`, `{ alive: 0 }`, and `{ alive: '' }`; `pingOnce` treated each as failed and triggered one re-injection after 1 check.
- held: Attack 5 (async `sendMessage` and out-of-order `executeScript` resolution on a `'complete'` tab): ran `popup.js` with `setImmediate`-delayed `sendMessage` and both `MAIN`-first and `ISOLATED`-first resolution across post-load successes on attempts 1, 2, and 3; waited for both worlds, ran 1 pre-load ping with 0 pre-load timers, and injected once.
- held: Attack 6 (double-injection race with manifest `document_idle`): executed all 11 isolated scripts twice in one vm world and `page-bridge.js` twice in one MAIN world; every file is IIFE-wrapped or safe to re-assign, `content.js` deferred via `window.__midRollAlive`, and `page-bridge.js` replaced its listener without stacking.
- held: Attack 7 (loading tab connecting on ping #2 or #3): ran `popup.js` with `status: 'loading'` succeeding on attempt 2 or 3; connected without calling `executeScript` and preserved 300 ms gaps between checks.
- held: Attack 8 (`executeScript` failures and missing `chrome.scripting` on a `'complete'` tab): ran `popup.js` with `ISOLATED` rejecting, `MAIN` rejecting, both rejecting, and `chrome.scripting` absent; no unhandled promise rejections occurred, `ISOLATED`/missing failures rendered `Editor closed`, and a `MAIN`-only rejection still ran post-load pings and connected.
- held: Attack 9 (post-load ping exhaustion and `checkReady` failure on `'complete'` tabs): ran `popup.js` on video and Content list URLs with all pings failing and with `checkReady` failing; stopped at 4 total pings (1 pre-load + 3 post-load), never injected a second time, and rendered the expected offline status.
- held: Attack 10 (`chrome.storage` absent on a `'complete'` tab): ran `popup.js` with `chrome.storage` undefined; `loadSettings` fell through synchronously to `pingContentScript` and triggered single-check injection cleanly.
- held: Attack 11 (exact pre-load and post-load timer schedule): recorded `setTimeout` delays in `popup.js`; `'complete'` scheduled zero pre-load timers (`[]`) and `[300, 300]` post-load, while `'loading'` scheduled `[300, 300]` pre-load and `[300, 300]` post-load.
- held: Attack 12 (manifest permissions and caller contract): verified `manifest.json` added no `tabs` permission and kept `['activeTab', 'scripting', 'storage']` plus `https://studio.youtube.com/*`, `tryReinjectThenPing` kept `PING_ATTEMPTS` (3) post-load, and all 154 tests in `tests/*.test.js` passed.

## Verdict

No proven break. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. Ready to merge from the adversarial gate.
