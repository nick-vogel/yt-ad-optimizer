# Pre-PR review: yt-ad-optimizer#81 Work that outlives its video (adversarial)

**Branch:** `yt-ad-optimizer-81-outlives-its-video` vs `main` (merge-base `75f350c0cec3eab890f5aed537b25af6c3f6426c`, yt-ad-optimizer#79 Tell agents how this repository works (#80))  
**Reviewed at:** HEAD `d65dde81ad8c1664446743d69b9dc99bb05df4f7` (yt-ad-optimizer#81 pre-PR review 1), clean at start, 3 files total, +137 / −0  
**Files:** `AGENTS.md` +10, `docs/reviews/yt-ad-optimizer-81/pre-pr-review-1.md` +102, `docs/reviews/yt-ad-optimizer-81/repro/queue-expiry.js` +25. The latter two are review records. Only the guidance changed outside them.  
**Reviewed against:** [#81](https://github.com/nick-vogel/yt-ad-optimizer/issues/81), the repository rules and the score table on [#83](https://github.com/nick-vogel/yt-ad-optimizer/pull/83)  
**Date:** 2027-01-02  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout and source | Checked origin, loaded rules, review-source, merge base, status and commit objects. | Correct repository and issue. No separate brief. |
| Checks | Ran the tracked JavaScript compile command and `node --test tests/*.test.js` on local HEAD. | Syntax passed. All 238 tests passed. The remote check covered `8b5be3c` (yt-ad-optimizer#81 Merge main), before the review records. |
| Eval inputs | Extracted the graders from [#78](https://github.com/nick-vogel/yt-ad-optimizer/pull/78) at `9ca9b4d` (yt-ad-optimizer#77 pre-PR review 1 remediation record). Compared the instructions and scripts in the saved arms with main and HEAD. Checked distinct trial numbers, model and effort. | Both sets matched. Regraded stored work on one Mac, five Claude Opus 5.6 high trials per task per available arm. No new sessions. |
| 1. Expiry during a redraw | Deferred a second redraw's storage answer across the 24-hour boundary and replaced the queue before delivery. Ran the same probe on main and HEAD. | **Broke.** Both removed the fresh queue. The new guidance misses the write. |
| 2. Three target scores | Replayed saved diffs through the current graders against their historical bases, including the run-start and old-code checks. | Held. From the #80 instructions alone to this branch, `plan-when-waveform-is-late` went from 2/5 to 5/5, `one-bar-after-an-update` and `two-tabs-one-queue` each from 0/5 to 5/5. |
| 3. Guard regression | Regraded the three code guards and the two short guards separately against the original baseline. Checked the two remaining short tasks as well. | Held. `allow-short-intervals` rose from 4/5 to 5/5. `first-plan-sooner`, `redraw-only-on-change`, `rebuild-scratch-copies` and `time-box-a-script` stayed at 5/5. All ten tasks together went from 26/50 to 50/50. The #80-only sample covered seven tasks. |
| 4. Queued refresh | In a temporary copy removed only the cancellation at `content.js:920`, leaving the sequence increment in place. Ran `tests/late-waveform.test.js:291` before and after. | Held. HEAD showed only Add 3 slots. Without cancellation it first showed Add 6 slots for the previous video. |
| 5. Old script after an update | Held snapshot and geometry replies across replacement. Removed only the check at `content.js:773` in a temporary copy and reran the geometry case. | Held. HEAD kept the old hosts gone and the replacement functional. The copy restored one overlay. |
| 6. Changes while waiting | Ran the slow timer, hidden tab timeout, unreadable waveform, settings change and run overlap cases in the late-waveform and Studio bar suites. | Held. The valid plan arrived after a delayed waveform. No plan appeared during the run. A stale count did not enable Add. |
| 7. Active queue readers and writers | Ran the deferred close, Next, popup, landing, repeated redraw and ended-queue cases. Removed only the landing guard at `content.js:488` in a temporary copy. | Held. A jump saved once, the popup and Next used the page's video, and a redraw left the other tab's active queue alone. The copy wrote twice. |
| 8. Scope and delivery | Compared the package ship list and workflows against main. Checked the instruction loader, package exclusions and file coverage test. | Held. No shipped file or CI change. |
| 9. Pre-commit instructions | Traced the review boundary from `CLAUDE.md:1` to `AGENTS.md:22-28` and compared it with the three failing variants above. | Cleared. Existing work on touched paths, a change mid-wait, the positive case and a red run on old code are all explicit. |

**Overall:** The three target scores improved and no guard fell in the stored trials. The tests distinguish cancellation from invalidating an in-flight result. One sentence overstates what today's queue reader guarantees when a queue expires.

## Confirmed Issues

### 1. A redraw can remove a queue while checking expiry (LOW)

- **Location:** `AGENTS.md:26`
- **Attribution:** Introduced wording. `git show main:AGENTS.md` has no redraw rule. `git log --oneline --reverse -S'a redraw only reads' main..HEAD -- AGENTS.md` identifies `8005402` (yt-ad-optimizer#81 Tell agents what changes under content.js while it waits). The removal itself is pre-existing, untouched. `git show main:content.js` has the same expiry branch at lines 209-216, and the probe fails identically there.
- **Real-world trigger:** A Studio tab stays open overnight. Its next redraw reads the old queue. A second tab starts a new queue before the first tab handles the answer. The new instruction can lead an agent to leave a removal out of the write inventory. The branch changes guidance only and adds no path to losing a queue.

**Evidence**

`AGENTS.md:26` says “a redraw only reads.” The queue reader at `content.js:208-211` can write through the same storage key.

```js
var q = items[Queue.QUEUE_STORAGE_KEY];
if (q && Queue.isQueueExpired(q)) {
  try {
    store.remove(Queue.QUEUE_STORAGE_KEY, function () {
```

**Failure mode**

At exactly 24 hours the queue is visible and the same-page redraw records no writes. The next read captures that queue. One millisecond later another tab replaces it. On delivery the first tab checks the old creation time and removes the key now holding the replacement. The probe recorded `chrome.storage.local.remove guidedQueueV2` and `replacementKept: false`. The fake page demonstrates the ordering and cannot measure its frequency in Studio.

**Recommended fix**

Narrow the storage bullet to saving the current video, and explicitly count removals when auditing a read. Replace only that bullet with the following text.

> **A write to storage.** All Studio tabs share it. Two tabs on different videos of one queue each see the other's video as current. On a redraw, work out which video to show without saving it as current. Save that choice when the user acts or this tab moves to another video. Count removals too. Reading an expired queue can remove it, and another tab may have changed, replaced or ended the queue since the read began.

**Remediation brief**

- **Design intent:** A tab derives the video to show from its own page. Saving that choice on every redraw makes the tabs compete. Expiry cleanup also changes shared storage and belongs in the review even when the caller only asks to read.
- **Full surface:** Edit only `AGENTS.md:26`. `CLAUDE.md:1` loads it. The launcher at `content.js:463` and the video bar at `content.js:479` both reach `loadGuidedQueue` at `content.js:201-224`, the latter via `content.js:227-230`. Next and the popup use that same page-aware reader at `content.js:433,1314`. The expiry test is at `lib/queue.js:29-32`. The current-video write is at `content.js:488`.
- **Must preserve:** Keep the inventory of existing waits and writes, the user-action and navigation exceptions, the risk of another tab ending the queue, and the test instructions. Keep the active queue behavior covered by `tests/queue-launcher.test.js:604-668` and the expiry boundary in `tests/queue.test.js:48-51`. A failed removal is still a write attempt to audit. The wording must give no guarantee that cleanup succeeds or that the captured queue is still current.
- **Do not touch:** Extension code, CI, packaging, graders and the earlier review record. See checks 7 and 8. The stored scores apply to the wording tested here. Re-evaluate any revised wording before claiming those scores for it.
- **Proof:** Run `node docs/reviews/yt-ad-optimizer-81/repro/redraw-replacement.js` from the repo root. The assertion fails on both HEAD and main. For this documentation-only follow-up, verify that the amended rule accounts for the observed removal and keeps the active-queue control read-only. The runtime assertion will remain red until a separate runtime change protects the replacement.

## Reviewed and Dismissed

- held: The current graders reproduced all three improvements on saved work with and without the extra section.
- held: All five guards reached 5/5 individually. No aggregate gain hid a lower guard score.
- held: The reused-panel test caught the queued refresh with the sequence increment still in place and passed with cancellation restored.
- held: Late replies after replacement left no old pins. Dropping the geometry check made the overlay come back.
- held: Delays, failed reads, changed settings and overlapping runs exercised both successful planning and the cases where a stale result must stay hidden.
- held: An active queue survived repeated redraws and a deferred read did not restore an ended queue. The landing guard mattered in the two-tab test.
- held: The shipped files and CI matched main and the packaging checks passed.
- cleared: `AGENTS.md:22-28` covers existing work on touched paths as well as new work and asks for both positive and negative evidence before committing.

## Verdict

0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW. No merge blocker. Follow up on the storage wording in finding 1.
