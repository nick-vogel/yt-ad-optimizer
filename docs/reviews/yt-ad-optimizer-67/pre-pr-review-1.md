# Pre-PR review: yt-ad-optimizer#67 Keep the Pause icon in place during a run

**Branch:** `yt-ad-optimizer-67-pause-icon` vs `origin/main` (merge-base `88073ec` — yt-ad-optimizer#51 Speed up quiet detection with the same result (#57))
**Reviewed at:** HEAD `0902880` (yt-ad-optimizer#67 Keep the Pause icon in place during a run), clean working tree (0 uncommitted files, 0 untracked files), 2 files total, +56 / −2 (`popup.js`, `tests/popup.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#67`, commit `0902880`, `popup.html`, `popup.css`, `content.js`, `lib/executor.js`, `lib/studio-ui.js`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 164/164 pass across 12 test files (34 suites), 0 fail, 0 skipped (1.9 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Em-dash check in diff | `git diff 88073ec \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Phase 4.5 tautology oracle | Extracted `$BASE` (`88073ec`) via `git archive` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules), copied HEAD `tests/popup.test.js` into place, and ran `node --test tests/popup.test.js` | 1/5 new tests failed with real `AssertionError` (`false == true`) against `$BASE` (`keeps the same icon element while progress messages arrive`); 4/5 new tests passed at `$BASE` as intentional preservation guards for `#67` (`renderPauseButton` had zero tests at `$BASE`; verified live by mutation oracle below); 12/12 existing tests passed; 0 removal tests, 0 copy tests, 0 tautology shapes |
| Mutation oracle on `popup.js` | Ran 8 targeted mutants in `mktemp -d` (`revert-to-base`, `disabled-after-guard`, `build-once-never-switch`, `hardcode-pause-label`, `hardcode-icon-pause`, `never-disable`, `only-disable-never-reenable`, `initial-label-skipped-when-paused`) against `tests/popup.test.js` | 8/8 mutants killed; every one of the 5 new tests kills at least one distinct defect (`revert-to-base` killed by test 1; `build-once-never-switch` killed solely by test 2; `disabled-after-guard` killed by tests 3 and 4; `never-disable` killed by test 3; `only-disable-never-reenable` killed solely by test 4; `initial-label-skipped-when-paused` killed solely by test 5) |
| Execution probes on `renderPauseButton` | Executed real `popup.js` + `popup.html` in `tests/helpers/fake-dom.js` across 6 probes: `<svg>`, `<use>`, and text-node identity across `progress` and `status` messages while `running` and while `paused`; clicking `#pause` to pause and resume; popup opened directly during `stopping`; `stopping` from both `running` and `paused`; new `running` run after direct `paused -> idle` | All 6 passed: `<svg>`, `<use>`, and text nodes stay identical across repeated `progress` and `status` messages in both `running` and `paused` states; clicking toggles between `Pause`/`#icon-pause` and `Resume`/`#icon-play`; `stopping` disables `#pause` and shows `Pause`/`#icon-pause` whether entered from `running`, `paused`, or a fresh popup; a subsequent run restores enabled `Pause`/`#icon-pause` |
| Whole-surface search | `git grep -n "pause\|renderPauseButton\|createElementNS\|innerHTML\|replaceChildren\|textContent = ''"` across `popup.html`, `popup.js`, `content.js`, and `lib/` | `renderPauseButton` (`popup.js:557-571`) is the sole writer of `#pause`; `#stop` keeps a static `<svg>` in `popup.html:85` and updates only `#stopLabel.textContent` without replacing the `<span>` element; `lib/studio-ui.js:445-486` already guards its progress controls with `progress.dataset.state === rs.state` and has no icon on Pause |
| Live browser press-and-hold check | not run | No live Chromium or Firefox browser session available in this environment (Needs Further Investigation A) |

**Overall:** Every requirement in `nick-vogel/yt-ad-optimizer#67` holds: `renderPauseButton` now sets `btn.disabled = stopping` before returning early when `btn.textContent === label`, so the `<svg>`, `<use>`, and label text node stay in place across progress updates and rebuild only when switching between `Pause` and `Resume` (or on initial render from empty `popup.html:83`). All 164 unit tests and JS syntax checks pass at `HEAD` (`0902880`), all 8 targeted mutants of `renderPauseButton` are killed by the 5 new tests in `tests/popup.test.js`, and zero defects were found. The branch is ready to open a PR as-is.

## Confirmed Issues

None.

## Needs Further Investigation

### A. Live browser press-and-hold on the Pause icon during a run — manual browser pass
- **What remains unverified:** `tests/popup.test.js` runs `popup.html` and `popup.js` in Node (`tests/helpers/fake-dom.js`), which verifies `<svg>` element identity across progress updates but cannot observe real browser pointer hit-testing or `mousedown` -> `mouseup` -> `click` dispatch (as `tests/popup.test.js:222` notes). Confirm manually in Chromium and Firefox at default 50 ms pacing that pressing and holding on the Pause `<svg>` icon while progress ticks arrive pauses the run on release, and that pressing the Resume icon resumes it.

## Reviewed and Dismissed
- **1. Four of five new tests in `tests/popup.test.js:233-261` pass green against `$BASE` (`88073ec`)** — `renderPauseButton` had zero tests at `$BASE`, and `#67` explicitly requires preserving Pause/Resume switching, `disabled` while stopping, a fresh run after stopping while paused, and opening the popup mid-run. Mutation testing proved each test catches distinct regressions introduced by an incorrect early-return guard or misordered `btn.disabled` update (`build-once-never-switch`, `disabled-after-guard`, `only-disable-never-reenable`, and `initial-label-skipped-when-paused`).
- **2. Early-return guard using `btn.textContent === label` (`popup.js:562`)** — Verified against `popup.html:83` (`<button id="pause" class="primary" type="button"></button>`, initially empty `''`) and every reference to `pause` in `popup.js`: `renderPauseButton` is the sole writer of `#pause`, `<svg><use href="..."/></svg>` contributes empty text in both HTML/SVG DOM and `fake-dom.js` (`<use>` shadow trees do not contribute to `textContent`), so `btn.textContent` is strictly `''`, `'Pause'`, or `'Resume'`, and can never match `label` without the matching icon already mounted.
- **3. New comment at `popup.js:561` (`// A press on the icon gives no click if the icon is replaced before the release.`)** — Load-bearing under `comments-must-be-load-bearing`: explains the non-obvious browser click-dispatch constraint that makes the early return load-bearing rather than a redundant DOM cache a future refactor might delete.
- **4. New comment at `tests/popup.test.js:222` (`// Only a browser can show the lost click itself: it sends none when the pressed icon is replaced.`)** — Complies with `tests-state-a-rule` ("A test states its own limits") by naming what the Node DOM harness cannot observe and what does.
- **5. Sibling controls during a run (`#stop` in `popup.html:84-87` / `popup.js:601-602`, Studio bar controls in `lib/studio-ui.js:445-486`)** — Whole-surface check confirmed `#stop` has a static `<svg>` in `popup.html` and only writes `stopLabel.textContent` (keeping `<span id="stopLabel">` itself mounted so mouse events targeting the `<span>` still fire `click`), and `lib/studio-ui.js:446-450` already skips rebuilding its progress bar while `progress.dataset.state === rs.state` and renders a text-only Pause button.
- **6. Run execution behaviour (`Must stay true: Nothing changes in what a run adds or removes`)** — `lib/executor.js`, `lib/planner.js`, and `content.js` are untouched in `88073ec..0902880`.

## Minor / nits
- `tests/popup.test.js:223-231` checks `<svg>` identity while `running` across `progress` messages; execution probes additionally verified `<use>` and text-node identity across both `progress` and `status` messages in both `running` and `paused` states, clicking `#pause`, and opening the popup while `stopping`.

## Test quality
tests added: 5 · green against `$BASE` (assert nothing new): 4 (intentional preservation guards for `#67`'s "Done when" and "Must stay true" requirements where `renderPauseButton` had zero prior tests: `changes to Resume when the run pauses and back to Pause when it goes on`, `is disabled while a run is stopping`, `is enabled and says Pause in a new run after one that was stopped while paused`, and `says Resume in a popup opened during a paused run`; all 4 kill distinct `popup.js` mutants) · tautology shapes found: 0 · removal tests found: 0 · copy tests found: 0. The core regression test (`keeps the same icon element while progress messages arrive`) fails against `$BASE` (`88073ec`) with `AssertionError` (`false == true`) and kills `revert-to-base`. Environment limits are explicitly documented at `tests/popup.test.js:222`.

## Before opening the PR
- **CI readiness:** Green — both CI checks (`node --check` on every tracked `.js` file and `node --test tests/*.test.js` with 164/164 passing) succeed cleanly.
- **Commit hygiene:** Working tree had no uncommitted changes before this review doc; commit `0902880` is tightly scoped to `#67`.
- **Likely reviewer asks:** Manual browser confirmation of pressing and holding on the Pause icon during a live run in Chromium and Firefox (Needs Further Investigation A).

## Verdict
**Ready to open a PR as-is.** Zero CRITICAL, HIGH, MEDIUM, or LOW findings block opening the PR. Complete the manual browser press-and-hold check in Needs Further Investigation A before releasing.
