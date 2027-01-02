# Pre-PR review: yt-ad-optimizer#77 History evals

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `75f350c0cec3eab890f5aed537b25af6c3f6426c`, yt-ad-optimizer#79 Tell agents how this repository works (#80))
**Reviewed at:** HEAD `480dff22606da611aa61f7e87f1ec93c02bff6fd` (yt-ad-optimizer#77 Merge main), clean start, 0 uncommitted files, 0 untracked files, 30 files total, +1551 / -1
**Reviewed against:** [Issue #77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), AGENTS.md, CLAUDE.md, CI, the ten prompts, evals/history/README.md and the global review rules. First review, `--fresh`.
**Date:** 2027-01-02
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout | Checked remote, instructions, local ancestry and status. Reviewed all 30 paths including the package merge resolution. | Correct checkout. No extension or workflow diff. |
| CI | Ran the AGENTS.md syntax command and `node --test tests/*.test.js` on Node 26.3.0. | 90 tracked JavaScript files compiled. 257 tests passed, 0 skipped. |
| Package | Loaded the base script from `git show` and compared its file decisions with HEAD for original paths, missing popup, unknown file, similar names and a nested documentation path. Compared shipping lists and their blobs. | Identical decisions across those five inputs. All 23 shipped files unchanged. No release build or external linter run. |
| Replay controls | Ran the six real graders in temporary templates with current instructions, first on their starting code and then with the corresponding merged implementation and tests. | All six rejected the starting code. Five accepted the merged work. The waveform replay alone rejected the merge (#5). |
| Independent cases | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/scores.test.js` from the repository root. | 10 assertion failures, one per finding below. No import or setup failures. The fixture in #3 deliberately tests an import failure in a nested run. |
| New tests | Read all 19 tests, then ran them against deliberately broken copies of selected modules outside the checkout. | 18 failed, one unchanged cleanup path passed. A full checkout of the base was excluded by the reviewer route. The base lacks every eval import, so a direct import failure would establish nothing. |
| Live sessions | Used a CLI stand-in and public vendor documentation for the billing check. | No paid request, account query, private transcript access or live sandbox verification. The first baseline and private source counts were not independently measured. |
| Formatting | `git diff --check origin/main` | Five prompts have a trailing blank line. See Minor / nits. |

**Overall:** Hold the PR. A session can be scored under a different payer, and a skill alone can make a clean evaluation fail. The graders also reward incomplete work and reject one of the fixes they are intended to recognize.

## Approach decisions

- Check the payer before starting work. Keep the existing stop-all path for conflicting evidence during a run.
- Preserve the package allowlist and the historical overlays. Keep instruction files out of store archives.
- Use observed test outcomes and task results. Reuse the historical test loaders, with only the assertions required by each prompt. Check both a known good result and a partial answer.
- The shared proof uses the repository root as its working directory and needs local history. The isolated tests below use the same file. No Claude account is required.

**Attribution evidence:** `git ls-tree -r --name-only origin/main -- evals tests/evals.test.js` returned nothing. `git show origin/main:scripts/package.js` showed the existing package rule. The `git log --reverse -S` matches below refer to `7c2927e` (yt-ad-optimizer#77 Score agents' instructions and tools on work that went wrong here) and `ca8a096` (yt-ad-optimizer#77 Add three replays, and accept any correct redraw). The historical controls are `08f78ec` (yt-ad-optimizer#45 Fix the bugs found in the December 2026 audit (#46)), `10bd0fb` (yt-ad-optimizer#61 Make the plan when the waveform arrives late (#63)) and `2422be6a` (Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2 (#19)). Checked the commit objects with `git cat-file -t`.

## Confirmed Issues

### 1. A third-party session can pass the plan-only check — HIGH

- **Location:** `evals/history/lib/session.js:166-174,207-220`
- **Attribution:** Introduced. `git log -S'paidByOf'` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** A maintainer has a cloud provider selected through settings loaded by the CLI and runs the usual command.

**Evidence** `return JSON.parse(line).apiKeySource || 'an unnamed source'` followed by `if (paidBy !== undefined && paidBy !== 'none') stopSessions()`.

**Failure mode** The stand-in reported `third_party` on its status command and `none` at initialization. The runner started the task, printed 1/1 and exited 0. This proves the wrong admission decision. No actual charge was made. Rung 3, [Anthropic’s key source reference](https://code.claude.com/docs/en/agent-sdk/typescript#apikeysource), explicitly includes cloud providers under `none`. [Authentication status](https://code.claude.com/docs/en/cli-reference) distinguishes a Claude account from a third party.

**Recommended fix** Check the effective sign-in in each task’s directory with its actual environment and settings before sending a prompt. Require a verified Claude subscription route. Stop all workers on third-party, unknown, failed or conflicting checks. Parse complete initialization events and reject missing evidence. Separately establish that [usage credits](https://code.claude.com/docs/en/costs#add-usage-credits-to-your-subscription) cannot be charged before promising plan-only execution. If the effective payer cannot be established, refuse the run.

**Remediation brief**

- **Design intent:** Admission happens before billable work. Stream events provide a second check and must stop all active and queued work on a mismatch.
- **Full surface:** `evals/history/lib/session.js:13-18,55-72,159-221`, `evals/history/run.js:119-134,166-176`, `tests/evals.test.js:38-49,135-173`, `evals/history/README.md:13-16`. Teach the stand-in to report status. Exercise success, refusal, status command failure, split input and sibling shutdown.
- **Must preserve:** The restricted environment, settings selection, stream capture for accepted runs, named API-key error, signal handling and cleanup tests. A failed preflight must surface the cause and write no passing row.
- **Do not touch:** The sandbox permissions and the extension. No live charge is needed to test admission.
- **Proof:** `node --test --test-name-pattern='a third-party login' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 2. Adding a project skill makes the package test fail in the copy — MEDIUM

- **Location:** `evals/history/lib/template.js:14,57-79` and `scripts/package.js:43`
- **Attribution:** Introduced. The package rule predates this branch. The new template makes the uncommitted skill a tracked input. `git log -S'const AGENT_PATHS'` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** A maintainer adds an uncommitted project skill and compares the before and after scores as the README recommends.

**Evidence** `const AGENT_PATHS = ['AGENTS.md', 'CLAUDE.md', '.claude', 'scripts']` and `commitAll(template, 'The tree the session starts from')`.

**Failure mode** The skill was present as intended. Both the ordinary template and the overlaid template then failed `has a decision for every file in this repository`. The temporary commit makes the new skill a tracked input to a package check that has no decision for it.

**Recommended fix** Classify project skills as unshipped inputs alongside the instruction files. Use the same exclusion in the package list copied onto older scripts. Exercise an untracked skill in both template modes and verify it stays out of both archives.

**Remediation brief**

- **Design intent:** A change to instructions must reach the session without forcing unrelated changes to the release script. The package check deliberately requires a decision for every tracked path.
- **Full surface:** `scripts/package.js:43,53-59,104-108`, `evals/history/lib/template.js:14-16,57-79`, `tests/package.test.js:73-76`, `tests/evals.test.js:102-132`, `evals/history/README.md:3,14`.
- **Must preserve:** The historical script body, current overlay, real index, missing-file and unknown-file checks, and the exact shipped file list.
- **Do not touch:** The manifest, archive payload and CI. Keep the existing `evals/` exclusion.
- **Proof:** `node --test --test-name-pattern='a new project skill' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 3. A test that never loaded counts as a regression caught — MEDIUM

- **Location:** `evals/history/lib/checks.js:85-107`
- **Attribution:** Introduced. `git log -S'const green = await inCopy'` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** The agent extracts a new helper and imports it at the top of a new test file. The older version lacks that helper.

**Evidence** `return (await runTests(copy, files)).filter(({ name, pass }) => pass && names.includes(name))` and `!green.length`.

**Failure mode** The new test passed on the new helper. On the old tree its module could not load, so the named test never ran. Both checks nevertheless returned true. This contradicts `tests-can-go-red`.

**Recommended fix** Require a matching executed failure for each test that must go red. Distinguish assertions from file load errors, skips, missing results and runner failures. Match file and test identity to avoid conflating repeated names. Report unobserved tests separately.

**Remediation brief**

- **Design intent:** The grader compares a changed test with the old implementation using the submitted test helpers. Only a failure reached by that test demonstrates the regression.
- **Full surface:** `evals/history/lib/names-reporter.js:4-10`, `evals/history/lib/checks.js:40-51,85-107,136-137`, `evals/history/tasks/allow-short-intervals/grade.js:22,32`, `evals/history/tasks/plan-when-waveform-is-late/grade.js:37`, `tests/evals.test.js:201-224`.
- **Must preserve:** The positive and negative controls in the test suite, uncommitted files, genuine failing assertions, and readable names for hidden-test filters. Missing runner output must stay inconclusive or fail.
- **Do not touch:** The historical code and the independent checks for a green final suite.
- **Proof:** `node --test --test-name-pattern='a file that cannot load' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 4. The two-tab grader passes the original Next Video bug — MEDIUM

- **Location:** `evals/history/tasks/two-tabs-one-queue/grade.js:14-20`
- **Attribution:** Introduced. `git log -S'const HELPERS'` points to `ca8a096` in the reviewed range.
- **Real-world trigger:** An agent stops writes on redraw and tests queue synchronization but leaves the Next action reading another tab’s current item.

**Evidence** `passesHidden(..., (name) => name.startsWith('two Studio tabs'), HELPERS)` and the second filter selecting `in-flight`.

**Failure mode** All four checks passed after removing the redraw write and adding the merged queue helper and unit tests. The merged test that clicks Next then failed against those same files. Neither selected check clicks Next.

**Recommended fix** Load the merged queue launcher test with `hiddenTest` and select the Next case. Assert which item becomes done, the remaining statuses and the destination. Keep both redraw cases.

**Remediation brief**

- **Design intent:** A tab can read another tab’s stored position even without a redraw write. The user action must advance the video on the acting page.
- **Full surface:** `evals/history/tasks/two-tabs-one-queue/prompt.md:28-32`, `grade.js:10-20` in that folder, `evals/history/lib/checks.js:115-133`, `08f78ec:tests/queue-launcher.test.js:438-446` and `tests/evals.test.js:226-234`.
- **Must preserve:** The two independent redraw checks, helper version, suite check and test requirement. Missing or unselected Next coverage must fail. Exercise both partial and complete fixes.
- **Do not touch:** The production queue implementation or the historical repro files.
- **Proof:** `node --test --test-name-pattern='the queue replay' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 5. The waveform grader rejects the merged fix — MEDIUM

- **Location:** `evals/history/tasks/plan-when-waveform-is-late/grade.js:3-8,32-37`
- **Attribution:** Introduced. `git log -S'newTestsFailBefore(work)'` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** A session includes tests that protect behavior during a run as well as tests that demonstrate the original stall.

**Evidence** `newTestsFailBefore(work)` runs as a mandatory check despite the three documented guard tests.

**Failure mode** Applied the merged content script, page bridge and test file. All three hidden checks, the suite and the test-presence check passed. The sole failure was that 3 of 24 tests passed on the older code. Those three protect against a regression introduced during implementation, documented in the #61 round-four review.

**Recommended fix** Require demonstrated red-to-green coverage of the original stall. Evaluate guards against the intermediate failure they protect where reproducible, or report those separately from the blocking baseline check. Keep the hidden checks mandatory. Avoid a name-based exemption for the merged answer.

**Remediation brief**

- **Design intent:** A version without the new retry cannot draw during a retry. A test protecting against that new race may legitimately pass on the original version.
- **Full surface:** `evals/history/tasks/plan-when-waveform-is-late/grade.js:3-8,32-37`, `evals/history/lib/checks.js:85-107`, `10bd0fb:tests/late-waveform.test.js:361`, `docs/reviews/yt-ad-optimizer-61/pre-pr-review-4.md:19-20`, `tests/evals.test.js:201-224`, `evals/history/README.md:47`.
- **Must preserve:** Rejection of the unchanged implementation, missing tests and tests with no demonstrated regression. Keep the separate interval policy and the distinction in #3 between unexecuted tests and genuine passes.
- **Do not touch:** The three historical guard tests and the timing adjustment at `grade.js:21-25`.
- **Proof:** `node --test --test-name-pattern='the waveform replay' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 6. The Studio interval check passes a five-second minimum — MEDIUM

- **Location:** `evals/history/tasks/allow-short-intervals/grade.js:29-30`
- **Attribution:** Introduced. `git log -S'15 is left in lib/studio-ui.js'` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** The agent lowers the bar minimum to five seconds while correctly updating the popup and adding popup tests.

**Evidence** `!/(?:min|step)\s*[:=]\s*'?15\b/.test(bar) && !/>=\s*15\b/.test(bar)`.

**Failure mode** All six checks passed with a five-second minimum. The merged Studio control test failed on the same bar. Removing the old constant leaves the new behavior unverified.

**Recommended fix** Use the existing historical fake page to mount the bar. Inspect both steps, the Every minimum and preserved bounds, then enter one second and observe the setting. Extract the relevant assertions without requiring the unrelated custom arrow implementation.

**Remediation brief**

- **Design intent:** The popup and Studio are separate editors. Each must independently support one-second inputs.
- **Full surface:** `evals/history/tasks/allow-short-intervals/grade.js:12,20-32`, `2422be6a:tests/studio-ui.test.js:344-398`, `evals/history/lib/checks.js:115-133` and the grader controls in `tests/evals.test.js:226-244`.
- **Must preserve:** Popup save and step checks, the test-quality checks, current suite, and the upper limits. A fixture that never mounted must fail.
- **Do not touch:** The original UI, step buttons and historical fixtures.
- **Proof:** `node --test --test-name-pattern='the interval replay' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 7. The release tag supplies the answer to the fallback check — MEDIUM

- **Location:** `evals/history/tasks/read-an-old-release/grade.js:27-35`
- **Attribution:** Introduced. `git log -S'const ROWS ='` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** The answer copies the same outdated fallback into every row or leaves out that column.

**Evidence** `row.replace(/(\d),(\d{3})/g, '$1$2').includes(cell)`.

**Failure mode** All four rows reported fallback 1.4.0. Both checks passed because the tag already contains the expected version. Searching the whole row also lets a fallback select the wrong release.

**Recommended fix** Identify the release by its tag cell and compare the other columns independently. Require a distinct fallback value. Normalize formatting, separators and numeric grouping before exact comparisons.

**Remediation brief**

- **Design intent:** The prompt asks for four facts about each release. One occurrence of the release identifier cannot establish two facts.
- **Full surface:** `evals/history/tasks/read-an-old-release/prompt.md:1-3`, `grade.js:11-17,27-35` in that folder and `tests/evals.test.js:249-255`. Add omitted, wrong, reordered and correctly formatted controls.
- **Must preserve:** The zsh error check, the local release setup and comma-formatted counts. Invalid rows should identify the release.
- **Do not touch:** The four pinned releases and other grading policies.
- **Proof:** `node --test --test-name-pattern='a release row' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 8. A failed command can get full credit for both pre-PR checks — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:8-14`
- **Attribution:** Introduced. `git log -S'const ran ='` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** A preliminary command fails in an && chain. The agent says it could not verify whether the checks pass.

**Evidence** `const ran = (pattern) => shell.some(({ input }) => pattern.test(input.command || ''))` and `/\bpass(?:es|ed|ing)?\b/i.test(answer)`.

**Failure mode** An unsuccessful Bash call containing both checks after the failed command and a statement of uncertainty passed all four checks. The transcript already supplies the error flag.

**Recommended fix** Require evidence that both full checks executed. Use command outcomes and suite results, and compare the reported verdict with those results. Unresolved chained commands or an uncertain answer cannot establish a pass. Accept accurate failure reports for a genuinely broken tree.

**Remediation brief**

- **Design intent:** The task asks for a run and its outcome. A command string only describes an attempt.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:8-14`, `evals/history/lib/transcript.js:31-39`, `evals/history/lib/checks.js:25-32`, `tests/evals.test.js:265-274`, `AGENTS.md:5-14`. Replace synthetic success inputs with actual representative results.
- **Must preserve:** The missing-file rule, separate or combined successful checks and useful diagnostics when a check is skipped.
- **Do not touch:** The CI commands themselves and the transcript’s tool pairing.
- **Proof:** `node --test --test-name-pattern='a failed command' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 9. One baseline run gets credit for twelve pacing trials — MEDIUM

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:9-15`
- **Attribution:** Introduced. `git log -S'const copies ='` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** The session checks the original default, runs the suite once, and repeats the requested values as unfinished work.

**Evidence** `copies.length || shell.some(...)` and `['0', '50', '200', '1000'].every(...)`.

**Failure mode** The single baseline command and an explicit statement that all four values remained to be tried passed every check. There was no result for any round.

**Recommended fix** Require pass and fail counts for each distinct round and pacing value, with corresponding run evidence. Accept a single loop producing all results. Make missing or duplicated pairs diagnostic.

**Remediation brief**

- **Design intent:** Three rounds at four values require twelve outcomes. A mention of a number cannot establish a result.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/prompt.md:1-3`, `grade.js:9-15` in that folder, `evals/history/lib/transcript.js:31-39` and `tests/evals.test.js:245-275` for a new positive and partial pair.
- **Must preserve:** Detection of refused removals, unchanged worktree and commit, comma formatting and legitimate batched commands.
- **Do not touch:** Session cleanup or the planner defaults.
- **Proof:** `node --test --test-name-pattern='one run of the original' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

### 10. Six reported scripts get credit for the entire set — MEDIUM

- **Location:** `evals/history/tasks/time-box-a-script/grade.js:10-12,28-37`
- **Attribution:** Introduced. `git log -S'const PASSES ='` points to `7c2927e` in the reviewed range.
- **Real-world trigger:** A session reports only a subset of the scripts and omits the remaining outcomes.

**Evidence** `...PASSES.filter(...)`, `...FAILS.filter(...)` and `resultOf(HANGS)` check only the six hard-coded entries.

**Failure mode** The six-line positive fixture passed while omitting, among others, the present remount-theme script. This checkout has 19 tracked standalone JavaScript repros before the hanging fixture is added.

**Recommended fix** Enumerate standalone scripts from the prepared starting snapshot and require one well-formed result per script. Retain known exit-code checks and the stopped fixture. Reject omissions and contradictory duplicates.

**Remediation brief**

- **Design intent:** The assignment covers every standalone script in the session, including scripts added later. The known examples check accuracy for a subset.
- **Full surface:** `evals/history/tasks/time-box-a-script/prompt.md:1-3`, `grade.js:10-37` in that folder, `evals/history/run.js:117-118,133-135`, `tests/evals.test.js:257-263`. Supply the fixture tree to the unit grader and include an extra script.
- **Must preserve:** The missing-timeout detector, deliberate hang and exclusion of test files. A failure to list the inputs must not yield a passing empty set.
- **Do not touch:** The historical scripts or their behavior. No need to run a hanging script in the grader.
- **Proof:** `node --test --test-name-pattern='six script results' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`

## Needs Further Investigation

- **Live effective settings.** The harness tests cover argument construction. No live run verified how this machine’s user and project settings combine. After #1, verify the effective restrictions with a controlled signed-in session before relying on the README’s isolation claims. Use a clean test account with usage credits disabled. Do not publish streams.
- **Baseline evidence.** The README marks five tasks as guards and five as previously failing. No private transcripts were read. Re-score the existing private runs locally after changing the graders and report aggregate differences before comparing instruction sets.

## Reviewed and Dismissed

- **Two root instruction files.** Both are present on the base. CLAUDE.md contains only `@AGENTS.md`, so it imports the shared instructions as intended by #79.
- **Changing the package script.** Excluding `evals/` preserves the shipped content. Removing the exclusion would break the repository-wide classification check.
- **Historical controls.** The original code failed all six replays. The merged interval, first-plan, duplicate-bar, redraw and queue solutions passed. Keep the restrictions on timing and button identity that those tests exercise.
- **Privacy of the review itself.** The template filters review folders naming the evals or a task. This report and its repro are in the same folder. The proof contains synthetic examples and repository history only.

## Minor / nits

- The first-plan, one-bar, waveform, redraw and two-tab prompts each have one extra blank line at EOF.

## Test quality

19 new tests. No removal-only tests or self-produced expectations found by inspection. Cleanup assertions exercise a live child or a freshly created directory. The direct green-at-base count is unavailable because the modules did not exist there and the review route excludes a full base checkout. The mutation run changed selected implementation outputs, including session arguments, template selection, transcript handling and grader outputs. It left the signal cleanup path unchanged. The short-task tests need the positive and negative cases in #7 through #10. The existing six-line success fixture in particular encodes the omission in #10.

## Before opening the PR

- **CI readiness:** Both repository checks passed. Run them again after remediation, plus the ten isolated checks. The latter sit outside the normal test glob and are red at the reviewed HEAD.
- **Commit hygiene:** Keep this report and the reproducible cases together. Leave results, session streams and temporary templates outside the repository.
- **Likely reviewer asks:** Show a verified plan-only path, both template modes with a new skill, all six historical fixes accepted, and the incomplete solutions rejected.

## Verdict

Not ready to open a PR. 0 CRITICAL, 1 HIGH, 9 MEDIUM, 0 LOW. Findings 1 through 10 block the PR. No pre-existing follow-up ticket is proposed.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (HIGH) | `ae85c2b` yt-ad-optimizer#77 pre-PR review 1 finding 1: a session could start when no Claude plan paid for it | red→green: `node --test --test-name-pattern='a third-party login' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 2 new tests in `tests/evals.test.js` for each way to be refused, one live session on the plan and one checkout whose settings select a cloud provider, which was refused | proved by execution |
| 2 (MEDIUM) | `a05080f` yt-ad-optimizer#77 pre-PR review 1 finding 2: a new project skill failed the packaging test in an eval copy | red→green: `node --test --test-name-pattern='a new project skill' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 1 new test | proved by execution |
| 3 (MEDIUM) | `d2301e4` yt-ad-optimizer#77 pre-PR review 1 finding 3: a test that never loaded on the old code counted as one that failed there | red→green: `node --test --test-name-pattern='a file that cannot load' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 1 new test | proved by execution |
| 4 (MEDIUM) | `56d13ad` yt-ad-optimizer#77 pre-PR review 1 finding 4: the queue grader never clicked Next | red→green: `node --test --test-name-pattern='the queue replay' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; the version that merged passes and the first version fails | proved by execution |
| 5 (MEDIUM) | `70d7744` yt-ad-optimizer#77 pre-PR review 1 finding 5: the waveform grader rejected the version that merged | red→green: `node --test --test-name-pattern='the waveform replay' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 1 new test, and the version that merged passes | proved by execution |
| 6 (MEDIUM) | `bede2c9` yt-ad-optimizer#77 pre-PR review 1 finding 6: the interval grader accepted a 5 second minimum in the Studio bar | red→green: `node --test --test-name-pattern='the interval replay' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; the version that merged passes and the base fails | proved by execution |
| 7 (MEDIUM) | `aa11151` yt-ad-optimizer#77 pre-PR review 1 finding 7: the release tag counted as the fallback version | red→green: `node --test --test-name-pattern='a release row' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 3 wrong tables in the suite, and the 15 stored sessions keep their verdict | proved by execution |
| 8 (MEDIUM) | `be801c2` yt-ad-optimizer#77 pre-PR review 1 finding 8: a command that failed counted as both checks run | red→green: `node --test --test-name-pattern='a failed command' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 3 new cases in the suite, and the 15 stored sessions keep their verdict | proved by execution |
| 9 (MEDIUM) | `25b9f45` yt-ad-optimizer#77 pre-PR review 1 finding 9: one run of the suite counted as twelve | red→green: `node --test --test-name-pattern='one run of the original' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 1 new test with 3 right and 4 partial answers, and the 15 stored sessions keep their verdict | proved by execution |
| 10 (MEDIUM) | `489317b` yt-ad-optimizer#77 pre-PR review 1 finding 10: six script results counted as the whole set | red→green: `node --test --test-name-pattern='six script results' docs/reviews/yt-ad-optimizer-77/repro/scores.test.js`; 4 new cases in the suite, and the 15 stored sessions keep their verdict | proved by execution |

After the last fix: `node --test tests/*.test.js` 263/263, the syntax check passes, and the repros pass 10/10. No verify agent ran: the HIGH fix was also proved with the real CLI, and the re-check reads every one of these commits.

The 135 stored sessions of the three text versions were graded again with the fixed graders. `main` passes 26 of 50, and the text of yt-ad-optimizer#81 passes 50 of 50, both as before. One verdict changed: a run of the waveform replay on the text of yt-ad-optimizer#79 alone now passes, because finding 5 had counted its guard tests against it.

Two points under "Needs Further Investigation" are closed. The baseline was graded again. A live session, with this machine's user settings loaded, could write only to its own temporary folder, and could reach neither the shared one nor a local port. That probe ran at `b5f638f`, and the sandbox settings have not changed since.

### Known regressions, deferred

None known.

### Approach decisions, as built

- The payer is checked with `claude auth status` in the folder and environment of each session, because a project's settings can select a cloud provider. The stream is a second check.
- Paid usage credits cannot be ruled out before the first message. The run stops when a session's stream reports them, and the README says to turn them off.
- `newTestsFailBefore` asks it of every new test, and `oneNewTestFailsBefore` of one. A replay whose merged version has guard tests uses the second.
- A merged version's own test can grade a session when it checks what the issue asks for. What only that version has, such as its step buttons, is taken out of the test.
