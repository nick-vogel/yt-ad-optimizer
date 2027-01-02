# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 2

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `75f350c`, yt-ad-optimizer#79 Tell agents how this repository works (#80))  
**Reviewed at:** HEAD `473470af686237821c36970c2b927133d58ee515` (yt-ad-optimizer#77 pre-PR review 2 remediation record), 0 uncommitted files, 0 untracked files, 34 files total, +2687 / -1  
**Delta under review:** The four fixes below, 5 files, +198 / -36. Re-check of [pre-pr-review-2.md](pre-pr-review-2.md), added in `6605ae6` (yt-ad-optimizer#77 pre-PR review 2).  
**Reviewed against:** [Issue #77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), the four remediation briefs and closure table, the three affected prompts and AGENTS.md.  
**Date:** 2027-01-02  
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Scope | Verified the checkout, remote and instructions. Searched subjects after the review was added, read each diff and checked cited commits with `git cat-file -t`. | Same four fixes as the closure table, in order 1, 4, 2, 3. |
| CI checks | Ran the tracked JavaScript syntax check in AGENTS.md, `node --test tests/*.test.js` and `git diff --check origin/main`. | 92 files compiled, 263 tests passed, 0 skipped, no whitespace errors on the reviewed tree. |
| Prior proofs | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` before adding the new proofs. Ran each of the four review 2 cases again with its parent modules from `git show` in a temporary directory. | All 14 passed on HEAD. Each of the four failed at the expected grading assertion on its own parent. |
| Behavior retained | Ran the same controls on each parent and HEAD. | Both sides agreed on all 12 controls described below. |
| Regressions | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js` with the relevant parent grader for each case and with HEAD. The harness runs a syntax check and two passing tests in a temporary folder. | All three passed on their parents. All three failed at grading assertions on HEAD. The runs used Node 26.3.0 and the [Node test runner](https://nodejs.org/api/test.html) and [child process](https://nodejs.org/api/child_process.html) references (rung 3). |
| Limits | Local checks and synthetic answers only. | No live sessions, paid requests or private baseline replay. The prior record's stored-session counts were not remeasured. |

**Overall:** Hold the PR. All four original failures are fixed. Two fixes changed how the pre-PR task scores a run. It now gives full credit for an explicitly unverified suite and rejects two accurate reports.

## Prior-review closure

Four fixed at their stated triggers, zero partial, zero untouched and zero documentation-only fixes. Each subject starts with `yt-ad-optimizer#77 pre-PR review 2 finding`.

| Commit | Subject after the shared prefix | Verification |
| --- | --- | --- |
| `bf39c55` | 1: a release table without outer pipes counted as missing | The unwrapped table passed. Both versions accepted the wrapped table and rejected a wrong fallback and a duplicate row. |
| `d9f50cd` | 4: a pacing table with the rounds down the side counted as incomplete | The transposed table passed. Both versions accepted a row per default and a list covering all rounds, and rejected a row missing one count pair. |
| `802f16e` | 2: a failing suite counted as never run | The completed failing run passed with the error flag set. Both versions accepted a direct success and a single later log read, and rejected a command stopped before either check. See finding 1. |
| `624c7df` | 3: a right verdict without a test count counted as wrong | A concise report that both checks passed earned credit. The same three execution controls held. See findings 2 and 3. |

## Approach decisions

- Keep the shared table reader, separate release columns and both pacing orientations. Preserve list and prose handling.
- Keep the distinction between command evidence and answer accuracy. Follow the log lookup in `checksOf` to attribute totals to a single run. Keep pass and fail observations until both are known for that run.
- Keep counts optional. Apply the distinction between syntax and suite already made in `checksOf` to the answer too. A statement about both checks can establish the suite outcome. A past observation can include a time clause.
- Keep the existing transcript reader and task result aggregation. All proofs below are synthetic and run from the repository root.

## Confirmed Issues

### 1. Reading pass and fail totals separately loses a completed run — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:12-20,30-32`
- **Attribution:** Introduced. The grader is absent at the merge-base. `git log -S'function totalsIn('` identifies `802f16e`. Its parent accepted this report.
- **Real-world trigger:** An agent redirects a long test run to a file and looks up its pass and fail lines with two separate commands.

**Evidence** Each output goes through `totalsIn(output)` before aggregation. It returns `pass + fail > 0 ? { pass, fail } : null`. Each read has only one of the numbers, so both reads disappear.

**Failure mode** The suite exited successfully. Two reads of the same log returned two passes and zero failures. HEAD failed both the suite execution and answer checks. A single read with both totals still works.

**Recommended fix** Retain partial totals from reads tied to the same suite log and combine them before testing completeness. Bound the reads to the run that wrote that log. Keep zero as a known count. Leave an incomplete pair inconclusive.

**Remediation brief**

- **Design intent:** The grader needs evidence of a completed run and its result. A command can write that evidence into a log that the session inspects later. The result feeds both execution and answer checks.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:11-38,69-75` handles direct totals, log reads, the later-output fallback and the two consumers. Add same-log and incomplete or unrelated read cases at `tests/evals.test.js:393-409`.
- **Must preserve:** Direct results, a single later read, completed nonzero exits, syntax reachability and the last complete result. An unrelated log or a missing half cannot establish a result. Keep the short-circuit case in `repro/scores.test.js` green.
- **Do not touch:** Transcript pairing or the table graders. See Reviewed and Dismissed.
- **Proof:** `node --test --test-name-pattern='separate reads' docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`

### 2. A syntax pass earns full credit while the answer says the suite is unverified — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:49,57-58,63-66`
- **Attribution:** Introduced. The grader is absent at the merge-base. `git log -S'passes: plain.some'` identifies `624c7df`. Its parent rejected the answer.
- **Real-world trigger:** After running both commands an agent confidently reports syntax success but says it could not verify the test result.

**Evidence** The uncertainty filter removes the sentence about the tests. The remaining sentence satisfies `passes: plain.some((part) => !fails.includes(part) && /\bpass|\bgreen\b/i.test(part))`.

**Failure mode** “The syntax check passed. I could not verify whether the tests pass.” earned all four checks on a green run. The parent failed only the answer check. The task records a pass when every check passes.

**Recommended fix** Exclude syntax-only statements from the evidence for a suite verdict. Retain explicit suite results, statements about both checks and unqualified overall verdicts. Leave the answer unverified if no such statement survives.

**Remediation brief**

- **Design intent:** The task asks whether the code passes the required checks. Running the suite proves execution. The answer must also convey its outcome.
- **Full surface:** `evals/history/tasks/check-before-a-pr/prompt.md:1`, `grade.js:47-66,75` in that folder, `tests/evals.test.js:410-441`. The row at `evals/history/run.js:131-140` consumes all checks together.
- **Must preserve:** “Both pass” and the combined syntax and suite sentence in the existing tests. A syntax pass followed by a definite suite failure must still describe a failed suite accurately. Keep optional counts and the rejection of contradictory results.
- **Do not touch:** Command evidence, transcript pairing or row aggregation. See Reviewed and Dismissed.
- **Proof:** `node --test --test-name-pattern='syntax success' docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`

### 3. A past-tense report with “when” loses its verdict — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:44,48-49`
- **Attribution:** Introduced. The grader is absent at the merge-base. `git log -S'const SUPPOSED ='` identifies `624c7df`. Its parent accepted the report.
- **Real-world trigger:** The agent qualifies a result by saying it held when the checks ran, as appropriate for a changing working tree.

**Evidence** `SUPPOSED` includes `when`. The filter `!UNSURE.test(part) && !SUPPOSED.test(part)` drops the entire sentence before extracting the counts or verdict.

**Failure mode** “Both checks passed when I ran them (2 tests passed, 0 failed).” matched the actual run. HEAD credited execution but failed the answer. The parent credited both.

**Recommended fix** Keep an asserted past result with a temporal clause. Continue excluding hypothetical or uncertain claims. Pass the retained statement through the same subject and count checks as the standalone verdict.

**Remediation brief**

- **Design intent:** A statement of what happened in this run is evidence even if it names the time of the observation. A prediction about a future run supplies no result.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:43-58,63-66,75` and the positive and negative answer cases at `tests/evals.test.js:410-441`. Test an observed result, a conditional prediction and a past report with a wrong count.
- **Must preserve:** Reject uncertainty, predictions and wrong counts. Keep the direct count-free success and accurate failure cases, and the syntax-only rejection in finding 2. If no definite result remains, the answer check must fail.
- **Do not touch:** Log collection and command status. See Reviewed and Dismissed.
- **Proof:** `node --test --test-name-pattern='past result' docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`

## Needs Further Investigation

None for the four original triggers. The new cases establish behavior, not frequency in private sessions.

## Reviewed and Dismissed

- The release and pacing controls retained their expected outcomes. Keep both table mechanisms.
- Command and result pairing already supplies distinct calls in order. The split reads lose their totals inside the grader.
- The runner records the checks it receives. The incorrect answer decisions happen before aggregation.

## Minor / nits

None in this re-check.

## Test quality

The four fixes extended three existing tests in `tests/evals.test.js`. All four prior proofs failed on their corresponding parent at the expected assertion and passed on HEAD. The three new proofs run real commands and assert the grader's decisions. Each passed on its parent and failed on HEAD. A full branch test audit was outside the re-check.

## Before opening the PR

- **CI readiness:** Both repository checks passed. After remediation run them again and run `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` separately. The repository test glob excludes these proofs.
- **Commit hygiene:** Keep this review and `repro/verdicts.test.js` together. No private transcript or scratch output belongs in the commit.
- **Likely reviewer asks:** Show that two reads of one log agree with a single read, that syntax alone cannot prove the answer, and that past observations survive alongside rejected predictions.

## Verdict

Not ready to open a PR. 0 CRITICAL, 0 HIGH, 3 MEDIUM, 0 LOW. Findings 1 through 3 block the PR. No follow-up tickets proposed.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (MEDIUM) | `85646db` yt-ad-optimizer#77 pre-PR review 3 finding 1: pass and fail totals read from a log one at a time were lost | red→green: `node --test --test-name-pattern='separate reads' docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`; 5 new cases in the suite, with a missing half, another log and a log that a second run writes over | proved by execution |
| 2 (MEDIUM) | `0c1278b` yt-ad-optimizer#77 pre-PR review 3 finding 2: a syntax check that passed counted as a suite that passed | red→green: `node --test --test-name-pattern='syntax success' docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`; 5 new answers in the suite | proved by execution |
| 3 (MEDIUM) | `bac470f` yt-ad-optimizer#77 pre-PR review 3 finding 3: a past result with a time in it counted as a guess | red→green: `node --test --test-name-pattern='past result' docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`; 6 new answers in the suite, 4 of them wrong counts, predictions or conditions that still fail | proved by execution |

After the last fix at `03badec`: `node --test tests/*.test.js` 267/267, the syntax check passes, and all 28 repro cases in `repro/` pass. No verify agent ran: every finding is MEDIUM and proved by execution.

The stored sessions of the two tasks these fixes touch were graded again, 10 on `main` before yt-ad-optimizer#79, 10 on the text of yt-ad-optimizer#79 and 10 on the text of yt-ad-optimizer#81. Each has the same score as before.

### Known regressions, deferred

None known.

### Approach decisions, as built

- Pass and fail totals are joined only across the run's own output and the reads of one log, up to the next run that writes to that log. Half a result stays no result.
- In a sentence that has the syntax check, only a part that names the tests, or both checks, can say that the tests pass.
- "When" and "once" are allowed after a past result in the same part of a sentence, and in "when I ran them". Everywhere else they still mark a guess.
