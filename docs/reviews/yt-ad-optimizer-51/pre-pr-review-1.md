# Pre-PR review: yt-ad-optimizer#51 Speed up quiet detection with the same result

**Branch:** `yt-ad-optimizer-51-faster-quiet-detection` vs `origin/main` (merge-base `1d14305` - `yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53)`)
**Reviewed at:** HEAD `cc9c21f` (`yt-ad-optimizer#51 Merge main`), clean working tree (0 uncommitted files, 0 untracked files before this review doc), 2 files total, +67 / −6 (`lib/audio-analysis.js`, `tests/audio-analysis.test.js`; implementation commit `9fe5af8` - `yt-ad-optimizer#51 Speed up quiet detection with the same result`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#51`, commit `9fe5af8`, `docs/design-notes-v2.md`, `lib/planner.js`, `content.js`, `silence-probe.js`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`); no repo `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, or `.claude/rules/` present
**Date:** 2026-12-30
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 153/153 pass across 12 test files (32 suites), 0 fail, 0 skipped (2.5 s) |
| JS syntax check (CI step) | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | passed (exit 0) |
| Em-dash check in diff | `git diff 1d14305 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Whole-surface search | `git grep -n -E 'hist\|quantile\|MidRollAudio\|P10\|P80\|localF\|localS' -- '*.js' ':!docs/'` | `lib/audio-analysis.js` is the only rolling-quantile implementation; `globalHist` calls `histogramQuantile` 2 to 4 times total (not per hop); `silence-probe.js` is an unshipped DevTools snippet with no histogram |
| Phase 4.5 tautology oracle | Extracted `$BASE` (`1d14305`) `lib/audio-analysis.js` and `page-bridge.js` via `git show` into `mktemp -d` (no `git worktree add` per non-Claude reviewer rules), copied HEAD `tests/audio-analysis.test.js`, and ran `node --test` | The new test failed against `$BASE` only at `loadWithFullScan()`'s source-regex guard (`expected two sliding quantiles to swap: 1 !== 3`) before running any behavioural assertion; 10/10 pre-existing tests passed |
| Mutation suite on HEAD `lib/audio-analysis.js` | Ran HEAD `tests/audio-analysis.test.js` against 13 targeted bugs in `slidingQuantile` and `countHop` (`M1`–`M9`, `M11`–`M14`) in `mktemp -d` | 9/9 `slidingQuantile` and `below`-counter mutations killed (`M1`–`M9`); **4/4 edited `countHop` / sliding-window mutations (`M11` drop left removal, `M12` never decrement `histCount`, `M13` left `+1` instead of `-1`, `M14` right `-1` instead of `+1`) survived across the entire suite** (Finding 1); `'infinite samples'` fixture alone killed **0/13** mutations (Finding 2) |
| Differential harness (`$BASE` vs `HEAD`) + `Planner.buildPlan` parity | Loaded `$BASE` (`1d14305`) and `HEAD` (`cc9c21f`) `lib/audio-analysis.js` in the same Node realm and ran `assert.deepStrictEqual` across 34 adversarial inputs (empty, `n=1..4`, all-zero, constant, window edges `299..301` and `599..603`, worst-case bimodal bin-0/bin-200 oscillation, sparse zero and room tone, ramps, sawtooth, white noise, single/all `NaN`, consecutive and `>10%` `+Infinity`, `-Infinity`/negatives, `1e-300`/`1e300`, custom `localWindowMs`/`hopMs`/`minContrastDb`/`bridgeMaxMs`/`exitHysteresisDb`, plain `Array` RMS), plus a 4 h (`288,000` hops) and 12 h (`864,000` hops) waveform and `Planner.buildPlan` across all 4 quiet presets (`aggressive`, `medium`, `light`, `custom`) | 34/34 matrix cases, 4 h (`403` runs), 12 h (`1,234` runs), and 4/4 `Planner.buildPlan` presets (`101` additions each, first `45 ms`, last `14399000 ms`) are byte-identical between `$BASE` and `HEAD` |
| Plain V8 timing comparison (`$BASE` vs `HEAD`) | Median of 5 warm runs of `analyzeEnvelope` on the 4 h (`288,000` hops) speech-with-pauses waveform in Node v26.3.0 | 72.0 ms (`$BASE`) -> 28.7 ms (`HEAD`), 2.51x faster end-to-end (remaining time is dominated by untouched `sortedRms.sort()` and `Math.log10` loops); 12 h (`864,000` hops) dropped from 210.7 ms to 118.7 ms (1.77x) |
| Live Chromium 6x CPU-throttled Studio timing check | not run | No live Chromium browser or YouTube Studio session available in this environment (Needs Further Investigation A) |

**Overall:** The production change in `lib/audio-analysis.js` is mathematically sound and proved byte-identical to `$BASE` across 34 adversarial inputs, 4-hour and 12-hour waveforms, and all 4 `Planner.buildPlan` quiet presets, cutting 4-hour `analyzeEnvelope` runtime by 2.51x in Node. However, the new equivalence test in `tests/audio-analysis.test.js` has two confirmed MEDIUM test-quality defects: `loadWithFullScan()` shares the edited `countHop` and sliding-window loops with the unit under test (letting 4 broken-window mutations pass the entire suite while also overwriting `globalThis.MidRollAudio`), and the `'infinite samples'` fixture trips `p99 = Infinity` so all 3,000 hops collapse to `-100 dB` before reaching `slidingQuantile`. Fix both test defects before opening the PR.

## Confirmed Issues

### 1. Equivalence test shares `countHop` and the sliding-window loop with production code and overwrites `globalThis.MidRollAudio` — MEDIUM
- **Location:** `tests/audio-analysis.test.js:34-42`, `tests/audio-analysis.test.js:226-253`
- **Attribution:** Introduced — `git show 1d14305:tests/audio-analysis.test.js | grep -n loadWithFullScan` returns nothing; `git log --oneline --reverse -S'loadWithFullScan' 1d14305..HEAD` points to `9fe5af8` (`yt-ad-optimizer#51 Speed up quiet detection with the same result`).
- **Real-world trigger:** Any regression introduced in `lib/audio-analysis.js`'s newly extracted `countHop(bin, change)` or its two edited call sites (`lib/audio-analysis.js:207-212, 223, 226`) — such as flipping the removal sign from `-1` to `+1`, dropping left-hop eviction, or skipping `histCount` decrements — silently passes `tests/audio-analysis.test.js` and the entire 153-test suite because both `Audio` and `fullScan` execute the same broken window loop. Additionally, any test or require loaded in the same process after `loadWithFullScan()` (for example under `--test-isolation=none`) reads the patched slow `fullScan` module from `globalThis.MidRollAudio` because `lib/audio-analysis.js:502` writes `root.MidRollAudio = api`.
- **Rule:** `tests-can-go-red` ("The expectation comes from the code under test") and `tautology-audit.md` ("The test computes its own expectation with the same helper, query, or formatter the production code uses").

**Evidence** — `tests/audio-analysis.test.js:34-42` and `248-252`:
```js
// lib/audio-analysis.js with the sliding quantile swapped for histogramQuantile(), which scans every bin.
function loadWithFullScan() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'audio-analysis.js'), 'utf8');
  const parts = src.split(/= slidingQuantile\(\w+, /);
  assert.equal(parts.length, 3, 'expected two sliding quantiles to swap');
  const mod = { exports: {} };
  new Function('module', parts.join('= histogramQuantile('))(mod);
  return mod.exports;
}
```
```js
    for (const [name, envelope] of Object.entries(analyzed)) {
      const analysis = Audio.analyzeEnvelope(envelope);
      assert.equal(analysis.ok, true, name);
      assert.deepEqual(analysis, fullScan.analyzeEnvelope(envelope), name);
    }
```

**Failure mode** — Proved by execution (`docs/reviews/yt-ad-optimizer-51/repro/shared-window-mutation.test.js`):
1. Deleting `countHop(dbToBin(db[left]), -1);` (`M11`) leaves `node --test tests/audio-analysis.test.js` green (`exit 0`, 11/11 pass).
2. Flipping `countHop(dbToBin(db[left]), -1);` to `countHop(dbToBin(db[left]), 1);` (`M13`) leaves `node --test tests/audio-analysis.test.js` green (`exit 0`, 11/11 pass).
3. Restricting `histCount += change;` to `if (change > 0) histCount += change;` (`M12`) or flipping `countHop(dbToBin(db[right]), 1);` to `-1` (`M14`) also leaves `tests/audio-analysis.test.js` green (`exit 0`, 11/11 pass).
4. Running the test in-process with `--test-isolation=none` fails `assert.strictEqual(globalThis.MidRollAudio, orig)` because `new Function('module', ...)` runs `root.MidRollAudio = api` against the real `globalThis`.

**Recommended fix** — Replace `loadWithFullScan()` with a self-contained per-window full-scan reference in `tests/audio-analysis.test.js` that builds a fresh 201-bin histogram directly from `analysis.db[lo..hi]` at every hop and compares `analysis.thresholds` hop-for-hop:
```diff
--- a/tests/audio-analysis.test.js
+++ b/tests/audio-analysis.test.js
@@ -31,15 +31,37 @@ function makeSyntheticWaveform({ durationSec, sampleRate = 100, speechAmp = 0.25
   return samples;
 }
 
-// lib/audio-analysis.js with the sliding quantile swapped for histogramQuantile(), which scans every bin.
-function loadWithFullScan() {
-  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'audio-analysis.js'), 'utf8');
-  const parts = src.split(/= slidingQuantile\(\w+, /);
-  assert.equal(parts.length, 3, 'expected two sliding quantiles to swap');
-  const mod = { exports: {} };
-  new Function('module', parts.join('= histogramQuantile('))(mod);
-  return mod.exports;
+function referenceThresholds(db, globalThresholdDb, hopMs = 50, localWindowMs = 30000, minContrastDb = 12) {
+  const halfWin = Math.max(1, Math.round((localWindowMs / 2) / hopMs));
+  const n = db.length;
+  const out = new Float32Array(n);
+  const hist = new Int32Array(201);
+  const quantile = (total, p) => {
+    const target = Math.max(1, Math.ceil((p / 100) * total));
+    let acc = 0;
+    for (let b = 0; b < 201; b++) {
+      acc += hist[b];
+      if (acc >= target) return -100 + b * 0.5;
+    }
+    return 0;
+  };
+  for (let i = 0; i < n; i++) {
+    hist.fill(0);
+    const lo = Math.max(0, i - halfWin);
+    const hi = Math.min(n - 1, i + halfWin);
+    for (let j = lo; j <= hi; j++) {
+      const v = db[j] < -100 ? -100 : db[j] > 0 ? 0 : db[j];
+      hist[Math.round((v + 100) * 2)]++;
+    }
+    const count = hi - lo + 1;
+    const f = quantile(count, 10);
+    const s = quantile(count, 80);
+    if (s - f >= minContrastDb) {
+      const t = Math.min(f + 6, s - minContrastDb);
+      out[i] = t < -60 ? -60 : t > -18 ? -18 : t;
+    } else {
+      out[i] = globalThresholdDb;
+    }
+  }
+  return out;
 }
@@ -224,7 +246,6 @@ describe('audio-analysis', () => {
   });
 
   it('finds the same quiet parts as a full scan of the loudness levels at every hop', () => {
-    const fullScan = loadWithFullScan();
     let seed = 51;
     const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
@@ -248,7 +269,11 @@ describe('audio-analysis', () => {
     for (const [name, envelope] of Object.entries(analyzed)) {
       const analysis = Audio.analyzeEnvelope(envelope);
       assert.equal(analysis.ok, true, name);
-      assert.deepEqual(analysis, fullScan.analyzeEnvelope(envelope), name);
+      assert.deepEqual(
+        analysis.thresholds,
+        referenceThresholds(analysis.db, analysis.globalThresholdDb, analysis.hopMs),
+        name
+      );
     }
   });
```

**Remediation brief**
- **Design intent:** `analyzeEnvelope` computes Step B (`db` and `globalThresholdDb`), then Step C slides a 30-second (`2 * halfWin + 1` hops) 201-bin histogram over `db` to compute per-hop `thresholds[idx]` from `P10` (`localF`) and `P80` (`localS`), and Step D stabilizes `runs` solely from `db` and `thresholds`. The equivalence test's job is to verify that Step C's sliding histogram (`countHop` + `slidingQuantile`) produces the exact same `thresholds` at every hop as rebuilding and scanning the 201-bin histogram from scratch for every window, without executing any part of Step C from the file under test and without touching `globalThis`.
- **Full surface:**
  - `tests/audio-analysis.test.js:34-42` (remove `loadWithFullScan()`, add `referenceThresholds()`)
  - `tests/audio-analysis.test.js:226-253` (remove `const fullScan = loadWithFullScan();` and compare `analysis.thresholds` against `referenceThresholds(analysis.db, analysis.globalThresholdDb, analysis.hopMs)`)
- **Must preserve:**
  - All 153 tests in `node --test tests/*.test.js` pass, including all 11 cases in `tests/audio-analysis.test.js`.
  - All 9 `slidingQuantile` / `below`-counter mutations (`M1`–`M9`) remain caught, and all 4 `countHop` / window-update mutations (`M11`–`M14`) are now caught too (verified 13/13 killed in 42 ms).
  - Explicitly dropped behaviours from the replaced `loadWithFullScan()`: (a) the source-string check `src.split(/= slidingQuantile\(\w+, /)` (`assert.equal(parts.length, 3)`), which asserted on a private function name rather than behaviour; (b) deep-comparing Step B/Step D fields (`db`, `runs`, `global*`), which are untouched by `#51` and deterministically derived from `db` and `thresholds` (covered by the other 6 `analyzeEnvelope` tests in `tests/audio-analysis.test.js`).
  - If any fixture in this test later passes non-default `localWindowMs` or `minContrastDb` in `opts`, forward those values to `referenceThresholds` so the reference never drifts from `analyzeEnvelope`.
- **Do not touch:** `lib/audio-analysis.js` (Reviewed and Dismissed #1, #2, #3 — the production implementation is mathematically exact and byte-identical to `$BASE`).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-51/repro/shared-window-mutation.test.js` (currently 3/3 failing red; must pass 3/3 green after the fix, alongside `node --test tests/*.test.js`).

### 2. `'infinite samples'` fixture trips `p99 = Infinity` and collapses all 3,000 hops to `-100 dB`, never exercising `slidingQuantile` on non-finite hops — MEDIUM
- **Location:** `tests/audio-analysis.test.js:246`
- **Attribution:** Introduced — `git show 1d14305:tests/audio-analysis.test.js | grep -n 'infinite samples'` returns nothing; `git log --oneline --reverse -S'infinite samples' 1d14305..HEAD` points to `9fe5af8` (`yt-ad-optimizer#51 Speed up quiet detection with the same result`).
- **Real-world trigger:** Issue `#51` requires verifying parity on "varied audio, including silence, constant sound, window edges and unusable samples." Because `'infinite samples'` puts `Infinity` at `i % 97 === 0` (`31/3000 = 1.03% > 1%`), `p99` becomes `Infinity`, which triggers `ref = p99 = Infinity` at `lib/audio-analysis.js:159-161` (`p50 > 0 && ref / p50 < 2 && p99 / ref >= 4`). Every hop's `rms[i] / Infinity` evaluates to `0` or `NaN` and clamps to `-100 dB` (bin `0`), so `analysis.db` is 3,000 identical `-100` values, `analysis.thresholds` is 3,000 identical `-60` values, `floorAt.bin` and `speechAt.bin` never move off bin `0`, and zero non-finite `db` values reach `dbToBin` or `slidingQuantile`. Even isolated `< 1%` `Infinity` hops are stripped by `median3` (`lib/audio-analysis.js:179-184`), so only consecutive `< 1%` non-finite pairs actually reach `db` and exercise `slidingQuantile`.
- **Rule:** `tautology-audit.md` and `tests-can-go-red` (a fixture that collapses to a constant before reaching the code under test kills 0/13 mutations and claims coverage the test does not have).

**Evidence** — `tests/audio-analysis.test.js:245-247`:
```js
      'steady rise and fall': envelopeOf(4000, (i) => 10 ** (-5 * Math.abs(1 - i / 2000))),
      'infinite samples': envelopeOf(3000, (i) => (i % 97 === 0 ? Infinity : speech(i))),
    };
```

**Failure mode** — Proved by execution (`docs/reviews/yt-ad-optimizer-51/repro/infinite-samples-fixture.test.js` and mutation suite):
1. Running `Audio.analyzeEnvelope` on `'infinite samples'` returns `uniqueDbCount: 1` (`[-100]`), `infInDb: 0`, `nonGlobal: 0/3000`, and `runs: [{ startIdx: 0, endIdx: 3000, ... }]`.
2. Running `'infinite samples'` alone against all 13 mutations (`M1`–`M9`, `M11`–`M14`) kills **0/13** mutations.
3. Replacing it with consecutive `< 1%` `±Infinity` pairs (`i % 500 < 2 ? Infinity : i % 500 === 250 || i % 500 === 251 ? -Infinity : speech(i)`) keeps `p99` finite, lets 12 `+Infinity` hops survive `median3` into `db`, produces `2,432/3,000` non-global local thresholds and 8 quiet runs, and kills **11/13** mutations on its own (and **13/13** alongside the rest of `analyzed`).

**Recommended fix** — Exercise `< 1%` consecutive `+Infinity` and `-Infinity` pairs that survive `median3` into `db` while keeping the `>= 1%` (`p99 = Infinity`) case alongside it:
```diff
--- a/tests/audio-analysis.test.js
+++ b/tests/audio-analysis.test.js
@@ -243,7 +243,8 @@ describe('audio-analysis', () => {
       'long silence between speech': envelopeOf(5000, (i) => (i > 1000 && i < 4000 ? 0 : speech(i))),
       'constant sound that drops once': envelopeOf(3000, (i) => (i < 1500 ? 0.3 : 0.001)),
       'steady rise and fall': envelopeOf(4000, (i) => 10 ** (-5 * Math.abs(1 - i / 2000))),
-      'infinite samples': envelopeOf(3000, (i) => (i % 97 === 0 ? Infinity : speech(i))),
+      'infinite samples': envelopeOf(3000, (i) => (i % 500 < 2 ? Infinity : i % 500 === 250 || i % 500 === 251 ? -Infinity : speech(i))),
+      'dense infinite samples': envelopeOf(3000, (i) => (i % 97 === 0 ? Infinity : speech(i))),
     };
```

**Remediation brief**
- **Design intent:** `analyzeEnvelope` computes `p50`, `p95`, and `p99` in Step B (`lib/audio-analysis.js:140-162`) and then applies a 3-hop `median3` filter (`lib/audio-analysis.js:179-184`) before feeding `db` into Step C's `dbToBin` and `slidingQuantile`. For an unusable-sample fixture to reach Step C with non-finite values, fewer than 1% of samples can be `+Infinity` (so `p99` stays finite) and at least two adjacent hops must be non-finite (so `median3` does not discard them).
- **Full surface:**
  - `tests/audio-analysis.test.js:246` (update `'infinite samples'` to `< 1%` consecutive `±Infinity` pairs and retain `'dense infinite samples'` for the `p99 = Infinity` case)
- **Must preserve:**
  - Both `'infinite samples'` and `'dense infinite samples'` return `analysis.ok === true` and match the full-scan reference at every hop.
  - All 153 tests in `node --test tests/*.test.js` pass.
  - Nothing in `lib/audio-analysis.js` Step B normalization changes (the `p99 = Infinity` fallback is pre-existing and out of scope for `#51`).
- **Do not touch:** `lib/audio-analysis.js:140-185` (Reviewed and Dismissed #4 — pre-existing normalization behaviour, untouched by this branch).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-51/repro/infinite-samples-fixture.test.js` (currently failing red with `[{"length":3000,"infInDb":0,"nonGlobal":0,"uniqueDbCount":1}]`; must pass green after the fix, alongside `node --test tests/*.test.js`).

## Needs Further Investigation

### A. Live Chromium 6x CPU-throttled Studio freeze duration — manual browser check
- **What remains unverified:** Issue `#51` cites an ~0.5 s freeze on a 4-hour video in Chromium at 6x CPU slowdown. Node v26.3.0 measurements confirm a 2.51x speedup on 4-hour `analyzeEnvelope` (72.0 ms -> 28.7 ms median over 5 warm runs), which is consistent with removing the per-hop 201-bin scan, but live Chromium 6x CPU-throttled freeze time in YouTube Studio cannot be measured in Node. Running the existing browser profile on a 4-hour video in Chromium at 6x CPU slowdown would confirm the user-visible freeze reduction.

## Reviewed and Dismissed
- **1. `slidingQuantile` correctness and termination (`lib/audio-analysis.js:98-109`, `204-231`)** — Proved inductively and verified by differential execution across 34 adversarial inputs, 4 h (`288,000` hops), 12 h (`864,000` hops), and 4 `Planner.buildPlan` presets (`101` additions each). Invariant `0 <= q.bin <= 200` and `q.below === sum(hist[0..q.bin-1])` holds initially, is preserved by `countHop`, and cannot underflow `q.bin` because `q.bin === 0` implies `q.below === 0 < target` (since `target >= 1`).
- **2. Missing `if (total <= 0) return DB_MIN;` guard in `slidingQuantile` (`lib/audio-analysis.js:98`)** — Unreachable: `slidingQuantile` is private to the IIFE and called only inside `analyzeEnvelope`'s `idx = 0..n-1` loop after `if (n === 0 || !(durationMs > 0))` returns early, with `halfWin >= 1`, `wantLeft = Math.max(0, idx - halfWin) <= idx <= Math.min(n - 1, idx + halfWin) = wantRight`, guaranteeing `histCount = wantRight - wantLeft + 1 >= 1`.
- **3. Possible `NaN` entering `dbToBin` and desynchronizing `histCount` from `sum(hist)` (`lib/audio-analysis.js:76-79, 173-184`)** — Unreachable: any `NaN` in `rms` sorts to `sortedRms[n - 1]` (`maxRms = NaN`) and exits early at `if (!(maxRms > 0))`; even if `ratio` were `NaN`, `ratio > MIN_RMS_RATIO` is `false` so `rawDb[i]` clamps to `-100`, `median3` preserves `[-100, +Infinity]`, and `dbToBin` maps all values to integer bins `0..200`.
- **4. Pre-existing `p99 = Infinity` setting `ref = Infinity` (`lib/audio-analysis.js:159-161`)** — Pre-existing and untouched by this branch (`git show 1d14305:lib/audio-analysis.js` has the exact same lines); `HEAD` matches `$BASE` identically on both `>1%` and `<1%` `Infinity` inputs. Do not change Step B normalization under `#51` ("Same ad placements, to the last digit").
- **5. Bimodal worst-case cursor oscillation in `slidingQuantile` (`lib/audio-analysis.js:100-107`)** — Even on a contrived signal that flips P10 back and forth between bin `0` and bin `200` on every hop, `slidingQuantile` walks at most `200` bins per call, bounded by the same `DB_BINS` ceiling as `histogramQuantile` while eliminating the scan on normal audio.
- **6. New comments under `comments-must-be-load-bearing` (`lib/audio-analysis.js:96-97`, `tests/audio-analysis.test.js:233, 241`)** — All three carry non-obvious invariants or fixture math: `lib/audio-analysis.js:96-97` states the strict `< q.bin` invariant on `q.below` shared with `countHop` and why the cursor walks instead of rescanning; `tests/audio-analysis.test.js:233` explains the `600/601/602` window-size boundary numbers; `tests/audio-analysis.test.js:241` accurately explains why `0.5 / 0.017 / 0.1` (`15.4 dB` contrast after a loud reference) is needed to make `localS` set `thresh` inside `[-60, -18]`.
- **7. `histogramQuantile` dead-code check (`lib/audio-analysis.js:85-94`)** — Still live: called 2 to 4 times in Step B (`lib/audio-analysis.js:189-194`) to compute `globalFloor` and `globalActive` from `globalHist`.

## Minor / nits
- `tests/audio-analysis.test.js:240`: in `'any level from 0 to -100 dB'`, uniform log-space noise puts `localF` near `-90 dB` (`localF + 6` clamped to `-60 dB`), which equals `globalThresholdDb` (`-60 dB`) at all 5,000 hops; it still checks that `localF` never drifts above `-66 dB`, though it does not expose sub-`-66 dB` errors in `localF`.

## Test quality
tests added: 1 (`finds the same quiet parts as a full scan of the loudness levels at every hop`) · green against `$BASE` (assert nothing new): 0 (failed at `loadWithFullScan()`'s source-regex check before running any assertion) · tautology shapes found: 2 (Finding 1: `loadWithFullScan()` shares production `countHop` / sliding-window loops so 4/4 window-update mutations pass the entire suite, plus overwrites `globalThis.MidRollAudio`; Finding 2: `'infinite samples'` collapses all 3,000 hops to `-100 dB` and kills 0/13 mutations) · removal tests found: 0 · copy tests found: 0. Strengthening the test with an independent per-window `referenceThresholds()` helper and `< 1%` consecutive `±Infinity` pairs raises mutation kill rate from 9/13 to 13/13 (and `'infinite samples'` alone from 0/13 to 11/13).

## Before opening the PR
- **CI readiness:** Green on HEAD (`node --check` on every tracked `.js` file and `node --test tests/*.test.js` 153/153 passing), and both repro scripts in `docs/reviews/yt-ad-optimizer-51/repro/` fail red as expected.
- **Commit hygiene:** Remediate Findings 1 and 2 in `tests/audio-analysis.test.js` (one commit per finding), keep `lib/audio-analysis.js` unchanged, and commit or remove the review doc/repros per repo convention (`docs/reviews/yt-ad-optimizer-51/`).
- **Likely reviewer asks:** Confirmation of the Chromium 6x CPU-throttled freeze measurement on a 4-hour video (Needs Further Investigation A).

## Verdict
**Not ready.** Fix the 2 Confirmed MEDIUM test-quality findings (Finding 1 and Finding 2) in `tests/audio-analysis.test.js` before opening the PR. Zero defects were found in `lib/audio-analysis.js` itself.

## Remediation — 2026-12-30

| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `12717f5` | red→green: `node docs/reviews/yt-ad-optimizer-51/repro/shared-window-mutation.test.js` (3 of 3 pass), and 13 of 13 mutations of `slidingQuantile` and the window loop now fail the test. On the old test `M11` to `M14` stayed green | 0 | fixed, proved by execution |
| 2 (MEDIUM) | `0fc34dd` | red→green: `node --test docs/reviews/yt-ad-optimizer-51/repro/infinite-samples-fixture.test.js` | 0 | fixed, proved by execution |

After both fixes `node --test tests/*.test.js` passes 153 of 153, and `node --check` passes on every tracked `.js` file. Nothing under `lib/` changed in this round.

**Run the finding 1 repro with plain `node`, without `--test`.** The brief's command, `node --test`, sets `NODE_TEST_CONTEXT`. The repro's first two cases pass that on to a nested `node --test`, which then skips every file and exits 0. Those two cases therefore fail under that command whatever the test does (Node v26.3.0). The repro file is unchanged.

The 13 mutations are `M11` to `M14` as this review names them, plus 9 written for this round, because the doc does not define `M1` to `M9`.

## Approach decisions

- Finding 1: the test works out its expected thresholds itself, from `analysis.db`, and never loads a patched copy of `lib/audio-analysis.js`. The envelope round-trip test in the same file computes its expected levels the same way.
- Finding 2: a fixture for infinite samples uses adjacent pairs, under 1% of the hops, so they pass the P99 reference and the 3-hop median filter. The dense case stays as a second fixture.
