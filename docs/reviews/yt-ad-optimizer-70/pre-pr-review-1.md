# Pre-PR review: yt-ad-optimizer#70 Remove tests that catch nothing and take the waste out of CI

**Branch:** `yt-ad-optimizer-70-trim-tests` vs `origin/main` (merge-base `71a72f3` — yt-ad-optimizer#67 Keep the Pause icon in place during a run (#68))
**Reviewed at:** HEAD `7f4a169` (`yt-ad-optimizer#70 Write the syntax check as a block, since its one-line form is not valid YAML`), clean working tree (0 uncommitted files, 0 untracked files), 11 files total, +357 / −85 (`.github/workflows/ci.yml`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`, `tests/audio-analysis.test.js`, `tests/executor.test.js`, `tests/late-waveform.test.js`, `tests/manifest.test.js`, `tests/overlay-math.test.js`, `tests/package.test.js`, `tests/planner.test.js`, `tests/queue-launcher.test.js`, `tests/queue.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#70`, open PR `nick-vogel/yt-ad-optimizer#71`, commits `ac04384` (`yt-ad-optimizer#70 Remove tests that repeat others and take the waste out of CI`) and `7f4a169`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`, `scripts/package.js`, `manifest.json`, `page-bridge.js`, `lib/*.js`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 188/188 pass across 36 suites, 0 fail, 0 skipped (2.10 s) |
| Full unit suite at `$BASE` (`71a72f3`) | Extracted `$BASE` via `git archive` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules) and ran `node --test tests/*.test.js` | 210 pass, 1 skipped (`!IN_GIT`), 0 fail (211 total tests, matching `test-verdicts.md`) |
| CI JS syntax check | `git ls-files -z '*.js' \| xargs -0 -r node -e 'for (const file of process.argv.slice(1)) vm.compileFunction(fs.readFileSync(file, "utf8").replace(/^#!.*/, ""), [], { filename: file })'` + bad-syntax exit check + `new vm.Script` check | Checked all 64/64 tracked `.js` files (exit 0); exited 1 through `xargs` on invalid syntax; CI run `52809235487` succeeded on `ubuntu-26.04` |
| Shipped-files & PR #55/#64 untouched check | Compared `git diff --name-only 71a72f3` against `Package.SHIP` in `scripts/package.js`; inspected PRs `#55` and `#64` via `gh pr view` | 0 shipped files changed; PRs `#55` and `#64` remain open and untouched on their own branches |
| Em-dash check in diff | `git diff 71a72f3 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Phase 4.5 tautology oracle | Copied all 9 modified test files from `HEAD` over `$BASE` (`71a72f3`) in `mktemp -d` and ran them | 138 pass, 1 skipped (`!IN_GIT`), 0 fail (expected: branch changes 0 shipped files); 0 removal tests, 0 copy tests, 0 tautology shapes |
| Mutation proofs for the 4 strengthened tests & 12h speed test | Applied targeted mutations to `lib/audio-analysis.js`, `lib/executor.js`, `lib/overlay-math.js`, and `lib/planner.js` on `$BASE` vs `HEAD` in `mktemp -d` | All 4 strengthened tests passed at `$BASE` and failed at `HEAD` (`opening-silence 2s gap`, `executor top-of-loop hidden check removed`, `overlay-math ignore filmstrip`, `planner DP ignores score`); 12h speed test passed 5/5 cold runs (`~100 ms`) and failed with `AssertionError` against a naive O(N*W) rolling scan |
| Differential mutation checks for deleted tests (`$BASE` vs `HEAD`) | Mutated `CURVES.light` and `CURVES.medium` in `lib/planner.js`, deleted `icons/icon16.png` on disk (unstaged git & non-git), mutated `page-bridge.js` to microtask yield, and omitted close `x` when `eligibleVisible === 0` in `lib/queue-ui.js` | **2 gaps proved:** 4/4 `CURVES.light`/`CURVES.medium` breaks caught at `$BASE` passed 188/188 at `HEAD` (Finding 1); unstaged and non-git deletion of `icons/icon16.png` caught at `$BASE` passed at `HEAD` (Finding 2). Microtask yield in `page-bridge.js` and `nothing eligible` close-button omission remained caught at `HEAD` |
| `test-verdicts.md` row & count audit | Scripted row parse of `docs/reviews/yt-ad-optimizer-70/test-verdicts.md` | 211 rows (`97` `good:`, `180 keep`, `8 trim`, `23 delete`, `211` with `Breaks > 0`), matching counts; `medium`/`light` and `names only files that exist` `Why` claims disproved by the differential mutations above |
| Base checkout `node --test` with `.git` | Not run via `git worktree add` | Non-Claude reviewer rules forbid `git worktree add`; simulated with `git archive` + `git init` in `mktemp -d` |

**Overall:** Most of the branch is solid: zero shipped files changed, all four strengthened tests now fail when their named rules break, the 12-hour CPU-time speed test eliminates clock-time flakiness while still failing on an O(N*W) scan, the `late-waveform.test.js` and `package.test.js` speedups preserve isolation and coverage, and the single-process CI syntax check compiles all 64 tracked `.js` files cleanly. However, deleting the `medium` and `light` rows from `guide curves over long silences` in `tests/planner.test.js` leaves `CURVES.light` completely unexecuted and `CURVES.medium` unguarded past 5 minutes, violating issue `#70`'s coverage guarantee and contradicting `test-verdicts.md` (Finding 1, MEDIUM). Deleting `names only files that exist` from `tests/manifest.test.js` also drops on-disk existence verification for unstaged deletions and non-git checkouts (Finding 2, LOW). Fix Finding 1 before merging PR `#71`.

## Approach decisions
- **Preserve one test per guide curve (`aggressive`, `medium`, `light`, `every_min`) in `tests/planner.test.js` using `room tone`:** keeps the 8 redundant `digital zero` and `constant level` cases deleted while restoring full curve-table coverage (`anchorsSec`, `minGapSec`) for `CURVES.medium` and `CURVES.light` at zero full-suite wall-time cost (since `tests/planner.test.js` runs in parallel under `tests/late-waveform.test.js` and `tests/package.test.js`).
- **Keep `tests/manifest.test.js` trimmed and add the on-disk existence check to `tests/package.test.js` (`ships every file the manifest and the popup load`):** avoids duplicating manifest-field extraction across two test files while checking both manifest-listed and `popup.html`-referenced files on disk regardless of git index state or `IN_GIT`.

## Confirmed Issues

### 1. Deleting the `medium` and `light` curve tests leaves `CURVES.light` unexecuted and `CURVES.medium` unguarded against curve regressions — MEDIUM
- **Location:** `tests/planner.test.js:423-436`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:120-125`
- **Attribution:** Introduced by `ac04384` (`yt-ad-optimizer#70 Remove tests that repeat others and take the waste out of CI`). Evidence: `git show 71a72f3:tests/planner.test.js` looped `for (const curve of ['aggressive', 'medium', 'light', 'every_min'])`; `ac04384` removed `'medium'` and `'light'`.
- **Real-world trigger:** Any future edit to `CURVES.light` or `CURVES.medium` in `lib/planner.js` (for example, corrupting `anchorsSec`, raising `minGapSec` above adjacent anchor spacing, or truncating anchors past 5 minutes) passes the entire test suite and CI with 0 failures and ships broken Medium or Light preset placement to users. Also directly breaches issue `#70`'s acceptance criteria ("Given a break in the shipped code that the old suite noticed, the new suite still notices it. Any exception is named in the PR." and "Tests that caught a real mistake stay.") and makes `test-verdicts.md:120-125` factually false (`good: #45` rows deleted with the claim `aggressive and every_min with room tone fail on every break this one noticed`).

**Evidence** — `tests/planner.test.js:423-436`:
```js
  // Medium and Light list their targets the way Aggressive does. Every Min works its targets out.
  for (const curve of ['aggressive', 'every_min']) {
    it(curve + ' fills every target whose whole window is quiet', () => {
      for (let fromSec = 307; fromSec <= 397; fromSec += 10) {
        const analysis = longSilence({ durationSec: DURATION_SEC, fromSec, toSec: QUIET_TO, level: QUIET_LEVELS['room tone'] });
        const plan = Planner.buildPlan(emptySnapshot(DURATION_SEC), analysis, { strategy: 'quiet', curve });
        const quietTargets = Planner.expandCurveAnchorsMs(curve, DURATION_SEC * 1000)
          .filter((ms) => ms - 16000 >= fromSec * 1000 && ms + 16000 <= QUIET_TO * 1000);
        assert.ok(quietTargets.length >= 5);
        const missed = quietTargets.filter((ms) => !plan.additions.some((a) => Math.abs(a.timeMs - ms) <= 15000));
        assert.deepEqual(missed, [], 'quiet from ' + fromSec + 's');
      }
    });
  }
```

**Failure mode** — `git grep -n "light\|medium" tests/` confirms zero tests in the repository exercise `CURVES.light`, and only `tests/late-waveform.test.js:225` clicks `preset:medium` (on a 10-minute video, asserting only `/^Add \d+ slots$/`). Running the preserved repro `node docs/reviews/yt-ad-optimizer-70/repro/repro-1-medium-light-curves-uncovered.js` mutates `lib/planner.js` in a temp copy with four breaks that `$BASE` (`71a72f3`) caught:
1. Emptying `CURVES.light.anchorsSec` to `[]` (`lib/planner.js:45-49`) → `$BASE` FAILED, `HEAD` PASSED 188/188.
2. Raising `CURVES.light.minGapSec` from `90` to `900` (`lib/planner.js:44`) → `$BASE` FAILED, `HEAD` PASSED 188/188.
3. Truncating `CURVES.medium.anchorsSec` to `[60, 150, 300]` (`lib/planner.js:31-35`) → `$BASE` FAILED, `HEAD` PASSED 188/188.
4. Raising `CURVES.medium.minGapSec` from `60` to `180` (`lib/planner.js:30`) → `$BASE` FAILED, `HEAD` PASSED 188/188.

**Recommended fix** — Restore `'medium'` and `'light'` in `tests/planner.test.js:423-425` (with `QUIET_LEVELS['room tone']`) and update `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:120-125` to match:
```diff
--- a/tests/planner.test.js
+++ b/tests/planner.test.js
@@ -420,8 +420,7 @@ describe('guide curves over long silences', () => {
   const DURATION_SEC = 40 * 60;
   const QUIET_TO = 35 * 60;
 
-  // Medium and Light list their targets the way Aggressive does. Every Min works its targets out.
-  for (const curve of ['aggressive', 'every_min']) {
+  for (const curve of ['aggressive', 'medium', 'light', 'every_min']) {
     it(curve + ' fills every target whose whole window is quiet', () => {
       for (let fromSec = 307; fromSec <= 397; fromSec += 10) {
         const analysis = longSilence({ durationSec: DURATION_SEC, fromSec, toSec: QUIET_TO, level: QUIET_LEVELS['room tone'] });
```
And in `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:120-125`:
- Change `medium fills every target whose whole window is quiet (room tone)` (line 122) and `light fills every target whose whole window is quiet (room tone)` (line 125) from `delete` to `keep` with empty `Why`.
- Update the `Why` column on `medium` `digital zero`/`constant level` (lines 120-121) to cite `medium with room tone`, and on `light` `digital zero`/`constant level` (lines 123-124) to cite `light with room tone`.

**Remediation brief**
- **Design intent:** `lib/planner.js:11-56` defines four user-selectable guide curves (`aggressive`, `medium`, `light`, `every_min`) with distinct `anchorsSec` schedules and `minGapSec` spacings. Issue `#70` trims duplicate tests without losing detection of breaks in shipped code that `$BASE` (`71a72f3`) noticed. Keeping one `room tone` test per curve drops 8 duplicate `digital zero`/`constant level` cases while keeping every curve's `anchorsSec` and `minGapSec` verified.
- **Full surface:**
  - `tests/planner.test.js:423-425` — remove the stale comment and restore `'medium'` and `'light'` in the `curve` loop.
  - `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:120-125` — change the two `room tone` rows to `keep` and update the four `digital zero`/`constant level` `Why` cells for `medium` and `light`.
  - Open PR `#71` description (outside git, remind Nick or update when PR text is revised): update deleted/remaining test counts (`21` removed / `190` remaining instead of `23` / `188`) and remove the claim that Medium and Light never noticed a break that Aggressive missed.
- **Must preserve:** Deleting the 8 `digital zero` and `constant level` curve duplicates in `tests/planner.test.js:420-436`; all other tests in `tests/planner.test.js` and full-suite wall time (`tests/planner.test.js` is ~299 ms; adding `medium` + `light` adds ~133 ms to `tests/planner.test.js`, still well under `tests/late-waveform.test.js` at ~853 ms and `tests/package.test.js` at ~1060 ms, so parallel full-suite wall time does not increase).
- **Do not touch:** The custom-gap trim at `tests/planner.test.js:468-479` (`[[45, 'constant level'], [300, 'room tone']]`) and the `digital zero` removal from `QUIET_LEVELS` at `tests/planner.test.js:34-38` (Reviewed and Dismissed #7).
- **Proof:**
  - Red now (exits 1, 4/4 breaks missed), must exit 0 after fix:
    `node docs/reviews/yt-ad-optimizer-70/repro/repro-1-medium-light-curves-uncovered.js`
  - Full suite must pass after fix:
    `node --test tests/*.test.js`

### 2. Deleting `names only files that exist` removes on-disk existence checks for manifest files on unstaged deletions and non-git runs — LOW
- **Location:** `tests/manifest.test.js` (deleted lines 21-31 at `$BASE`), `tests/package.test.js:73-91`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:75,93`
- **Attribution:** Introduced by `ac04384` (`yt-ad-optimizer#70 Remove tests that repeat others and take the waste out of CI`). Evidence: `git show 71a72f3:tests/manifest.test.js` checked `fs.existsSync(path.join(ROOT, file))` for every file referenced by `manifest.json`; `ac04384` deleted it.
- **Real-world trigger:** A developer removes or moves a manifest-referenced file on disk (`rm icons/icon16.png` without `git rm`) and runs `node --test tests/*.test.js` locally before committing, or runs the test suite in an exported archive without `.git` (which `tests/package.test.js:12` explicitly supports via `{ skip: !IN_GIT }`). Rated LOW because CI checks out the commit where `git ls-files -z` omits a committed deletion, so a deleted file cannot pass CI once committed.

**Evidence** — `tests/package.test.js:73-91`:
```js
  it('has a decision for every file in this repository', { skip: !IN_GIT }, () => {
    const files = execFileSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
    assert.deepEqual(Package.checkFiles(files), []);
  });

  it('ships every file the manifest and the popup load', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const popup = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
    const loaded = [
      manifest.action.default_popup,
      ...Object.values(manifest.action.default_icon),
      ...Object.values(manifest.icons),
      ...manifest.content_scripts.flatMap((s) => [...(s.js || []), ...(s.css || [])]),
      ...[...popup.matchAll(/(?:src|href)="([^":#]+)"/g)].map((m) => m[1]),
    ];
    assert.ok(loaded.includes('popup.js'));
    assert.deepEqual(loaded.filter((file) => !Package.SHIP.includes(file)), []);
  });
```

**Failure mode** — `git ls-files -z` reads the git index rather than the working tree (and is skipped when `!IN_GIT`), and `ships every file the manifest and the popup load` compares `manifest.json` only against the hardcoded `Package.SHIP` array in `scripts/package.js`. Running the preserved repro `node docs/reviews/yt-ad-optimizer-70/repro/repro-2-manifest-missing-file-on-disk.js` deletes `icons/icon16.png` on disk and runs `node --test tests/manifest.test.js tests/package.test.js`: both the unstaged git deletion and the non-git archive case pass at `HEAD` (whereas `$BASE` failed both).

**Recommended fix** — Add a one-line on-disk existence assertion to `ships every file the manifest and the popup load` in `tests/package.test.js:90`:
```diff
--- a/tests/package.test.js
+++ b/tests/package.test.js
@@ -88,6 +88,7 @@ describe('store package', () => {
     ];
     assert.ok(loaded.includes('popup.js'));
     assert.deepEqual(loaded.filter((file) => !Package.SHIP.includes(file)), []);
+    assert.deepEqual(loaded.filter((file) => !fs.existsSync(path.join(ROOT, file))), []);
   });
```
And in `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:93`, update `ships every file the manifest and the popup load` from `keep` to `trim` with `Why`: `now also checks that each file exists on disk`.

**Remediation brief**
- **Design intent:** `tests/package.test.js:78-91` already parses `manifest.json` and `popup.html` to extract every loaded file path. Checking `fs.existsSync(path.join(ROOT, file))` on that same `loaded` array preserves the deletion of the duplicate manifest walker in `tests/manifest.test.js` while restoring disk-existence coverage for both unstaged working-tree edits and non-git exports (`!IN_GIT`) at `< 0.3 ms` cost.
- **Full surface:**
  - `tests/package.test.js:78-91` — add the `fs.existsSync` assertion on `loaded`.
  - `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:93` — mark `ships every file the manifest and the popup load` as `trim` with the reason above.
- **Must preserve:** Keeping `tests/manifest.test.js` limited to Manifest V3 / name / version validation; keeping `has a decision for every file in this repository` gated on `{ skip: !IN_GIT }` (`tests/package.test.js:73`).
- **Do not touch:** `makeTemplate` / `makeRepo` and `says why the linter did not run` in `tests/package.test.js` (Reviewed and Dismissed #5).
- **Proof:**
  - Red now (exits 1, 2/2 missing-file cases missed), must exit 0 after fix:
    `node docs/reviews/yt-ad-optimizer-70/repro/repro-2-manifest-missing-file-on-disk.js`
  - Full suite must pass after fix:
    `node --test tests/*.test.js`

## Needs Further Investigation

None.

## Reviewed and Dismissed
- **1. Single-process JS syntax check in `.github/workflows/ci.yml:20-24` (`vm.compileFunction`)** — Verified `process.argv.slice(1)` covers all 64/64 tracked `.js` files (not 63), exits 1 through `xargs` on syntax errors, strips shebangs while preserving line numbers, matches `node --check`'s CJS function-body syntax rules on non-ESM scripts, and succeeded in CI run `52809235487` on `ubuntu-26.04`.
- **2. 12-hour CPU-time speed test in `tests/audio-analysis.test.js:34-40,248-267` (`analysisMs < fullScanMs / 2`)** — Verified 5/5 cold runs pass cleanly (`~100 ms` total test time, `analysisMs` 30–85 ms vs limit 508–620 ms), and mutating `analyzeEnvelope` to a naive O(N*W) rolling scan fails with `AssertionError`. Pre-`#51` `histogramQuantile` (`88073ec^:lib/audio-analysis.js`, ~200 ms) also passes, which is not a regression because `$BASE`'s `< 2000 ms` wall-clock limit also passed it (and the new bound is ~4x tighter). Both new comments (`cpuMs` at line 34, relative benchmark at line 264) are load-bearing under `comments-must-be-load-bearing`.
- **3. Deleting `lets a waiting page task run before the envelope of a long video is done` and `[39999, 0]` in `tests/audio-analysis.test.js:370`** — Verified mutating `page-bridge.js:341` from `setTimeout(processChunk, 0)` to `Promise.resolve().then(processChunk)` fails `gives the page a turn every 40,000 steps` (`turns === 0` vs `1`), and `[40000, 0]` / `[40001, 1]` already bracket `CHUNK_HOPS = 40000`.
- **4. Four strengthened tests (`tests/audio-analysis.test.js:210-211`, `tests/executor.test.js:193`, `tests/overlay-math.test.js:81-89`, `tests/planner.test.js:53`)** — Differential mutation testing proved all four passed at `$BASE` (`71a72f3`) with their named rule broken and fail at `HEAD` (`7f4a169`).
- **5. `tests/package.test.js:27-70,151-166` (`makeTemplate` + `fs.cpSync` and direct `Package.runLinter` calls)** — Each test still gets an isolated repo copy from the immutable template; `Package.build` calls `lint(built)` at a single site (`scripts/package.js:116`) before `fs.mkdirSync(out)`, so testing `build` once and `runLinter` on the remaining 4 failure shapes preserves full coverage.
- **6. Deleting `'nothing eligible'` from `launcherStates` in `tests/queue-launcher.test.js:644-648`** — Verified mutating `lib/queue-ui.js:210` to omit `appendDismissButton` only when `eligibleVisible === 0 && !info.hasActiveQueue` still fails `HEAD`'s `tests/queue-launcher.test.js` (`stays closed when a queue read that started before the x finishes after it` at line 526 exercises the 0-eligible launcher and clicks `x`).
- **7. Deleting `'digital zero'` and gaps `75` / `120` in `tests/planner.test.js:34-38,468-479`** — `rms === 0` clamps to `-100 dB` (`DB_MIN`) identically to `MIN_RMS_RATIO`, and zero-RMS silence is still covered in `tests/audio-analysis.test.js:217,295`; gaps `45` (constant level) and `300` (room tone) bracket the `75 s` default, and `75` / `120` remain exercised in `tests/planner.test.js:69,242,272`.
- **8. Shortening `VIDEO` (20 min to 10 min) and `OTHER_VIDEO` (10 min to 5 min) in `tests/late-waveform.test.js:13-15,324,345,351`** — `VIDEO` still produces 6 aggressive / 5 medium slots and `OTHER_VIDEO` produces 3 slots (distinct counts for panel-reuse tests), interval tests produce the same 3 slots with `intervalSec: 150`, and `LONG_VIDEO` (70 min) is unchanged.
- **9. Renaming `tests/queue.test.js:104`** — Old name claimed `and never persisted`, which the pure `Queue.createLauncherGate()` unit test does not verify (storage non-persistence is tested in `tests/queue-launcher.test.js:500`); the new name matches the rule asserted (`tests-state-a-rule`).

## Minor / nits
- `.github/workflows/ci.yml:24`: passing `--` before file args (`xargs -0 -r node -e '...' --`) would guard against any future tracked `.js` filename starting with `-`, and `new vm.Script(src, { filename })` passes all 64/64 tracked `.js` files while also catching accidental top-level `return` or `new.target` in browser scripts (which both `node --check` and `vm.compileFunction` allow).
- Commit `ac04384`'s message says `2,393 one-line breaks that the old suite noticed were checked`, whereas PR `#71`'s description says `The old suite noticed 2,398 of the 5,529 breaks`. Align the number if the PR body or commit is amended.
- `docs/reviews/yt-ad-optimizer-70/test-verdicts.md` marks all 24 rows of `late-waveform.test.js` as `keep` with empty `Why`, even though the shared `VIDEO` / `OTHER_VIDEO` fixtures and two tests' inline interval/slot assertions were edited; the PR body notes the 10-minute video change separately under "Also changed".

## Test quality
tests added: 0 (23 deleted, 8 trimmed/strengthened, 180 kept, plus shared fixture speedups in `tests/late-waveform.test.js` and `tests/package.test.js`) · green against `$BASE` (assert nothing new): all 138 executed tests across the 9 modified files pass at `$BASE` because this branch modifies 0 shipped files; targeted mutation testing proved all 4 strengthened tests and the modified 12-hour CPU-time speed test fail with real `AssertionError` when their respective production rules are broken · tautology shapes found: 0 · removal tests found: 0 · copy tests found: 0. Coverage loss from deleted tests is tracked in Confirmed Findings 1 and 2.

## Before opening the PR
- **CI readiness:** Green (`node --test tests/*.test.js`: 188/188 pass; CI syntax check passes on all 64 tracked `.js` files; GitHub Actions run `52809235487` passed).
- **Commit hygiene:** Working tree was clean at `7f4a169` before this review; two commits (`ac04384`, `7f4a169`) plus open PR `#71` already exist on `origin/yt-ad-optimizer-70-trim-tests`.
- **Likely reviewer asks:** Restoring `CURVES.medium` and `CURVES.light` coverage in `tests/planner.test.js` (Finding 1) and aligning the PR `#71` counts (`21` removed / `190` kept) and `2,393` vs `2,398` mutation-count note.

## Verdict
**Not ready to merge as-is.** Fix **Finding 1 (MEDIUM)** before merging PR `#71` so `CURVES.medium` and `CURVES.light` are not left uncovered in violation of issue `#70`'s coverage guarantee. **Finding 2 (LOW)** is a one-line fix in `tests/package.test.js` that can land in the same remediation pass or ship as a follow-up ticket.

## Remediation — 2026-12-30
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `bc22a77` yt-ad-optimizer#70 pre-PR review 1 finding 1: no test covered the Medium and Light target lists | red→green: `node docs/reviews/yt-ad-optimizer-70/repro/repro-1-medium-light-curves-uncovered.js` | 0 | proved by execution |
| 2 (LOW) | not fixed | red: `node docs/reviews/yt-ad-optimizer-70/repro/repro-2-manifest-missing-file-on-disk.js` | 0 | deferred: this pass takes MEDIUM and higher |

### Found while closing finding 1
- The 5,529 breaks behind the first verdicts had no number changes in them. All 7,767 breaks that the tests reach have now run on the old suite, and all 3,178 that it noticed ran again on the new one. Four were lost: the Aggressive targets at 600, 720, 840 and 960 seconds. Only the slot count of "draws no plan during a run when the waveform arrives for a Quiet Breaks run and for the waiting editor at once" had noticed them, and its video had been cut to 10 minutes. That test has its 20 minute video back, and it notices all four. This corrects item 8 under Reviewed and Dismissed for that one test.

## Approach decisions
- Guide curves: one test per curve with room tone, from the loop that was already in `tests/planner.test.js`.
