# Pre-PR review: yt-ad-optimizer#33 Build the store zips with one command

**Branch:** `yt-ad-optimizer-33-package-script` vs `origin/main` (merge-base `96cfc63` — yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link and release 2.0.4 (#26))
**Reviewed at:** HEAD `01d27d9` (yt-ad-optimizer#33 Build the store zips with one command), clean working tree (0 uncommitted files, 0 untracked files), 4 files total, +287 / −0 (`.gitignore`, `README.md`, `scripts/package.js`, `tests/package.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#33`, commit `01d27d9` (yt-ad-optimizer#33 Build the store zips with one command), commit `ea5134f` (yt-ad-optimizer#23 pre-PR review 2) and `/Users/nick/Developer/yt-ad-optimizer/dist/2.0.4/mid-roll-manager-2.0.4-{chrome,firefox}.zip`, `manifest.json`, `popup.html`, `popup.js`, `content.js`, `README.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 72/72 pass across 9 files (14 suites), including 9/9 in `tests/package.test.js` |
| JS syntax check | `node --check scripts/package.js && node --check tests/package.test.js` | passed (exit 0) |
| Em-dash check in diff | `git diff 96cfc63 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Byte-for-byte match against 2.0.4 store zips | Built from `ea5134f` via `Package.build(tmpClone, 'ea5134f')` with live `npx -y addons-linter@10.18.0` and compared SHA-256 and raw buffers against `/Users/nick/Developer/yt-ad-optimizer/dist/2.0.4/mid-roll-manager-2.0.4-{chrome,firefox}.zip` | exact match (`20e6d9cfd9b9bd8ae7cf41d696b9ca5707cf7113d3b255cd0b7321c24be4cd68`, 90,726 bytes, Chrome and Firefox both `true`) |
| Live `addons-linter@10.18.0` run (cached & cold cache) | Ran `npx -y addons-linter@10.18.0 --output json` on `ea5134f` zip (both warm cache and fresh empty `NPM_CONFIG_CACHE`), corrupt zip, missing file, and broken manifest zip | `ea5134f`: exit 0, 0 errors, 0 notices, 9 accepted warnings (`lintProblems` = `[]`), cold-cache `npm` warnings stay on stderr; broken manifest: exit 1 with valid JSON (`lintProblems` reports 4 errors + 1 new warning); corrupt zip: exit 0 with `BAD_ZIPFILE` error (`file: undefined`) |
| End-to-end CLI run on HEAD + overwrite guard + `.gitignore` | Ran `node scripts/package.js` twice in a temp clone of `01d27d9`, listed zip entries via `unzip -Z1`, checked `git status --porcelain` | run 1 exited 0, wrote both 2.0.4 zips with the exact 22 `SHIP` files (no `scripts/`, `tests/`, `.gitignore`, `docs/`, `silence-probe.js`), `git status` clean (`dist/` ignored); run 2 exited 1 with `already exists` |
| `runLinter` failure-path probing | Tested missing `npx` (`ENOENT`), offline `npx` (`ENOTCACHED`), stubbed `npx` with stdout-only error and empty stderr, `SIGKILL`, and valid non-report JSON `{}` via `docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js` | `ENOENT` and `ENOTCACHED` surfaced clear errors without writing zips; stdout-only failure and `SIGKILL` printed blank reason after `: `; `{}` leaked `Cannot read properties of undefined (reading 'map')` (Confirmed Finding 1) |
| Manifest, popup, and dynamic injection coverage | Inspected `manifest.json`, `popup.html`, and `popup.js:780-800` (`chrome.scripting.executeScript`) against `SHIP` | all 22 `SHIP` files match every runtime asset and script plus `PRIVACY.md`, `README.md`, and `icons/icon.svg` |
| Phase 4.5 tautology audit | Extracted `$BASE` (`96cfc63`) via `git archive` into a temp folder (no `git worktree add` per non-Claude reviewer rules), copied `tests/package.test.js`, ran against stubbed `scripts/package.js` (empty exports, then populated constants with stub functions), and read all 9 tests for removal/copy/tautology shapes | 8/8 runnable tests failed with real assertion failures against the stub (test 1 skipped only because temp extract had no `.git`); 0 tautological, copy, or removal tests found |
| Base-checkout full-suite baseline | not run (no `git worktree add` per non-Claude reviewer rules; `$BASE` had no `scripts/package.js` or `tests/package.test.js` and all 72 HEAD tests pass) | not needed |

**Overall:** The packaging script meets all eight functional acceptance criteria of `nick-vogel/yt-ad-optimizer#33`: running it against `ea5134f` reproduces the shipped 2.0.4 Chrome and Firefox zips byte for byte, live `addons-linter@10.18.0` passes with the 9 accepted warnings, no runtime extension files changed, and the script does not ship. One MEDIUM defect blocks opening the PR: `runLinter`'s `try/catch` error path has zero test coverage (`test-every-fallback-path`) and silently drops the failure cause when `npx` fails with empty stderr or emits non-report JSON. Fix Finding 1 (and optionally drop the one restating comment in Finding 2) before opening the PR.

## Approach decisions
- **Dependency injection via default parameters (`scripts/package.js`)**: `build(dir, ref, lint = runLinter)` already injects collaborators through an optional final parameter with the production default. Testing `runLinter` offline mirrors this precedent (`runLinter(zip, runner = spawnSync)`) instead of mutating global `process.env.PATH` in unit tests.
- **How `runLinter` reports a failure:** signal or exit code first, then stderr, then stdout, joined on one line. The brief put stderr first, but an npm deprecation notice there would hide a signal. The tests use a fake `npx` on the PATH in place of an injected runner, so they exercise the real process call.

## Confirmed Issues

### 1. `runLinter` `catch` path is untested and drops failure details when stderr is empty or stdout is non-report JSON — MEDIUM
- **Location:** `scripts/package.js:88-96`, `tests/package.test.js:19-141`
- **Attribution:** Introduced — `git show 96cfc63:scripts/package.js` fails (file absent at `$BASE`); `git log --oneline --reverse -S'runLinter' 96cfc63..HEAD` shows `01d27d9` (`yt-ad-optimizer#33 Build the store zips with one command`).
- **Real-world trigger:** Running `node scripts/package.js` when `npx` or `addons-linter` is killed by a signal, fails with diagnostics on stdout only, or prints unexpected JSON; also directly violates the global `test-every-fallback-path` rule because `runLinter` and its `catch (_)` block have zero test coverage in `tests/package.test.js`.

**Evidence** — `scripts/package.js:88-96`
```js
function runLinter(zip) {
  // The linter exits 1 when it finds an error, and still prints its report.
  const run = spawnSync('npx', ['-y', LINTER, '--output', 'json', zip], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  try {
    return JSON.parse(run.stdout);
  } catch (_) {
    throw new Error('the add-on linter did not run, so no zip was written: ' + (run.error ? run.error.message : run.stderr.trim()));
  }
}
```

**Failure mode** — Every test in `tests/package.test.js` injects a stub `lint` callback, so `runLinter` is never called in the test suite (`test-every-fallback-path`). Executing `node docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js` proves three concrete failure-path breaks (while confirming no zip is written in any of them):
1. Stubbed `npx` prints `lint failed on stdout` to stdout with empty stderr and exits 2 → `runLinter` drops both `run.stdout` and the `JSON.parse` error and throws `"the add-on linter did not run, so no zip was written: "`.
2. Stubbed `npx` is killed by `SIGKILL` (empty stdout and stderr) → throws `"the add-on linter did not run, so no zip was written: "` with no signal reported.
3. Stubbed `npx` prints valid non-report JSON `{}` and exits 1 → `runLinter` returns `{}` without checking `report.errors` / `report.warnings`, and `lintProblems` throws `"Cannot read properties of undefined (reading 'map')"` instead of `"the add-on linter did not run..."`.

**Recommended fix**
```diff
--- a/scripts/package.js
+++ b/scripts/package.js
@@ -88,12 +88,19 @@ function lintProblems(report) {
-function runLinter(zip) {
-  // The linter exits 1 when it finds an error, and still prints its report.
-  const run = spawnSync('npx', ['-y', LINTER, '--output', 'json', zip], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
+function runLinter(zip, runner = spawnSync) {
+  const run = runner('npx', ['-y', LINTER, '--output', 'json', zip], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
+  if (run.error) {
+    throw new Error('the add-on linter did not run, so no zip was written: ' + run.error.message);
+  }
   try {
-    return JSON.parse(run.stdout);
-  } catch (_) {
-    throw new Error('the add-on linter did not run, so no zip was written: ' + (run.error ? run.error.message : run.stderr.trim()));
+    const report = JSON.parse(run.stdout);
+    if (!report || !Array.isArray(report.errors) || !Array.isArray(report.warnings)) {
+      throw new Error('unexpected linter output');
+    }
+    return report;
+  } catch (error) {
+    const detail = (run.stderr && run.stderr.trim())
+      || (run.stdout && run.stdout.trim())
+      || (run.signal ? 'killed by ' + run.signal : error.message);
+    throw new Error('the add-on linter did not run, so no zip was written: ' + detail);
   }
 }
@@ -122,7 +129,7 @@ function build(dir, ref, lint = runLinter) {
-module.exports = { SHIP, LEAVE_OUT, ACCEPTED_WARNINGS, checkFiles, lintProblems, build };
+module.exports = { SHIP, LEAVE_OUT, ACCEPTED_WARNINGS, checkFiles, lintProblems, runLinter, build };
```
(Keep the existing load-bearing comment on `scripts/package.js:89` above `const run = runner(...)`.) In `tests/package.test.js`, add tests for `Package.runLinter` covering spawn error (`run.error`), stderr failure, stdout-only non-JSON failure, signal kill, non-report JSON, and exit-1 valid JSON error report, plus a `Package.build` test confirming a throwing linter writes no zip.

**Remediation brief**
- **Design intent:** `runLinter` invokes `npx -y addons-linter@10.18.0 --output json <zip>` and returns a parsed report object with `errors` and `warnings` arrays. Because `addons-linter` exits with status `1` whenever it finds add-on errors while still emitting valid JSON on stdout, `runLinter` must accept exit `1` when stdout parses as a valid report, and must fail closed with `"the add-on linter did not run, so no zip was written: <cause>"` for any spawn error, signal termination, non-JSON output, or malformed report JSON, always surfacing a non-empty cause.
- **Full surface:**
  - `scripts/package.js:88-96` (`runLinter` implementation and optional `runner = spawnSync` parameter, preserving the line 89 external-tool comment)
  - `scripts/package.js:125` (`module.exports` adding `runLinter`)
  - `tests/package.test.js:113-141` (new tests covering `runLinter` failure paths and valid exit-1 report parsing, plus `build` leaving `dist/` absent when `lint` throws)
- **Must preserve:**
  - `addons-linter` exiting `1` with valid JSON (`{ errors: [...], warnings: [...] }`) must still return the report so `lintProblems` lists the specific errors and new warnings (verified live with `badext.zip`).
  - Missing `npx` (`ENOENT`) and offline `npx` (`ENOTCACHED`) must continue throwing `"the add-on linter did not run, so no zip was written: <message>"` without creating `dist/`.
  - All 72 existing tests in `node --test tests/*.test.js` (including all 9 in `tests/package.test.js`) must continue passing, and `Package.build(..., 'ea5134f')` must stay byte-identical to the 2.0.4 store zips.
- **Do not touch:** Do not change `lintProblems`'s handling of fewer-than-accepted warnings or `report.notices` (see Reviewed and Dismissed #1), and do not change `SHIP`, `LEAVE_OUT`, or `readVersion` (see Reviewed and Dismissed #2–#4).
- **Proof:** `node docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js` (currently exits `1` failing all 3 cases; must exit `0` after the fix) and `node --test tests/*.test.js` (must pass with the new `runLinter` failure-path tests).

### 2. Comment hygiene — LOW (aggregated)
- `tests/package.test.js:25` — `// A small repository with every file that ships, one file that does not, and one commit.` → delete (restates the 12-line `makeRepo` helper directly below it; `comments-must-be-load-bearing`).

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **1. `scripts/package.js:77-86` (`lintProblems`) ignoring resolved accepted warnings and `report.notices`** — `tests/package.test.js:134` explicitly pins that fewer warnings than `ACCEPTED_WARNINGS` returns `[]` so fixing existing warnings does not break packaging, and `nick-vogel/yt-ad-optimizer#33` specifies comparing against accepted warnings (`notices` are informational in `addons-linter` and `0` on 2.0.4).
- **2. `scripts/package.js:62-75` (`readVersion`) regex matching on `content.js` and `manifest.json`** — Grepped all 18 `catch` lines in `content.js`; only line 34 matches `/catch \(_\) \{ return '([\d.]+)'; \}/`, and non-matching edits fail closed (`not found`). Manufactured `manifest.json` values like `".."` or `"not found"` are rejected by `addons-linter` (`VERSION_FORMAT_INVALID`) before `dist/` is created.
- **3. `README.md` edited despite acceptance criterion "No extension file changes"** — `README.md` is in `SHIP` because it shipped in 2.0.4, and the issue explicitly requires updating `README.md` to document how to run the script; zero runtime extension files (`manifest.json`, `content.js`, `popup.*`, `lib/*`, `page-bridge.js`, `selectors.js`, `icons/*`) changed.
- **4. `scripts/package.js:114` (`git archive ... ...SHIP`) omitting `--` before pathspecs** — `SHIP` is a hardcoded constant list of 22 extension paths, none starting with `-` or containing git pathspec magic; no external input reaches `...SHIP`.
- **5. `scripts/package.js:118` two-file `copyFileSync` loop not atomic across Chrome and Firefox zips** — Both paths are checked up front with `fs.existsSync` (`scripts/package.js:109`) and written with `fs.constants.COPYFILE_EXCL`; a race strictly between copying two 90 KB files does not overwrite any existing zip.
- **6. `scripts/package.js:3-7, 16, 41, 45, 89` and `tests/package.test.js:135` comments** — Each carries load-bearing CLI usage, list invariants, external AMO approval/version provenance, `addons-linter` exit-1 behavior, or multiset test intent matching repo precedent (`silence-probe.js:1-9`, `tests/queue.test.js:82`).
- **7. `tests/package.test.js:50-53` using `git ls-files -z` instead of `git ls-tree HEAD`** — Checking the git index catches newly staged files during local test runs before committing, and `{ skip: !IN_GIT }` cleanly handles non-git archives while working in git worktrees where `.git` is a file.

## Minor / nits
- `scripts/package.js:78`: For package-level `addons-linter` errors that omit `item.file` (observed live with `BAD_ZIPFILE`), `item.code + ' ' + item.file` formats as `error: BAD_ZIPFILE undefined`; `item.file ? item.code + ' ' + item.file : item.code` would read cleaner while still failing closed.
- `tests/package.test.js`: Adding a short top-of-file note (mirroring `tests/studio-ui.test.js:3-4`) stating that unit tests stub `addons-linter` for offline speed and that `node scripts/package.js` exercises the real Mozilla linter would make the offline test boundary explicit.

## Test quality
Tests added: 9 (`tests/package.test.js`) · green against `$BASE` (assert nothing new): 0 (8/8 runnable tests failed with real assertion errors against a stubbed `scripts/package.js`; test 1 skipped only because the temp `$BASE` extract has no `.git`) · tautology / removal / copy shapes found: 0. Coverage gap: `runLinter` (`scripts/package.js:88-96`) is never invoked in `tests/package.test.js` (tracked as Finding 1).

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 72/72; `node --check` passes on both new JS files; 0 em-dashes in diff; live `node scripts/package.js` tested cleanly on both `ea5134f` (byte-identical to 2.0.4 store zips) and `01d27d9`.
- **Commit hygiene:** Working tree was clean at review start (`01d27d9`); only `docs/reviews/yt-ad-optimizer-33/pre-pr-review-1.md` and `docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js` were created by this review.
- **Likely reviewer asks:** Resolve Finding 1 (add `runLinter` failure-path handling and tests) and re-run `node docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js` plus `node --test tests/*.test.js`.

## Verdict
**Not ready to open PR as-is.** Gate: fix **Finding 1 (MEDIUM)** (`runLinter` untested `catch` path and dropped failure details / unvalidated report shape) before opening the PR. **Finding 2 (LOW)** is a one-line comment cleanup that can be addressed alongside it or as a follow-up.

## Remediation — 2026-12-29
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `e15512f` pre-PR review 1 finding 1: say why the add-on linter did not run | red→green: `node --test tests/package.test.js` and `node docs/reviews/yt-ad-optimizer-33/repro/repro-runlinter-failure-modes.js` | 0 in the fix, 1 on a test helper | fixed |
| 2 (LOW) | not worked | n/a | n/a | deferred, below MEDIUM |
