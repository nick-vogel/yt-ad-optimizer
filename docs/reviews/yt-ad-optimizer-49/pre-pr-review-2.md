# Pre-PR review: yt-ad-optimizer#49 Check for the scripts right after the popup loads them (adversarial)

**Branch:** `yt-ad-optimizer-49-no-wait-after-loading` vs `main` (merge-base `08f78ec327ce4cab28d930004d7b975635dc6a0c`, `yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46)`)
**Reviewed at:** HEAD `e4540513cec42a98e65e81a6eeee229265bf7b73` (`yt-ad-optimizer#49 pre-PR review 1`), clean working tree, 3 files total (`popup.js`, `tests/popup.test.js`, `docs/reviews/yt-ad-optimizer-49/pre-pr-review-1.md`), +110 / -10 (+56 / -10 in code and tests)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#49` ("Check for the scripts right after the popup loads them")
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` | Passed (146/146) |
| Attack 1: `main` resolves before `isolated` | Executed `popup.js` in `mktemp -d` harness resolving `MAIN` before `ISOLATED` | **Held** |
| Attack 2: All 3 post-load checks fail | Executed `popup.js` with `answersPing: () => false` through all retries | **Held** |
| Attack 3: Boundary pings (#3 pre-load, #6 post-load) | Executed `popup.js` with `answersPing: (n) => n === 3` and `n === 6` | **Held** |
| Attack 4: `isolated` injection rejects (both orders with `main` rejecting) | Executed `popup.js` rejecting `isolated` before and after `main` rejects, monitoring `unhandledRejection` | **Held** |
| Attack 5: `main` injection rejects while `isolated` resolves | Executed `popup.js` rejecting `main` before and after `isolated` resolves | **Held** |
| Attack 6: `checkReady` fails right after immediate post-load ping #4 | Executed `popup.js` returning `chrome.runtime.lastError` on `checkReady` | **Held** |
| Attack 7: Real `content.js` + `page-bridge.js` + `popup.js` at 0 ms post-inject | Executed real 11 isolated scripts + `page-bridge.js` over an orphaned incumbent with delayed `loadStoredSettings` and immediate `ping`/`checkReady`/`preview` | **Held** |
| Attack 8: Early `status` broadcasts during pending load and retries | Executed `popup.js` receiving `status` from another tab and own tab mid-flow | **Held** |
| Attack 9: Exact timer delay audit | Recorded every `setTimeout` delay across pre-load and post-load paths | **Held** |
| Attack 10: Content list tab open before install/update | Executed `popup.js` on a Studio Content list URL after 3 failed pre-load pings | **Held** |
| Attack 11: Red-on-`$BASE` check for new `tests/popup.test.js` cases | Extracted `$BASE:popup.js` via `git show` into `mktemp -d` and ran both new test assertions against `$BASE` | **Held** |
| Attack 12: Asynchronous IPC callbacks (`sendMessage`/`query`/`storage.get`) | Executed `popup.js` with `setImmediate`-deferred Chrome callbacks for `passOn = 4` and `passOn = 5` | **Held** |
| Attack 13: Single-injection guard, missing `chrome.scripting`, non-Studio tabs | Code trace of `popup.js:772-820` | **Cleared** |
| Attack 14: Removed constant callers and browser `executeScript` contract | Repo-wide `git grep` for `POST_INJECT` / `400` and Chrome/Firefox MV3 `scripting.executeScript` docs | **Cleared** |

**Overall:** Removing the 400 ms post-injection wait in `tryReinjectThenPing` holds across all 12 executed adversarial checks and 2 cleared checks. Both immediate post-load connection and retry recovery work without extra timers, unhandled rejections, or duplicate script loads, and all 3 pre-load retries for still-loading tabs remain intact.

## Confirmed Issues
None.

## Reviewed and Dismissed
- held: Attack 1 (`main` resolves before `isolated`) — ran `popup.js` resolving `MAIN` first; ping count stayed at 3 until `ISOLATED` resolved, then ping #4 fired immediately with no post-inject delay timer (only the 80 ms preview debounce after connecting) and status became `Editor open`.
- held: Attack 2 (all 3 post-load checks fail) — ran `popup.js` with every ping failing; sent exactly 6 pings total (3 pre-load, 3 post-load with `[300, 300]` retry gaps), kept script loads at 2 (no second injection), and transitioned from `Checking...` to `Editor closed` with `#offline` visible.
- held: Attack 3 (boundary pings #3 pre-load and #6 post-load) — ran `popup.js` answering only ping #3 (connected with 0 script loads and `[300, 300]` pre-load gaps) and answering only ping #6 (loaded once, stayed `Checking...` across pings #4 and #5, connected on ping #6).
- held: Attack 4 (`isolated` rejects with `main` rejecting before or after) — ran both rejection orders in `popup.js` with a Node `unhandledRejection` listener; produced 0 unhandled rejections, 0 post-load pings (`pings.length === 3`), and transitioned to `Editor closed`.
- held: Attack 5 (`main` rejects while `isolated` resolves) — ran both completion orders with `main` rejecting; because `main` attaches `.catch(function () {})`, `isolated.then(() => main)` still resolved, ping #4 fired immediately with 0 unhandled rejections, and status reached `Editor open`.
- held: Attack 6 (`checkReady` fails after immediate post-load ping #4) — ran `popup.js` failing `checkReady` with `chrome.runtime.lastError`; transitioned cleanly to `Editor closed` with `title === 'Communication error'` and no second script load.
- held: Attack 7 (real `content.js` + `page-bridge.js` + `popup.js` at 0 ms post-inject over an orphaned incumbent) — injected the real 11 isolated scripts and `page-bridge.js` into a Studio editor DOM containing a dead incumbent (`__midRollAlive: () => false`) and stale host element, with `content.js`'s `loadStoredSettings` held pending; immediate ping #4, `checkReady` (via live `ytadopt-request-v2`/`ytadopt-response-v2` bridge), and `preview` (`additions=19`, `#apply` enabled) all succeeded at 0 ms, the stale host was removed, and the subsequent `loadStoredSettings` + 450 ms `scheduleStatusBroadcast` + embedded bar mount left popup state consistent.
- held: Attack 8 (early `status` broadcasts during pending load and retries) — ran `popup.js` receiving `status` from another tab (`id: 8`, ignored; status stayed `Checking...`) while `main` was pending, and from its own tab (`id: 7`) between ping #4 and ping #5; state stayed consistent and `loads.length` stayed at 2.
- held: Attack 9 (exact timer delay audit) — recorded every `setTimeout` delay during open, 3 failed pre-load pings, injection, and immediate ping #4 success; delays were `[300, 300, 80]`, confirming no 400 ms or 0 ms post-inject timer exists and the pre-load 300 ms retry cadence is unchanged.
- held: Attack 10 (Content list tab open before install/update) — ran `popup.js` on `https://studio.youtube.com/channel/UC123/videos/upload` with `checkReady` returning `ready: false`; connected immediately on ping #4 and displayed `Content list` with `#openQueue` visible and `#openStudio` hidden.
- held: Attack 11 (differential red-on-`$BASE` check for new `tests/popup.test.js` cases) — ran both new test assertions against `git show 08f78ec:popup.js`; both failed on `$BASE` (`pings.length === 3` instead of `4`, with a 400 ms timer still queued) and pass on `HEAD`.
- held: Attack 12 (asynchronous IPC callbacks) — ran `popup.js` with `setImmediate`-deferred `tabs.query`, `storage.sync.get`, and `tabs.sendMessage` callbacks for both immediate post-load success (`passOn = 4`, delays `[300, 300, 80]`) and retry success (`passOn = 5`, delays `[300, 300, 300, 80]`, `loads.length === 2`).
- cleared: `popup.js:773-777,813` — `pingContentScript` returns early on non-Studio tabs before pinging; `tryReinjectThenPing` checks `injectedOnce || !isOnStudioTab || !chrome.scripting || !chrome.scripting.executeScript` and sets `injectedOnce = true` synchronously before calling `executeScript`, and `pingContentScript` is only invoked once at popup startup (`popup.js:1064`), so neither double injection nor missing-API crashes can occur.
- cleared: `popup.js:44-47,801-808` — `POST_INJECT_WAIT_MS` was a private IIFE constant with zero remaining references in code, tests, or docs (`git grep` confirmed), and Chrome MV3 and Firefox 128+ MV3 both resolve `scripting.executeScript` only after all files in `files` have finished executing sequentially, by which point `content.js` and `page-bridge.js` have synchronously registered their message and DOM event listeners.

## Verdict
**No proven break** — 0 breaks across all severities (0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW). All 12 executed adversarial checks and 2 cleared checks held, and the full 146-test suite passes. Ready to proceed with the PR.
