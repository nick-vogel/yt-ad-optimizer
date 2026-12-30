# Pre-PR review: yt-ad-optimizer#47 Compute the waveform envelope in bigger parts so long videos are ready sooner (adversarial)

**Branch:** `yt-ad-optimizer-47-bigger-envelope-parts` vs `main` (merge-base `08f78ec327ce4cab28d930004d7b975635dc6a0c`, `yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46)`)
**Reviewed at:** HEAD `c7d87b4384682136141a1726c0953cf32142d2df` (`yt-ad-optimizer#47 pre-PR review 1`), 0 uncommitted files, 0 untracked files; 3 files total, +160 / -67 (attack surface: `page-bridge.js` and `tests/audio-analysis.test.js` from `f684d26ef2be24d91621a7be509789646acdad4b`; prior review doc `docs/reviews/yt-ad-optimizer-47/pre-pr-review-1.md` skipped)
**Reviewed against:** `nick-vogel/yt-ad-optimizer#47` ("Compute the waveform envelope in bigger parts so long videos are ready sooner"), `docs/design-notes-v2.md`, global rules (`tests-can-go-red`, `measured-claims`, `comments-must-be-load-bearing`, `whole-surface-of-a-change`)
**Date:** 2026-12-30
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Baseline syntax check | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | Passed |
| Baseline unit test suite | `node --test tests/*.test.js` | Passed (146/146) |
| A1: Differential parity and ad placements (`$BASE` vs `HEAD` vs `lib/audio-analysis.js`) | Executed 18 waveforms in Node `vm` across `1` to `288,000` hops (4 h), old/new part boundaries (`3999/4000/4001`, `39999/40000/40001`, `79999/80000/80001`), non-exact duration (`40000*50+37`), custom `windowMs/hopMs` (`200/25`), low/high sample rates (`10/s`, `200/s`), all-zero, flat constant, and `NaN`/`Infinity`/`-Infinity`, plus `Planner.buildPlan` across 8 boundary lengths | **Held** |
| A2: Slow-computer `< 50 ms` per-part main-thread budget | Executed real `page-bridge.js` (`$BASE` vs `HEAD`) in headless Google Chrome via CDP with `Emulation.setCPUThrottlingRate` at `1x` and `20x` (`105.25 samples/s`, 33m20s to 12h) | **Held** |
| A3: Mutation suite for Promise 3 and `tests-can-go-red` | Ran `tests/audio-analysis.test.js` against 5 mutated copies of `page-bridge.js` in `mktemp -d`: `$BASE` (`CHUNK_HOPS = 4000`), `CHUNK_HOPS = Infinity`, sync recursion, microtask `Promise.resolve().then`, and single upfront `setTimeout` | **Held** |
| A4: Synchronous 4,001..40,000-hop completion against `content.js` | Ran real `page-bridge.js` + `selectors.js` + `content.js` + `lib/*` together for 10m (`12,000` hops, 0 yields on `HEAD` vs 2 on `$BASE`) and 40m (`48,000` hops, 1 yield on `HEAD` vs 11 on `$BASE`) | **Held** |
| A5: Concurrent overlapping `envelope` requests and out-of-order completion | Fired an `80,001`-hop request (2 yields), swapped the DOM waveform mid-flight to a `10,000`-hop waveform, fired a synchronous second request, then requested the short waveform again after the long one finished | **Held** |
| A6: Failure paths (mid-chunk exception after yield and hydration retry) | Injected an exception on chunk 2 via a `Proxy` waveform and tested an initially empty waveform hydrating after 100 ms | **Held** |
| A7: Test stability and timer hygiene | Ran `node --test tests/audio-analysis.test.js` 10 consecutive times | **Held** |
| A8: Bridge reload idempotency and cache hit after chunked build | Re-evaluated `page-bridge.js` in the same context and issued a repeat `80,001`-hop request | **Held** |
| A9: Refactored round-trip test regression check | Swapped `Uint16` byte order in `page-bridge.js` `encodeRmsBase64` and ran `tests/audio-analysis.test.js` | **Held** |
| A10: Comment accuracy, em-dash scan, and whole-surface search | Scanned `page-bridge.js` and `tests/audio-analysis.test.js` for U+2014 and ran `git grep` for `4000`, `CHUNK_HOPS`, and `page-bridge` across `.js` and `.md` files outside `docs/reviews/` | **Cleared** |

**Overall:** Every attack held or cleared, and no break was proved against `page-bridge.js` or `tests/audio-analysis.test.js`. Envelopes and downstream ad placements are byte-identical to `$BASE` across all boundary and edge cases, each 40,000-step part stays well under 50 ms even under 20x CPU throttling in Chrome (15.8 to 25.9 ms), and the new tests go red when the part size reverts to 4,000 or when macrotask yielding is removed.

