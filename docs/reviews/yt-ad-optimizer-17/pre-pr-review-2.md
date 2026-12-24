# Pre-PR review: yt-ad-optimizer `fix/queue-launcher-opt-in`

**Branch:** `fix/queue-launcher-opt-in` vs `main` (merge-base `3af91c2` — Use a 1-frame start offset so start placements survive Studio Save (#16))
**Reviewed at:** HEAD `ab8448c` (Test the launcher end to end and fix two review findings), clean working tree (pre-existing untracked `dist/` and `docs/reviews/v2.5-pre-pr-review-*.md` left untouched and out of scope), 8 files total, +541 / −6
**Delta under review:** since `145b99b` (Open the Guided Queue launcher from the popup and make it closable — reviewed in `pre-pr-review-1.md`), 3 files changed (`content.js`, `popup.js`, `tests/queue-launcher.test.js`), +455 / −5
**Reviewed against:** inline spec from the requesting session (no GitHub issue), commits `145b99b` and `ab8448c`, `docs/reviews/fix/queue-launcher-opt-in/pre-pr-review-1.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-17
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 53/53 pass (9 suites, including 13 new tests in `tests/queue-launcher.test.js`) |
| Syntax check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `lib/*.js`, `tests/*.js` | all 20 files pass |
| Pass 1 repros | `node docs/reviews/fix/queue-launcher-opt-in/repro/repro-dismiss-race.js` and `repro-popup-disabled-on-content.js` | both pass (were red on `145b99b`) |
| Em-dashes in full diff | `git diff 3af91c2 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Storage, `statusReason`, and launcher surface grep | `grep -rnE` over `content.js`, `popup.js`, `popup.html`, `lib/`, `tests/` | zero browser storage reads/writes for launcher open state; `'Mid-roll editor is disabled for this video'` is the only `statusReason` matching `'disabled'`; all `renderContentListLauncher` callers guarded by `launcherGate.isOpen()` |
| Phase 4.5 tautology oracle vs `$BASE` (`3af91c2`) | Extracted `$BASE` scripts via `git show 3af91c2:<path>` into `mktemp -d` and ran `tests/queue-launcher.test.js` against them (full `$BASE` worktree not created per non-Claude runner rule) | 12/13 fail at `$BASE`; the 1 green test (`still reports a disabled mid-roll editor opened from the Content list`) is Pass 1 Finding 3's red-to-green regression proof |
| Phase 4.5 regression oracle vs `$LAST_REVIEWED` (`145b99b`) | Extracted `145b99b` scripts via `git show 145b99b:<path>` into `mktemp -d` and ran `tests/queue-launcher.test.js` against them | 2/13 fail by `AssertionError` — specifically the two regression tests for Pass 1 Findings 2 and 3 (`stays closed when a queue read that started before the x finishes after it` and `still reports a disabled mid-roll editor opened from the Content list`) |
| Phase 4.5 targeted mutation checks on HEAD | 9 single-defect mutations in `mktemp -d` (`gate_open`, `dismiss_collect`, `dismiss_main`, `dismiss_clears_queue`, `write_localStorage`, `off_content_list`, `clear_calls_dismiss`, `popup_open_no_close`, `popup_err_closes`) | 9/9 caught (red) by `tests/queue-launcher.test.js` |
| Live YouTube Studio browser test | not run | no live browser or Studio session available; real popup-to-tab IPC, Studio DOM/pagination, and Shadow DOM pill layout remain for a manual pass (Investigation A) |

**Overall:** Commit `ab8448c` cleanly resolves all three findings from `pre-pr-review-1.md` and introduces zero new defects. All four spec requirements hold in execution and are now pinned by real `vm`-sandbox tests covering `content.js`, `lib/queue.js`, `lib/queue-ui.js`, and `popup.js`, with every single targeted fault injection turning the suite red and remaining browser-only limits documented in the test file. The branch is ready to open a PR as-is, with a quick manual smoke test in live YouTube Studio recommended before release.

## Prior-review closure
All 3 findings from `pre-pr-review-1.md` are **fully fixed** (0 partially fixed, 0 untouched, 0 comment-only closures):
1. **Finding 1 (MEDIUM) — Fixed:** `tests/queue-launcher.test.js` runs the real `content.js`, `lib/queue.js`, `lib/queue-ui.js`, and `popup.js` in a Node `vm` sandbox (mirroring `tests/audio-analysis.test.js:150`). It verifies default-hidden load even with an active queue in `chrome.storage.local`, popup-triggered opening with zero writes to `chrome.storage.local`/`sync`/`localStorage`/`sessionStorage`, all four launcher states rendering an enabled `×` (`Close Guided Queue`) that invokes `onDismiss` without touching storage or deleting a started queue, the separate `Clear` button in the active-queue state, popup open and failure feedback, and documents the remaining live-browser verification limits at `tests/queue-launcher.test.js:6-7`. (Omitting a test for untouched `renderActiveQueueBar` is right: `lib/queue-ui.js:209-257` did not change on this branch, and adding a test for it would pass unchanged against `$BASE`, violating `tests-can-go-red`.)
2. **Finding 2 (LOW) — Fixed:** `content.js:449` re-checks `if (!launcherGate.isOpen() || !isOnContentListPage() || collectingPages) return;` at the top of the async `loadGuidedQueue` callback. Verified red→green by both `repro-dismiss-race.js` and `tests/queue-launcher.test.js:315-327`.
3. **Finding 3 (LOW) — Fixed:** `popup.js:625-636` checks `else if (disabled)` before `else if (isOnContentList)` in `renderOfflineView()`. Verified red→green by both `repro-popup-disabled-on-content.js` and `tests/queue-launcher.test.js:443-447`.

## Approach decisions
- **Testing browser-side extension modules in Node:** load the real scripts (`lib/queue.js`, `lib/queue-ui.js`, `content.js`, `popup.js`) via `vm.runInNewContext` with a lightweight DOM/`chrome` stub, mirroring `tests/audio-analysis.test.js:150`. State remaining browser-only limits (live Chrome/Firefox popup-to-tab IPC, Studio DOM/pagination, and pill CSS layout) at the top of the test file per `tests-state-a-rule`.

## Confirmed Issues
None.

## Needs Further Investigation

### A. Live YouTube Studio manual verification
Node `vm` harnesses proved the JS logic, DOM mutations, storage silence, and async race handling, but cannot exercise a live Chrome/Firefox session against YouTube Studio. Before releasing, verify once in a live browser:
1. Reloading and updating the extension on an already-open Studio Content list tab starts with no floating pill visible.
2. Opening the popup on the Content list shows **Open Guided Queue**, and clicking it mounts the pill and closes the popup.
3. With an active queue, all 5 buttons (`+ Add page`, `Collect all pages`, `Start (N)`, `Clear`, `×`) fit cleanly inside `.q-pill` (`max-width: min(620px, 100vw - 36px)` at `lib/queue-ui.js:42`) at normal desktop widths without awkward truncation.
4. Dismissing via `×` hides the pill while keeping an active queue intact when reopened, and the in-video active queue bar on a monetization page still dismisses via `×`.

## Reviewed and Dismissed
- Omission of a `renderActiveQueueBar` test in `tests/queue-launcher.test.js` — `lib/queue-ui.js:209-257` is untouched by this branch and explicitly out of scope per spec; adding a test for it would pass unchanged against `$BASE` (`3af91c2`), violating `tests-can-go-red`.
- `tests/queue-launcher.test.js:443` (`still reports a disabled mid-roll editor opened from the Content list`) passing against `$BASE` (`3af91c2`) — verified red against `145b99b` (Pass 1 Finding 3) and green on `ab8448c`, asserting preserved production behaviour; explicitly permitted under the `tautology-audit.md` carve-out for an earlier finding's red-to-green proof.
- Coexistence of `tests/queue.test.js:75-86` with `tests/queue-launcher.test.js` — `tests/queue.test.js` directly unit-tests the exported `Queue.createLauncherGate()` factory contract (explicitly listed under Must preserve in Pass 1 Finding 1), while `tests/queue-launcher.test.js` tests the cross-file `content.js` / `lib/queue-ui.js` / `popup.js` integration.
- `content.js:448` comment (`// The read is async: the launcher may have been closed, or the page left, meanwhile.`) — load-bearing why-comment explaining why line 449 re-checks three conditions already checked synchronously at lines 437–439 (`comments-must-be-load-bearing`).
- `content.js:463-483` (`refreshGuidedQueueUI` non-Content-list `loadGuidedQueue` callback) lacking an `!isOnContentListPage()` re-check — pre-existing code on `$BASE` for the in-video active queue bar, explicitly out of scope per spec and listed under Do not touch in Pass 1 Finding 2.
- `popup.js:625` `else if (disabled)` priority over `else if (isOnContentList)` — grepped every `setStatus(` and `reason:` across `content.js` and `popup.js`; `'Mid-roll editor is disabled for this video'` (`content.js:881`) is the only status reason containing `'disabled'`, so normal Content list pages always reach `else if (isOnContentList)`.
- `popup.js:920-929` `openQueue` failure branch — `tests/queue-launcher.test.js:436-441` verifies that when the content script returns `{ ok: false }`, the popup stays open and shows the recovery prompt in `#offlineBody`.

## Minor / nits
- **SPA navigation away from Content list keeps `launcherGate` open (`content.js:931-938`)** and **dismissing mid-collect before page 1 resolves still sets a status note (`content.js:347-349`)** — carried over unchanged from `pre-pr-review-1.md`; neither is a defect or blocks the PR.

## Test quality
tests added (branch total): 14 (1 in `tests/queue.test.js`, 13 in `tests/queue-launcher.test.js`) · green against `$BASE` (assert nothing new): 1 (`tests/queue-launcher.test.js:443` — valid red-to-green proof for Pass 1 Finding 3, confirmed red on `145b99b`) · tautology shapes found: 0. All 9 targeted fault-injection mutations across `content.js`, `lib/queue-ui.js`, and `popup.js` turned `tests/queue-launcher.test.js` red.

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes (53/53 across 9 suites); `node --check` passes on all 20 JS files.
- **Commit hygiene:** Working tree is clean aside from pre-existing untracked `dist/` and `docs/reviews/`. Keep `dist/` and review docs out of the PR unless explicitly intended.
- **Likely reviewer asks:** One live YouTube Studio smoke pass covering popup-to-tab open, 5-button pill fit, and in-place extension reload (Investigation A).

## Verdict
**Ready to open a PR as-is.** All 3 findings from `pre-pr-review-1.md` (1 MEDIUM, 2 LOW) are closed and verified red→green, and the delta introduces zero confirmed defects (0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW). Complete the quick live YouTube Studio manual check (Investigation A) before cutting a store release.
