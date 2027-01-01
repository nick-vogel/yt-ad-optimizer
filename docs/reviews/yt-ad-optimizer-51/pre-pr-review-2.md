# Pre-PR review: yt-ad-optimizer#51 Speed up quiet detection with the same result

**Branch:** `yt-ad-optimizer-51-faster-quiet-detection` vs `origin/main` (merge-base `1d14305` - `yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53)`)
**Reviewed at:** HEAD `41f61d5` (`yt-ad-optimizer#51 pre-PR review 1 remediation record`), clean working tree (0 uncommitted files, 0 untracked files before this review doc); re-check scope: 2 fix commits (`12717f5`, `0fc34dd`), 1 code file (`tests/audio-analysis.test.js`, +40 / −11 across `29444f3..0fc34dd`)
**Delta under review:** Re-check of `docs/reviews/yt-ad-optimizer-51/pre-pr-review-1.md` (added at `29444f3` - `yt-ad-optimizer#51 pre-PR review 1`; closure recorded at `41f61d5` - `yt-ad-optimizer#51 pre-PR review 1 remediation record`), covering fix commits:
- `12717f5` - `yt-ad-optimizer#51 pre-PR review 1 finding 1: Check quiet detection against thresholds the test works out itself`
- `0fc34dd` - `yt-ad-optimizer#51 pre-PR review 1 finding 2: Feed infinite samples through to the sliding window`

