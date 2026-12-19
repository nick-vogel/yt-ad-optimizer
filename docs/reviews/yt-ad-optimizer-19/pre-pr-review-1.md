# Pre-PR review: yt-ad-optimizer#19 Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2

**Branch:** `fix/interval-steps-and-studio-steppers` vs `main` (merge-base `5363307` — Set release version to 2.0.1 (#18))
**Reviewed at:** HEAD `dc7e2a7` (Set release version to 2.0.2), clean working tree (pre-existing untracked `dist/` and prior `docs/reviews/` files left untouched and out of scope), 7 files total, +152 / −16
**Reviewed against:** GitHub PR `nick-vogel/yt-ad-optimizer#19` (no linked issue), inline spec from requesting session, commits `c17bd35` and `dc7e2a7`, `docs/design-notes-v2.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-18
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 57/57 pass (10 suites) |
| Syntax & JSON check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `lib/*.js`, `tests/*.js` + `JSON.parse(manifest.json)` | all 20 JS files pass; `manifest.json` valid JSON (`version: "2.0.2"`) |
| Em-dashes in diff | `git diff 5363307 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Whole-surface grep | `git grep` for `intervalSec`, `intervalStartSec`, `createElement('input')`, `type=number`, `15`, and `2.0.` across repo | all 6 Studio bar number inputs (`everyIn`, `startIn`, `cGapIn`, `qGapIn`, `qDurIn`, `paceIn`) wrapped in `numberField`; all 3 version locations (`manifest.json`, `README.md`, `content.js`) updated to `2.0.2`; no leftover 15s interval floor/step in code |
| Popup 1s interval floor execution | Node `vm.runInNewContext` loading `lib/slot-model.js`, `lib/audio-analysis.js`, `lib/planner.js`, and `popup.js` (`5363307` vs `HEAD`) + `Planner.buildPlan` with `intervalSec: 1` | `$BASE` rejects `every=5` and `every=1` (`aria-invalid="true"`, unsaved); `HEAD` accepts `every=5` and `every=1` (saves `intervalSec: 5` / `1`, `aria-invalid="false"`) and rejects `every=0`; `buildPlan` produces 9 slots at 1000..9000 ms for a 10s video |
| Live Chromium Studio bar verification | Headless Playwright Chromium (`chrome-headless-shell` via CDP) mounting real `lib/studio-ui.js` Shadow DOM with capture-phase `window` `mouseup` `preventDefault()` + `stopImmediatePropagation()` | one mouse click on `Start` Up steps `60 -> 61` once and keeps focus; two clicks on `Every` Down step `2 -> 1` and stay at `1`; keyboard `ArrowUp` steps `1 -> 2`; rapid double-click steps twice with no text selection; all 6 number inputs render `.num` + `.steps` with expected `64px`/`82px × 30px` geometry |
| Phase 4.5 tautology oracle | Ran `tests/studio-ui.test.js` in `mktemp -d` against `git show 5363307:lib/studio-ui.js` (no `git worktree add` per non-Claude runner rule) and against two stubs (no-op step stub and unclamped step stub) | throws `TypeError` on `$BASE` (helpers did not exist yet); 3/4 fail on no-op stub (`test 4` passes on no-op because bound click is a no-op); 3/4 fail on unclamped stub (`test 4` fails there: `'0' !== '1'`); however, reverting `popup.html`, `popup.js`, and `createStudioUI` (`lib/studio-ui.js:624-871`) leaves 57/57 passing (Finding 1) |
| Phase 5 repro: Studio bar AXTree names | `node docs/reviews/yt-ad-optimizer-19/repro/repro-stepper-ax-name.js` (headless Chromium `Accessibility.getFullAXTree`, `$BASE` vs `HEAD` vs fix candidate) | fails on `HEAD` — all 6 `spinbutton` nodes get `"Increase Decrease"` concatenated into their accessible name (Finding 2); fix candidate restores exact `$BASE` names |
| Live YouTube Studio & Firefox rendering | not run | no authenticated YouTube Studio tab or Firefox runtime available in this environment; live Studio interaction was checked manually by the PR author, and Firefox `appearance: textfield` rendering remains for a manual pass |

**Overall:** All three spec requirements work functionally in execution: `Every` accepts down to 1s and both `Every` and `Start` step by 1 in the popup and Studio bar, all six Studio bar number boxes use custom once-per-click steppers that stay single-step even when `mouseup` is cancelled and stopped, and all three version locations read `2.0.2`. Zero CRITICAL or HIGH defects were found. One MEDIUM finding blocks the PR: no automated test covers the live-reported 1s interval floor/step fix (`popup.html`, `popup.js`, `createStudioUI`) or verifies that `createStudioUI` actually wires its six number boxes through `numberField` (`tests-state-a-rule`). Two LOW findings (garbled screen-reader accessible names on all six Studio bar number boxes caused by `<button aria-label>` inside `<label>`, and one unhedged inferred-cause comment) have small, self-contained fixes.

## Approach decisions
- **Testing browser-side extension modules in Node:** load the real scripts (`lib/studio-ui.js`, `popup.js`) via `vm.runInNewContext` with lightweight DOM and `chrome` stubs, mirroring the existing in-repo precedent in `tests/queue-launcher.test.js` and `tests/audio-analysis.test.js:150`. Keep the existing file-level note in `tests/studio-ui.test.js:3-4` naming what still requires a real browser.
- **Accessibility of custom number steppers inside `<label>`:** mirror Chrome's native `<input type="number">` spin button by hiding the visual `.steps` button group from the accessibility tree (`aria-hidden="true"` on `.steps`, with `tabIndex = -1` on both buttons and no redundant `aria-label`), leaving the `<input type="number">` (`spinbutton` role with ArrowUp/ArrowDown) as the sole accessible control inside each `<label>`.

## Confirmed Issues

### 1. Live-reported 1s interval floor/step fix and Studio bar wiring have no automated tests — MEDIUM
- **Location:** `tests/studio-ui.test.js:35-80` (uncovered production changes: `popup.html:112-113`, `popup.js:250-254`, `lib/studio-ui.js:625-660,703-717,738-773,857-870`)
- **Attribution:** Introduced — `git show 5363307:tests/studio-ui.test.js` does not exist; `git log --oneline --reverse -S'studio-ui number stepper' 5363307..HEAD` returns `c17bd35` (Allow 1s interval steps and replace Studio's runaway number arrows).
- **Real-world trigger:** Violates `tests-state-a-rule` ("Every failure found in a live environment becomes a test case before it is fixed"). If a later change restores `min="15"` or `step="15"` in `popup.html` or `lib/studio-ui.js`, restores `iSec >= 15` in `popup.js`, or drops `numberField(document, ...)` from any of the six number inputs in `createStudioUI`, `node --test tests/*.test.js` stays 57/57 green.

**Evidence** — `tests/studio-ui.test.js:35-80` only calls `StudioUI.nextStepValue` and `StudioUI.numberField` on synthetic `FakeEl` inputs:
```js
describe('studio-ui number stepper', () => {
  it('steps by 1 from the interval start value and clamps at the bounds', () => {
    assert.equal(StudioUI.nextStepValue('60', 1, 0, 86400, 1), 61);
...
  it('one click on the up button changes the value once and fires one change event', () => {
    const input = numberInput(60, 0, 86400, 1);
    const wrap = StudioUI.numberField(fakeDoc, input);
```

**Failure mode** — `git grep -nE 'intervalSec|intervalStartSec|every|createStudioUI|popup\.js|popup\.html|numberField' tests/` confirms zero tests exercise `popup.html`, `popup.js` interval validation/saving, or `createStudioUI` mounting/wiring. The smallest `intervalSec` anywhere in `tests/` is `30` (`tests/planner.test.js:69`). Reverting `popup.html`, `popup.js`, and lines 624–871 of `lib/studio-ui.js` back to `5363307` leaves all 57 tests in `node --test tests/*.test.js` passing.

**Recommended fix** — Extend `tests/studio-ui.test.js` (mirroring the `vm.runInNewContext` pattern in `tests/queue-launcher.test.js`) with two behavioural tests covering both real surfaces:
1. **Popup 1s interval floor and 1s steps:** parse `#every` and `#start` `min`/`max`/`step` attributes from `popup.html` into the `popup.js` sandbox elements (`lib/slot-model.js`, `lib/audio-analysis.js`, `lib/planner.js`, `popup.js`), assert `#every` has `min="1"` and `step="1"` and `#start` has `step="1"`, and dispatch `change` on `#every` with `"5"`, `"1"`, and `"0"` asserting `"5"` and `"1"` save `intervalSec` to `chrome.storage.sync` with `aria-invalid="false"` while `"0"` sets `aria-invalid="true"` and does not save.
2. **Studio bar wiring for all six number boxes:** mount `createStudioUI` in a minimal DOM sandbox across `interval`, `quiet` (with Customize opened), and `cleanup` (`cleanupFlaggedOnly: false`), assert `everyIn` has `min="1"` / `step="1"` and `startIn` has `step="1"`, assert every rendered `<input type="number">` across all three modes (6 total) sits inside `.num` with two `.steps` buttons, and assert clicking `everyIn`'s Down button from `2` steps once to `1` and fires `onSettingsChange` with `intervalSec: 1`.

**Remediation brief**
- **Design intent:** The two live fixes span three files: `popup.html` and `popup.js` enforce the 1..1800s `Every` range and 1s steps in the toolbar popup, while `lib/studio-ui.js` (`createQuickControls` and `renderCustomize`) sets the same `Every`/`Start` attributes and wraps all six Studio bar number boxes (`everyIn`, `startIn`, `cGapIn`, `qGapIn`, `qDurIn`, `paceIn`) in `numberField`. Automated tests must fail if any of those wired sites regresses, without duplicating existing helper coverage.
- **Full surface:** `tests/studio-ui.test.js` (exercising `popup.html:112-113`, `popup.js:200-217,250-254,863-878`, and `lib/studio-ui.js:625-662,703-719,738-774,857-871`). In-repo precedent to mirror: `tests/queue-launcher.test.js:18-24,380-425`.
- **Must preserve:** All 4 existing tests in `tests/studio-ui.test.js:35-80`, the live-browser limit comment in `tests/studio-ui.test.js:3-4`, zero external dependencies, and all 57 existing tests in `node --test tests/*.test.js`.
- **Do not touch:** `tests/queue-launcher.test.js`, `tests/planner.test.js`, `lib/planner.js`.
- **Proof:**
  - Green on HEAD after adding tests: `node --test tests/*.test.js` passes.
  - Red check (in a temporary copy or scratch revert, never leaving the tree dirty): reverting `popup.js:251` (`>= 1` -> `>= 15`), reverting `popup.html:112` (`min="1"` -> `min="15"` or `step="1"` -> `step="15"`), reverting `lib/studio-ui.js:627,629,650`, or unwrapping any of the 6 `numberField(document, ...)` calls in `lib/studio-ui.js` must each make `node --test tests/studio-ui.test.js` fail.

---

### 2. Custom stepper buttons inside `<label>` corrupt the accessible name of all six Studio bar number inputs — LOW
- **Location:** `lib/studio-ui.js:54-61` (affects all six `<label>` callers: `lib/studio-ui.js:639,660,717,753,773,870`)
- **Attribution:** Introduced — `git show 5363307:lib/studio-ui.js` had no `numberField` helper and rendered native `<input type="number">` controls whose Chromium AXTree names were `"Every s"`, `"Start s"`, `"Min gap s"`, `"Min gap (s)"`, `"Min quiet (s)"`, and `"Pacing (ms)"`. `git log --oneline --reverse -S'numberField' 5363307..HEAD` returns `c17bd35`.
- **Real-world trigger:** Any screen reader user (VoiceOver, NVDA, JAWS) navigating the Studio bar or Customize drawer hears `"Increase Decrease"` spliced into every number field's name (for example, `"Every Increase Decrease s, spin button"` instead of `"Every s, spin button"`), followed by two unfocusable (`tabindex="-1"`) `"Increase"`/`"Decrease"` button nodes per input in the accessibility tree.

**Evidence** — `lib/studio-ui.js:54-61`:
```js
    var steps = doc.createElement('span');
    steps.className = 'steps';
    [[1, 'Increase', 'M2 6.5 5 3.5 8 6.5'], [-1, 'Decrease', 'M2 3.5 5 6.5 8 3.5']].forEach(function (cfg) {
      var btn = doc.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.setAttribute('aria-label', cfg[1]);
      btn.innerHTML = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + cfg[2] + '"/></svg>';
```

**Failure mode** — Proved by executing `node docs/reviews/yt-ad-optimizer-19/repro/repro-stepper-ax-name.js` in headless Chromium (`Accessibility.getFullAXTree`): every number box's `spinbutton` accessible name includes the child buttons' `aria-label` text:
- Intervals: `["Every Increase Decrease s", "Start Increase Decrease s"]` (expected `["Every s", "Start s"]`)
- Quiet Customize: `["Min gap (s) Increase Decrease", "Min quiet (s) Increase Decrease", "Pacing (ms) Increase Decrease"]` (expected `["Min gap (s)", "Min quiet (s)", "Pacing (ms)"]`)
- Cleanup Spacing: `["Min gap Increase Decrease s"]` (expected `["Min gap s"]`)

**Recommended fix** — Hide `.steps` from the accessibility tree and remove the redundant `aria-label` on the hidden buttons (matching Chrome's native spin button, which is excluded from the AXTree because `<input type="number">` already exposes the `spinbutton` role and ArrowUp/ArrowDown stepping):
```diff
     var steps = doc.createElement('span');
     steps.className = 'steps';
+    steps.setAttribute('aria-hidden', 'true');
-    [[1, 'Increase', 'M2 6.5 5 3.5 8 6.5'], [-1, 'Decrease', 'M2 3.5 5 6.5 8 3.5']].forEach(function (cfg) {
+    [[1, 'M2 6.5 5 3.5 8 6.5'], [-1, 'M2 3.5 5 6.5 8 3.5']].forEach(function (cfg) {
       var btn = doc.createElement('button');
       btn.type = 'button';
       btn.tabIndex = -1;
-      btn.setAttribute('aria-label', cfg[1]);
-      btn.innerHTML = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + cfg[2] + '"/></svg>';
+      btn.innerHTML = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + cfg[1] + '"/></svg>';
```

**Remediation brief**
- **Design intent:** `numberField` wraps an `<input type="number">` with pointer-only up/down buttons (`tabIndex = -1`, `mousedown` `e.preventDefault()`) inside an existing `<label class="inline-label">`. Because the `<input>` itself carries the `spinbutton` role and keyboard ArrowUp/ArrowDown stepping, `.steps` is a visual pointer affordance and must stay out of `<label>`'s accessible name computation (and out of the AXTree, with zero focusable descendants inside `aria-hidden="true"`).
- **Full surface:** `lib/studio-ui.js:54-61` (`numberField`). All six callers (`lib/studio-ui.js:639,660,717,753,773,870`) inherit the fix automatically.
- **Must preserve:** Pointer click and double-click stepping, `btn.tabIndex = -1` (ensuring `aria-hidden="true"` never contains a keyboard-focusable element), `mousedown` `e.preventDefault()` (keeping input focus during click so `render()`'s `hasFocusedInput` guard does not unmount the bar), `input`/`change` event dispatch, and all tests in `node --test tests/*.test.js`. Dropping `btn.setAttribute('aria-label', ...)` and removing the two `tabIndex = -1` buttons from the AXTree is intentional.
- **Do not touch:** `btn.addEventListener('mousedown', ...)` (`lib/studio-ui.js:62`) — dismissed below as load-bearing; `nextStepValue` (`lib/studio-ui.js:34-46`).
- **Proof:**
  - Fails before fix, passes after fix: `node docs/reviews/yt-ad-optimizer-19/repro/repro-stepper-ax-name.js`
  - Unit suite: `node --test tests/*.test.js`

---

### 3. Comment hygiene — LOW (aggregated)
- `lib/studio-ui.js:49` — `stepping only when its mouseup reaches it, and YouTube Studio swallows that mouseup, so one` → `stepping only when its mouseup reaches it, and inside YouTube Studio (likely because Studio swallows that mouseup) one` (aligns with PR #19's "A likely reason, not measured" per `measured-claims`)

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **`everyIn`/`startIn` `change` handlers in `lib/studio-ui.js:633,654` omit upper-bound checks (`<= 1800`, `<= 86400`)** — Pre-existing at `5363307` and untouched by this branch; `nextStepValue` clamps button steps to `[min, max]`, while manual typing keeps the same handler contract as `cGapIn`, `qGapIn`, and `qDurIn`.
- **`startIn` `scrollWidth` (64px) exceeding `clientWidth` (62px) at `86400` with `padding-right: 20px`** — Measured in headless Chromium against both `5363307` and `HEAD`: `sw: 64, cw: 62, w: 64` is identical to `$BASE`.
- **`nextStepValue('', 1, 1, 1800, 1)` returning `2` instead of `1` (stepping from `min` rather than `0`)** — Intentional, explicitly documented in `lib/studio-ui.js:33`, and asserted in `tests/studio-ui.test.js:44`.
- **`nextStepValue` clamping to `0` when `min` is omitted (`NaN`)** — Unreachable across all six Studio bar number inputs (`lib/studio-ui.js:627,648,705,740,761,859`), each of which sets finite `min`, `max`, and `step`.
- **Stepper buttons omitting `input.disabled` / `input.readOnly` checks** — Verified via `git grep -n 'disabled' lib/studio-ui.js`: none of the six number inputs are ever disabled or made read-only (busy runs replace the entire bar with `.progress-wrap`).
- **`btn.addEventListener('mousedown', (e) => e.preventDefault())` at `lib/studio-ui.js:62`** — Load-bearing and verified in Chromium: keeps focus on the `<input>` so `render()`'s `hasFocusedInput` guard does not unmount the bar mid-click, and prevents label text selection on rapid double-clicks.
- **`docs/design-notes-v2.md:26` mentioning `(15s/30s/60s)`** — Historical v2.0 design brief listing example short intervals, not user-facing documentation claiming a 15s floor.
- **Popup `<input type="number">` controls keeping native spin buttons** — Intentional: `popup.html` runs in the extension's own popup document isolated from YouTube Studio's DOM/event listeners, and Spec 2 scopes `numberField` to the Studio bar.
- **`.customize-grid .num { margin-left: auto }` replacing `.customize-grid input[type=number] { margin-left: auto }`** — Verified in headless Chromium that `qGapIn`, `qDurIn`, and `paceIn` retain exact `82px × 30px` right-aligned layout (`x: 303..385`).

## Minor / nits
None.

## Test quality
tests added: 4 (`tests/studio-ui.test.js`) · green against `$BASE` (assert nothing new): 0 (all 4 throw `TypeError` on `$BASE` because `nextStepValue`/`numberField` are new; against a no-op stub 3/4 fail and against an unclamped stub 3/4 fail, so all 4 assertions go red on real regressions) · tautology shapes found: 0 · removal tests found: 0 · **coverage gap (Finding 1, MEDIUM):** none of the 4 tests exercise the live-reported 1s interval floor/step fix (`popup.html`, `popup.js`, `createStudioUI`) or verify that `createStudioUI` wires its six number boxes through `numberField`; strengthen `tests/studio-ui.test.js` per Finding 1 while keeping the 4 existing tests and the browser-limit comment at lines 3–4.

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 57/57; `node --check` passes on all 20 JS files; `manifest.json` parses cleanly at `2.0.2`.
- **Commit hygiene:** Working tree is clean apart from pre-existing untracked `dist/` and `docs/reviews/`. PR #19 is already open on `fix/interval-steps-and-studio-steppers` with two focused commits (`c17bd35` and `dc7e2a7`); leave `dist/` untracked and out of the PR.
- **Likely reviewer asks:** Automated tests for the 1s interval floor/step fix in `popup.js`/`popup.html` and Studio bar wiring (Finding 1), clean screen-reader names on the custom stepper fields (Finding 2), and a quick Firefox check on `appearance: textfield` hiding native spin buttons.

## Verdict
**Not ready** — fix **Finding 1 (MEDIUM)** before merging PR #19 (add automated tests for the live-reported 1s interval floor/step fix in `popup.html`/`popup.js` and `createStudioUI` wiring of the six `numberField` inputs). **Findings 2 and 3 (LOW)** are tiny, self-contained improvements (2-line AXTree fix with preserved Chromium repro, 1-line comment hedge) that can be fixed in the same pass or tracked as follow-ups.

## Remediation — 2026-12-18
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `0cb759d` yt-ad-optimizer#19 pre-PR review 1 finding 1: no tests cover the 1s interval fix or the Studio bar wiring | red→green: each of the 13 reverts in the brief's Proof (popup.js `>= 15`; popup.html Every min 15, Every step 15, Start step 15; studio-ui.js everyIn.min 15, everyIn.step 15, startIn.step 15; unwrapping numberField on all six inputs) makes `node --test tests/studio-ui.test.js` fail; `node --test tests/*.test.js` 63 pass | 0 | proved by execution |
| 2 (LOW) | deferred | — | — | end report |
| 3 (LOW) | deferred | — | — | end report |

### Known regressions, deferred
None.

### Rework briefs
None.

## Approach decisions
- Popup and Studio bar wiring tests: a self-contained fake DOM in `tests/studio-ui.test.js` that parses the real `popup.html` markup and the `innerHTML` templates in `lib/studio-ui.js`, running the real scripts through `vm.runInNewContext`, mirroring `tests/queue-launcher.test.js`. No new dependency.
- The popup `step` attributes are asserted on the parsed markup: `popup.js` never reads `step`, and its only effect is the browser's native spinner.
