# Pre-PR review: yt-ad-optimizer#49 Check for the scripts right after the popup loads them

**Branch:** `yt-ad-optimizer-49-no-wait-after-loading` vs `origin/main` (merge-base `08f78ec` — yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46))
**Reviewed at:** HEAD `bfbcba5` (yt-ad-optimizer#49 Check for the scripts as soon as the popup has loaded them), clean working tree (0 uncommitted files, 0 untracked files), 2 files total, +56 / −10 (`popup.js`, `tests/popup.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#49`, commit `bfbcba5`, `content.js`, `page-bridge.js`, `manifest.json`, `popup.html`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 146/146 pass across 12 test files (31 suites), 0 fail, 0 skipped (2.1 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Em-dash check in diff | `git diff 08f78ec \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Phase 4.5 tautology oracle | Extracted `$BASE` (`08f78ec`) via `git archive` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules), copied `tests/popup.test.js` into place, and ran `node --test tests/popup.test.js` | 2/2 new tests failed with real `AssertionError` (`3 !== 4`) against `$BASE` and 8/8 existing tests passed; 0 base-green new tests, 0 removal tests, 0 copy tests |
| Edge-case probes on `tryReinjectThenPing` | Executed real `popup.js` + `popup.html` in `tests/helpers/fake-dom.js` across 6 scenarios (3rd pre-load ping succeeds, `MAIN` resolves before `ISOLATED`, `MAIN` rejects, `ISOLATED` rejects, all 6 pings fail, 6th ping succeeds) | All 6 passed cleanly: 3 pre-load pings kept with 300 ms gaps and 0 loads when 3rd succeeds; waits for both worlds in either order; `MAIN` rejection still pings; `ISOLATED` rejection goes offline (`Editor closed`) with 0 post-load pings; all 6 failures stop at 6 pings and 2 loads (`Editor closed`) |
| Startup-race & WebExtensions API check | Traced `content.js` (`onMessage`, `ytadopt-response-v2`, `checkReadiness`, `loadQueueForPage`, `handlePreview`) and `page-bridge.js` (`ytadopt-request-v2`), plus verified `scripting.executeScript` promise resolution timing against Chrome Extensions (`developer.chrome.com`) and MDN WebExtensions (`developer.mozilla.org`) docs | Both scripts register their listeners synchronously before returning, `scripting.executeScript` resolves after synchronous script execution completes, and immediate `ping`/`checkReady`/`getQueue`/`preview` handlers do not depend on `content.js`'s async `loadStoredSettings` |
| Whole-surface search | `git grep -n -E 'POST_INJECT\|executeScript\|tryReinject\|pingContentScript\|pingWithRetries'` across repo | `popup.js` is the only injection and post-load-ping surface; `popup.js:780-798` file list matches `manifest.json` |
| Live browser / YouTube Studio manual pass | not run | No live Chromium/Firefox or YouTube Studio session available in this environment (Needs Further Investigation A) |

**Overall:** Every requirement in `nick-vogel/yt-ad-optimizer#49` holds: `popup.js` removes the fixed 400 ms `POST_INJECT_WAIT_MS` delay so the first post-load ping fires immediately after both the `ISOLATED` and `MAIN` injections finish, keeps the three 300 ms pre-load checks intact, keeps the three 300 ms post-load retries intact, and loads the scripts at most once per popup. Both new tests in `tests/popup.test.js` fail with real assertion errors on `$BASE` (`08f78ec`) and pass at `HEAD` (`bfbcba5`). Zero CRITICAL, HIGH, or MEDIUM defects were found; the only confirmed item is a LOW aggregated comment-hygiene note for the missing sandbox-limits comment in `tests/popup.test.js`, so the branch is ready to open a PR as-is.

## Confirmed Issues

### 1. Comment hygiene — LOW (aggregated)
- `tests/popup.test.js:3-4` — `// Runs the real popup.html markup and popup.js with chrome stubs. The popup is open on tab 7, on a` / `// 20-minute video with the mid-roll editor open.` → add a short limits sentence matching `tests/queue-launcher.test.js:6-7` noting that real Chrome/Firefox `chrome.scripting.executeScript` completion and listener readiness on an already-open Studio tab after install/update, real multi-tab `sender.tab` routing, popup lifecycle, and native `<input type="number">` editing are left to a manual browser pass (`tests-state-a-rule`; pre-existing at `08f78ec`, widened by `#49` adding stubbed `chrome.scripting.executeScript` tests).

## Needs Further Investigation

### A. Live browser verification in Chrome and Firefox on an already-open Studio tab — manual browser pass
- **What remains unverified:** `tests/popup.test.js` stubs `chrome.scripting.executeScript` and `chrome.tabs.sendMessage` in Node (`tests/helpers/fake-dom.js`), so it cannot observe real browser injection-to-messaging timing. Confirm in Chrome and Firefox:
  1. Open a YouTube Studio video mid-roll editor tab, reload/update the extension without refreshing the Studio tab, and open the popup.
  2. Confirm the popup connects promptly once the scripts load (no 400 ms stall) and displays the live preview/controls cleanly.

## Reviewed and Dismissed
- **1. Immediate post-injection startup race in `content.js` (`checkReady`, `getQueue`, `preview` arriving without the old 400 ms delay)** — Traced `content.js:609, 1040-1042, 1240-1280` and `page-bridge.js:465-466`: `chrome.runtime.onMessage` and both `ytadopt-request-v2`/`ytadopt-response-v2` listeners register synchronously before `executeScript` resolves; `checkReadiness()` uses `findActivePanel()` and `callBridge('snapshot')`, `getQueue` reads `chrome.storage.local`, and `preview` uses `msg.config` from the popup, so none depend on `content.js`'s async `loadStoredSettings`.
- **2. `popup.js:779-808` (`isolated` vs `main` completion order and rejection handling)** — Verified by execution probe across all orders and failure modes: `MAIN` finishing before `ISOLATED` still waits for `ISOLATED`; `MAIN` rejecting is caught by its own `.catch()` and still pings `ISOLATED`; `ISOLATED` rejecting jumps to the outer `.catch()` and renders `Editor closed` with 0 post-load pings; all 6 pings failing stops at 6 pings and 2 script loads (`Editor closed`).
- **3. `popup.js:59, 773, 777` (`injectedOnce` guard having only one caller in `popup.js`)** — Intentionally retained to uphold `#49` ("The scripts are still loaded at most once per popup") and guard against any future second caller of `tryReinjectThenPing`.
- **4. `tests/popup.test.js:95` (`// Lets the promise callbacks run. The popup's own timers run only in settle().`)** — Load-bearing under `comments-must-be-load-bearing`: clarifies why `setImmediate` flushes promise callbacks without advancing the popup's stubbed `setTimeout` queue.
- **5. `tests/popup.test.js:98-129` (whether either new test is a removal test)** — Neither asserts only an absence; both assert the live startup, coordination, and retry protocol outcomes (`pings.length`, `loads.length`, and `status` transitions) and fail with `AssertionError` (`3 !== 4`) against `$BASE`.

## Minor / nits
- `tests/popup.test.js:98-129`: The new suite tests `ISOLATED`-then-`MAIN` resolution and retry-on-5th-ping, leaving `MAIN`-before-`ISOLATED`, `MAIN` rejection, `ISOLATED` rejection, and all-6-pings-fail without dedicated tests (all pre-existing branches in `tryReinjectThenPing`, verified separately via execution probe).

## Test quality
tests added: 2 · green against `$BASE` (assert nothing new): 0 · tautology shapes found: 0 · removal tests found: 0 · copy tests found: 0. Both new tests in `tests/popup.test.js` failed with real `AssertionError` (`3 !== 4`) against `$BASE` (`08f78ec`) and pass at `HEAD` (`bfbcba5`). The only test-quality hygiene item is adding the missing file-top sandbox-limits note in `tests/popup.test.js:3-4` (Finding 1).

## Before opening the PR
- **CI readiness:** Green — both CI checks (`node --check` on every tracked `.js` file and `node --test tests/*.test.js` with 146/146 passing) succeed cleanly.
- **Commit hygiene:** Working tree is clean (only this review doc will be untracked until committed); commit `bfbcba5` is tightly scoped to `#49`.
- **Likely reviewer asks:** Manual browser confirmation of the already-open Studio tab install/update flow in Chrome and Firefox (Needs Further Investigation A).

## Verdict
**Ready to open a PR as-is.** Zero CRITICAL, HIGH, or MEDIUM findings block opening the PR. Finding 1 (**Comment hygiene — LOW, aggregated**) is optional to clean up before opening or skip. Complete the manual browser pass in Needs Further Investigation A before releasing.
