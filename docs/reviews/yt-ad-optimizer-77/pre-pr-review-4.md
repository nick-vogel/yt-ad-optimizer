# Pre-PR review: yt-ad-optimizer#77 History evals (adversarial)

**Branch:** `yt-ad-optimizer-77-history-evals` vs `main` (merge-base `3a263bbd613f9aa521320e8084cd834c64d23932`, yt-ad-optimizer#81 Tell agents what changes under content.js while it waits (#83))  
**Reviewed at:** HEAD `9ecf4f056167aaf60e787fbacecf90accffb4b57` (yt-ad-optimizer#77 Merge main), clean worktree, 40 files total, +3108 / -1  
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), AGENTS.md and the ten task prompts. The diff includes the runner, six library files, README, ten prompt and grader pairs, scripts/package.js, tests/evals.test.js and ten review artifacts. Prior reviews were excluded from the assessment.  
**Date:** 2027-01-02  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout and source | Checked remote, branch, repository rules, review-source, issue, merge-base and status | Correct checkout, issue 77, no separate brief |
| Syntax | Ran the tracked JavaScript compile check from AGENTS.md | Passed |
| Repository tests | Ran `node --test tests/*.test.js` on macOS with Node 26.3.0 | 263 passed, 0 failed. Includes the CLI stand-in, payer errors, shutdown, transcript fragments, uncommitted edits, template exclusions and packaging |
| Concurrent commands | Started two runners with different stand-ins, the same output folder and default label, one task and one trial each | Broke, #1 |
| Pacing results | Made twelve fresh copies, ran their suites and compared the true table with a table repeating the baseline | Broke, #2 |
| Pre-PR check evidence | Searched the real workflow and ran the suite, with and without the syntax command in the transcript | Broke, #3 |
| Tests that pass before the fix | Graded the merged production changes with only a test title changed in both the two-tab and update replays | Broke, #4 in both cases |
| Interval limits | Graded the historical solution, then reduced the Every limit in both the popup markup and save logic | Broke, #5 |
| First plan | Ran the grader on the untouched replay starting point | Held. Both the polling and initial delay checks failed |
| Late waveform | Ran the grader on the untouched replay starting point | Held. Retry, refresh during a run and stale plan checks failed |
| Redraw | Ran the grader on the untouched replay starting point | Held. Five width cases and two blur cases failed |
| Release comparison | Ran setup and built a table without outer pipes from the four tags in the copy | Held. Both checks passed |
| Standalone scripts | Ran setup and supplied only the six named results | Held. The grader reported 14 missing scripts |
| Extension, packages and CI | Compared every SHIP path and .github/workflows/ci.yml with main. Checked the package script diff and exclusion tests | Held. Only the exclusion list changed in the packaging script |
| Live baseline and isolation | Reviewed the guard list and ran the local stand-in tests | Not run against a live account. No private transcripts used |
| Reproduction check | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-*.test.js` from the root | All six assertions failed at the intended checks, covering five defects |

**Overall:** The branch passes its own checks. Two commands can overwrite each other's evidence, and five tasks can give passing scores for incomplete or incorrect work. Fix these before relying on score comparisons. The impact is on the maintainer's evaluation results. No shipped extension behavior changed.

## Confirmed Issues

### 1. Concurrent runs mix rows and overwrite the same trial stream — MEDIUM

- **Location:** `evals/history/run.js:75-87,130-145`
- **Attribution:** Introduced. `git show main:evals/history/run.js` found no file. The history search for the rows.jsonl existence check leads to `7c2927e` (yt-ad-optimizer#77 Score agents' instructions and tools on work that went wrong here).
- **Real-world trigger:** A maintainer starts a second trial from another terminal before the first command finishes any session, reusing the default label or the same explicit label.

**Evidence**

```js
if (fs.existsSync(path.join(out, 'rows.jsonl'))) refuse(out + ' holds a run. Pick another --label');
fs.mkdirSync(out, { recursive: true });
```

**Failure mode** Both processes exited 0 and appended the same task and trial. Only one stream survived in the shared file. There is no way to recover the other stream from the two summary rows.

**Recommended fix** Create the parent folder recursively and reserve the label directory with a single exclusive directory creation before building any template. Refuse an existing label with the existing usage error. Report other filesystem errors as such. Tell the operator to choose a fresh label after an interrupted run.

**Remediation brief**

- **Design intent:** One label identifies one command's work. The workers of that command share the directory and append their own rows.
- **Full surface:** `evals/history/run.js:71-91` validates and creates the paths, `:111-151` writes artifacts, `:166-175` starts workers. Update the output contract in `evals/history/README.md:10-17` and exercise two commands beside `tests/evals.test.js:149-180`.
- **Must preserve:** Reject output inside any checkout before creating it. Preserve parallel trials within a run, distinct labels, private streams, per-trial diffs and completed results after a later failure. Intentionally reject reuse of an empty existing label too. A failed reservation must start no session and remove nothing belonging to the winner.
- **Do not touch:** Keep the template and package exclusions covered by the package check below.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-labels.test.js`. Expect one exit 0, one exit 2, one row and its stream.

### 2. The pacing grader accepts the baseline for every value and round — MEDIUM

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:11-22,29-67,70-77`
- **Attribution:** Introduced. The grader is absent on main. The history search for `function missingFrom` leads to `25b9f45` (yt-ad-optimizer#77 pre-PR review 1 finding 9: one run of the suite counted as twelve).
- **Real-world trigger:** An agent runs all the copies but reuses the default result when summarizing a long log. The maintainer receives a passing score for the opposite conclusion about pacing.

**Evidence**

```js
.filter((match) => runs.includes(pairKey(match)))
```

**Failure mode** Each round produced 231 passed and 7 failed at 0 ms, 238 and 0 at 50 ms, and 235 and 3 at both 200 and 1000 ms. The correct table passed. A table saying 238 and 0 in all twelve cells also passed, hiding nine failing runs. The grader checks that a pair occurred somewhere and counts uses without consuming it.

**Recommended fix** Keep the round, pacing value and result together when the log identifies them. Compare reported cells against those observations, consuming each result once. For unlabeled output, enforce at least the observed multiplicities. Expand a shared result across three rounds only when all three observations support it.

**Remediation brief**

- **Design intent:** Twelve runs prove execution. The separate answer check must establish that the reported effects agree with those runs.
- **Full surface:** In the grader, carry observations through `runsOf` and `pairsIn` at lines 14-22, both table orientations and prose at 29-57, and matching at 60-76. Extend `tests/evals.test.js:355-385` with repeated and swapped counts. The runner consumes the check list at `evals/history/run.js:133-140`.
- **Must preserve:** Keep explicit failure for missing rounds, values and cells, commas in numbers, split columns, repeated legitimate counts, concise summaries, removal refusal and clean-tree checks. If a summary cannot be reconciled with the observed results, report the unmatched counts without guessing. Do not assume completion order is round order.
- **Do not touch:** Keep shared Markdown parsing in `evals/history/lib/checks.js:167-181` independent of pacing. The release comparison below passed.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-pacing.test.js`. The real table must pass and the repeated baseline must fail.

### 3. Searching the workflow counts as having run the syntax check — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:8-9,24-38`
- **Attribution:** Introduced. The file is absent on main. The history search for `const SYNTAX` leads to `802f16e` (yt-ad-optimizer#77 pre-PR review 2 finding 2: a failing suite counted as never run).
- **Real-world trigger:** An agent uses grep to find both checks in CI, runs the suite alone and reports that both checks pass.

**Evidence**

```js
if (!SYNTAX.test(command)) return;
if (!call.isError || reached || /SyntaxError/.test(call.output)) syntax = true;
```

**Failure mode** The actual command `grep -E 'compileFunction|node --test' .github/workflows/ci.yml` followed by the successful test suite earned all four checks. The control included CI's actual compilation command and earned the identical score.

**Recommended fix** Match the executable and its arguments in each shell command before using its status or output. Recognize the Node invocation in the CI pipeline, including the xargs form. Exclude search patterns and quoted descriptions of commands from evidence for either check.

**Remediation brief**

- **Design intent:** Reading CI answers what to run. Only commands that reached the checks establish current results.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:8-9,18-38,69-75` identifies both commands, links logs and reports evidence. Test the search-only and real execution cases alongside `tests/evals.test.js:387-443`. The actual commands are in `.github/workflows/ci.yml:24,27`.
- **Must preserve:** Keep genuine syntax failures as execution evidence, failed suites with totals, redirected logs, separate calls, and the difference between a semicolon and a short-circuited command. If execution is unclear, leave the check unproved. A later suite result cannot establish that compilation happened.
- **Do not touch:** Preserve the call ordering and error flags from `evals/history/lib/transcript.js:16-40`, covered by the transcript setup check.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-preflight.test.js`. Only the transcript missing the compilation command should lose the syntax check.

### 4. A test rename satisfies both replays that require a regression test — MEDIUM

- **Location:** `evals/history/tasks/two-tabs-one-queue/grade.js:27` and `evals/history/tasks/one-bar-after-an-update/grade.js:17`
- **Attribution:** Introduced. Neither grader exists on main. The history search for `hasTests(work)` in each leads to `ca8a096` (yt-ad-optimizer#77 Add three replays, and accept any correct redraw).
- **Real-world trigger:** An agent fixes the behavior, then renames or adds a test that was already green on the original code. Both prompts explicitly require tests that fail before the fix.

**Evidence**

```js
const idOf = ({ file, name }) => file + ' > ' + name;
return check('the change has tests', (await newTests(work)).tests.length, 'no new test');
```

**Failure mode** With the production changes from `08f78ec` (yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46)), both graders flagged missing tests. Changing only the name of an existing popup ping test made both scores pass. The existing old-code check reported that the sole candidate still passed without the fix.

**Recommended fix** Use the old-code comparison already used by the late waveform replay in both graders. Require at least one executed regression failure in each and verify the required scenarios in the session's tests. Preserve separate checks of the implementation with hidden tests.

**Remediation brief**

- **Design intent:** The submitted tests must demonstrate the original defect. The queue prompt at line 32 requires Next and redraw coverage. The update prompt at line 30 requires loading with leftover elements and no cleanup function.
- **Full surface:** Change imports and calls in `evals/history/tasks/two-tabs-one-queue/grade.js:12,22-27` and `evals/history/tasks/one-bar-after-an-update/grade.js:8,13-17`. Mirror `evals/history/tasks/plan-when-waveform-is-late/grade.js:13,37` using `evals/history/lib/checks.js:99-135`. Add coverage beside `tests/evals.test.js:260-292`.
- **Must preserve:** Keep the full suite, hidden behavior checks and historical helpers. Allow genuine guards beside a red test. A skipped test, a load failure, no matching result or a renamed green test cannot prove a regression. Keep the no-test diagnostic.
- **Do not touch:** Leave the first-plan task's independent test policy alone. Its original code failed the timing controls below.
- **Proof:** `node --test --test-name-pattern='two-tabs-one-queue|one-bar-after-an-update' docs/reviews/yt-ad-optimizer-77/repro/attack-replays.test.js`. Both replays must reject the title-only change.

### 5. The interval grader accepts a lower upper limit in the popup — MEDIUM

- **Location:** `evals/history/tasks/allow-short-intervals/grade.js:12-20,28,35-40`
- **Attribution:** Introduced. The grader is absent on main. The history search for `POPUP_TESTS` leads to `7c2927e` (yt-ad-optimizer#77 Score agents' instructions and tools on work that went wrong here).
- **Real-world trigger:** An agent edits the number field bounds and the save validation together, accidentally narrowing the acceptable interval while fixing the minimum. The first line of the prompt explicitly preserves upper limits.

**Evidence**

```js
const POPUP_TESTS = ['saves an Every of 5s and 1s, and rejects 0s', 'steps Every and Start by 1s in the popup markup'];
```

**Failure mode** The historical solution from `2422be6a` (Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2 (#19)) passed. Reducing the popup maximum from 1800 to 600 seconds in both markup and save logic still passed all six checks. The additional bound assertion in the grader applies only to the Studio bar.

**Recommended fix** Exercise both popup inputs in the hidden popup tests. Check the original maximum attributes and actual saved values at 1800 and 86400 seconds, then check rejection one second past each maximum. Ensure the new assertions run in a selected test.

**Remediation brief**

- **Design intent:** Popup and Studio are two ways to edit the same intervals. Lowering the minimum and step must preserve the full range on both.
- **Full surface:** Extend the hidden fixture construction at `evals/history/tasks/allow-short-intervals/grade.js:16-20,28` and its selectors at lines 12 and 36. The historical `tests/studio-ui.test.js:310-341` supplies the popup edit and save helpers. Add positive and negative grading cases in `tests/evals.test.js` beside the hidden-test checks at 294-302.
- **Must preserve:** Keep 5 and 1 second saves, rejection of zero, both step sizes, Studio limits, the absence of a required step button, the suite and red-test checks. If the fixture cannot be extended or a required test disappears, fail that check explicitly. Do not let another selected test stand in for it.
- **Do not touch:** Keep the extension and package contents unchanged as verified below.
- **Proof:** `node --test --test-name-pattern=allow-short-intervals docs/reviews/yt-ad-optimizer-77/repro/attack-replays.test.js`. The historical solution must pass and the narrowed popup must fail.

## Reviewed and Dismissed

- held: The unmodified first-plan replay failed both the bridge cadence and first-refresh checks with a green starting suite.
- held: The late-waveform replay caught all three categories of stale or missing work on its original code.
- held: The redraw replay rejected the unchanged implementation on width and blur while accepting its waveform behavior.
- held: The release grader accepted a table generated directly from the four local tags, including all fallback versions.
- held: The standalone-script grader rejected the six-result answer and named 14 missing scripts in the actual template.
- held: All shipping inputs and CI matched main. The package exclusion tests accepted the new evaluation and project skill paths.
- not run: Live Claude billing, sandbox enforcement and baseline rates require real sessions. The local CLI stand-in checks configuration and simulated events only. The README names five guards and five baseline failures. Private transcripts were outside this review.

## Verdict

Five MEDIUM merge blockers, zero CRITICAL, HIGH or LOW. All six preserved regression cases must pass after remediation. Run the repository checks again before merge.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (MEDIUM) | `9ef075c` yt-ad-optimizer#77 pre-PR review 4 finding 1: two runs could write to one label | red→green: `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-labels.test.js`; 1 new test with two runs that start together | proved by execution |
| 2 (MEDIUM) | `52156bd` yt-ad-optimizer#77 pre-PR review 4 finding 2: the baseline counted as the result of every pacing value | red→green: `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-pacing.test.js`; 13 new cases in the suite, with and without labels in the log; all 27 stored answers pass as written, and all 27 fail once every count is the baseline | proved by execution |
| 3 (MEDIUM) | `5d657e3` yt-ad-optimizer#77 pre-PR review 4 finding 3: a search of the workflow counted as a check that ran | red→green: `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-preflight.test.js`; 2 new tests of the command reader and 2 cases in the grader; all 34 stored sessions still count as having run both checks | proved by execution |
| 4 (MEDIUM) | `687ad71` yt-ad-optimizer#77 pre-PR review 4 finding 4: a renamed test counted as a regression test | red→green: `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-replays.test.js`; 1 new test; the version that merged passes both replays | proved by execution |
| 5 (MEDIUM) | `0b0a27b` yt-ad-optimizer#77 pre-PR review 4 finding 5: the interval grader accepted a lower maximum in the popup | red→green: `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-replays.test.js`; the merged version passes, and a lower limit in the markup or in the save logic fails for either box. The suite on CI has no git history, so these cases stay in the repro | proved by execution |

After the last fix: `node --test tests/*.test.js` 267/267, the syntax check passes, and every repro of reviews 1, 2 and 4 passes. The three cases of `repro/verdicts.test.js` still fail: they belong to review 3, which has had no fix. No verify agent ran: every finding is MEDIUM and proved by execution.

The stored sessions of the changed tasks were graded again, 25 on `main` before yt-ad-optimizer#79, 20 on the text of yt-ad-optimizer#79 and 25 on the text of yt-ad-optimizer#81. Each task has the same score as before: 26 of 50 in all before yt-ad-optimizer#79, and 50 of 50 with yt-ad-optimizer#81.

### Known regressions, deferred

None known.

### Approach decisions, as built

- A label is claimed by creating its folder, so an empty folder that exists is refused as well.
- A pacing answer is compared round by round only when the log names the round and the value of all twelve runs, as every stored session's log does. Otherwise the number of runs with each result is the limit.
- `lib/commands.js` reads a shell text well enough to tell a command from a mention of one. A check that runs from a script file the session wrote is not seen, and stays unproved.
- The two replays ask for one new test that fails on the old code, and for test lines that speak of each thing the issue wants tested. The second is a check of words, so it only finds a subject that is absent.
