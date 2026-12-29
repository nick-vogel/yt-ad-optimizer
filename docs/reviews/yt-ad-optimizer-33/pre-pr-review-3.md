# Pre-PR review: yt-ad-optimizer#33 Build the store zips with one command (re-check of pre-pr-review-1)

**Branch:** `yt-ad-optimizer-33-package-script` vs `origin/main` (merge-base `96cfc63`, yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link and release 2.0.4 (#26))
**Reviewed at:** HEAD `d0fb45b` (yt-ad-optimizer#33 pre-PR review 1 remediation record), clean working tree (0 uncommitted files, 0 untracked files)
**Re-check of:** `docs/reviews/yt-ad-optimizer-33/pre-pr-review-1.md` (added at `2b255eb`, yt-ad-optimizer#33 pre-PR review 1)
**Scope (fix commits):** `e15512f` (yt-ad-optimizer#33 pre-PR review 1 finding 1: say why the add-on linter did not run), 2 files (`scripts/package.js`, `tests/package.test.js`), +43 / -6
**Reviewed against:** `docs/reviews/yt-ad-optimizer-33/pre-pr-review-1.md` (Finding 1 remediation brief, Approach decisions, and Remediation closure table), `docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js`, parent commit `e15512f^` (`5845135`, yt-ad-optimizer#33 pre-PR review 2)
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Surface match against closure table | `DOC_AT=$(git log --diff-filter=A --format=%H -1 -- docs/reviews/yt-ad-optimizer-33/pre-pr-review-1.md)` (`2b255eb`) and `git log --reverse --format='%H %s' "$DOC_AT"..HEAD --grep "pre-PR review 1 finding"` | matched closure table exactly: 1 fix commit (`e15512f`) for Finding 1; Finding 2 deferred |
| Preserved Finding 1 repro | `node docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js` | passed (exit 0: all 3 failure modes surfaced actionable errors without writing zips) |
| Package unit suite (including added regression tests) | `node --test tests/package.test.js` | 11/11 pass (2 new tests added by `e15512f`) |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 74/74 pass across 9 files (14 suites) |
| Added regression test red-check against parent | Copied `e15512f^:scripts/package.js` (`5845135`) and HEAD `tests/package.test.js` into a temp folder (`mktemp -d`) and ran `node --test` | failed as expected on `says why the linter did not run, and writes no zip` (exit 1, 9 pass / 1 fail) |
| Parent vs HEAD side-by-side behavior check | Loaded `e15512f^:scripts/package.js` and HEAD `scripts/package.js` in `mktemp -d` and ran 14 synthetic `npx` cases (clean report, 9 accepted warnings, exit-1 error report, exit-0 new-warning report, `ENOENT`, `ENOTCACHED` stderr, stdout-only exit 2, bare `SIGKILL`, `SIGKILL` with `npm warn` on stderr, and `{}` / `null` / `[]` / missing `warnings` / missing `errors` JSON) | 0 regressions: all passing, exit-1 error, new-warning, and `ENOENT` paths matched; stderr failure still reported the stderr cause (now prefixed with `exit code 1: `); all 8 failure-detail and non-report JSON gaps from Finding 1 are closed |
| Live `addons-linter@10.18.0` parent vs HEAD comparison | Built `ea5134f` (yt-ad-optimizer#23 pre-PR review 2) in two fresh temp clones using parent and HEAD `scripts/package.js` with live `runLinter`, and compared SHA-256 against `/Users/nick/Developer/yt-ad-optimizer/dist/2.0.4/mid-roll-manager-2.0.4-{chrome,firefox}.zip` | exact match on parent, HEAD, and shipped 2.0.4 zips (`20e6d9cfd9b9bd8ae7cf41d696b9ca5707cf7113d3b255cd0b7321c24be4cd68` for Chrome and Firefox) |
| JS syntax and em-dash check on `e15512f` | `node --check scripts/package.js && node --check tests/package.test.js` and `git show e15512f \| grep -n $'\xe2\x80\x94'` | syntax ok (exit 0); 0 em-dashes |

**Overall:** Commit `e15512f` fully closes Finding 1 (MEDIUM) from `docs/reviews/yt-ad-optimizer-33/pre-pr-review-1.md` and introduces zero regressions against its parent `5845135`. The preserved repro passes, both new regression tests pass (and go red against `e15512f^`), all 74 unit tests pass, and live `addons-linter@10.18.0` output on `ea5134f` remains byte-identical to the shipped 2.0.4 Chrome and Firefox zips. No blocking findings remain from `pre-pr-review-1.md`.

## Prior-review closure
- **Fully fixed (1 of 2):** Finding 1 (MEDIUM, `runLinter` untested `catch` path and dropped failure details / unvalidated report shape) closed by `e15512f`.
- **Partially fixed (0 of 2):** None.
- **Untouched / deferred (1 of 2):** Finding 2 (LOW, comment hygiene on `tests/package.test.js:25`), intentionally deferred below MEDIUM in the `pre-pr-review-1.md` closure table.

## Approach decisions
- **How `runLinter` reports a failure (carried from `pre-pr-review-1.md`):** signal or exit code first, then stderr, then stdout (capped at 1000 chars), joined on one line (`scripts/package.js:92-94`). Leading with signal/exit code prevents an `npm warn` on stderr from hiding a signal kill. The unit tests place a fake `npx` script ahead of `PATH` (`tests/package.test.js:41-53`) rather than injecting a `spawnSync` stub, so they exercise the real subprocess call without network access.

## Confirmed Issues
None.

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **1. `scripts/package.js:90-94` parsing `run.stdout` before checking `run.error`** : On spawn failures such as `ENOENT`, `run.stdout` is `null`, `JSON.parse(null)` returns `null`, the `report && Array.isArray(...)` guard rejects it, and the `run.error` branch throws `run.error.message` without touching `run.stderr.trim()`. Verified on both parent and HEAD with missing `npx`.
- **2. `tests/package.test.js:41-53` mutating `process.env.PATH` in `withPath` / `withNpx`** : `withPath` restores `process.env.PATH` in `finally`, `node:test` runs the `it` blocks sequentially inside `describe`, `withNpx` prepends its temporary `bin` directory so `git` stays reachable for `Package.build`, and the `ENOENT` case invokes `Package.runLinter` directly so no other binary is needed on `PATH`.

## Minor / nits
None.

## Test quality
Tests added in `e15512f`: 2 (`says why the linter did not run, and writes no zip` and `reads the report of a linter that exits 1 because it found an error` in `tests/package.test.js:143-163`). Verified red against `e15512f^:scripts/package.js` (`says why the linter did not run, and writes no zip` fails with `AssertionError` on the stdout-only exit-2 case) and green at HEAD (11/11 in `tests/package.test.js`, 74/74 overall).

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 74/74; `node --check` passes on `scripts/package.js` and `tests/package.test.js`; preserved repro exits 0; live `addons-linter@10.18.0` matches the 2.0.4 store zips byte for byte.
- **Commit hygiene:** Working tree was clean at review start (`d0fb45b`); only `docs/reviews/yt-ad-optimizer-33/pre-pr-review-3.md` was added by this re-check.
- **Likely reviewer asks:** None blocking from `pre-pr-review-1.md`; Finding 2 (LOW, deleting the restating comment at `tests/package.test.js:25`) remains optional cleanup.

## Verdict
**Ready to open PR as-is** with respect to `docs/reviews/yt-ad-optimizer-33/pre-pr-review-1.md`. Finding 1 (MEDIUM) is closed with zero regressions; Finding 2 (LOW) is deferred below MEDIUM and does not block opening the PR.
