# Pre-PR review: yt-ad-optimizer#70 Remove redundant tests and trim CI waste (adversarial)

**Branch:** `yt-ad-optimizer-70-trim-tests` vs `origin/main` (merge-base `71a72f3` — `yt-ad-optimizer#67 Keep the Pause icon in place during a run (#68)`)
**Reviewed at:** HEAD `a78eb3e` (`yt-ad-optimizer#70 pre-PR review 2`), working tree clean at review start, 15 files total (10 non-review files + 5 review/verdict files), +754 / −85
**Reviewed against:** `nick-vogel/yt-ad-optimizer#70`, `docs/reviews/yt-ad-optimizer-70/test-verdicts.md`, global rules (`tests-can-go-red`, `measured-claims`, `comments-must-be-load-bearing`)
**Date:** 2026-12-30
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full test suite on HEAD | `node --test tests/*.test.js` | Passed (190/190 tests, 0 failed, 0 skipped, ~1.45 s) |
| CI JS syntax check on HEAD | Exact `.github/workflows/ci.yml:24` `git ls-files -z '*.js' \| xargs -0 -r node -e ...` | Passed (66 tracked `.js` files) |
| BASE test count verification | `git archive 71a72f3` into temp dir + `node --test tests/*.test.js` | Confirmed 211 tests (210 passed, 1 skipped `!IN_GIT`, ~2.56 s) |
| Attack 1: `ci.yml` JS syntax check parity with `node --check` | 30-case JS syntax matrix comparing `node --check` vs `vm.compileFunction` + multi-file error exit check | Held |
| Attack 2: `ci.yml` leading-dash filename passed to `node -e` | Checked `Package.SHIP`/`LEAVE_OUT` and `node --check` baseline | Cleared |
| Attack 3: `tests/manifest.test.js` + `tests/package.test.js` missing manifest file on disk (unstaged `rm` and non-git checkout) | Executed `docs/reviews/yt-ad-optimizer-70/repro/break-1-manifest-missing-on-disk-and-nogit.js` against HEAD and compared with BASE `tests/manifest.test.js` | **Broke** (Confirmed #1, LOW) |
| Attack 4: `tests/audio-analysis.test.js` 12-hour CPU benchmark (cold runs, busy machine, O(N*W) red-check) | 3 isolated cold runs + 8 full-suite runs under 28 CPU burners + naive full-scan mutation in temp copy | Held |
| Attack 5: `tests/audio-analysis.test.js` deleted page-task test and trimmed `[39999, 0]` | Mutated `page-bridge.js` (`Promise.resolve().then`, sync chunking) in temp copy | Held |
| Attack 6: `tests/planner.test.js` 18 deleted matrix cases (`digital zero`, `constant level` curves, 75s/120s custom gaps) | 12 targeted mutations across `lib/audio-analysis.js` and `lib/planner.js` + `scoreHop` `-100 dB` reachability probe in temp copy | Held |
| Attack 7: `tests/planner.test.js` tightened DP pause test (`amp: 0.045` → `0.012`) | Mutated `solveWeightedIntervalScheduling` in `lib/planner.js` to ignore utility in temp copy | Held |
| Attack 8: `tests/late-waveform.test.js` shortened `VIDEO` (20m→10m), `OTHER_VIDEO` (10m→5m), interval `300s`→`150s` | Verified hop counts, Aggressive slot counts, interval slot counts, and `git grep` for 8-minute thresholds | Held |
| Attack 9: `tests/package.test.js` `makeTemplate` via `fs.cpSync` and direct `Package.runLinter` calls | Ran `--test-concurrency=4` and mutated `Package.build` to create `dist/` before `lint()` in temp copy | Held |
| Attack 10: `tests/queue-launcher.test.js` removed `'nothing eligible'` button test | Mutated `lib/queue-ui.js` to disable dismiss button when `eligibleVisible === 0 && !info.hasActiveQueue` in temp copy | Held |
| Attack 11: `tests/executor.test.js`, `tests/overlay-math.test.js`, `tests/queue.test.js` tightened assertions and rename | Mutated `lib/executor.js` (removed first `isTabHiddenFn()` check) and `lib/overlay-math.js` (disabled `filmstrip` branch) in temp copy | Held |
| Attack 12: Issue #70 promises (no shipped file changes, PRs #55/#64 untouched, busy-machine stability, verdict counts) | Checked `git diff` paths, PR #55/#64 diffs against `origin/main`, verdict table counts, and 8 stress runs under 28 CPU burners | Held |

**Overall:** Eleven of twelve attacks held or cleared, including busy-machine stability under 28 concurrent CPU burners, CI syntax check parity, and mutation coverage for the deleted planner, audio-analysis, and launcher tests. One low-severity break was proven by execution: removing `names only files that exist` from `tests/manifest.test.js` leaves uncommitted on-disk deletions and non-git source exports (`!IN_GIT`) undetected by the test suite. Because CI and `scripts/package.js` still inspect the git tree and catch committed deletions before release, this is a non-blocking LOW follow-up.

## Confirmed Issues

### 1. Deleting a manifest-referenced file on disk passes the test suite when unstaged or outside git — LOW
- **Location:** `tests/manifest.test.js:8-15` and `tests/package.test.js:71-89`
- **Attribution:** Introduced by this branch (`ac04384`, `yt-ad-optimizer#70 Remove tests that repeat others and take the waste out of CI`). `git show 71a72f3:tests/manifest.test.js` (lines 22-32) contained `it('names only files that exist', ...)` calling `fs.existsSync(path.join(ROOT, file))`, and `git log --oneline --reverse -S'names only files that exist' 71a72f3..HEAD` confirms `ac04384` removed it.
- **Real-world trigger:** A developer deletes or moves an icon or script referenced by `manifest.json` on disk (for example `rm icons/icon48.png` or `mv` without `git mv`) and runs `node --test tests/*.test.js` before staging, or someone runs the test suite in an unpacked source archive without `.git` (where `IN_GIT` is `false` and `has a decision for every file in this repository` is skipped). Capped at **LOW** because both GitHub Actions CI (fresh checkout of a commit) and `node scripts/package.js` (`git ls-tree` + `git archive` on the commit) still catch committed deletions, so a broken extension package cannot ship to users; `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:90` also already notes the git-index caveat for uncommitted deletions ("once git has the deletion"), though not the `!IN_GIT` skip.

**Evidence** — `tests/package.test.js:71-89` checks only the git index (`git ls-files`) and the in-memory `Package.SHIP` array, never disk existence:
```js
  it('has a decision for every file in this repository', { skip: !IN_GIT }, () => {
    const files = execFileSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
    assert.deepEqual(Package.checkFiles(files), []);
  });

  it('ships every file the manifest and the popup load', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    ...
    assert.ok(loaded.includes('popup.js'));
    assert.deepEqual(loaded.filter((file) => !Package.SHIP.includes(file)), []);
  });
```

**Failure mode** — Delete `icons/icon48.png` on disk without `git rm` in a git checkout, or delete it in a non-git copy of the repository (`!IN_GIT`), and run `node --test tests/manifest.test.js tests/package.test.js`. On BASE (`71a72f3`), `tests/manifest.test.js` fails reporting `['icons/icon48.png']`. On HEAD (`a78eb3e`), both files pass with exit code `0` (`break-1-manifest-missing-on-disk-and-nogit.js` exits `1`).

**Recommended fix** — Assert disk existence for every relative file in `loaded` inside `ships every file the manifest and the popup load` in `tests/package.test.js` (covers all manifest and `popup.html` references in <1 ms with no extra test case, in both git and non-git checkouts):
```diff
--- a/tests/package.test.js
+++ b/tests/package.test.js
@@ -85,6 +85,7 @@ describe('store package', () => {
       ...[...popup.matchAll(/(?:src|href)="([^":#]+)"/g)].map((m) => m[1]),
     ];
     assert.ok(loaded.includes('popup.js'));
     assert.deepEqual(loaded.filter((file) => !Package.SHIP.includes(file)), []);
+    assert.deepEqual(loaded.filter((file) => !fs.existsSync(path.join(ROOT, file))), []);
   });
```

**Remediation brief**
- **Design intent:** `tests/manifest.test.js` validates manifest metadata (MV3, name, version), while `tests/package.test.js` validates that every file referenced by `manifest.json` and `popup.html` is included in `Package.SHIP` and present in the repository. Checking `fs.existsSync` on `loaded` in `ships every file the manifest and the popup load` guarantees that local working-tree deletions and non-git checkouts fail immediately without re-adding a separate test block or slowing the suite.
- **Full surface:**
  - `tests/package.test.js:88-89` — add the `fs.existsSync(path.join(ROOT, file))` assertion on `loaded`.
  - `docs/reviews/yt-ad-optimizer-70/test-verdicts.md:90` — update the `Why` cell for `names only files that exist` to note that `ships every file the manifest and the popup load` checks both `Package.SHIP` and disk existence directly.
- **Must preserve:** All 11 tests in `tests/package.test.js` and the MV3/name/version test in `tests/manifest.test.js` must continue passing; `Package.SHIP` membership checks on `loaded` (`tests/package.test.js:88`) and `{ skip: !IN_GIT }` on `has a decision for every file in this repository` (`tests/package.test.js:71`) stay intact; no shipped file or `scripts/package.js` is modified.
- **Do not touch:** `tests/package.test.js:27-44` (`makeTemplate`/`makeRepo`), `tests/package.test.js:151-166` (direct `Package.runLinter` cases), and `.github/workflows/ci.yml:24` — all verified and dismissed below.
- **Proof:** Run from repo root:
  `node docs/reviews/yt-ad-optimizer-70/repro/break-1-manifest-missing-on-disk-and-nogit.js`
  Currently exits `1` (both git uncommitted deletion and non-git missing file pass the suite). After the fix, must exit `0` (both caught), and `node --test tests/*.test.js` must pass 190/190.

## Reviewed and Dismissed
- held: `.github/workflows/ci.yml:24` JS syntax check matched `node --check` on 27/30 syntax matrix cases, was stricter on the 3 ESM/top-level-`await` cases (desirable for classic browser scripts), checked all 66 tracked `.js` files, and exited non-zero with filename and line number on a syntax error in a non-first file.
- cleared: `.github/workflows/ci.yml:24` leading-dash filename passed to `node -e` without `--`; `scripts/package.js:16-43` (`SHIP`/`LEAVE_OUT`) and tracked paths contain no leading-dash `.js` filenames, and the replaced `xargs -n 1 node --check` had the same pre-existing behavior.
- held: `tests/audio-analysis.test.js:258-266` 12-hour CPU benchmark passed 3/3 isolated cold runs (`105-112 ms`) and 8/8 full-suite runs under 28 concurrent CPU burners (0 failures), and went red (`837 ms` vs `1099 ms / 2`) when `lib/audio-analysis.js` was mutated to a naive per-hop full scan.
- held: `tests/audio-analysis.test.js:369-380` after deleting `lets a waiting page task run` and `[39999, 0]`; mutating `page-bridge.js` to drop chunk yielding or use `Promise.resolve().then(processChunk)` failed `gives the page a turn every 40,000 steps`, `[40000, 0]` and `[40001, 1]` still bracket `CHUNK_HOPS`, and only a contrived no-op `setTimeout(() => {}, 0)` plus synchronous `processChunk()` bypassed turn counting.
- held: `tests/planner.test.js:423-478` after deleting 18 matrix cases (`digital zero`, `constant level` curves, 75s/120s gaps); 12 targeted mutations across `lib/audio-analysis.js` and `lib/planner.js` (threshold clamps, `MIN_RMS_RATIO`, curve tie-breaking, `searchAheadMs`, step progression, `medium`/`light` `minGapSec`) all failed HEAD's suite, and while no remaining test enters `scoreHop` at `-100 dB`, `analyzeEnvelope` still tests 60% digital-zero silence in `tests/audio-analysis.test.js:280` and `scoreHop` has no zero-specific branch.
- held: `tests/planner.test.js:52` tightened DP pause test (`amp: 0.045` → `0.012`) failed when `solveWeightedIntervalScheduling` in `lib/planner.js` was mutated to ignore candidate utility.
- held: `tests/late-waveform.test.js:13-16,325,352` shortened `VIDEO` (20m→10m), `OTHER_VIDEO` (10m→5m), and interval `300s`→`150s`; `VIDEO` (12,000 hops, 6 Aggressive slots) and `OTHER_VIDEO` (6,000 hops, 3 Aggressive slots) remain single-chunk (<40,000 hops), keep distinct slot counts for panel-reuse checks, place 3 interval slots at 150s/300s/450s, and no 8-minute filter exists outside `lib/queue.js:4`.
- held: `tests/package.test.js:27-44,151-166` template copy (`fs.cpSync`) and direct `Package.runLinter` calls passed under `--test-concurrency=4`, and mutating `Package.build` to create `dist/` before calling `lint()` still failed the remaining `Package.build` case in `says why the linter did not run, and writes no zip`.
- held: `tests/queue-launcher.test.js:643-648` after removing `'nothing eligible'`; mutating `lib/queue-ui.js` to disable the dismiss button when `eligibleVisible === 0 && !info.hasActiveQueue` still failed `stays closed when a queue read that started before the x finishes after it` (`tests/helpers/fake-dom.js:117` enforces `if (!this.disabled)`).
- held: `tests/executor.test.js:193`, `tests/overlay-math.test.js:81-89`, and `tests/queue.test.js:104`; removing the first `isTabHiddenFn()` check in `lib/executor.js` failed `tests/executor.test.js`, disabling the `filmstrip` branch in `lib/overlay-math.js` failed `tests/overlay-math.test.js`, and the renamed test in `tests/queue.test.js` matches its assertions.
- held: Issue #70 invariants; `git diff 71a72f3 -- ':!tests/' ':!.github/' ':!docs/'` is empty (no shipped files changed), PRs #55 and #64 touch non-overlapping files/lines, 211 BASE tests minus 21 `delete` rows in `test-verdicts.md` equals 190 HEAD tests, and 8/8 full-suite runs passed under 28 CPU burners.

## Verdict
**1 LOW break (follow-up, not a merge blocker); 0 CRITICAL, 0 HIGH, 0 MEDIUM breaks.**

The branch is ready to merge with no blocking defects; finding 1 can be closed in a one-line follow-up if local unstaged-deletion and non-git-checkout coverage is wanted alongside CI's git-tree check.
