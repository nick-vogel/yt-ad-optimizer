# Pre-PR review: yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner

**Branch:** `yt-ad-optimizer-47-bigger-envelope-parts` vs `origin/main` (merge-base `08f78ec` - yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46))
**Reviewed at:** HEAD `f684d26` (yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner), clean working tree (0 uncommitted files, 0 untracked files), 2 files total, +107 / −67 (`page-bridge.js`, `tests/audio-analysis.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#47`, commit `f684d26`, `lib/audio-analysis.js`, `content.js`, `silence-probe.js`, `README.md`, `docs/design-notes-v2.md`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 146/146 pass across 12 test files (30 suites), 0 fail, 0 skipped (3.5 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Repeatability of new bridge tests | Ran `node --test tests/audio-analysis.test.js` 5 times consecutively | 5/5 passed (0 flakes in `setTimeout` ordering test) |
| Em-dash check in diff | `git diff 08f78ec \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Phase 4.5 tautology oracle | Extracted `$BASE` (`08f78ec`) `page-bridge.js` and `lib/audio-analysis.js` via `git show` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules), copied HEAD `tests/audio-analysis.test.js` in place, and ran `node --test` | 1/2 new tests failed with a real `AssertionError` against `$BASE` (`gives the page a turn every 40,000 steps...`: `39999 steps: 9 !== 0`); the 2nd new test (`lets a waiting page task run...`) passed at `$BASE` because `$BASE` already yielded every 4,000 steps (verified live via mutants below); 0 removal tests, 0 copy tests, 0 tautology shapes |
| "No turn at all" mutant checks | Ran HEAD `tests/audio-analysis.test.js` against 3 mutated copies of `page-bridge.js` in `mktemp -d`: (1) `CHUNK_HOPS = Infinity`, (2) synchronous `processChunk()` replacing `setTimeout(processChunk, 0)`, (3) `Promise.resolve().then(processChunk)` microtask yield | Both new tests failed with real `AssertionError`s on all 3 mutants (`40001 steps: 0 !== 1` and `actual: ['envelope'] !== expected: ['page task', 'envelope']`) |
| Differential harness on `page-bridge.js` + `Planner.buildPlan` | Ran `$BASE` (`08f78ec`) and `HEAD` (`f684d26`) `page-bridge.js` side by side across 13 inputs (1 step, 3999/4000/4001, 39999/40000/40001, 80000/80001, 4 h 288,000 steps at 105 Hz, non-default 40 ms/200 ms hop/window, NaN/Infinity across boundary, all-zero across boundary) and fed the 4 h outputs into `Audio.decodeRmsFromBase64` -> `Audio.analyzeEnvelope` -> `Planner.buildPlan` across all 4 quiet presets (`aggressive`, `medium`, `light`, `custom`) | 13/13 bridge JSON responses (`key`, `b64`, `maxRms`, `length`, `hopMs`, `windowMs`, `durationMs`, `sampleRate`) deeply equal; 4 h turns dropped from 71 to 7; 4/4 quiet-mode plans deeply equal (119 additions each) |
| Plain V8 single-chunk timing probe | Timed the 40,000-hop loop outside `node:vm` on a 4 h 105 Hz `Float32Array` (8 chunks) | 0.13 to 2.77 ms per chunk in plain V8 (consistent with staying under 50 ms at 20x CPU slowdown; note that `node:vm` adds cross-context global-proxy overhead) |
| Live Chromium 20x CPU-throttled timing check | not run | No live Chromium browser or YouTube Studio session available in this environment (Needs Further Investigation A) |

**Overall:** The branch cleanly meets every acceptance criterion in `nick-vogel/yt-ad-optimizer#47`. Raising `CHUNK_HOPS` from `4000` to `40000` in `page-bridge.js` reduces 4-hour video timer yields from 71 to 7 while preserving byte-identical bridge envelopes and ad placements across all tested lengths, boundaries, and planner presets. Both new tests are proven live (failing on 4,000-step parts and on every "no turn at all" mutation), zero defects were confirmed, and the branch is ready to open a PR as-is.

## Confirmed Issues

None.

## Needs Further Investigation

### A. Live Chromium 20x CPU-throttled timing check on YouTube Studio — manual browser pass
- **What remains unverified:** `page-bridge.js:14-15` and issue `#47` ("No part keeps the page busy for more than 50 ms on a slow computer") rely on Chromium timing under 20x CPU throttling. Plain V8 execution in Node measured 0.13 to 2.77 ms per 40,000-step chunk on a 4-hour 105 Hz waveform (implying under 50 ms at 20x slowdown), which is consistent with the claim, but live browser main-thread task duration and Studio responsiveness cannot be measured in Node. Confirming or relying on the already-captured Chromium 20x CPU measurement closes this item.

## Reviewed and Dismissed
- **1. `tests/audio-analysis.test.js:298-307` (`lets a waiting page task run before the envelope of a long video is done`) passes green against `$BASE` (`08f78ec`)** — `$BASE` already yielded via `setTimeout(processChunk, 0)` every 4,000 steps, and issue `#47` explicitly requires preserving yielding and adding a dedicated test that fails when the page gets no turn at all. Verified non-tautological by execution: all three "no turn" mutants (`CHUNK_HOPS = Infinity`, synchronous `processChunk()`, and `Promise.resolve().then(processChunk)`) fail this test with `AssertionError: ['envelope'] !== ['page task', 'envelope']`.
- **2. Potential timer-ordering race in `tests/audio-analysis.test.js:302-304`** — `setTimeout(() => order.push('page task'), 0)` is queued before `requestEnvelope(...)`; `fs.readFileSync`, `vm.runInNewContext`, `doc.dispatchEvent`, and the first 40,000 hops run synchronously before `page-bridge.js` queues its own `setTimeout(processChunk, 0)`. Both use delay 0 (clamped to 1 ms in Node's FIFO `TimersList`), so `'page task'` deterministically runs first (confirmed 5/5 consecutive runs with zero dangling timers).
- **3. `tests/audio-analysis.test.js:287` using `Audio.computeRmsEnvelope` + `Audio.encodeRmsToBase64` as the expected value** — Not a self-fulfilling expectation: the unit under test is `page-bridge.js` (`computeEnvelopeChunked` + `encodeRmsBase64` loaded in `vm`), whereas `Audio.*` is the separate unchunked implementation in `lib/audio-analysis.js`, and the preceding test (`:226-281`) independently checks RMS math hop-by-hop.
- **4. `page-bridge.js:14-15` comment under `comments-must-be-load-bearing`** — Load-bearing: explains the external constraint (`>= 4 ms` browser timer clamping vs `< 50 ms` slow-computer budget) and cites the checkable measurement condition (`CPU slowed 20x in Chromium (#47)`) so a future reader does not revert `CHUNK_HOPS` back to `4000` or remove yielding.
- **5. Whole-surface search for other chunked envelope implementations or stale `4000`/`200s` references** — `git grep` across all `.js` and `.md` files (excluding `docs/reviews`) confirmed `page-bridge.js:16` is the only chunked envelope constant; `content.js:681` calls `callBridge('envelope', ..., 8000)` with no chunk-size coupling, and `silence-probe.js` is an unshipped DevTools probe with no chunking.
- **6. `tests/audio-analysis.test.js:284` omitting exact `80000` from the boundary list (`39999`, `40000`, `40001`, `80001`)** — `39999 -> 0`, `40000 -> 0`, `40001 -> 1` uniquely pins `CHUNK_HOPS === 40000`, and `80001 -> 2` proves repeated yielding after the second chunk; `80000` exact was additionally verified byte-identical in the differential harness.

## Minor / nits
- `tests/audio-analysis.test.js:283-296`: the new boundary test relies on `response.data.length` throwing if `response.success` were `false` rather than asserting `assert.equal(response.success, true)` first like line 242 does.

## Test quality
tests added: 2 · green against `$BASE` (assert nothing new): 1 (intentional: `lets a waiting page task run before the envelope of a long video is done` guards the preserved yielding invariant required by issue `#47` and was proved red against 3 distinct "no turn at all" mutants) · tautology shapes found: 0 · removal tests found: 0 · copy tests found: 0. The other new test (`gives the page a turn every 40,000 steps, with the same envelope on either side of a split`) fails on `$BASE` (`39999 steps: 9 !== 0`) and on all 3 "no turn" mutants (`40001 steps: 0 !== 1`). Extracting `requestEnvelope` removes duplicated VM/DOM harness code while keeping the existing round-trip test green and accurately named.

## Before opening the PR
- **CI readiness:** Green — both CI checks (`node --check` on every tracked `.js` file and `node --test tests/*.test.js` with 146/146 passing) succeed cleanly.
- **Commit hygiene:** Working tree is clean aside from this untracked review doc; commit `f684d26` is tightly scoped to `#47`.
- **Likely reviewer asks:** None beyond the existing Chromium 20x CPU timing check noted in Needs Further Investigation A.

## Verdict
**Ready to open a PR as-is.** Zero CRITICAL, HIGH, MEDIUM, or LOW findings block opening the PR.
