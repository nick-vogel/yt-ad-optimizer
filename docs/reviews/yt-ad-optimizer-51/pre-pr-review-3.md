# Pre-PR review: yt-ad-optimizer#51 Speed up quiet detection with the same result (adversarial)

**Branch:** `yt-ad-optimizer-51-faster-quiet-detection` vs `main` (merge-base `1d14305fdca4c35d6e275c14b477cb25ff47bc31`, `yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (#53)`)
**Reviewed at:** HEAD `c74f4ef898f464c668f8bd2cdadb2ecbabb517c3` (`yt-ad-optimizer#51 pre-PR review 2`) + 0 files with uncommitted changes, 6 files total, +519 / -6 (code and test surface: `lib/audio-analysis.js` and `tests/audio-analysis.test.js`, +96 / -6)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#51`, `.github/workflows/ci.yml`, `docs/design-notes-v2.md` (no `AGENTS.md`, `CLAUDE.md`, or `.claude/rules/` in repo)
**Date:** 2026-12-30
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Setup: full test suite on HEAD | `node --test tests/*.test.js` | Pass (153/153 tests, 32 suites, 0 failures) |
| Setup: CI JavaScript syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Pass (all tracked `.js` files valid) |
| Attack 1: Differential equivalence vs `$BASE` across lengths, options, and signal shapes | Extracted `$BASE:lib/audio-analysis.js` into `mktemp -d`; compared `analyzeEnvelope` byte-for-byte across 180 combinations of lengths `0..5000` (including window edges 299..301, 599..603, 1200..1202), custom `localWindowMs`/`hopMs`/`minContrastDb`/`minSilenceMs`/`bridgeMaxMs`/`exitHysteresisDb`, and speech/bimodal/log-random signals | Held (180/180 identical) |
| Attack 2: Unusable, non-finite, and malformed `rms` sample values vs `$BASE` | Differential run on 24 edge inputs: single/all/leading/trailing `NaN`, isolated/paired/>5%/96%/all `+Infinity`, all/mixed `-Infinity`, negative numbers, `-0`, subnormals (`1e-320`), `Number.MAX_VALUE`, plain arrays with `null`/`undefined`/strings/holes, all zeros, constant, and >95% sparse silence | Held (24/24 identical) |
| Attack 3: Extreme `localWindowMs` and `hopMs` forcing `halfWin = NaN` (`histCount = 0`) | Differential run with `{ localWindowMs: Infinity }` and `{ hopMs: Infinity, durationMs: 100000 }`, plus `Number.MAX_VALUE / 1e-300` and `1e-300 / 1e308` | Held (terminates cleanly, `localContrast = 0 < minContrastDb`, falls back to `globalThreshold`, identical to `$BASE`) |
| Attack 4: Empty-bin skipping and bin-0 / bin-200 boundary jumps | Differential run on bimodal 0/200 flip-flop, trimodal 0/100/200, 201-bin up/down staircase, and 601-hop block transitions | Held (4/4 identical) |
| Attack 5: Quantile `target` rounding and exhaustive small-`n` window transitions | Checked `1 <= Math.max(1, Math.ceil((p / 100) * total)) <= total` for `total = 1..2000`, `p = 10, 80`; ran differential checks for every `n = 2..150` at `halfWin = 1` and `halfWin = 7` (298 runs) | Held (all bounds valid, 298/298 identical) |
| Attack 6: Re-entrancy, frozen inputs, return mutation isolation, and global-scope hygiene | Ran interleaved `analyzeEnvelope` calls with `Object.freeze` envelope/opts, mutated returned `db`/`thresholds`/`runs`, and diffed `Object.keys(globalThis)` | Held (no throw, no cross-call state leak, no global leak) |
| Attack 7: Failure paths (null/malformed envelopes and mid-read exception) | Passed `null`, `undefined`, `{}`, `{ rms: null }`, `{ rms: [] }`, negative/`NaN` `durationMs`, and a `Proxy` array throwing at index 50, followed by a valid `analyzeEnvelope` call | Held (matches `$BASE` on all malformed inputs; post-exception call unaffected) |
| Attack 8: Caller contract end-to-end (`lib/planner.js` `buildPlan`) | Loaded `lib/slot-model.js`, `lib/planner.js`, and `$BASE` vs `HEAD` `lib/audio-analysis.js` in isolated `vm` sandboxes; ran a 20-minute Uint16 base64 round-tripped envelope across all 5 presets (`aggressive`, `medium`, `light`, `every_min`, `custom`) with sponsor exclusion and existing manual/auto slots | Held (JSON-identical ad placements across all 5 presets) |
| Attack 9: Performance and bin-walk step-count promise vs `$BASE` | Benchmarked 4h speech (288k hops), 12h speech (864k hops), and 4h adversarial bimodal flip-flop (288k hops) for wall time and instrumented loop iterations | Held (4h speech: 74.8ms to 37.5ms, 97,987,483 to 94,596 bin-walk steps = 1,035.9x fewer; 12h: 214.8ms to 109.1ms; 4h bimodal: 68.5ms to 11.0ms, 19.1x fewer steps; all outputs identical) |
| Attack 10: Equivalence test fixture coverage and mutation sensitivity (`tests/audio-analysis.test.js`) | Inspected `analysis.db` and `analysis.thresholds` on every fixture in `'finds the same quiet parts...'` and ran 10 targeted mutations of `slidingQuantile`/`countHop` in a `mktemp -d` copy | Held (silence, constant, window edges 250/600/601/602, and infinite samples reaching Step C are exercised; 9/10 mutations killed, only functionally equivalent cursor sharing survived) |
| Attack 11: Raw unusable-sample pipeline and randomized fuzzing vs `$BASE` | Ran `computeRmsEnvelope` -> `encodeRmsToBase64`/`decodeRmsFromBase64` -> `analyzeEnvelope` on raw PCM with `NaN`, `+Infinity`, `-Infinity`, and zero runs, plus 50 randomized fuzz waveforms with random lengths, `hopMs`, `localWindowMs`, `minContrastDb`, and sparse `Infinity` | Held (52/52 identical to `$BASE`) |
| Attack 12: `NaN` in `db` corrupting `histCount` via `hist[NaN] += change` | Static trace of `lib/audio-analysis.js:140-182` and `dbToBin` (`lib/audio-analysis.js:76-79`) | Cleared (`rawDb` and `median3` cannot produce `NaN`) |
| Attack 13: External callers or concurrent mutation of `referenceThresholds` / private helpers | Static trace of `tests/audio-analysis.test.js:34-67,277` and `lib/audio-analysis.js:98,207,487-497` | Cleared (all new helpers are private and synchronous) |

