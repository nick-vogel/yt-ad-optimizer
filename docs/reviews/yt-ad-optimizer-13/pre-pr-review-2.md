# Pre-PR review 2 (delta): yt-ad-optimizer v2.5 engine and planner

**Branch:** `feat/v2-engine-and-planner`
**Reviewed at:** HEAD `31b94d7`, delta from the review 1 baseline `7aa0ea1` (9 commits, 8 files, +531 / -33). Untracked `dist/` and `docs/reviews/` left as found.
**Scope:** closure of review 1 Findings 1 to 8, plus a hunt for anything the delta introduced. Findings 9 to 21 (LOW) were deferred by decision and are not re-reported.
**Prior review:** `docs/reviews/v2.5-pre-pr-review-1.md` (with its remediation table)
**Date:** 2026-12-15

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 39/39 pass |
| Syntax | `node --check` on every `lib/*.js`, `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `debug-selectors.js`, `silence-probe.js`, `tests/*.js` | all pass |
| Em-dashes | grep U+2014 across the repo (excluding `.git`, `dist`) and over every added line in `git diff 7aa0ea1..31b94d7` | none in the delta; the only hit is `silence-probe.js`, untouched and not loaded by the manifest (as in review 1) |
| Hard constraints | `git diff 7aa0ea1..31b94d7 -- manifest.json page-bridge.js popup.js popup.html` (empty); grep for `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `importScripts`, `eval(`, `new Function`, `innertube`, `youtubei`, `onAddAdBreakButtonTap`, `onDeleteAdBreak`; list `.click()` sites; read the bridge operation switch | no network, no private APIs, no bulk handlers; `.click()` only at `content.js:331`, `:795`, `:804` (Next page, Insert, Delete); bridge operations still `capabilities`, `snapshot`, `geometry`, `envelope`, `seek`; nothing clicks Save; permissions unchanged |
| Prior proof commands (Findings 1, 4, 5) | the exact `node -e` commands from review 1, run from the repo root | all print the expected post-fix output (see closure table) |
| Red against the unfixed code | HEAD `tests/` run against `7aa0ea1` code in a scratch copy | exactly the three regression tests fail (Findings 1, 4, 5); the coverage tests for 6, 7, 8 pass there, as expected for tests that guard existing behaviour |
| Mutation oracle (Findings 1, 4 to 8) | 27 single-site mutants applied one at a time to a `git archive` copy in the session scratchpad, full suite per mutant, 60 s cap | 24 killed (one only by hanging, see N2), 3 survived (N3, N4) |
| Finding 2 rework | Node harness loading the real `lib/studio-ui.js`, plus `configFromSettings`, `normOpt`, `samePlanConfig` extracted from `content.js` and `buildConfig` from `popup.js` into a `vm` context | behaviour matches the rework brief (see closure table) |
| Live Studio | not run | no Studio session; Finding 2's manual check from review 1 is still open (Needs Further Investigation A) |
| Repo hygiene | `git status --short` before and after | unchanged; all scratch files live in the session scratchpad, outside the repo |

**Overall:** Findings 1 and 3 to 8 are closed, and Finding 2 is closed as far as anything short of a live Studio session can show. One new MEDIUM: the privacy sentence added for Finding 3 says the Guided Queue is cleared after 24 hours, but an expired queue is only ignored and stays in local storage. Three new LOWs are test-strength gaps in the new tests. No regression in behaviour, constraints or permissions.

## Prior-review closure
| # | Sev | Commit(s) | Verdict | Evidence |
| --- | --- | --- | --- | --- |
| 1 | HIGH | `d40dca6` | **Closed** | `lib/planner.js:733` adds `sl.quality === 'pending'` to the protected set; the dead `pending` quality bonus is gone (`:763`); the removal reason now names "protected pending slot". Review 1's command prints `[[320000,"good","protected_conflict","Within 20s of protected pending slot at 05:00"]]`, the expected output. Flagged-only with a pending slot gives 0 removals. `lib/executor.js` is untouched, so Revert still deletes this run's pending insertions. The strengthened test (`tests/planner.test.js:88`) fails on `7aa0ea1` and under the revert mutant. Pending slots act as anchors, the option review 1 Investigation J asked Nick to confirm; the code matches the documented approach decision. |
| 2 | MEDIUM | `33ea074`, `31b94d7` | **Closed in code; live check outstanding** | `resetSession()` (`lib/studio-ui.js:314`) clears exclusions, plan, snapshot, analysis, error, selection and filter, and `resetEditorSession` calls it before `unmount()` (`content.js:828-831`); `unmount()` itself is unchanged, so remounts keep exclusions. Popup `preview` and `apply` both go through `activeExcludedKeysForConfig` (`content.js:1066`), which hands over the strip's exclusions only when the popup config matches the content script's current plan config (`samePlanConfig`, `:1040`) and never for `endpoints`. Harness results: identical-settings refresh, `pacingMs`-only and non-plan-key updates keep exclusions; an `intervalSec` change clears them; `resetSession` clears them; popup `buildConfig` and content `configFromSettings` match for defaults, interval with and without a sponsor range, interval start 0, cleanup spacing, quiet custom and quiet preset, so inheritance works in the normal case; Ends only and a popup that is ahead of storage get no exclusions (fail-safe). Popup preview counts and cleanup `keeping`/`removing` now subtract the same exclusions Apply uses. No unit test covers this path (no DOM harness, as review 1 noted); the manual Studio check is still owed. |
| 3 | MEDIUM | `69cd7be` | **Closed, with new finding N1** | `PRIVACY.md:14` discloses Guided Queue IDs, titles and durations in local storage; the `storage` permission line and README `:52` agree; the Stripe link sentence is accurate (`popup.html:194`, no query parameters). The added clause "or after 24 hours" is not true of the code (N1). |
| 4 | MEDIUM | `0c153f3` | **Closed** | `endpointAdds` is sorted once (`lib/planner.js:617`) and is the only list passed to `nearestSlot` at `:645`. Review 1's command prints `[480000,540000,599800]` and `[420000,480000,599800]`. The new test fails on `7aa0ea1` and under the revert mutant. Other `nearestSlot` callers unchanged. |
| 5 | MEDIUM | `0cddd9e` | **Closed** | `buildEndpointCandidates` skips endpoints inside the zone with category `sponsor_exclusion` (`lib/planner.js:211-218`), and all three callers pass `sponsorRange` (`:321`, `:483`, `:611`). The `endpoints` strategy is untouched, as briefed. Review 1's command prints additions `["120000:interval","180000:interval"]`. Each of the four mutants (check disabled, each caller dropping the argument) is killed. |
| 6 | MEDIUM | `93e2791` | **Closed, with new findings N2 and N4** | All mutants named in review 1 are killed: re-click after timeout (by the test's own 5 s timeout), delete-any-type (by a hang, N2), delete verifier always ok, hidden check before insert off, `verifySingleDelete` accepting auto, `verifySingleInsert` accepting non-manual or an extra removal, and the no-decrement multiset collapse at `lib/slot-model.js:210`. The retry test now resumes, so its click count is no longer forced by `stop()`. A before-side multiset collapse survives (N4). |
| 7 | MEDIUM | `ddd65a2` | **Closed** | All seven mutants named in review 1 are killed: quiet DP sponsor, interval sponsor, curve candidate sponsor, curve spacing between its own placements, cleanup protected proximity, migration guard, pacing clamp. The curve-anchor sponsor check is killed by the existing curve test. |
| 8 | MEDIUM | `575e37c` | **Closed, with new finding N3** | The test runs the real `page-bridge.js` in a Node `vm` sandbox, requests `envelope`, decodes with `Audio.decodeRmsFromBase64` and analyses the result (`tests/audio-analysis.test.js:150`). It goes red when the encoder's byte order is swapped or the RMS loses its square root, which meets review 1's proof ("red when `encodeRmsBase64` is broken"). Two magnitude mutants survive (N3). |

## New findings

### N1. `PRIVACY.md` says an unfinished Guided Queue is cleared after 24 hours; it stays in local storage (MEDIUM)
- **Location:** `PRIVACY.md:14`; `content.js:194-207` (`loadGuidedQueue`), `:210-230` (`saveGuidedQueue`); `lib/queue.js:5`, `:32`
- **Attribution:** introduced by `69cd7be`. The wording came from review 1's own recommended text, which was wrong on this point.
- **Real-world trigger:** a creator starts a Guided Queue and abandons it. After 24 hours the extension stops using it, but the stored IDs, titles and durations remain in `chrome.storage.local` until the creator starts or clears another queue, finishes one, or removes the extension. The policy tells the user and store reviewers they are cleared. Nothing leaves the device, so this is a disclosure accuracy issue, capped at MEDIUM like Finding 3.

**Evidence**
```js
var q = items[Queue.QUEUE_STORAGE_KEY];
if (!q || Queue.isQueueExpired(q)) { cb(null); return; }   // content.js:202, ignored, not removed
```
`store.remove` runs only inside `saveGuidedQueue(null)`, called from `content.js:395` (Clear), `:408` (queue finished) and `:1204` (popup Clear). Proved by trace (`grep -n "saveGuidedQueue(\|store.remove" content.js`), not executed; it needs `chrome.storage`.

**Recommended fix:** make the code match the sentence, and keep the sentence true for a user who never returns to Studio.
```diff
--- content.js (loadGuidedQueue)
-        if (!q || Queue.isQueueExpired(q)) { cb(null); return; }
+        if (q && Queue.isQueueExpired(q)) {
+          store.remove(Queue.QUEUE_STORAGE_KEY, function () { if (selfRuntimeValid()) void chrome.runtime.lastError; });
+          cb(null);
+          return;
+        }
+        if (!q) { cb(null); return; }
--- PRIVACY.md:14
-... never synced or sent anywhere, and are cleared when the queue ends or after 24 hours.
+... never synced or sent anywhere. They are deleted when the queue finishes or you clear it. An unfinished queue expires after 24 hours and is deleted the next time the extension runs in YouTube Studio, or when you remove the extension.
```
- **Design intent:** the policy states exactly when each stored category is deleted.
- **Full surface:** `content.js:202`, `PRIVACY.md:14`; check README `:52` still agrees. No em-dashes.
- **Must preserve:** `isQueueExpired` semantics; queue writes and the 24 h TTL in `lib/queue.js`.
- **Proof:** if the code change goes in, a manual check in Studio: write a queue with `createdAt` older than 24 h, load Studio, confirm `chrome.storage.local.get('guidedQueueV2')` returns nothing. For the doc alone: read `PRIVACY.md:14` against `content.js:194-230`.

### N2. The new delete-safety test hangs instead of failing when the type guard is removed (LOW)
- **Location:** `tests/executor.test.js:219`
- **Attribution:** introduced by `93e2791`.
- **Real-world trigger:** a future edit drops `candidate.type === 'manual' &&` at `lib/executor.js:357`. The executor deletes the auto slot, `verifySingleDelete` reports `non_manual_removal`, the run pauses waiting for a resume that never comes, and `node --test tests/*.test.js` never finishes. A hang is not a green, so the guard is still protected, but the gate gives no failure message. Review 1 asked for `{ timeout: 5000 }` on the retry test for the same reason; this test needs it too.
- **Evidence:** with that mutant in a scratch copy, `node --test --test-timeout=5000 tests/executor.test.js` reports `✖ refuses to delete auto or unknown slots ... 'test timed out after 5000ms'`; without the flag the run did not finish within 60 s.
- **Recommended fix:** add `{ timeout: 5000 }` to the test, and an `onProgress` that records a pause and calls `exec.stop()`, so the mutant fails on `deleteClicks === 0` rather than hanging.
- **Proof:** under the mutant, the test fails with an assertion message in under 5 s.

### N3. The bridge round-trip test does not check decoded magnitudes (LOW)
- **Location:** `tests/audio-analysis.test.js:150-248`
- **Attribution:** introduced by `575e37c`.
- **Real-world trigger:** none directly; kind `tests`. Two encoder mutants survive: `page-bridge.js:242` `65535 / maxRms` changed to `255 / maxRms` (256 quantisation levels instead of 65536), and `:256` reporting `maxRms: 1`. The test asserts only `maxRms > 0.15` and the pause positions, and the analysis normalises to the envelope's own 95th percentile (`lib/audio-analysis.js:130`), so the positions do not move. The first mutant loses real resolution in quiet passages.
- **Recommended fix:** compute the expected RMS for a few hops directly from `samples` in the test (written out, not through the bridge or `lib` helpers) and assert the decoded values match within `maxRms / 65535 * 2`, and assert `response.data.maxRms` within 1e-6 of the largest expected RMS.
- **Proof:** both mutants above go red; HEAD stays green.

### N4. The duplicate-safety test does not cover duplicates already present before the change (LOW)
- **Location:** `tests/slot-model.test.js:105-112`; `lib/slot-model.js:201`
- **Attribution:** introduced by `93e2791` (coverage gap in the new cases).
- **Real-world trigger:** none directly; kind `tests`. Collapsing the before-side count (`bCounts.set(key, 1)`) survives, because every new fixture has at most one copy of each `(timeMs, type)` before the change. That mutant would report a phantom addition, or miss a removal, whenever two identical slots exist.
- **Recommended fix:** add a case with two manual slots at 120000 before and one after, assert `verifySingleDelete(...).ok === true`, and a case with two before and two after, assert `verifySingleInsert(...).ok === false` with `no_change` or the module's equivalent reason.
- **Proof:** the before-side collapse mutant goes red; HEAD stays green.

## Needs Further Investigation
### A. Finding 2 in live Studio. Review 1's manual check is still owed: exclude 1:00 on video A, navigate to video B through Studio's own links, confirm 1:00 is included; separately, exclude a proposal and Apply from the popup, and confirm the log's "Planned N additions" is one lower than the strip count.
### B. URL changes inside one editor session. `resetEditorSession('navigation')` runs on any `location.href` change (`content.js:911-916`), and now also wipes exclusions. If Studio rewrites the URL while the ad editor stays open (query parameters, tab switches), exclusions vanish and the next Apply inserts slots the user excluded; the strip would show them included again. Confirm in Studio whether the URL changes during an editor session.
### C. Review 1 Investigation J. Pending slots now act as spacing anchors. That matches review 1's approach decision, but the decision was flagged for Nick's confirmation.

## Reviewed and Dismissed
- **Spurious exclusion clears from `NaN` or `null` versus `undefined`:** `planSettingsChanged` uses `!==`, so `NaN` or a `null`/`undefined` swap would clear exclusions on every refresh. No production path produces either: `parseTimestampSec` returns a number or `null`, the strip's numeric handlers only store finite values, storage is JSON, and every reader merges over `DEFAULT_SETTINGS` (sponsor fields default to `null`).
- **Popup Ends only ignores strip exclusions:** intended and documented (standalone `endpoints` never inherits strategy exclusions).
- **Popup writes on open clearing exclusions:** the popup writes storage only on user change or a v1 migration (`popup.js:338-370`), so opening it cannot clear strip exclusions.
- **Stale plan keys after a snapshot change:** exclusion keys that no longer match a planned timestamp are ignored by the filter; no extra mutation.
- **Removed planner comments (`lib/planner.js` spacing-cleanup block and the endpoint-collision line):** the spacing block was stale once pending joined the protected set; the code is clear without either.
- **Lost fixture `240000 manual unknown` in the Finding 1 test:** "a well-spaced manual slot is kept" is still asserted by the Finding 7 cleanup test (manual 260000 kept).

## Minor / nits
- The popup preview now subtracts strip exclusions with no hint why its count is lower than the plan; a short "N excluded in the editor" note would explain it.
- The rework's Node harness proof for Finding 2 lives nowhere in the repo; a small extracted pure helper (`samePlanConfig`, `planSettingsChanged`) with unit tests would make it repeatable.

## Test quality
Tests added in the delta: 8 (39 total). Against `7aa0ea1`: the three regression tests (Findings 1, 4, 5) fail, the five coverage tests (6, 7, 8) pass, as expected. Tautology shapes: none (no unit under test mocked, every assertion reads real planner, executor, slot-model or bridge output). Mutation oracle over the delta's targets: 27 mutants, 24 killed (1 by hang, N2), 3 survived (N3 twice, N4).

## Verdict
**Not ready, one small fix away.** All eight prior findings are closed: 1 and 3 to 8 fully, and 2 in code (its live Studio check is still owed). The hard constraints hold, the suite is 39/39, and there are no em-dashes in the delta. Fix N1 before opening the PR, because the privacy policy is a shipped claim that is now inaccurate. N2 to N4 are small test hardening changes that can go in with N1 or move to the follow-up tickets with Findings 9 to 21.


## Remediation (2026-12-15)
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| N1 (MEDIUM) | `2643744` v2.5 pre-PR review 2 finding N1: delete expired Guided Queue on load and clarify PRIVACY.md | `node --check content.js` + `PRIVACY.md` wording check + em-dash check | 0 | proved by inspection |
| N2, N3, N4 (LOW) | `8763d40` v2.5 pre-PR review 2 findings N2-N4: harden delete timeout, bridge magnitude, and duplicate-before tests | `node --test tests/*.test.js` (39/39 pass) | 0 | proved by execution |

### Known regressions, deferred
None.