## Confirmed Issues
None.

## Reviewed and Dismissed
- held: A1 (`page-bridge.js:16,275-330`) - differential run across all 18 boundary and edge waveforms (including `1`, `3999..4001`, `39999..40001`, `79999..80001`, `288000` hops, non-exact duration `40000*50+37`, custom `200ms/25ms`, `10/s` and `200/s` sample rates, all-zero, flat constant, and `NaN`/`±Infinity`) returned byte-identical `b64`, `maxRms`, `length`, `sampleRate`, `key`, `Audio.analyzeEnvelope` runs, and exact `Planner.buildPlan` ad placements between `$BASE`, `HEAD`, and `lib/audio-analysis.js`, with exact turn counts `Math.floor((length - 1) / 40000)`.
- held: A2 (`page-bridge.js:14-16,285-330`) - headless Chrome CDP run at `105.25 samples/s` showed 40,000-step parts took 0.8 to 2.9 ms at 1x CPU and 15.8 to 25.9 ms at 20x CPU throttling (single-chunk 33m20s `40,000` hops took 23.7 ms at 20x), cutting 4h total time at 20x from 483.0 ms (`$BASE`) to 194.3 ms (`HEAD`). On 4h to 12h videos at 20x throttling, the final chunk exceeded 50 ms on both `$BASE` (64.2 ms at 4h, 176.9 ms at 12h) and `HEAD` (59.4 ms at 4h, 185.2 ms at 12h) due to the pre-existing, untouched `encodeRmsBase64(rms)` over the whole `rms` array rather than the 40,000-step RMS chunk.
- held: A3 (`tests/audio-analysis.test.js:283-307`) - all 5 mutations of `page-bridge.js` went red as promised: `$BASE` (`CHUNK_HOPS = 4000`) failed `'gives the page a turn every 40,000 steps...'` at `39999 steps`; `CHUNK_HOPS = Infinity`, sync recursion (`processChunk()`), and microtask yielding (`Promise.resolve().then(processChunk)`) each failed both the part-size test and `'lets a waiting page task run...'`; a single upfront `setTimeout` followed by unchunked work failed the part-size test at `39999 steps`.
- held: A4 (`page-bridge.js:314-317`, `content.js:614-635,680-698`) - end-to-end `content.js` + `page-bridge.js` preview runs for 10m (`12,000` hops, now completing synchronously with 0 yields instead of 2 async yields on `$BASE`) and 40m (`48,000` hops, 1 yield vs 11 on `$BASE`) produced identical `preview` payloads (`additionsCount`, `stats`, `revision`) because `callBridge` inserts into `pendingRequests` before dispatching `ytadopt-request-v2`.
- held: A5 (`page-bridge.js:275-330`) - overlapping an `80,001`-hop request with a mid-flight DOM waveform swap and a synchronous `10,000`-hop request delivered exact matching `requestId` and `b64` responses to both callers, and a follow-up request for the `10,000`-hop waveform missed `envelopeCache` on the mismatched key rather than returning the late-finishing `80,001`-hop envelope.
- held: A6 (`page-bridge.js:286-330,338-365`) - throwing inside chunk 2 after the first `setTimeout` yield was caught by `processChunk` and returned `{ success: false, info: 'injected chunk-2 failure' }` without hanging; an empty waveform that hydrated after 100 ms succeeded after retry with all `40,001` hops intact.
- held: A7 (`tests/audio-analysis.test.js:36-107,283-307`) - `node --test tests/audio-analysis.test.js` passed 10/10 consecutive runs with zero timeouts or flakes.
- held: A8 (`page-bridge.js:6-9,276-280`) - reloading `page-bridge.js` in the same context kept exactly one `ytadopt-request-v2` listener, and a second `80,001`-hop request hit `envelopeCache` with 0 additional yields and identical `b64`.
- held: A9 (`tests/audio-analysis.test.js:226-281`) - swapping `Uint16` byte order in `page-bridge.js` `encodeRmsBase64` caused both the refactored round-trip test and the new boundary test to fail, confirming the `requestEnvelope` refactor preserved assertion strength.
- cleared: A10 (`page-bridge.js:14-16`, `tests/audio-analysis.test.js:34-308`) - zero U+2014 em-dashes exist in either changed file; `git grep` confirmed `page-bridge.js:16` is the sole chunk-size constant with no stale `4000` or `200s` references left in code or docs; the comment at `page-bridge.js:14-15` is load-bearing and aligns with our Chrome 20x CPU throttling measurements.

## Verdict
No proven break. All 10 adversarial checks held or cleared, and all 146 unit tests pass on HEAD.