**Overall:** Every executed attack and static check held against `$BASE` (`1d14305`). The sliding-window quantile cursors (`floorAt`, `speechAt`) and `countHop` preserve the exact mathematical invariant of `histogramQuantile` across all valid, boundary, malformed, and non-finite inputs while cutting 4-hour bin-walk steps by over 1,000x, and downstream `Planner.buildPlan` output matches to the last digit. No proven break was found.

## Confirmed Issues

None. No proven break.

## Reviewed and Dismissed

- held: Differential equivalence across 180 combinations of lengths (0 to 5000 including window edges 299..301, 599..603, 1200..1202), custom options (`localWindowMs`, `hopMs`, `minContrastDb`, `minSilenceMs`, `bridgeMaxMs`, `exitHysteresisDb`), and speech/bimodal/log-random signals matched `$BASE:lib/audio-analysis.js` byte-for-byte.
- held: 24 unusable, non-finite, and malformed `rms` inputs (including `NaN`, isolated/paired/>5%/all `+Infinity`, `-Infinity`, negatives, `-0`, subnormals, `Number.MAX_VALUE`, plain arrays with `null`/`undefined`/strings/holes, all zeros, constant, and >95% sparse silence) produced byte-identical `analyzeEnvelope` results to `$BASE`.
- held: Extreme `localWindowMs: Infinity` combined with `hopMs: Infinity` (`halfWin = NaN`, `histCount = 0`) terminates cleanly in `slidingQuantile` (bounded by `q.bin < DB_BINS - 1`), yields `localContrast = 0 < minContrastDb`, falls back to `globalThreshold`, and matches `$BASE`; `Number.MAX_VALUE / 1e-300` and `1e-300 / 1e308` also matched `$BASE`.
- held: Adversarial empty-bin-skipping and bin-0/bin-200 jump signals (bimodal flip-flop, trimodal 0/100/200, 201-bin staircase, and 601-hop block transitions) matched `$BASE` byte-for-byte.
- held: Target bounds `1 <= Math.max(1, Math.ceil((p / 100) * total)) <= total` held for all `total = 1..2000` (`p = 10, 80`), and exhaustive differential checks for every `n = 2..150` at `halfWin = 1` and `halfWin = 7` (298 runs) matched `$BASE`.
- held: Interleaved `analyzeEnvelope` calls with `Object.freeze` inputs, aggressive mutation of returned `db`/`thresholds`/`runs`, and `Object.keys(globalThis)` diffing showed full isolation and no state or global leaks.
- held: Malformed envelopes (`null`, `undefined`, `{}`, `{ rms: null }`, `{ rms: [] }`, negative/`NaN` `durationMs`) returned the same results as `$BASE`, and a mid-read throwing `Proxy` left subsequent valid calls unaffected.
- held: End-to-end `Planner.buildPlan` differential runs comparing `$BASE` and `HEAD` `lib/audio-analysis.js` on a 20-minute Uint16 base64 round-tripped envelope produced identical ad placements across all 5 presets (`aggressive`, `medium`, `light`, `every_min`, `custom`) with sponsor exclusion and existing slots.
- held: Performance and step-count measurements against `$BASE` confirmed 1,035.9x fewer bin-walk steps on 4h speech (97,987,483 to 94,596; 74.8ms to 37.5ms overall), 1.97x overall speedup on 12h speech (214.8ms to 109.1ms), and 19.1x fewer steps on a 4h adversarial bimodal flip-flop (68.5ms to 11.0ms), with identical outputs.
- held: Equivalence test audit on `tests/audio-analysis.test.js` verified coverage of silence, constant sound, window edges (250, 600, 601, 602), and infinite samples surviving `median3` into Step C (`infInDb = 12, -100InDb = 12`), and killed 9/10 targeted mutations of `slidingQuantile`/`countHop` (the only survivor was sharing one cursor object between `localF` and `localS`, which preserves functional correctness and only degrades speed).
- held: End-to-end raw-waveform pipeline (`computeRmsEnvelope` with `NaN`/`+Infinity`/`-Infinity`/zeros through Uint16 base64 encode/decode into `analyzeEnvelope`) plus 50 randomized fuzz waveforms with varied lengths, `hopMs`, `localWindowMs`, `minContrastDb`, and sparse `Infinity` matched `$BASE` byte-for-byte (52/52).
- cleared: `lib/audio-analysis.js:146,169-181`, `NaN` cannot reach `dbToBin(db[k])` or desync `histCount` from `hist`: `NaN` in `rms` is sorted to `maxRms` and rejected at line 146, `rawDb[i]` guards `ratio > MIN_RMS_RATIO ? ratio : MIN_RMS_RATIO` (mapping any `NaN` or non-positive ratio to `-100`), and `median3` only selects among its three inputs, so every `db[k]` is in `[-100, +Infinity]`.
- cleared: `lib/audio-analysis.js:98,207,487-497` and `tests/audio-analysis.test.js:34-67,277`, `slidingQuantile`, `countHop`, and `referenceThresholds` are private synchronous helpers not exported on `MidRollAudio` or callable concurrently from outside.

## Verdict

No proven break. All 11 executed attacks held and 2 static attacks were cleared against `$BASE` (`1d14305`), with 0 merge blockers and 0 follow-up issues.
