# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 4 (adversarial)

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `3a263bbd613f9aa521320e8084cd834c64d23932`, yt-ad-optimizer#81 Tell agents what changes under content.js while it waits (#83))  
**Reviewed at:** HEAD `fda337887cb41cffb0b617bf22b2a3c85dd70102` (yt-ad-optimizer#77 pre-PR review 7 (re-check of review 6)), clean worktree on resumption, 53 files total vs merge-base, +4733 / -1  
**Delta under review:** [Review 4](pre-pr-review-4.md), added in `d923bc5` (yt-ad-optimizer#77 pre-PR review 4, adversarial). The five fixes in the closure table below changed 10 files, +297 / -47.  
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), AGENTS.md and the review 4 remediation briefs and proofs.  
**Date:** 2027-01-02  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

The first run at `7a00c31` (yt-ad-optimizer#77 pre-PR review 4 remediation record) stopped after preserving two failing tests. The branch advanced during the interruption. [Review 5](pre-pr-review-5.md) records the intervening review and fixes. I restarted verification on the clean head above and reran both tests there. This report covers only the five review 4 fixes.

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout and scope | Checked origin, AGENTS.md, issue, branch, merge-base, status and the commit subjects matching `pre-PR review 4 finding` after the review document was added. Read all five diffs. | The five commits match the closure table. |
| Syntax and tests | Ran the tracked JavaScript compile check from AGENTS.md and `node --test tests/*.test.js`. | Syntax passed. 267 tests passed, 0 failed. |
| Original proofs | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-*.test.js` as part of the combined run below. | All six cases passed. |
| Label ownership | Raced two stand-ins for one label. Compared a fresh nested output path and a second invocation against the same label on the fix parent and HEAD. | Held. The race produced one row and its stream. Reuse exited 2 and preserved the original row on both versions. |
| Pacing | Ran twelve fresh copies and compared the true table with the repeated baseline. Ran the reordered table with a differing third round against the fix parent and HEAD. | Held. Only the false baseline lost credit. The accurate sorted table passed on both versions. |
| Pre-PR checks | Compared a workflow search with actual compilation. Ran a failing suite followed by a syntax command with a semicolon, inline `&&` and multiline `&&` against the fix parent and HEAD. | Held. The search earned no compilation credit. The shell marker and grader agreed for all three joins. |
| Queue and update | Graded production changes with no test, then a renamed green test. Compared the merged changes and tests from `08f78ec` (yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46)) on the fix parent and HEAD. | Held. Both tasks rejected the missing and renamed tests. Both accepted the merged changes on both versions. |
| Interval bounds | Compared `2422be6a` (Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2 (#19)) on the fix parent and HEAD. Reduced the popup Every maximum from 1800 to 600 in markup and save logic. | Held. Both versions accepted the merged solution. HEAD rejected the lower maximum. |
| Saved regression cases | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/{attack-*,recheck-conditional,recheck-rounds,recheck-review4}.test.js`. | 11 passed, 0 failed, including the six original proofs and five regression cases. |

**Overall:** All five original triggers are closed. The reordered table and multiline conditional failed on the interrupted run's head and pass on the current head. No regression from the five scoped fixes remains proven by these checks.

## Prior-review closure

Five fully fixed, zero partial, zero untouched. Each subject starts with `yt-ad-optimizer#77 pre-PR review 4 finding`.

| Finding | Commit and subject suffix | Result |
| --- | --- | --- |
| 1 | `9ef075c` 1: two runs could write to one label | Closed |
| 4 | `687ad71` 4: a renamed test counted as a regression test | Closed in both replays |
| 5 | `0b0a27b` 5: the interval grader accepted a lower maximum in the popup | Closed |
| 2 | `52156bd` 2: the baseline counted as the result of every pacing value | Closed |
| 3 | `5d657e3` 3: a search of the workflow counted as a check that ran | Closed |

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: Concurrent runners cannot share the label, and a later refusal leaves the first row intact.
- held: Repeating the baseline fails. Reordering correctly labeled rounds passes, and assigning a different count to the wrong round fails.
- held: Workflow searches and skipped checks receive no execution credit. Wrapper flags, substitutions and a newline after `&&` passed their saved cases.
- held: A test rename cannot satisfy either replay. The historical fixes with their tests pass.
- held: Lowering the popup maximum loses credit. The historical interval change passes.

## Verdict

No proven break on the resumed head. Zero CRITICAL, HIGH, MEDIUM or LOW findings in this re-check. The earlier reviews retain their separate follow-ups. No live account or private session data was used.
