# Pre-PR review: yt-ad-optimizer#45 Fix December 2026 audit bugs (adversarial re-check)

**Branch:** `yt-ad-optimizer-45-audit-bugs` vs `origin/main` (merge-base `97f663a862d83a493435f13e449683e871820945`, `yt-ad-optimizer#30 Reuse the waveform analysis while the audio and settings are unchanged and release 2.0.5 (#32)`)
**Reviewed at:** HEAD `708cb94795d34e597bb0a689f2e9725eda53f836` (`yt-ad-optimizer#45 pre-PR review 2: closure`), clean working tree, 22 files total, +2505 / -400
**Re-checking:** `docs/reviews/yt-ad-optimizer-45/pre-pr-review-2.md` (added at `b5324fc40132f7354166d1bdf56206653a070361`, `yt-ad-optimizer#45 pre-PR review 2`)
**Scope (fix commits):**
- `f877e0d3f8b4bb049b49c2b2ca47adda7d725640` (`yt-ad-optimizer#45 pre-PR review 2 finding 1: The old script no longer draws pins after an update`)
- `acebbcf3f1c53f590c0bf541951067ea0ff000cc` (`yt-ad-optimizer#45 pre-PR review 2 finding 2: Save the queue video only when a tab lands on it`)
**Reviewed against:** `docs/reviews/yt-ad-optimizer-45/pre-pr-review-2.md` findings 1 and 2 (`nick-vogel/yt-ad-optimizer#45`, `#42`, `#40`)
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass (re-check)

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Scope alignment | `git log --reverse --format='%H %s' b5324fc4..HEAD --grep "pre-PR review 2 finding"` vs `pre-pr-review-2.md` closure table | Matched (`f877e0d`, `acebbcf`) |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` (covers `tests/studio-bar.test.js` and `tests/queue-launcher.test.js`) | Passed (144/144) |
| Finding 1 closure (`f877e0d`) | Ran `node --test docs/reviews/yt-ad-optimizer-45/repro/break-1-update-duplicate-overlay.test.js`, new tests in `tests/studio-bar.test.js` (late `snapshot`, late `geometry`), and code trace of `refreshEmbeddedSurface`, `refreshOverlayOnly`, `studioUI.render`, and `timelineOverlay.hide` | **Held (closed)** |
| Finding 1 regression check (`f877e0d^` vs HEAD) | Executed `content.js` from `f877e0d^` (`b5324fc`) and HEAD in `mktemp -d` harness covering live overlay mount + post-update late bridge reply | **Held (no regression)**: `f877e0d^` mounted 2 overlays after update while HEAD kept 1; live overlay behavior unchanged |
| Finding 2 closure (`acebbcf`) | Ran `node --test docs/reviews/yt-ad-optimizer-45/repro/break-2-two-tab-queue-resurrect.test.js`, new tests in `tests/queue-launcher.test.js`, and code trace of `refreshGuidedQueueUI` and `landedVideoId` | **Held (closed)** |
| Finding 2 regression check (`acebbcf^` vs HEAD) | Executed `content.js` from `acebbcf^` (`f877e0d`) and HEAD in `mktemp -d` harness across single-tab SPA navigation (`vid1 -> vid3 -> vid1 -> Content list -> vid1`) and two-tab redraws | **Held (no regression)**: single-tab jumps and Content-list returns matched parent (`currentIndex` 2 -> 0 -> 0); two-tab ping-pong writes dropped from 6 to 0 |

**Overall:** Both MEDIUM merge blockers from `pre-pr-review-2.md` are closed and verified by execution. Neither fix commit introduced a regression against its parent commit, and all 144 unit tests plus both preserved repros pass on HEAD.

## Prior-review closure
- **Fully fixed (2 of 2 MEDIUM blockers):** Finding 1 (`f877e0d3f8b4bb049b49c2b2ca47adda7d725640`, duplicate overlay after extension update during in-flight refresh) and Finding 2 (`acebbcf3f1c53f590c0bf541951067ea0ff000cc`, two-tab Guided Queue redraw ping-pong and cleared-queue resurrection).
- **Partially fixed:** None.
- **Untouched (4 LOW follow-ups):** Findings 3, 4, 5, and 6 from `pre-pr-review-2.md` remain open for follow-up as recorded in its closure table.

## Confirmed Issues
None. Both fixed findings from `pre-pr-review-2.md` are closed, and neither fix commit introduced a regression.

## Reviewed and Dismissed
- held: Finding 1 (`f877e0d`, `content.js:762`) — `repro/break-1-update-duplicate-overlay.test.js` and both new `tests/studio-bar.test.js` cases (late `snapshot` and late `geometry`) pass on HEAD and fail on `f877e0d^`. Tracing `refreshEmbeddedSurface` and `refreshOverlayOnly` confirms that after an extension update removes the old hosts, `studioUI.updateState` is a no-op because `render()` exits when `!host.isConnected`, `timelineOverlay.hide()` never mounts a host, and `refreshOverlayOnly()` exits via `if (!ensureRuntimeAlive()) return;` right after `await callBridge('geometry', {}, 1500)` before `timelineOverlay.update()` runs; every pending timer callback (`embeddedRefreshTimer`, `readinessDebounce`, `geoTickTimer`, `settingsSaveTimer`) already checks `ensureRuntimeAlive()` at entry.
- held: Finding 1 regression check (`f877e0d^` vs HEAD) — when `chrome.runtime.id` is present, `ensureRuntimeAlive()` returns `true` with no side effects; live overlay mounting, seek/scroll/resize updates, and the full 144-test suite pass unchanged.
- held: Finding 2 (`acebbcf`, `content.js:292,454,480-488`) — `repro/break-2-two-tab-queue-resurrect.test.js` and the three new `tests/queue-launcher.test.js` cases pass on HEAD and fail on `acebbcf^`. Tracking `landedVideoId` stops settled tabs from writing `guidedQueueV2` on repeated Studio DOM mutations (0 writes across 3 alternating two-tab redraw cycles, down from 6) and prevents an in-flight redraw on a settled tab from resurrecting a queue cleared in another tab.
- held: Finding 2 regression check (`acebbcf^` vs HEAD) — differential execution against `acebbcf^` confirmed identical single-tab sync behavior across initial load, SPA jump to another queued video, jump back, and return from the Content list (`landedVideoId = null`), plus passing `tests/queue-launcher.test.js` and `tests/queue.test.js`.

## Verdict
**No proven break** — both MEDIUM merge blockers from `pre-pr-review-2.md` (`#1` and `#2`) are closed with no regressions proved. Ready to proceed with the PR (with Findings `#3` through `#6` from `pre-pr-review-2.md` tracked as LOW follow-ups).
