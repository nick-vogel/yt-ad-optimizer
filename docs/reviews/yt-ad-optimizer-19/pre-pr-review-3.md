# Pre-PR review: yt-ad-optimizer#19 Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2

**Branch:** `fix/interval-steps-and-studio-steppers` vs `main` (merge-base `5363307` — Set release version to 2.0.1 (#18))
**Reviewed at:** HEAD `d6bd5b4` (yt-ad-optimizer#19 pre-PR review 2 remediation closure), clean working tree (pre-existing untracked `docs/reviews/fix/`, `docs/reviews/v2.5-pre-pr-review-1.md`, `docs/reviews/v2.5-pre-pr-review-2.md` left untouched and out of scope), 11 files total, +959 / −16
**Delta under review:** since `f908d7a` (yt-ad-optimizer#19 pre-PR review 1 remediation closure, reviewed in `docs/reviews/yt-ad-optimizer-19/pre-pr-review-2.md`), 3 commits (`a443f48`, `d9620e1`, `d6bd5b4`), 3 files changed, +187 / −7 (`tests/studio-ui.test.js` −7, `docs/reviews/yt-ad-optimizer-19/pre-pr-review-2.md` +127, `docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js` +60)
**Reviewed against:** GitHub PR `nick-vogel/yt-ad-optimizer#19` (no linked issue), inline spec from requesting session, `docs/reviews/yt-ad-optimizer-19/pre-pr-review-2.md` (including remediation closure), `docs/reviews/yt-ad-optimizer-19/pre-pr-review-1.md`, commits `a443f48`, `d9620e1`, `d6bd5b4`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-18
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 62/62 pass (12 suites, including all 9 remaining tests in `tests/studio-ui.test.js`) |
| Syntax & JSON check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `lib/*.js`, `tests/*.js` + `JSON.parse(manifest.json)` | all 20 JS files pass; `manifest.json` valid JSON (`version: "2.0.2"`) |
| Em-dashes in delta code diff | `git diff f908d7a -- tests/studio-ui.test.js \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Prior-finding repro & Phase 4.5 base-checkout oracle | `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js` (copies `git show 5363307:<path>` for `popup.html`, `popup.js`, `lib/*.js` plus HEAD `tests/studio-ui.test.js` into `mktemp -d`; no `git worktree add` per non-Claude runner rule) | `PASS: 0 tests passed unchanged against BASE 5363307 (9 failed as expected)` — all 9 tests in `tests/studio-ui.test.js` now go red against `$BASE` |
| Phase 4.5 / regression coverage mutation matrix | Applied all 14 single-change reverts in `mktemp -d` (`popup.js` `>= 15`; `popup.html` `every` `min=15`, `every` `step=15`, `start` `step=15`; `lib/studio-ui.js` `everyIn.min=15`, `everyIn.step=15`, `startIn.step=15`, `everyIn` change handler `v >= 15`, and unwrapping `numberField` on all 6 inputs: `everyIn`, `startIn`, `cGapIn`, `qGapIn`, `qDurIn`, `paceIn`) | 14/14 caught (red) by `tests/studio-ui.test.js` |
| Phase 4.5 removal-test & tautology-shape read | Read all 9 tests in `tests/studio-ui.test.js:38-414` against `tautology-audit.md` and `tests-can-go-red` | 0 removal tests, 0 tautology shapes, 0 base-green tests |
| Live YouTube Studio & Firefox rendering | not run | no authenticated YouTube Studio tab or Firefox runtime available in this environment; no production files changed since `dc7e2a7` |

**Overall:** Remediation commit `d9620e1` cleanly closed pre-PR review 2 Finding 1 by removing the base-green `accepts a Start that is not a multiple of 15` test (`tests/studio-ui.test.js`). Every remaining test in `tests/studio-ui.test.js` (9/9) now fails against `$BASE` (`5363307`), all 14 single-change regression reverts across `popup.html`, `popup.js`, and `lib/studio-ui.js` still turn the suite red, and the full test suite passes 62/62 with zero new defects introduced. All blocking findings from rounds 1 and 2 are resolved, and PR #19 is ready to merge with only the three previously deferred LOW items left for optional follow-up.

## Prior-review closure
From `docs/reviews/yt-ad-optimizer-19/pre-pr-review-2.md` (reviewed at `f908d7a`):
- **Fully fixed (1 of 2):**
  - **Finding 1 (MEDIUM — New test `accepts a Start that is not a multiple of 15` passes unchanged against `$BASE` `5363307`):** fixed in `d9620e1` (`yt-ad-optimizer#19 pre-PR review 2 finding 1: popup Start test passes unchanged against the base`). Confirmed via `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js` (`0` pass, `9` fail at `5363307`), all 14 targeted regression reverts remain red, and `node --test tests/*.test.js` passes 62/62.
- **Partially fixed (0 of 2):** None.
- **Untouched, deferred by design (1 of 2):**
  - **Finding 2 (LOW — Comment hygiene at `tests/studio-ui.test.js:3-4`):** recorded in `pre-pr-review-2.md` Remediation table (`2 (LOW) | deferred | — | — | end report`).

From `docs/reviews/yt-ad-optimizer-19/pre-pr-review-1.md` (reviewed at `dc7e2a7`):
- **Fully fixed (1 of 3):** Finding 1 (MEDIUM, fixed in `0cb759d`, verified in round 2 and re-verified here across all 14 reverts).
- **Untouched, deferred by design (2 of 3):** Finding 2 (LOW — AXTree accessible names on custom stepper buttons at `lib/studio-ui.js:54-61`) and Finding 3 (LOW — comment hedge at `lib/studio-ui.js:49`), both recorded as `deferred` in `pre-pr-review-1.md`.

## Approach decisions
- **Testing browser-side extension modules in Node:** load the real scripts (`lib/studio-ui.js`, `popup.js`) via `vm.runInNewContext` with a self-contained fake DOM in `tests/studio-ui.test.js` that parses the real `popup.html` markup and `innerHTML` templates in `lib/studio-ui.js`, mirroring `tests/queue-launcher.test.js`. No new dependency.
- **Popup `step` assertions:** the popup `step` attributes are asserted on the parsed markup (`popup.el('every').step`, `popup.el('start').step`): `popup.js` never reads `step`, and its only effect is the browser's native spinner.
- **Accessibility of custom number steppers inside `<label>` (for deferred round-1 Finding 2):** mirror Chrome's native `<input type="number">` spin button by hiding the visual `.steps` button group from the accessibility tree (`aria-hidden="true"` on `.steps`, with `tabIndex = -1` on both buttons and no redundant `aria-label`), leaving `<input type="number">` (`spinbutton`) as the sole accessible control inside each `<label>`.

## Confirmed Issues
None.

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **Deleting `accepts a Start that is not a multiple of 15` (`tests/studio-ui.test.js`) leaving `Start` or `Every` under-tested** — Verified by reading `popup.js:200-255` and running the 14-revert mutation matrix: `popup.js:253-254` was never modified from `5363307`, `popup.html:113` `step="1"` remains pinned by `steps Every and Start by 1s in the popup markup` (`tests/studio-ui.test.js:337-341`), and `popup.html:112` `min="1"` plus `popup.js:251` `iSec >= 1` remain pinned by `saves an Every of 5s and 1s, and rejects 0s` (`tests/studio-ui.test.js:320-335`).
- **Deferred LOW findings from rounds 1 and 2 (`lib/studio-ui.js:54-61` AXTree names, `lib/studio-ui.js:49` comment hedge, `tests/studio-ui.test.js:3-4` file-top limit note)** — Explicitly deferred by design in `pre-pr-review-1.md` and `pre-pr-review-2.md` Remediation tables; not re-reported as new findings in this delta.
- **`docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js` added in `a443f48`** — Preserved review proof script; uses `fs.mkdtempSync`, cleans up in `finally`, leaves the working tree untouched, and exits 0 against HEAD.

## Minor / nits
- `tests/studio-ui.test.js:381` (shifted from line 388 after `d9620e1`): if a follow-up ticket applies deferred round-1 Finding 2's Approach decision (adding `aria-hidden="true"` to `.steps` and removing the redundant `aria-label` on the two hidden buttons), update line 381 to assert button count (`buttons.length === 2`) rather than `aria-label` strings.
- The PR #19 description (`gh pr view 19`) still cites the pre-remediation test count (`57 pass, 0 fail. The 4 new tests in tests/studio-ui.test.js`); consider updating it to `62 pass, 0 fail` (9 tests in `tests/studio-ui.test.js`) before merging.

## Test quality
tests added in delta: 0 (1 base-green test deleted in `d9620e1`; 9 total in `tests/studio-ui.test.js`) · green against `$BASE` (assert nothing new): 0 (verified via `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js`: 0 pass, 9 fail at `5363307`) · tautology shapes found: 0 · removal tests found: 0 · all 14 single-change reverts across `popup.html`, `popup.js`, and `lib/studio-ui.js` fail `tests/studio-ui.test.js`.

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 62/62; `node --check` passes on all 20 JS files; `manifest.json` parses cleanly at `2.0.2`.
- **Commit hygiene:** Working tree is clean apart from pre-existing untracked `docs/reviews/` files outside `docs/reviews/yt-ad-optimizer-19/` and this new review doc. Keep those unrelated untracked `docs/reviews/` files out of PR #19.
- **Likely reviewer asks:** None blocking. Optional follow-ups are the three deferred LOW items from rounds 1 and 2 (screen-reader accessible names on the custom stepper fields, `lib/studio-ui.js:49` comment hedge, `tests/studio-ui.test.js:3-4` file-top comment alignment) and a manual Firefox check on `appearance: textfield`.

## Verdict
**Ready with follow-ups** (PR #19 is ready to merge as-is; zero blockers remain). Round 2's blocking Finding 1 (MEDIUM) is fully fixed in `d9620e1`, the Confirmed count dropped cleanly to 0 across all severities, all 9 tests in `tests/studio-ui.test.js` fail against `$BASE` (`5363307`), all 14 targeted regression reverts turn the suite red, and all 62 unit tests pass. The three previously deferred LOW items from rounds 1 and 2 (`lib/studio-ui.js:54-61` AXTree names, `lib/studio-ui.js:49` comment hedge, `tests/studio-ui.test.js:3-4` file-top limit note) can ship as follow-ups or be skipped.