**Reviewed against:** `docs/reviews/yt-ad-optimizer-51/pre-pr-review-1.md`, its preserved repros in `docs/reviews/yt-ad-optimizer-51/repro/`, parent commit `29444f3` (`yt-ad-optimizer#51 pre-PR review 1`), and `lib/audio-analysis.js`
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Re-check surface & closure-table parity | `DOC_AT=$(git log --diff-filter=A --format=%H -1 -- docs/reviews/yt-ad-optimizer-51/pre-pr-review-1.md)` (`29444f3`); `git log --reverse --format='%H %s' "$DOC_AT"..HEAD --grep "pre-PR review 1 finding"` and `git diff --name-status 29444f3..HEAD` | Exact match with `pre-pr-review-1.md` closure table: 2 fix commits (`12717f5`, `0fc34dd`) touching only `tests/audio-analysis.test.js`, plus `41f61d5` updating `docs/reviews/yt-ad-optimizer-51/pre-pr-review-1.md`; `lib/audio-analysis.js` untouched |
| Finding 1 preserved repro | `node docs/reviews/yt-ad-optimizer-51/repro/shared-window-mutation.test.js` (plain `node`, avoiding `NODE_TEST_CONTEXT` inheritance into nested `node --test` children on Node v26.3.0) | 3/3 pass: left-hop removal deletion caught, left-hop `+1` sign flip caught, `globalThis.MidRollAudio` not overwritten under `--test-isolation=none` |
| Finding 2 preserved repro | `node --test docs/reviews/yt-ad-optimizer-51/repro/infinite-samples-fixture.test.js` | 1/1 pass: `'infinite samples'` feeds non-finite `db` values through `median3` into active local windows |
| Parent vs HEAD mutation matrix (`29444f3` vs `41f61d5`) | Extracted `29444f3:tests/audio-analysis.test.js` via `git show` into `mktemp -d` and ran both parent and HEAD `tests/audio-analysis.test.js` against all 13 `slidingQuantile` / `countHop` / sliding-window mutations (`M1_sliding_target_floor`, `M2`–`M9`, `M11`–`M14`), each in its own child process with timeout | Parent `29444f3`: 9/13 killed (`M11`–`M14` survived). HEAD `41f61d5`: **13/13 killed** (every mutation caught on parent remains caught, plus all 4 previously missed `countHop`/window mutations) |
| `'infinite samples'` standalone signal & mutation check | Measured `analyzeEnvelope` output on `'infinite samples'` and `'dense infinite samples'`, and ran `'infinite samples'` alone against all 13 mutations (separate child process per mutation with 2 s timeout) | `'infinite samples'`: `ok: true`, `len: 3000`, `infInDb: 12`, `nonGlobal: 2482`, `uniqueDbCount: 1772`, `runs: 8`, killing **11/13** mutations on its own (`M3_down_no_sub` caught by timeout; only `M7_speech_le` and `M9_drop_speech_below` survive alone and are killed by the other fixtures). `'dense infinite samples'` preserves the `>= 1%` (`p99 = Infinity`) case (`infInDb: 0`, `nonGlobal: 0`, `uniqueDbCount: 1`, `runs: 1`) |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 153/153 pass across 12 test files (32 suites), 0 fail, 0 skipped (9.8 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Em-dash check in fix commits | `git diff 29444f3..0fc34dd \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Live Chromium 6x CPU-throttled Studio timing check | not run | Outside re-check scope and no live Chromium / YouTube Studio session available in this environment (carried from `pre-pr-review-1.md` Needs Further Investigation A) |

**Overall:** Both Confirmed MEDIUM findings from `pre-pr-review-1.md` are fully closed and proved by execution, with zero regressions against parent `29444f3`. `tests/audio-analysis.test.js` now computes expected per-hop thresholds independently from `analysis.db` without touching `globalThis.MidRollAudio` (raising mutation coverage from 9/13 to 13/13), and `'infinite samples'` feeds 12 non-finite hops through `median3` into active sliding windows (killing 11/13 mutations on its own while retaining `'dense infinite samples'`). `lib/audio-analysis.js` remained untouched, all 153 tests and syntax checks pass, and the branch is ready to open a PR as-is.

## Prior-review closure

From `docs/reviews/yt-ad-optimizer-51/pre-pr-review-1.md`: **2 of 2 Confirmed findings fully fixed**, 0 partially fixed, 0 untouched.

| Prior finding | Severity | Fix commit | Re-check verdict |
| --- | --- | --- | --- |
| 1. Equivalence test shares `countHop` and the sliding-window loop with production code and overwrites `globalThis.MidRollAudio` | MEDIUM | `12717f5` (`yt-ad-optimizer#51 pre-PR review 1 finding 1: Check quiet detection against thresholds the test works out itself`) | **Closed** — `loadWithFullScan()` removed; `referenceThresholds()` independently rebuilds the 201-bin histogram per hop from `analysis.db`; preserved repro passes 3/3; mutation kill rate improved from 9/13 (`29444f3`) to 13/13 (`41f61d5`); `globalThis.MidRollAudio` untouched |
| 2. `'infinite samples'` fixture trips `p99 = Infinity` and collapses all 3,000 hops to `-100 dB`, never exercising `slidingQuantile` on non-finite hops | MEDIUM | `0fc34dd` (`yt-ad-optimizer#51 pre-PR review 1 finding 2: Feed infinite samples through to the sliding window`) | **Closed** — `'infinite samples'` now uses `< 1%` consecutive `±Infinity` pairs (`infInDb: 12`, `nonGlobal: 2482`, `uniqueDbCount: 1772`, `runs: 8`, 11/13 mutations killed alone); `'dense infinite samples'` retained for the `p99 = Infinity` case; preserved repro passes 1/1 |

## Approach decisions
- Finding 1: the test works out its expected thresholds itself, from `analysis.db`, and never loads a patched copy of `lib/audio-analysis.js` (honoured verbatim by `12717f5`).
- Finding 2: a fixture for infinite samples uses adjacent pairs, under 1% of the hops, so they pass the P99 reference and the 3-hop median filter, while keeping the dense case as a second fixture (honoured verbatim by `0fc34dd`).

## Confirmed Issues

None.

## Needs Further Investigation

### A. Live Chromium 6x CPU-throttled Studio freeze duration — manual browser check (carried from `pre-pr-review-1.md`, outside re-check scope)
- **What remains unverified:** Carried unchanged from round 1. Node measurements in `pre-pr-review-1.md` confirmed a 2.51x speedup on 4-hour `analyzeEnvelope`, while live Chromium 6x CPU-throttled freeze duration in YouTube Studio requires a manual browser run.

## Reviewed and Dismissed
- **1. `referenceThresholds()` fidelity against `lib/audio-analysis.js` (`tests/audio-analysis.test.js:34-67`)** — Checked line-by-line against `lib/audio-analysis.js:76-94, 200-239`: matches `halfWin`, `DB_BINS = 201`, clamping of `[-100, 0]` including `+Infinity -> 0`, `Math.ceil((p / 100) * total)` quantile selection for `P10`/`P80`, `minContrastDb = 12` fallback to `globalThresholdDb`, and `[-60, -18]` threshold clamping. Zero comments added; passes across all 12 fixtures in `analyzed`.
- **2. Dropped `loadWithFullScan()` deep-comparison of `db`/`runs`/`global*` (`tests/audio-analysis.test.js:275-279`)** — Explicitly declared dropped in `pre-pr-review-1.md` Finding 1 Must preserve and Approach decisions; Step B (`db`, `global*`) and Step D (`runs`) are untouched by `#51` (`9fe5af8`) and covered by the other 6 `analyzeEnvelope` tests in `tests/audio-analysis.test.js`. Note that mutating `histogramQuantile` (Step B) is no longer caught by the Step C equivalence test (since `loadWithFullScan` no longer swaps `slidingQuantile` for `histogramQuantile`), which is the intended separation of Step B and Step C; every Step C (`slidingQuantile` + `countHop` + window loop) mutation is caught (13/13 vs 9/13 on `29444f3`).
- **3. `node` vs `node --test` invocation of `shared-window-mutation.test.js`** — Confirmed the closure note in `pre-pr-review-1.md`: running the repro under `node --test` passes `NODE_TEST_CONTEXT` to its nested `node --test` subprocesses on Node v26.3.0; running with plain `node` executes all 3 assertions and passes 3/3. Not a code defect.

## Minor / nits

None.

## Test quality
Re-check of commits `12717f5` and `0fc34dd` on `tests/audio-analysis.test.js`: both tautology shapes reported in `pre-pr-review-1.md` are eliminated. Mutation coverage of `slidingQuantile` and the sliding-window loop increased from 9/13 (`29444f3`) to 13/13 (`41f61d5`), with `'infinite samples'` alone killing 11/13 mutations (up from 0/13) and zero global-scope mutation of `globalThis.MidRollAudio`.

## Before opening the PR
- **CI readiness:** Green on HEAD `41f61d5` (`node --test tests/*.test.js` 153/153 passing; `node --check` on every tracked `.js` file exiting 0).
- **Commit hygiene:** Both remediation commits (`12717f5`, `0fc34dd`) are scoped cleanly one-finding-per-commit to `tests/audio-analysis.test.js`, and `lib/audio-analysis.js` is unchanged since `cc9c21f`. Commit or drop `docs/reviews/yt-ad-optimizer-51/` per repo convention before opening the PR.
- **Likely reviewer asks:** Manual confirmation of the Chromium 6x CPU-throttled Studio freeze time on a 4-hour video (Needs Further Investigation A).

## Verdict
**Ready to open a PR as-is.** Both Confirmed MEDIUM findings from `pre-pr-review-1.md` are closed and proved by execution, with zero regressions and zero remaining blocking issues.
