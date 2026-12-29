# Pre-PR review: yt-ad-optimizer#29 Stop the executor tests from running forever when the executor loops

**Branch:** `yt-ad-optimizer-29-executor-loop-guard` vs `origin/main` (merge-base `96cfc63` — yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link and release 2.0.4 (#26))
**Reviewed at:** HEAD `d87c317` (yt-ad-optimizer#29 Stop the executor tests from running forever when the executor loops), clean working tree (0 uncommitted files, 0 untracked files), 1 file total, +19 / −8 (`tests/executor.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#29`, commit `d87c317`, `lib/executor.js`, `tests/executor.test.js`, `docs/design-notes-v2.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 63/63 pass across 8 files (13 suites; 6/6 in `tests/executor.test.js`, unchanged test count) |
| JS syntax check | `node --check` on `*.js`, `lib/*.js`, `tests/*.js` | all 20 JS files pass |
| Em-dashes in diff | `git diff 96cfc63 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Passing `getSnapshot` read counts | Instrumented `tests/executor.test.js` in `mktemp -d` and ran `node --test` | tests 1–5 (`createFakeStudio`): 13, 28, 5, 4, 5 reads; test 6 (inline fake): 10 reads (max 28 across all 6 tests, vs `MAX_SNAPSHOT_READS = 1000`) |
| Issue #29 criteria (insert re-click & missed re-baseline) | Mutated `lib/executor.js` in `mktemp -d` (re-click Insert on confirm timeout both with and without `pause`, and missed `expectedRevision = resumedSnap.revision` on resume) and ran `node --test tests/executor.test.js` | all 3 mutations fail fast (3.6–12.5 ms) with `executor is looping: read the slot list more than 1000 times` and process exits cleanly in 0.16 s; confirmed `$BASE` (`96cfc63`) hangs past 7 s on insert re-click and past 3 s on missed re-baseline |
| Whole-surface grep & loop audit | `git grep -n "executor\|createFakeStudio\|sleep\|getSnapshot\|MAX_SNAPSHOT" tests/ lib/` and line-by-line audit of all loops in `lib/executor.js` | found second unguarded `getSnapshot` in `tests/executor.test.js:244-251` (test 6 inline fake Studio); confirmed no other test file drives `Executor.createExecutor` and every non-finite loop in `lib/executor.js` calls `deps.getSnapshot()` |
| Preserved repro for Finding 1 | `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` | fails on `HEAD`: insert mutations exit cleanly in 140 ms and 330 ms, while `delete-reclick-on-confirm-timeout` and `waitForConfirmation-infinite-poll` hang past 6500 ms (`ETIMEDOUT`, killed with `SIGKILL`) |
| Recommended-diff verification | Applied Finding 1's recommended diff in `mktemp -d` and ran `node --test`, the preserved repro, and a red-check removing `candidate.type === 'manual'` in `lib/executor.js:358` | 6/6 tests pass on unchanged executor; all 4 loop mutations in the repro fail fast and exit in 94–134 ms (`exit 0`); removing `candidate.type === 'manual'` fails red on `studio.getDeleteClicks()` (`2 !== 0`) |
| Phase 4.5 tautology audit | Checked `git diff 96cfc63 -- tests/executor.test.js` and read all 6 tests in `tests/executor.test.js` | branch adds 0 new tests (modifies `createFakeStudio` helper only, matching issue #29's "same number of tests" criterion); base-checkout worktree oracle not run (`git worktree add` excluded per non-Claude runner rule, and no new tests were added); 0 removal tests and 0 tautology shapes introduced |

**Overall:** The `MAX_SNAPSHOT_READS` guard in `createFakeStudio` works cleanly for tests 1–5: both failure scenarios named in `nick-vogel/yt-ad-optimizer#29` (re-clicking Insert after confirmation timeout and missing the resume re-baseline) now fail in milliseconds and exit the Node process cleanly instead of hanging at 100% CPU, while all 63 unit tests pass unchanged with zero extension files touched. However, the change missed the second fake Studio in the very same file (`tests/executor.test.js:230-286`, test 6 for `runDeletions`), which defines an inline `getSnapshot` with no loop guard; breaking `runDeletions` on confirmation timeout or breaking the shared `waitForConfirmation` loop still hangs the process past the 5 s test timeout. Fix Finding 1 (MEDIUM) before opening the PR; Finding 2 (LOW comment hygiene) can land in the same pass or follow up.

## Approach decisions
- **Bounding infinite executor loops in `tests/executor.test.js`:** count `deps.getSnapshot()` calls inside the shared `createFakeStudio` fake and throw after `MAX_SNAPSHOT_READS = 1000`, keeping `{ timeout: 5000 }` on confirmation-timeout tests as a backstop for non-spinning deadlocks. All tests in `tests/executor.test.js` should share `createFakeStudio` so no test carries an unguarded inline fake.

## Confirmed Issues

### 1. Deletion test uses an unguarded inline fake Studio and still hangs forever when `runDeletions` or `waitForConfirmation` loops — MEDIUM
- **Location:** `tests/executor.test.js:230-286` (inline `getSnapshot` at `tests/executor.test.js:244-251`; shared helper at `tests/executor.test.js:13-71`)
- **Attribution:** Introduced (half-fix violating `whole-surface-of-a-change`) — `git show 96cfc63:tests/executor.test.js | grep -n -A10 'refuses to delete auto or unknown slots'` confirms test 6's inline fake existed unguarded on `$BASE` (`96cfc63`), and `git log --oneline --reverse -S'MAX_SNAPSHOT_READS' 96cfc63..HEAD` (`d87c317`) guarded only `createFakeStudio`'s `getSnapshot` (`tests/executor.test.js:27-39`), leaving the deletion half of `tests/executor.test.js` unguarded.
- **Real-world trigger:** An agent or developer mutates `lib/executor.js` to red-check `tests/executor.test.js` — specifically breaking `runDeletions` to retry a delete click on confirmation timeout (`lib/executor.js:399-407`, the symmetric pair of `runInsertions`'s confirmation-timeout rule) or breaking loop termination in the shared `waitForConfirmation` (`lib/executor.js:119-139`) — and runs `node --test tests/*.test.js`. Test 6 hits its 5 s timeout, fails, and keeps the Node worker spinning at 100% CPU forever until killed externally (the exact failure mode of `yt-ad-optimizer#29`).

**Evidence** — `tests/executor.test.js:239-252`:
```js
    const exec = Executor.createExecutor({
      sleep: async (ms) => { now += ms; },
      now: () => now,
      isTabHidden: () => false,
      getSnapshot: async () => Slots.normalizeSnapshot({
        durationMs: 600000,
        renderData: slots.map(s => ({
          placementTimeMs: s.timeMs,
          type: s.type,
          manualMidrollQualityDisplayType: s.quality,
        })),
      }),
```

**Failure mode** — Proved by executing `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js`:
```
PASS insert-reclick-on-confirm-timeout: status=1 signal=null timedOut=undefined guard=true elapsed=140ms
PASS insert-missed-rebaseline-on-resume: status=1 signal=null timedOut=undefined guard=true elapsed=330ms
FAIL delete-reclick-on-confirm-timeout: status=null signal=SIGKILL timedOut=true guard=false elapsed=6504ms
FAIL waitForConfirmation-infinite-poll: status=null signal=SIGKILL timedOut=true guard=false elapsed=6509ms
```
In test 6, `unconfirmedRes` passes a single slot (`[{ timeMs: 180000 }]`), so `i + 1 < items.length` at `lib/executor.js:403` is `false` and `onProgress`'s `exec.stop()` never fires; without `MAX_SNAPSHOT_READS` on `getSnapshot`, both mutations spin indefinitely past the 5 s test timeout.

**Recommended fix** — Add `setFailNextDeleteConfirm` to `createFakeStudio` (mirroring `setFailNextInsertConfirm`) and switch test 6 to `createFakeStudio`:
```diff
--- a/tests/executor.test.js
+++ b/tests/executor.test.js
@@ -18,6 +18,7 @@ function createFakeStudio(initialSlots, durationMs = 600000) {
   let insertClicks = 0;
   let deleteClicks = 0;
   let failNextInsertConfirm = false;
+  let failNextDeleteConfirm = false;
   let snapshotReads = 0;
 
   const deps = {
@@ -48,9 +49,11 @@ function createFakeStudio(initialSlots, durationMs = 600000) {
     },
     clickDelete: async (slot) => {
       deleteClicks++;
-      const idx = slots.findIndex(s => s.type === 'manual' && Math.abs(s.timeMs - slot.timeMs) <= 100);
-      if (idx === -1) return false;
-      slots.splice(idx, 1);
+      if (!failNextDeleteConfirm) {
+        const idx = slots.findIndex(s => s.type === 'manual' && Math.abs(s.timeMs - slot.timeMs) <= 100);
+        if (idx === -1) return false;
+        slots.splice(idx, 1);
+      }
       return true;
     },
     waitForDomChange: async (ms) => { now += ms; },
@@ -64,6 +67,7 @@ function createFakeStudio(initialSlots, durationMs = 600000) {
     getDeleteClicks: () => deleteClicks,
     setHidden: (v) => { hidden = v; },
     setFailNextInsertConfirm: (v) => { failNextInsertConfirm = v; },
+    setFailNextDeleteConfirm: (v) => { failNextDeleteConfirm = v; },
     mutateExternally: (slot) => { slots.push(slot); },
   };
 }
@@ -228,39 +232,16 @@ describe('executor', () => {
   });
 
   it('refuses to delete auto or unknown slots and verifies single manual deletion', { timeout: 5000 }, async () => {
-    let slots = [
+    const studio = createFakeStudio([
       { timeMs: 60000, type: 'auto', quality: 'unknown' },
       { timeMs: 120000, type: 'unknown', quality: 'unknown' },
       { timeMs: 180000, type: 'manual', quality: 'warning' },
-    ];
-    let now = 1000;
-    let deleteClicks = 0;
-    let dropOnDelete = true;
+    ]);
 
     const exec = Executor.createExecutor({
-      sleep: async (ms) => { now += ms; },
-      now: () => now,
-      isTabHidden: () => false,
-      getSnapshot: async () => Slots.normalizeSnapshot({
-        durationMs: 600000,
-        renderData: slots.map(s => ({
-          placementTimeMs: s.timeMs,
-          type: s.type,
-          manualMidrollQualityDisplayType: s.quality,
-        })),
-      }),
-      seek: async (ms) => ({ success: true, playheadMs: ms }),
-      clickInsert: async () => true,
-      clickDelete: async (slot) => {
-        deleteClicks++;
-        if (dropOnDelete) {
-          const idx = slots.findIndex(s => Math.abs(s.timeMs - slot.timeMs) <= 100);
-          if (idx !== -1) slots.splice(idx, 1);
-        }
-        return true;
-      },
-      waitForDomChange: async (ms) => { now += ms; },
+      ...studio.deps,
       onProgress: (p) => {
         if (p.state === 'paused') exec.stop();
       },
@@ -272,17 +253,17 @@ describe('executor', () => {
     );
     assert.equal(protRes.confirmed, 0);
     assert.equal(protRes.skipped, 2);
-    assert.equal(deleteClicks, 0);
-    assert.equal(slots.length, 3);
+    assert.equal(studio.getDeleteClicks(), 0);
+    assert.equal(studio.getSlots().length, 3);
 
-    dropOnDelete = false;
+    studio.setFailNextDeleteConfirm(true);
     const unconfirmedRes = await exec.runDeletions(
       [{ timeMs: 180000 }],
       { pacingMs: 50, confirmTimeoutMs: 200 }
     );
-    assert.equal(deleteClicks, 1);
+    assert.equal(studio.getDeleteClicks(), 1);
     assert.equal(unconfirmedRes.confirmed, 0);
     assert.equal(unconfirmedRes.skipped, 1);
-    assert.equal(slots.length, 3);
+    assert.equal(studio.getSlots().length, 3);
   });
 });
```

**Remediation brief**
- **Design intent:** `tests/executor.test.js` runs `lib/executor.js` against a fake Studio whose `sleep` and `waitForDomChange` advance a virtual clock synchronously in microtasks. Every non-finite loop in `lib/executor.js` (`runInsertions`, `runDeletions`, and `waitForConfirmation`) calls `deps.getSnapshot()` on each iteration, so routing every test through `createFakeStudio`'s guarded `getSnapshot` ensures any looping executor bug rejects immediately rather than keeping the Node process alive past a test timeout.
- **Full surface:** `tests/executor.test.js:18-22`, `tests/executor.test.js:49-55`, `tests/executor.test.js:64-71`, and `tests/executor.test.js:230-286`. No other test file calls `Executor.createExecutor` (verified via `git grep`), and `yt-ad-optimizer#29` forbids editing extension files.
- **Must preserve:**
  - All 6 tests in `tests/executor.test.js` and all 63 tests in `node --test tests/*.test.js` must still pass with the exact same test count (63/63) and zero extension file changes.
  - `createFakeStudio`'s `clickDelete` must keep its existing behaviour when `failNextDeleteConfirm` is `false` (required by test 1's `revertLastRun` at `tests/executor.test.js:95-100`). Note that the removed inline `clickDelete` omitted `s.type === 'manual'`, whereas `createFakeStudio`'s `clickDelete` checks `s.type === 'manual'`; `assert.equal(studio.getDeleteClicks(), 0)` still fails red if `lib/executor.js:358` drops its `candidate.type === 'manual'` guard (verified).
  - Keep `{ timeout: 5000 }` on test 2 (`tests/executor.test.js:103`) and test 6 (`tests/executor.test.js:230`) as the backstop for non-spinning deadlocks, and keep `onProgress`'s `exec.stop()` hook in test 6.
- **Do not touch:** `lib/executor.js` (issue #29 prohibits extension changes), `{ timeout: 5000 }` on tests 2 and 6 (see Reviewed and Dismissed), and tests 1–5 (already routed through `createFakeStudio`).
- **Proof:** `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` (fails now with `ETIMEDOUT` / `SIGKILL` on `delete-reclick-on-confirm-timeout` and `waitForConfirmation-infinite-poll`; exits 0 with all 4 cases passing in <200 ms after the fix), followed by `node --test tests/*.test.js` (63/63 passing).

### 2. Comment hygiene — LOW (aggregated)
- `tests/executor.test.js:8` — `// Every step of a run reads the slot list, and no run in this file reads it 100 times.` → `// Every step of a run reads the slot list (at most 28 reads in a passing run, checked 2026-12-29 for yt-ad-optimizer#29).` (`comments-must-be-load-bearing`: give the observed measurement its source and date so a future reader can check it.)

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **`{ timeout: 5000 }` on tests 2 and 6 (`tests/executor.test.js:103,230`)** — Keep both. `MAX_SNAPSHOT_READS` catches spinning loops that call `getSnapshot`, while `{ timeout: 5000 }` remains the backstop if a future bug deadlocks on an unresolved promise (`waitWhilePaused()` or `sleep`).
- **Executor loops that might spin without calling `deps.getSnapshot()`** — Every non-finite loop in `lib/executor.js` (`waitForConfirmation:119`, `runInsertions:183`, `runDeletions:333`) calls `deps.getSnapshot()` on every iteration, and no `try/catch` in `lib/executor.js` catches or swallows a `getSnapshot()` error (only `finally` runs to reset `state = 'idle'`).
- **No new `it(...)` test added for `MAX_SNAPSHOT_READS`** — Issue `yt-ad-optimizer#29` explicitly requires "The suite still passes on the unchanged executor, with the same number of tests", and `MAX_SNAPSHOT_READS` is test-harness safety rather than a production rule (`tests-state-a-rule`).
- **Pending `setImmediate(() => exec.resume())` after `getSnapshot()` throws** — Every `pause()` in `lib/executor.js` is followed by `await waitWhilePaused()` before the next `getSnapshot()` call, so the queued `setImmediate` has already fired before `getSnapshot()` throws; even a stray `resume()` after `finally` sets `state = 'idle'` is a no-op (`lib/executor.js:74`).
- **Other test files in `tests/*.test.js` lacking a loop guard** — `git grep` confirms `tests/executor.test.js` is the only test file driving `Executor.createExecutor`; `tests/queue-launcher.test.js:252` only loads `lib/executor.js` into a VM sandbox to verify Firefox global resolution.

## Minor / nits
None.

## Test quality
Branch adds 0 new tests and modifies only the `createFakeStudio` helper in `tests/executor.test.js` (63/63 passing across 8 files, unchanged from `$BASE`). 0 removal tests and 0 tautology shapes introduced. Existing tests 1–5 now fail fast and exit cleanly when `lib/executor.js` loops; test 6 remains unguarded until Finding 1 is fixed.

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 63/63; `node --check` passes on all 20 JS files; 0 extension files modified; 0 em-dashes in diff.
- **Commit hygiene:** Working tree was clean before review. Commit `d87c317` is clean and in repo voice; commit the Finding 1 fix (and optionally Finding 2) and the review doc (`yt-ad-optimizer#29 pre-PR review 1`) before opening the PR.
- **Likely reviewer asks:** Confirm `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` exits 0 after unifying test 6 onto `createFakeStudio`.

## Verdict
**Not ready to open PR.** Fix Finding 1 (MEDIUM — unify test 6 onto `createFakeStudio` so `runDeletions` and `waitForConfirmation` loops also fail fast instead of hanging the test process) before opening the PR. Finding 2 (LOW — comment hygiene on `tests/executor.test.js:8`) can be folded into the same pass or tracked as a follow-up.

## Remediation — 2026-12-29
| Finding | Commit | Proof | Comments added | Verify verdict |
| --- | --- | --- | --- | --- |
| 1 (MEDIUM) | `827d081` run the deletion test on the guarded fake Studio | red→green: `node docs/reviews/yt-ad-optimizer-29/repro/repro-delete-loop-hang.js` (exit 1, then exit 0 with 4 of 4 passing); suite 63/63 | 0 | fixed, proved by execution |
| 2 (LOW) | — deferred | — | — | LOW findings stay out of this round |
