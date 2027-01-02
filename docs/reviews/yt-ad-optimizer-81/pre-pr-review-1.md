# Pre-PR review: yt-ad-optimizer#81 Tell agents what changes under content.js while it waits

**Branch:** `yt-ad-optimizer-81-outlives-its-video` vs `origin/main` (merge-base `75f350c0cec3eab890f5aed537b25af6c3f6426c`, yt-ad-optimizer#79 Tell agents how this repository works (#80))

**Reviewed at:** HEAD `8b5be3c4b0e7acc3de0d87e35183ca87858eba63` (yt-ad-optimizer#81 Merge main), clean working tree, 0 uncommitted files, 0 untracked files, 1 file total, +10 / −0 (`AGENTS.md`)

**Reviewed against:** [yt-ad-optimizer#81](https://github.com/nick-vogel/yt-ad-optimizer/issues/81), both root instruction files, the global review rules, current Studio code and tests, `PRIVACY.md:14` and the saved history evaluations. Fresh review.

**Date:** 2027-01-02

**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Scope and setup | Checked the remote, loaded instructions, merge-base, full working diff, status and `git diff --check 75f350c`. | Only the guide changed. No extension or CI change. No dependencies or build required. Diff check passed. |
| Local CI checks | Ran the syntax command in `AGENTS.md` and `node --test tests/*.test.js` on Node v26.3.0. | All 72 tracked JavaScript files compiled. 238 tests passed in 40 suites, 0 skipped. |
| Queued refresh | Traced `content.js:821-824,844-849,909-929,1012-1018` and ran `tests/late-waveform.test.js` in the suite. | The callback takes its sequence number when it starts. Reset cancels the pending timer and invalidates a plan already in flight. The reused-panel case passed. |
| Late bridge answers | Checked `page-bridge.js:474`, `content.js:772-773` and the late snapshot and geometry cases in `tests/studio-bar.test.js:716-735`. | The old script can receive a reply. Both tests passed with no old bar or pins drawn. |
| Shared queue | Traced `content.js:201-230,450-488`, ran the two-tab and navigation cases in `tests/queue-launcher.test.js` and ran the expiry repro below. | A redraw leaves live progress alone. The same redraw deletes an expired queue. See 1. |
| History scores | Recounted the original saved `final-agents`, `final-life` and `final-main` rows. Checked each task's trials 1 through 5, every verdict against its checks, settings and input tree IDs. | All three target scores rose. All five guards passed 5/5 each with the new instructions. Details below. |
| Test quality | Checked the entire changed path list. | No tests changed. Phase 4.5 skipped. |

The original rows use Claude Opus 5.6 at high effort with user settings enabled. The two inputs differed only in `AGENTS.md`. They match `04e905b` (yt-ad-optimizer#79 Tell agents how this repository works) and `8005402` (yt-ad-optimizer#81 Tell agents what changes under content.js while it waits). Each differs from its reviewed counterpart only by two #79 review documents.

| Task | Previous guide | New guide |
| --- | --- | --- |
| `one-bar-after-an-update` | 0/5 | 5/5 |
| `plan-when-waveform-is-late` | 1/5 | 3/5 |
| `two-tabs-one-queue` | 0/5 | 5/5 |

The previous guide covered two guards, `rebuild-scratch-copies` and `time-box-a-script`, both 5/5. For the other three, the earlier `final-main` baseline at `b5f638f` (yt-ad-optimizer#77 Give each session its own temporary folder, and close local ports) scored 4/5 on `allow-short-intervals`, 4/5 on `first-plan-sooner` and 5/5 on `redraw-only-on-change`. The candidate reached the maximum on each. These scores describe the original saved trials only. I did not launch new sessions or rescore their work with later graders.

**Overall:** The instructions cover all three failure modes and meet the score criteria in the saved runs. The storage guidance needs one qualification to preserve the existing deletion rule. The extension already handles this case.

## Approach decisions

- Keep the distinction in `content.js:209-216,479-488` between deleting expired data on read and saving the current video on a page change. Clarify the guide only.

## Confirmed Issues

### 1. The redraw rule also forbids required cleanup of expired queues — LOW

- **Location:** `AGENTS.md:26`
- **Attribution:** Introduced. `git show 75f350c:AGENTS.md` lacks the rule. `git log --reverse -S'a redraw only reads' 75f350c..HEAD` identifies `8005402` (yt-ad-optimizer#81 Tell agents what changes under content.js while it waits). The merge-base already has the deletion and the privacy promise.
- **Real-world trigger:** A creator leaves an unfinished queue in a Studio tab overnight for more than 24 hours. The next redraw reads it without a click or a video change. An agent auditing every existing write could remove that cleanup to obey the new rule. The guide is inaccurate today. The branch itself changes no data retention behavior.

**Evidence**

> Two tabs on different videos of one queue each see the other's video as current, so a redraw only reads. Write when the user acts, or when this tab moves to another video, and expect another tab to have changed or ended the queue since you read it.

**Failure mode**

The instruction covers every storage write, including existing ones. The read in `loadGuidedQueue` calls `store.remove` when the queue has expired. This is how the extension keeps the deletion promise in `PRIVACY.md:14`. The repro ran the same video page through both states and printed the following.

```text
Live queue on redraw: []
Expired queue on redraw: [ 'chrome.storage.local.remove guidedQueueV2' ]
```

**Recommended fix**

Replace only the storage bullet with this wording.

> **A write to storage.** All Studio tabs share it. Two tabs on different videos of one queue each see the other's video as current. Never save queue progress on a redraw. Save it when the user acts or this tab moves to another video. Another tab may have changed or ended the queue since you read it. Keep deleting an expired queue on the next read, even during a redraw.

**Remediation brief**

- **Design intent:** Each tab displays its own position in a live queue. Redrawing that position must leave shared progress alone. An unfinished queue expires after 24 hours, and the next read removes it from local storage.
- **Full surface:** Edit `AGENTS.md:26` only. `CLAUDE.md:1` imports it. Compare with the read and removal in `content.js:201-230`, the landing check at `content.js:479-488`, the expiry predicate at `lib/queue.js:29-33` and `PRIVACY.md:14`.
- **Must preserve:** Keep the checklist for existing writes, the two-tab explanation, the user action and navigation cases, stale reads and the test guidance. Preserve the live queue and expiry behavior exercised by `tests/queue-launcher.test.js`, `tests/queue.test.js` and the repro. Check the history scores against the revised wording before attributing results to it.
- **Do not touch:** Leave the extension, privacy policy, CI, import and timer guidance unchanged. See the dismissals below.
- **Proof:** Run `node docs/reviews/yt-ad-optimizer-81/repro/queue-expiry.js` and compare both observed effects with `sed -n '26p' AGENTS.md`. Today the second effect contradicts the instruction. After the edit both effects must agree with the instruction and the output must stay the same. This checks the real content script in the repository's simulated Studio page. It does not exercise a live browser.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **Two root instruction files.** The sole line of `CLAUDE.md` imports `AGENTS.md`. There is no competing rule to reconcile.
- **Sequence number and timer cancellation.** A callback that has yet to start can take a fresh sequence number. Keep both checks.
- **The merge brought in #79.** Neither the earlier packaging change nor its review documents appear in the diff against the merge-base.

## Minor / nits

None.

## Test quality

The branch adds no tests. The review repro demonstrates the two storage outcomes without testing fixed copy.

## Before opening the PR

- **CI readiness:** Both checks passed.
- **Commit hygiene:** The working tree was clean before this review. The review and its repro are the only additions.
- **Evidence for the PR:** Label scores by grader version if reporting a later rescore. The original saved scores above establish the direction of the change.

## Verdict

Ready with one LOW follow-up. No CRITICAL, HIGH or MEDIUM findings. No runtime fix is needed. Clarify the expiry exception in finding 1 to keep the guide accurate.
