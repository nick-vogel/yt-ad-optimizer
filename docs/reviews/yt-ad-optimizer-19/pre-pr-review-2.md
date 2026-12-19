# Pre-PR review: yt-ad-optimizer#19 Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2

**Branch:** `fix/interval-steps-and-studio-steppers` vs `main` (merge-base `5363307` — Set release version to 2.0.1 (#18))
**Reviewed at:** HEAD `f908d7a` (yt-ad-optimizer#19 pre-PR review 1 remediation closure), clean working tree (pre-existing untracked `docs/reviews/fix/`, `docs/reviews/v2.5-pre-pr-review-1.md`, `docs/reviews/v2.5-pre-pr-review-2.md` left untouched and out of scope), 9 files total, +779 / −16
**Delta under review:** since `dc7e2a7` (Set release version to 2.0.2, reviewed in `docs/reviews/yt-ad-optimizer-19/pre-pr-review-1.md`), 3 commits (`78fbd40`, `0cb759d`, `f908d7a`), 3 files changed, +627 / −0 (`tests/studio-ui.test.js` +341, `docs/reviews/yt-ad-optimizer-19/pre-pr-review-1.md` +157, `docs/reviews/yt-ad-optimizer-19/repro/repro-stepper-ax-name.js` +129)
**Reviewed against:** GitHub PR `nick-vogel/yt-ad-optimizer#19` (no linked issue), inline spec from requesting session, `docs/reviews/yt-ad-optimizer-19/pre-pr-review-1.md` (including remediation closure), commits `78fbd40`, `0cb759d`, `f908d7a`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-18
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 63/63 pass (12 suites) |
| Syntax & JSON check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `lib/*.js`, `tests/*.js` + `JSON.parse(manifest.json)` | all 20 JS files pass; `manifest.json` valid JSON (`version: "2.0.2"`) |
| Em-dashes in delta code diff | `git diff dc7e2a7 -- tests/studio-ui.test.js \| grep -n $'\xe2\x80\x94'` | 0 hits (em-dashes in delta appear only in `pre-pr-review-1.md` prose/tables) |
| Phase 4.5 tautology oracle against `$BASE` | Copied `git show 5363307:<path>` for `popup.html`, `popup.js`, `lib/slot-model.js`, `lib/audio-analysis.js`, `lib/planner.js`, `lib/studio-ui.js` plus `HEAD`'s `tests/studio-ui.test.js` into `mktemp -d` (no `git worktree add` per non-Claude runner rule) and ran `node --test` | 9/10 fail against `$BASE`, **1/10 passes unchanged against `$BASE`**: `accepts a Start that is not a multiple of 15` (`tests/studio-ui.test.js:343-348`, Finding 1) |
| Phase 4.5 / Finding 1 intent mutation matrix | Applied 14 individual single-change reverts in `mktemp -d` (`popup.js` `>= 15`; `popup.html` `every` `min=15`, `every` `step=15`, `start` `step=15`; `lib/studio-ui.js` `everyIn.min=15`, `everyIn.step=15`, `startIn.step=15`, `everyIn` change handler `v >= 15`, and unwrapping `numberField` on all 6 inputs: `everyIn`, `startIn`, `cGapIn`, `qGapIn`, `qDurIn`, `paceIn`) | 14/14 caught (red) by `tests/studio-ui.test.js`; deleting lines 343–348 leaves 9/9 red at `$BASE` and 14/14 reverts red |
| Phase 5 sandbox selector & console check | `grep -n 'querySelector' popup.js lib/studio-ui.js` + ran `tests/studio-ui.test.js` with logging `console` stubs in a temp copy | every selector queried during `loadPopup()` and `mountBar()` is a single-element selector handled by `compileSelector`; zero sandbox console logs, warnings, or errors |
| Phase 5 preserved repro | `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js` | fails on `HEAD` (`FAIL: 1 test(s) in tests/studio-ui.test.js passed unchanged against BASE 5363307: accepts a Start that is not a multiple of 15`) |
| Live YouTube Studio & Firefox rendering | not run | no authenticated YouTube Studio tab or Firefox runtime available in this environment; no production files changed since `dc7e2a7` |

**Overall:** Remediation commit `0cb759d` fully closed pre-PR review 1 Finding 1: the real `popup.html`/`popup.js` and `createStudioUI` wiring are now tested in `tests/studio-ui.test.js`, and all 14 targeted regression reverts turn the suite red. However, `0cb759d` also introduced one new test (`accepts a Start that is not a multiple of 15`, `tests/studio-ui.test.js:343-348`) that passes unchanged against `$BASE` (`5363307`), violating `tests-can-go-red` (Finding 1, MEDIUM). One minor comment-hygiene update (Finding 2, LOW) aligns the file-top limit note at `tests/studio-ui.test.js:3-4` with the expanded popup and Studio bar fake-DOM tests. Delete the base-green test before merging PR #19.

## Prior-review closure
From `docs/reviews/yt-ad-optimizer-19/pre-pr-review-1.md` (reviewed at `dc7e2a7`):
- **Fully fixed (1 of 3):**
  - **Finding 1 (MEDIUM — Live-reported 1s interval floor/step fix and Studio bar wiring have no automated tests):** fixed in `0cb759d` (`yt-ad-optimizer#19 pre-PR review 1 finding 1: no tests cover the 1s interval fix or the Studio bar wiring`). Every requirement in the brief holds and all 14 single-change reverts go red; one extra test added alongside it is tracked as new Finding 1 below.
- **Partially fixed (0 of 3):** None.
- **Untouched, deferred by design (2 of 3):**
  - **Finding 2 (LOW — Custom stepper buttons inside `<label>` corrupt the accessible name of all six Studio bar number inputs):** recorded in `pre-pr-review-1.md` Remediation table (`2 (LOW) | deferred | — | — | end report`).
  - **Finding 3 (LOW — Comment hygiene at `lib/studio-ui.js:49`):** recorded in `pre-pr-review-1.md` Remediation table (`3 (LOW) | deferred | — | — | end report`).

## Approach decisions
- **Testing browser-side extension modules in Node:** load the real scripts (`lib/studio-ui.js`, `popup.js`) via `vm.runInNewContext` with a self-contained fake DOM in `tests/studio-ui.test.js` that parses the real `popup.html` markup and `innerHTML` templates in `lib/studio-ui.js`, mirroring `tests/queue-launcher.test.js`. No new dependency.
- **Popup `step` assertions:** the popup `step` attributes are asserted on the parsed markup (`popup.el('every').step`, `popup.el('start').step`): `popup.js` never reads `step`, and its only effect is the browser's native spinner.
- **Accessibility of custom number steppers inside `<label>` (for deferred round-1 Finding 2):** mirror Chrome's native `<input type="number">` spin button by hiding the visual `.steps` button group from the accessibility tree (`aria-hidden="true"` on `.steps`, with `tabIndex = -1` on both buttons and no redundant `aria-label`), leaving `<input type="number">` (`spinbutton`) as the sole accessible control inside each `<label>`.

## Confirmed Issues

### 1. New test `accepts a Start that is not a multiple of 15` passes unchanged against `$BASE` (`5363307`) — MEDIUM
- **Location:** `tests/studio-ui.test.js:343-348`
- **Attribution:** Introduced by remediation (`0cb759d` — `yt-ad-optimizer#19 pre-PR review 1 finding 1: no tests cover the 1s interval fix or the Studio bar wiring`); verified via `git log --oneline --reverse -S'accepts a Start that is not a multiple of 15' 5363307..HEAD` → `0cb759d`, and absent at both `$BASE` (`5363307`) and `$LAST_REVIEWED` (`dc7e2a7`).
- **Real-world trigger:** Violates `tests-can-go-red` ("A new test should fail against the code from before the change... A review fails a change that adds or keeps: a new test that passes unchanged against the code from before the change, unless it is an earlier fix's proof"). A maintainer reading `accepts a Start that is not a multiple of 15` in a passing suite infers that `popup.html`/`popup.js` step validation for non-multiple-of-15 `Start` values is behaviourally tested, when in reality neither `popup.js` nor `DomEl` inspects `step` or HTML5 `stepMismatch`, so reverting `popup.html:113` back to `step="15"` leaves this test green.

**Evidence** — `tests/studio-ui.test.js:343-348`:
```js
  it('accepts a Start that is not a multiple of 15', () => {
    const popup = loadPopup();
    popup.edit('start', '7');
    assert.equal(popup.el('start').getAttribute('aria-invalid'), 'false');
    assert.equal(popup.saves.at(-1).intervalStartSec, 7);
  });
```

**Failure mode** — Proved by executing `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js`, which loads `popup.html`, `popup.js`, and `lib/*.js` from `$BASE` (`5363307`) into a temporary folder and runs `tests/studio-ui.test.js`:
```
FAIL: 1 test(s) in tests/studio-ui.test.js passed unchanged against BASE 5363307: accepts a Start that is not a multiple of 15
```
At `$BASE` (`5363307`), `popup.js:208` (`validateActiveInputs`) and `popup.js:253-254` (`readControlsIntoSettings`) already accepted any integer `0 <= iStart <= 86400` regardless of `step="15"`, and this branch never modified `popup.js:253-254` (`git diff 5363307 -- popup.js` changes only line 251). The branch's only popup change to `Start` is `popup.html:113` (`step="15"` → `step="1"`), which is already covered and red at `$BASE` in the immediately preceding test (`tests/studio-ui.test.js:337-341`, `steps Every and Start by 1s in the popup markup`). The `tautology-audit` carve-out for an earlier finding's red-to-green proof does not apply because the branch never broke `Start = 7` saving.

**Recommended fix** — Delete the base-green test at `tests/studio-ui.test.js:343-348`:
```diff
   it('steps Every and Start by 1s in the popup markup', () => {
     const popup = loadPopup();
     assert.equal(popup.el('every').step, '1');
     assert.equal(popup.el('start').step, '1');
   });
-
-  it('accepts a Start that is not a multiple of 15', () => {
-    const popup = loadPopup();
-    popup.edit('start', '7');
-    assert.equal(popup.el('start').getAttribute('aria-invalid'), 'false');
-    assert.equal(popup.saves.at(-1).intervalStartSec, 7);
-  });
 });
```

**Remediation brief**
- **Design intent:** `tests/studio-ui.test.js` guards the behaviour introduced on PR #19: the 1s `Every` floor and `1` step in `popup.html`/`popup.js`, and the `1s` interval bounds plus `numberField` wrapping across all six Studio bar number boxes in `lib/studio-ui.js`. Every test in the file must fail against `$BASE` (`5363307`); `popup.html:113`'s `step="1"` change on `Start` is already enforced by `steps Every and Start by 1s in the popup markup` (`tests/studio-ui.test.js:337-341`).
- **Full surface:** `tests/studio-ui.test.js:343-348`. No other test in `tests/studio-ui.test.js` passes at `$BASE` (`5363307`).
- **Must preserve:** All 9 remaining tests in `tests/studio-ui.test.js` (4 in `studio-ui number stepper`, 2 in `popup interval inputs`, 3 in `Studio bar number boxes`), all 62 tests in `node --test tests/*.test.js`, and red status on all 14 single-change reverts of `popup.html`, `popup.js`, and `lib/studio-ui.js`. Dropping the pre-existing-behaviour `popup.js` `start = '7'` save assertion is intentional because `popup.js:253-254` was not changed from `5363307` and `popup.js` never enforced multiples of 15.
- **Do not touch:** `tests/studio-ui.test.js:320-341` (`saves an Every of 5s and 1s, and rejects 0s` and `steps Every and Start by 1s in the popup markup`), `tests/studio-ui.test.js:351-421` (`Studio bar number boxes`), `popup.html`, `popup.js`, `lib/studio-ui.js`.
- **Proof:**
  - Fails before fix, passes after fix: `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js`
  - Unit suite passes after fix (62/62): `node --test tests/*.test.js`

---

### 2. Comment hygiene — LOW (aggregated)
- `tests/studio-ui.test.js:3-4` — `// The real fix is for Chrome's native spin button never stopping inside YouTube Studio, which only\n// a real browser shows. These tests cover the replacement: one click steps exactly once.` → `// Runs the real popup.js and lib/studio-ui.js in a Node vm sandbox with a minimal DOM.\n// Not covered here, and left to a manual pass in a real browser on YouTube Studio: Chrome's native\n// spin button never stopping inside Studio, the popup's native step arrows, and Studio bar CSS.` (aligns the file-top limit note with `tests-state-a-rule` and `tests/queue-launcher.test.js:3-7` now that the file also tests popup markup `step` attributes and mounted Studio bar wiring)

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **`tests/studio-ui.test.js:388` (`assertStepButtons` asserting `aria-label` `['Increase', 'Decrease']`)** — Matches current `lib/studio-ui.js:56-60` because round-1 Finding 2 (LOW) was deferred by design; tracked as a minor note below for whichever follow-up applies Finding 2's Approach decision.
- **Two fake DOM element classes (`FakeEl` at `tests/studio-ui.test.js:10-24` and `DomEl` at `tests/studio-ui.test.js:94-215`)** — Intentional minimal-fix scoping per `leave-the-code-better` ("The engineering pipeline takes precedence") and round-1 Finding 1's **Must preserve** ("All 4 existing tests in `tests/studio-ui.test.js:35-80`").
- **`tests/studio-ui.test.js:337-341` (`steps Every and Start by 1s in the popup markup`) asserting `el.step === '1'` on parsed HTML** — Matches the recorded Approach decision (`pre-pr-review-1.md:157`: `popup.js` never reads `step`, whose only effect is the browser's native spinner) and honestly scopes the test title to the markup.
- **`compileSelector` (`tests/studio-ui.test.js:217-226`) omitting descendant/comma combinators and `DomEl.closest()` returning `null`** — Verified via `grep -n 'querySelector' popup.js lib/studio-ui.js` and a logging-console run: every selector queried during `loadPopup()` and `mountBar()` is a single-element selector, with zero silent misses or console warnings.
- **`tests/studio-ui.test.js:391-420` not opening Customize in `Intervals` mode** — Verified across `lib/studio-ui.js:621-874`: all 6 unique Studio bar `<input type="number">` controls (`everyIn`, `startIn`, `cGapIn`, `qGapIn`, `qDurIn`, `paceIn`) are rendered and checked across the 3 tests (`paceIn` is shared by all modes in `renderCustomize()`), and unwrapping any one of the 6 turns the suite red.
- **Deferred round-1 findings (`lib/studio-ui.js:54-61` AXTree names and `lib/studio-ui.js:49` comment hedge)** — Explicitly deferred as LOW in `pre-pr-review-1.md`'s Remediation table (`2 (LOW) | deferred`, `3 (LOW) | deferred`) and not re-reported as new findings here.

## Minor / nits
- `tests/studio-ui.test.js:388` (`assert.deepEqual(buttons.map((b) => b.getAttribute('aria-label')), ['Increase', 'Decrease'])`): if a follow-up ticket applies deferred round-1 Finding 2's Approach decision (adding `aria-hidden="true"` to `.steps` and removing the redundant `aria-label` on the two hidden buttons), update line 388 to assert button count (`buttons.length === 2`) rather than `aria-label` strings.

## Test quality
tests added in delta: 6 (10 total in `tests/studio-ui.test.js`) · green against `$BASE` (assert nothing new): 1 (`accepts a Start that is not a multiple of 15`, `tests/studio-ui.test.js:343-348` — Finding 1, MEDIUM; delete) · tautology shapes found: 0 · removal tests found: 0 · all 9 other tests in `tests/studio-ui.test.js` fail against `$BASE` (`5363307`) and catch all 14 single-change reverts across `popup.html`, `popup.js`, and `lib/studio-ui.js`.

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 63/63; `node --check` passes on all 20 JS files; `manifest.json` parses cleanly at `2.0.2`.
- **Commit hygiene:** Working tree has only the new review doc and repro under `docs/reviews/yt-ad-optimizer-19/` plus pre-existing untracked `docs/reviews/` files outside this PR. Keep unrelated untracked `docs/reviews/` files out of PR #19.
- **Likely reviewer asks:** Removing the base-green `Start` test (Finding 1), and optional follow-up on the deferred round-1 LOWs (AXTree accessible names, comment hedge) plus a manual Firefox check on `appearance: textfield`.

## Verdict
**Not ready** — fix **Finding 1 (MEDIUM)** before merging PR #19 by deleting the base-green `accepts a Start that is not a multiple of 15` test at `tests/studio-ui.test.js:343-348` (verified with `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js`). Prior review 1's blocking Finding 1 is fully fixed (14/14 targeted reverts caught), and its two deferred LOWs remain untouched by design. **Finding 2 (Comment hygiene — LOW)** is a 3-line comment alignment that can land in the same pass or be skipped.

## Remediation — 2026-12-18
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `d9620e1` yt-ad-optimizer#19 pre-PR review 2 finding 1: popup Start test passes unchanged against the base | red→green: `node docs/reviews/yt-ad-optimizer-19/repro/repro-base-green-start-test.js` FAIL before, PASS after; all 13 reverts still red; `node --test tests/*.test.js` 62 pass | 0 | proved by execution |
| 2 (LOW) | deferred | — | — | end report |

### Known regressions, deferred
None.

### Rework briefs
None.
