# Pre-PR review: yt-ad-optimizer#50 Redraw the Studio bar only when something in it changed (adversarial re-check of pre-pr-review-3)

**Branch:** `yt-ad-optimizer-50-redraw-only-on-change` vs `origin/main` (merge-base `1d14305fdca4c35d6e275c14b477cb25ff47bc31`, `yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53)`)
**Reviewed at:** HEAD `7f308e49044bef64d238d4e8c4f541a8fa921260` (`yt-ad-optimizer#50 pre-PR review 3 remediation record`) + 0 files with uncommitted changes, 11 files total, +1895 / −27
**Delta under review:** Re-check of `docs/reviews/yt-ad-optimizer-50/pre-pr-review-3.md` (added at `f41c235e603404f5b0c01eba409d25d7e74f7492`, `yt-ad-optimizer#50 pre-PR review 3`). Fix commits in scope:
- `9765f7e2c605ef889ebab3fe9661cd061a646cf9` (`yt-ad-optimizer#50 pre-PR review 3 finding 1: a new panel width made the next page change replace every button`) — 2 files changed, +63 / −11 (`lib/studio-ui.js`, `tests/studio-bar.test.js`).
- `347d68fe546278bda629ae788b9f1d29bc93eed5` (`yt-ad-optimizer#50 pre-PR review 3 finding 2: leaving a number box replaced the controls in the other region`) — 2 files changed, +72 / −3 (`lib/studio-ui.js`, `tests/studio-bar.test.js`).
Matches the closure table in `pre-pr-review-3.md` (Finding 3 was deferred as LOW).
**Reviewed against:** `docs/reviews/yt-ad-optimizer-50/pre-pr-review-3.md` (Findings 1 and 2 remediation briefs, Must preserve, Do not touch, and preserved repros `r3-break-1-measure-panel-latches-needs-draw.test.js` and `r3-break-2-blur-change-replaces-other-region.test.js`)
**Date:** 2026-12-30
**Reviewer:** Gemini Neon (High), adversarial re-check

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Fix commit scope discovery | `git log --reverse --format='%H %s' f41c235e603404f5b0c01eba409d25d7e74f7492..HEAD --grep "pre-PR review 3 finding"` | 2 commits (`9765f7e2`, `347d68fe`), matching the `pre-pr-review-3.md` closure table |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -n 1 -P 4 node --check` | Passed |
| Full unit test suite on HEAD | `node --test tests/*.test.js` | 192 passed, 0 failed (33 suites) |
| Preserved repro for Finding 1 | `node --test docs/reviews/yt-ad-optimizer-50/repro/r3-break-1-measure-panel-latches-needs-draw.test.js` on `9765f7e2^` (`f41c235e`, in `mktemp -d`) vs HEAD (`7f308e49`) | 0/5 on `9765f7e2^`; 5/5 on HEAD |
| Preserved repro for `pre-pr-review-1` Finding 2 (same `measurePanel()` defect) | `node --test docs/reviews/yt-ad-optimizer-50/repro/break-2-panel-width-spurious-redraw.test.js` on `9765f7e2^` (`f41c235e`, in `mktemp -d`) vs HEAD (`7f308e49`) | 0/3 on `9765f7e2^`; 3/3 on HEAD |
| New tests in `9765f7e2` against parent oracle | Extracted `9765f7e2^` (`f41c235e`) in `mktemp -d`, copied `9765f7e2:tests/studio-bar.test.js`, ran `node --test tests/studio-bar.test.js` | All 5 new tests failed on `9765f7e2^`; all 5 passed on HEAD |
| Preserved repro for Finding 2 | `node --test docs/reviews/yt-ad-optimizer-50/repro/r3-break-2-blur-change-replaces-other-region.test.js` on `347d68fe^` (`9765f7e2`, in `mktemp -d`) vs HEAD (`7f308e49`) | 0/3 on `347d68fe^`; 3/3 on HEAD |
| New tests in `347d68fe` against parent oracle | Extracted `347d68fe^` (`9765f7e2`) in `mktemp -d`, copied `347d68fe:tests/studio-bar.test.js`, ran `node --test tests/studio-bar.test.js` | 4/9 new tests failed on `347d68fe^` (3 Pacing-blur-to-Add tests + 1 refused-bar-blur-to-Inspector-row test); 5/9 passed on `347d68fe^` (Must-preserve guards for Start, Cleanup gap, Quiet Breaks gap/length, and narrow-bar Customize Every); 9/9 passed on HEAD |
| Preserved repro for `pre-pr-review-1` Finding 1 (regression check) | `node --test docs/reviews/yt-ad-optimizer-50/repro/break-1-typing-latched-needs-draw.test.js` on HEAD (`7f308e49`) | 3/3 passed on HEAD |
| Parent-vs-HEAD regression probes around changed lines | Ran executed probes in `mktemp -d` on `9765f7e2` and HEAD (`7f308e49`) covering: Inspect resize while typing in bar, Customize resize without spurious redraw, invalid sponsor timestamp reset, stepping Pacing via `+`, clamping Pacing `5000` while focused then leaving to Add, and every `<input>`/`<select>` `'change'` listener in `lib/studio-ui.js` | Held across all probes; no regressions found |
| Real browser / live YouTube Studio check | Not run (no Chromium or live YouTube Studio harness in this environment) | Not run; DOM, focus, resize, and event behavior verified in the Node fake-DOM harness |

**Overall:** Both MEDIUM findings from `pre-pr-review-3.md` are closed by `9765f7e2` and `347d68fe`, with every preserved repro moving from 0% to 100% pass and no regressions introduced across `lib/studio-ui.js` or the 192-test suite. Commit `9765f7e2` also closes the deferred LOW Finding 2 from `pre-pr-review-1.md`. Only the deferred LOW Finding 3 (`sameValue()` on manufactured `NaN` vs `null` in `patch.settings`) remains unworked as an optional follow-up.

## Prior-review closure

- **Finding 1 (MEDIUM, `measurePanel()` unconditionally latches `needsDraw` and runs after `needsDraw = false` and `renderBar()` in `draw()`):** **Fully fixed** by `9765f7e2` (`yt-ad-optimizer#50 pre-PR review 3 finding 1: a new panel width made the next page change replace every button`). `measurePanel()` now returns `redraw` (`nextCompact !== compact || (openTool === 'inspect' && width !== panelWidth)`) without mutating `needsDraw`, `ResizeObserver` and `updateState()` branch on that return value, and `draw()` calls `measurePanel()` at entry before clearing `needsDraw` and calling `renderBar()` (including when `!openTool`). Preserved repro `r3-break-1-measure-panel-latches-needs-draw.test.js` moves from 0/5 on `9765f7e2^` to 5/5 on HEAD, all 5 new regression tests in `tests/studio-bar.test.js` fail on `9765f7e2^` and pass on HEAD, and `pre-pr-review-1.md` Finding 2's repro (`break-2-panel-width-spurious-redraw.test.js`) moves from 0/3 to 3/3.
- **Finding 2 (MEDIUM, blanket `rootEl` capture `'change'` listener sets global `needsDraw = true`, replacing buttons or rows in the other region when an input commits on blur):** **Fully fixed** by `347d68fe` (`yt-ad-optimizer#50 pre-PR review 3 finding 2: leaving a number box replaced the controls in the other region`). The blanket `rootEl` capture `'change'` listener is removed, `notifySettingsChanged()` sets `needsDraw = true` for all plan-affecting edits, and all 6 number inputs (`everyIn`, `startIn`, `cGapIn`, `qGapIn`, `qDurIn`, `paceIn`) call `markInputRegionStale(input)` to mark only `barStale` or `customizeStale`. Preserved repro `r3-break-2-blur-change-replaces-other-region.test.js` moves from 0/3 on `347d68fe^` to 3/3 on HEAD, and all 9 new tests in `tests/studio-bar.test.js` pass on HEAD (4 red on parent, 5 Must-preserve guards).
- **Finding 3 (LOW, `sameValue()` diverges from `planSettingsChanged()` on `NaN` vs `null` in `patch.settings`):** **Untouched (deferred)**, below MEDIUM and outside the remediation pass and this re-check.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: Inspect panel resize via `ResizeObserver` while typing in a bar number box (`lib/studio-ui.js:322-326`, `lib/studio-ui.js:1277-1317`) — executed probe confirmed focus stays in `everyIn` while the Inspect waveform canvas redraws immediately at the new width.
- held: Customize panel resize via `ResizeObserver` followed by an unchanged page change (`lib/studio-ui.js:343-348`) — executed probe confirmed `--panel-width` updates to `400px` while both `Add` and Customize inputs keep identity across both the resize and the follow-up unchanged page change.
- held: Invalid sponsor timestamp `'abc'` typed in `spStartIn` and blurred to `Add` after removing the blanket capture `'change'` listener (`lib/studio-ui.js:832-836`) — executed probe confirmed `notifySettingsChanged()` sets `needsDraw = true` and resets `spStartIn` to `''` identically to `347d68fe^`.
- held: Stepping `Pacing (ms)` via the `+` button and typing an over-limit `Pacing (ms)` (`5000`) while staying focused then moving focus to `Add` (`lib/studio-ui.js:909-917`) — executed probe confirmed `Add` keeps identity throughout and `paceIn` clamps to `'2000'` once focus leaves and a page change arrives (improving on `347d68fe^`, which replaced `Add` and lost the clamp trigger).
- cleared: Completeness of `'change'` handlers after removing `rootEl` capture `'change'` (`lib/studio-ui.js:517, 668, 690, 709, 750, 786, 808, 832, 844, 889, 909, 1134`) — audited all 12 `<input>` and `<select>` `'change'` emitters in `lib/studio-ui.js`: all 6 number inputs call `markInputRegionStale()`, all plan-affecting inputs (`select`, `avoidCb`, `spStartIn`, `spEndIn`, `epCb`, and valid branches of the 5 plan number inputs) call `notifySettingsChanged()` (which sets `needsDraw = true`), and the Inspector slot checkbox calls `render()`. No other `<input>`, `<select>`, or `<textarea>` exists in `lib/studio-ui.js`.
- cleared: Do-not-touch boundaries for both findings (`fitBar()`, theme check in `mount()`, `drawStaleRegions()`, `isTypingIn()`, `keepFocus()`) — `git show 9765f7e2` and `git show 347d68fe` confirm none of those functions were modified, and `break-1-typing-latched-needs-draw.test.js` passes 3/3 on HEAD.

## Verdict

**No proven break. Ready to merge.** Both MEDIUM merge blockers from `pre-pr-review-3.md` (Findings 1 and 2) are closed with verified red-to-green repros and regression tests, and neither fix introduces a regression. Finding 3 (LOW, manufactured `NaN` vs `null` in `patch.settings`) remains deferred as an optional follow-up.
