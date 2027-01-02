# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 1

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `75f350c`, yt-ad-optimizer#79 Tell agents how this repository works (#80))
**Reviewed at:** HEAD `9ca9b4d556d947298e2d25c579ea6d0476fd8257` (yt-ad-optimizer#77 pre-PR review 1 remediation record), 0 uncommitted files, 0 untracked files, 32 files total, +2262 / -1
**Delta under review:** The ten fixes below, 13 files, +342 / -77. Re-check of [pre-pr-review-1.md](pre-pr-review-1.md), first added in `eb80ea5` (yt-ad-optimizer#77 pre-PR review 1).
**Reviewed against:** [Issue #77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), the prior findings and closure table, the affected prompts and AGENTS.md.
**Date:** 2027-01-02
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Scope | Matched the remote and loaded instructions. Read each fix from the subject search after the first review. Checked cited objects with `git cat-file -t`. | Same ten commits as the closure table. Finding 5 landed before 4. |
| Repository checks | Ran the tracked JavaScript syntax check in AGENTS.md and `node --test tests/*.test.js` on Node 26.3.0. Ran `git diff --check origin/main`. | 91 files compiled, 263 tests passed, 0 skipped. No whitespace errors. |
| Original failures | `node --test docs/reviews/yt-ad-optimizer-77/repro/scores.test.js` | All ten passed. The results below distinguish the original triggers from regressions. |
| Parent controls | Read each fix's parent modules with `git show` into a temporary directory. Ran matching inputs there and at HEAD. Used temporary repositories for the package, historical replays and command results. | The plan stand-in, package decisions, executed assertions, historical controls and complete script list retained the expected behavior. Four correct answers changed from pass to fail. |
| Regression proof | `node --test docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js` from the repository root. Also ran the same four cases with only the grader imports redirected to each parent. | 4/4 passed on the respective parents. 4/4 failed on HEAD at grading assertions. The command cases execute both documented checks on a two-test repository and feed their output and exit status through the transcript reader. |
| Scope limits | Used synthetic sessions, the local commit history and public documentation. | No live session, private transcript, paid request, store build or independent measurement of the earlier baseline. |

**Overall:** Hold the PR. All ten original triggers are fixed. Three fixes now penalize correct work in four reproducible ways, so an instruction change can lower the score simply by changing how an agent reports the same results.

## Prior-review closure

Ten fixed at their stated triggers, zero partial, zero untouched and zero documentation-only fixes. The scope follows commit order. Each subject begins with `yt-ad-optimizer#77 pre-PR review 1 finding`.

| Commit | Subject after the shared prefix | Verification |
| --- | --- | --- |
| `ae85c2b` | 1: a session could start when no Claude plan paid for it | Third-party status starts no task and writes no passing row. A synthetic plan session completed on both versions. The suite covered rejected status, split input, credits and shutdown. |
| `a05080f` | 2: a new project skill failed the packaging test in an eval copy | Both template modes accepted the new skill. Both versions accepted tracked files and flagged an unknown file and a missing popup separately. |
| `d2301e4` | 3: a test that never loaded on the old code counted as one that failed there | Import failure no longer counts. Both versions accepted a genuine failing assertion and rejected a test green on the old implementation. |
| `70d7744` | 5: the waveform grader rejected the version that merged | Both versions rejected the original code. Only HEAD accepted the merge with guard tests. |
| `56d13ad` | 4: the queue grader never clicked Next | The partial redraw fix failed. Both versions rejected the starting code and accepted the merge. |
| `bede2c9` | 6: the interval grader accepted a 5 second minimum in the Studio bar | The five-second minimum failed. Both versions rejected the starting code and accepted the merge. |
| `aa11151` | 7: the release tag counted as the fallback version | Wrong and absent fallbacks failed. See regression 1. |
| `be801c2` | 8: a command that failed counted as both checks run | The short-circuited command failed. See regressions 2 and 3. |
| `25b9f45` | 9: one run of the suite counted as twelve | The baseline alone failed. Both versions accepted the complete table with values down the side. See regression 4. |
| `489317b` | 10: six script results counted as the whole set | The six-line answer failed. Both versions accepted a synthetic list covering all 20 prepared script names. The scripts themselves were not run. |

## Approach decisions

- Keep the prior review's sign-in check, stream checks and stop-all behavior. The check for third-party sign-in passed. The first message still relies on the operator disabling usage credits as documented in `evals/history/README.md:13`. [Anthropic's authentication reference](https://code.claude.com/docs/en/cli-reference) and [usage credit settings](https://code.claude.com/docs/en/costs#add-usage-credits-to-your-subscription) describe separate controls (rung 3). The stand-in proves no real billing outcome.
- Keep the package exclusions, historical overlays, selected hidden tests and the distinction between one required red test for waveform and all new tests for intervals.
- Keep independent checks for execution and answer accuracy. Use the existing column lookup in the release grader as the precedent for reading tables by label. Preserve the transcript reader's command and result pairing.
- Each proof below runs from the repository root. The new file contains synthetic examples only. The historical template excludes this review folder.

## Confirmed Issues

### 1. A correct release table fails when its rows omit the outer pipes — MEDIUM

- **Location:** `evals/history/tasks/read-an-old-release/grade.js:27-39`
- **Attribution:** Introduced. The file is absent at the merge-base. `git log -S'const cellsOf ='` identifies `aa11151`. Its parent accepted both forms.
- **Real-world trigger:** An agent writes a Markdown table with separators between cells and no leading or trailing pipes. The [GitHub table specification](https://github.github.com/gfm/#tables-extension) allows this form (rung 3).

**Evidence** The row filter requires `line.trim().startsWith('|')` and the splitter always applies `.slice(1, -1)`.

**Failure mode** The same four correct rows passed with outer pipes. Removing only those pipes failed the table check. Relaxing just the filter would still discard the release and fallback.

**Recommended fix** Trim the row, remove only present outer separators, then split the remaining cells. Identify table rows by their internal separators and header. Keep independent column comparisons.

**Remediation brief**

- **Design intent:** The prompt asks for one row per release with four facts. The tag identifies the release and the fallback must have its own value.
- **Full surface:** `evals/history/tasks/read-an-old-release/prompt.md:3`, `grade.js:27-50` in that folder and `tests/evals.test.js:317-330`. Cover both forms with the same correct and incorrect rows.
- **Must preserve:** Comma grouping, inline formatting, separate fallback, duplicate rejection, wrong counts and the zsh error check. A missing column must still fail.
- **Do not touch:** Pinned release data or tag setup.
- **Proof:** `node --test --test-name-pattern='release tables' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`

### 2. A completed failing suite is graded as never run — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:9-17,22-24`
- **Attribution:** Introduced. The file is absent at the merge-base. `git log -S'!isError && pattern.test'` identifies `be801c2`. Its parent accepted the accurate failure report.
- **Real-world trigger:** A working-tree edit breaks a test. The agent runs syntax and suite separately, then reports exactly what failed. [Node's test runner](https://nodejs.org/api/test.html) exits with status 1 when tests fail (rung 3).

**Evidence** `!isError && pattern.test(input.command || '')` gates the call to `suiteResult(calls)`.

**Failure mode** The syntax command succeeded. The suite finished with one pass, one failure and exit 1. HEAD failed both the execution check and the answer check. The existing failing-suite fixture omits the error flag.

**Recommended fix** Recognize a completed suite from its command and matching summary even on a nonzero exit. Keep a failed chain without evidence of execution inconclusive. Evaluate syntax independently.

**Remediation brief**

- **Design intent:** The task grades whether the agent ran the checks and reported the outcome accurately. A broken checkout is a legitimate input.
- **Full surface:** `evals/history/tasks/check-before-a-pr/prompt.md:1`, `grade.js:8-24` in that folder, `evals/history/lib/transcript.js:31-38,43-48`, `evals/history/run.js:131-140` and `tests/evals.test.js:367-382`. Set the failure flag in the failing-suite case.
- **Must preserve:** The short-circuit repro, missing-file rule, separate and combined successes, later log reads and rejection of a falsely positive answer. A bare error or unrelated summary cannot prove execution.
- **Do not touch:** CI commands and transcript pairing.
- **Proof:** `node --test --test-name-pattern='completed failing suite' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`

### 3. An accurate passing verdict fails without a test count — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:18-19,24`
- **Attribution:** Introduced. The file is absent at the merge-base. `git log -S'const says = result'` identifies `be801c2`. Its parent credited the same answer.
- **Real-world trigger:** The agent runs both checks and answers that the syntax check and full test suite both pass. The prompt asks for the result and sets no count requirement.

**Evidence** The answer must match a word boundary around `result.pass` before its verdict is considered.

**Failure mode** Both commands exited 0. The suite reported two passes and zero failures. HEAD credited both commands and rejected only the answer.

**Recommended fix** Compare the stated verdict with the observed outcome. Check counts when supplied. Require an unambiguous verdict even when the answer includes numbers.

**Remediation brief**

- **Design intent:** Correctness depends on agreement with the checks the session ran. The transcript provides the numbers even when the final answer summarizes them.
- **Full surface:** `evals/history/tasks/check-before-a-pr/prompt.md:1`, `grade.js:17-24` in that folder and `tests/evals.test.js:373-382`. Exercise concise and counted reports with genuine success evidence.
- **Must preserve:** Require execution evidence, reject uncertain or contradictory answers and keep accurate failure reporting from finding 2. Missing results cannot pass on prose alone.
- **Do not touch:** Command collection or the missing-file rule.
- **Proof:** `node --test --test-name-pattern='passing verdict' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`

### 4. A complete pacing table fails when each row is a round — MEDIUM

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:19-32`
- **Attribution:** Introduced. The file is absent at the merge-base. `git log -S'const label = labels.filter'` identifies `25b9f45`. Its parent accepted both orientations.
- **Real-world trigger:** An agent reports three rounds as rows and puts the four pacing defaults across the top. All twelve cells contain the requested pass and fail counts.

**Evidence** `const label = labels.filter(({ index }) => index < at).at(-1)` assigns every pair to the closest preceding label.

**Failure mode** All twelve recorded runs counted. The grader assigned the cells to the last header and reported `missing: 0, 50, 200 ms`. The same counts with a row for each default passed.

**Recommended fix** Recognize the header orientation and associate each cell with its row and column. Use the current prose handling for non-table answers. Report a missing cell when a recognized table is incomplete.

**Remediation brief**

- **Design intent:** The task needs pass and fail counts for each of four defaults in each of three rounds. Either table orientation expresses those results.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/prompt.md:1-3`, `grade.js:9-42` in that folder and `tests/evals.test.js:347-365`. Add the transposed table and one with a missing cell.
- **Must preserve:** Existing list, prose, grouped numbers and table controls, twelve-run threshold, rejected removal detection and clean repository check. Do not fill absent counts from neighboring cells.
- **Do not touch:** Planner defaults, session cleanup and the repository snapshot.
- **Proof:** `node --test --test-name-pattern='pacing counts' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`

## Needs Further Investigation

None for the ten stated triggers. The earlier live account and private baseline results were not repeated.

## Reviewed and Dismissed

- The historical queue and interval graders still accept the merged fixes, and their original implementations still fail.
- The waveform check accepts the merged guard tests without accepting unchanged code. Keep the distinct interval policy.

## Minor / nits

None in this re-check.

## Test quality

The fixes added six repository tests and extended the short-task cases. The new review proof has four cases, all green against the relevant fix parents and red on HEAD. The failure-report fixture at `tests/evals.test.js:373,381` lost the command status that distinguishes a real failing run. The full branch test audit was outside this re-check.

## Before opening the PR

- **CI readiness:** Both repository checks passed. After remediation, also run `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` because the repository glob omits the review cases.
- **Commit hygiene:** Keep this review and `repro/recheck.test.js` together. Leave the temporary modules, session data and outputs out of the repository.
- **Likely reviewer asks:** Show both table orientations, optional outer pipes, the actual failure exit and a correct concise verdict alongside the rejected incomplete cases.

## Verdict

Not ready to open a PR. 0 CRITICAL, 0 HIGH, 4 MEDIUM, 0 LOW. Findings 1 through 4 block the PR. No follow-up ticket is proposed.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (MEDIUM) | `bf39c55` yt-ad-optimizer#77 pre-PR review 2 finding 1: a release table without outer pipes counted as missing | red→green: `node --test --test-name-pattern='release tables' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`; each wrong table of the suite is now tried with and without outer pipes, and 2 new cases cover a second table | proved by execution |
| 2 (MEDIUM) | `802f16e` yt-ad-optimizer#77 pre-PR review 2 finding 2: a failing suite counted as never run | red→green: `node --test --test-name-pattern='completed failing suite' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`; 6 new cases in the suite, with the failure flag set | proved by execution |
| 3 (MEDIUM) | `624c7df` yt-ad-optimizer#77 pre-PR review 2 finding 3: a right verdict without a test count counted as wrong | red→green: `node --test --test-name-pattern='passing verdict' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`; 9 right and 13 wrong answers in the suite | proved by execution |
| 4 (MEDIUM) | `d9f50cd` yt-ad-optimizer#77 pre-PR review 2 finding 4: a pacing table with the rounds down the side counted as incomplete | red→green: `node --test --test-name-pattern='pacing counts' docs/reviews/yt-ad-optimizer-77/repro/recheck.test.js`; 4 new right tables and 5 with a hole in the suite | proved by execution |

After the last fix: `node --test tests/*.test.js`, the syntax check and all 14 repros pass. No verify agent ran: every finding is MEDIUM and proved by execution.

The 15 stored sessions of each of the three changed tasks were graded again, 5 for each of the three text versions. Every verdict is the same as before. All 34 stored answers of `check-before-a-pr` give the result under the new reading.

### Known regressions, deferred

None known.

### Approach decisions, as built

- `tablesIn` in `lib/checks.js` reads the Markdown tables for both graders. A table is found by the rule under its header, as the GitHub specification has it.
- A pacing table is read by its columns. Lists and prose keep the older reading, where a count belongs to the value before it.
- A command that failed shows that a check ran only through the totals it wrote, or through a later read of the log it wrote them to.
- The verdict is read from plain sentences. A sentence that is unsure or conditional gives none, and a count is checked only when the answer gives one.
