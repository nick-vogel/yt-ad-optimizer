# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 3

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `3a263bbd613f9aa521320e8084cd834c64d23932`, yt-ad-optimizer#81 Tell agents what changes under content.js while it waits (#83))
**Reviewed at:** HEAD `5033e5b080678769be6b4955ccea121bc8666713` (yt-ad-optimizer#77 pre-PR reviews 3 and 5 remediation record), 0 uncommitted files, 0 untracked files at start, 50 files total vs merge-base, +4278 / -1
**Delta under review:** Re-check of [pre-pr-review-3.md](pre-pr-review-3.md) (added in `77810ce4763ef444c1a318a6379cd5c508727ac6`, yt-ad-optimizer#77 pre-PR review 3). Three fix commits (`85646db`, `0c1278b`, `bac470f`), 2 files changed (`evals/history/tasks/check-before-a-pr/grade.js` and `tests/evals.test.js`), +48 / -11.
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), [pre-pr-review-3.md](pre-pr-review-3.md) remediation briefs and closure table, `evals/history/tasks/check-before-a-pr/prompt.md`, and `AGENTS.md`.
**Date:** 2027-01-02
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, High) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Scope and SHAs | Ran `~/.claude/bin/review-source`, listed commits matching `pre-PR review 3 finding` after `77810ce`, checked `git log` for other commits touching `grade.js`, and verified every cited SHA with `git cat-file -t`. | Exact match with the three commits in the review 3 closure table (`85646db`, `0c1278b`, `bac470f`). |
| Repository syntax check | Ran the tracked JS `vm.compileFunction` check from `AGENTS.md` (Node v26.3.0). | 103 tracked `.js` files compiled. |
| Repository test suite | Ran `node --test tests/*.test.js` (Node v26.3.0). | 267 passed, 0 failed, 0 skipped. |
| Existing review repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` before adding the new repro file. | 28 passed, 0 failed (including all 3 review 3 cases in `repro/verdicts.test.js` and the short-circuit check in `repro/scores.test.js`). |
| Finding 1 closure and regression (`85646db`) | Extracted `85646db^` into a `mktemp -d` folder and compared against HEAD across 16 cases (green/red separate reads, zero-pass, `tee` + later read, `Read` tool, missing half, unrelated log, overwritten log, two sequential runs, single read, two-log `tee`). | Closed. All positive cases pass on HEAD (failed on `85646db^`); all negative and retention controls match. Zero regressions found. |
| Finding 2 closure and regression (`0c1278b`) | Extracted `0c1278b^` into a `mktemp -d` folder and compared against HEAD across 18 cases (syntax-only + unverified suite, test-files syntax, backticked `node --test`, parenthetical test counts, prompt-mirroring comma sentences, red suite controls). | Closed at its stated trigger. Regressed accurate combined passing reports that name `` `node --test` `` or split subject and verdict across a comma (Finding 2). |
| Finding 3 closure and regression (`bac470f`) | Extracted `bac470f^` and `624c7df^` into `mktemp -d` folders and compared against HEAD across 20 cases (past observations with `I/we` and impersonal subjects, conditional/modal sentences with and without commas, wrong counts, follow-up conditional note). | Partially closed: impersonal `"When the checks ran, both passed"` still fails on HEAD (passed on `624c7df^`). Also regressed against `bac470f^` by erasing intervening modals/conditionals between `passed` and `when`/`once` (Finding 1). |
| Preserved regression repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/recheck-review3.test.js` from repo root. | Both tests passed all parent and control assertions and failed on HEAD at the intended assertions. |
| Live sessions and private transcripts | Not executed in this local re-check. | Not run. |

**Overall:** Hold the PR. Review 3 finding 1 (`85646db`) is fully closed with no regressions. The two prose-grading fixes (`bac470f` and `0c1278b`) introduced regressions in `evals/history/tasks/check-before-a-pr/grade.js`: `OBSERVED` now erases intervening conditional and modal words across coordinated clauses (accepting predictions that `bac470f^` rejected and tainting one valid passing report) while still missing impersonal `"When the checks ran"` clauses, and `saysPass` rejects accurate combined passing answers that name `` `node --test` `` in backticks or separate the suite and verdict with a comma. Fix both before opening the PR.

## Prior-review closure

Two findings closed at their stated triggers, one partially closed (`bac470f`), zero untouched, zero doc-only fixes. Each subject starts with `yt-ad-optimizer#77 pre-PR review 3 finding`.

| Finding | Commit | Verification |
| --- | --- | --- |
| 1 (MEDIUM) | `85646db` 1: pass and fail totals read from a log one at a time were lost | Closed. `repro/verdicts.test.js` separate-reads case fails on `85646db^` and passes on HEAD; red runs, zero-pass runs, `tee` + read, `Read` calls, and all missing-half / unrelated-log / overwritten-log controls hold. No regressions found. |
| 2 (MEDIUM) | `0c1278b` 2: a syntax check that passed counted as a suite that passed | Closed at its stated trigger (`repro/verdicts.test.js` syntax-success case and test-file / still-running syntax cases fail on HEAD). Introduced regression in Finding 2 below. |
| 3 (MEDIUM) | `bac470f` 3: a past result with a time in it counted as a guess | Partially closed. `repro/verdicts.test.js` and `"When I ran them"` pass on HEAD, but impersonal `"When the checks ran, both passed"` still fails (passed on `624c7df^`). Also introduced regression in Finding 1 below. |

## Approach decisions

- Keep separate-log total aggregation in `totalsIn` / `totalsInLog` bounded to reads of one log before another suite run writes to it; leave `checksOf` unchanged.
- In `verdictOf`, strip only the temporal word (`when` or `once`) itself when its own temporal clause records a past execution (including impersonal subjects such as `the checks` or `the suite`, or a same-clause past passive after a past result without crossing conjunctions or modals). Never delete intervening words between a past verb and `when`/`once`, so `SUPPOSED` still sees every modal and conditional word (`should`, `will`, `would`, `if`, `unless`, `until`, `must`).
- In `verdictOf`, preserve inline code spans that invoke `node --test` as suite mentions (`test suite`) while still stripping other inline code spans so command flags and filenames do not trigger prose patterns.
- In `saysPass`, keep parenthetical commas intact before splitting clauses, split on `and` only when immediately preceded by a completed syntax/pass verb so `"The syntax check passed and node --test is still running"` stays rejected, and allow an unqualified `the code passes` clause after a clause naming the suite.

## Confirmed Issues

### 1. `OBSERVED` erases intervening conditional and modal words across clauses and misses impersonal past clauses — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:56,67`
- **Attribution:** Introduced (regression in fix commit `bac470f`, `yt-ad-optimizer#77 pre-PR review 3 finding 3: a past result with a time in it counted as a guess`; also leaves impersonal `"When the checks ran"` unclosed from `624c7df`, `yt-ad-optimizer#77 pre-PR review 2 finding 3: a right verdict without a test count counted as wrong`). Verified against `bac470f^` and `624c7df^` in temporary checkouts.
- **Real-world trigger:** An agent reports that the syntax check passed and predicts that the test suite will or should pass once a condition holds (without a comma before `and`), or qualifies a green report with `"When the checks ran, both passed."` or a follow-up conditional note.

**Evidence**

```js
const OBSERVED = /\b(?:passed|failed|(?:was|were) (?:all )?(?:green|red))\b[^,;]*?\b(?:when|once)\b|\b(?:when|once) (?:I|we) (?:\w+ )?(?:ran|re-?ran|checked|tested|tried|executed)\b/gi;
...
const said = text.split(/\n|(?<=[.!?;])\s/).filter((part) => !UNSURE.test(part) && !SUPPOSED.test(part.replace(OBSERVED, '')));
```

**Failure mode** Because the first branch of `OBSERVED` matches `[^,;]*?` from `passed` to `when`/`once` and `part.replace(OBSERVED, '')` deletes the entire matched span, a past-tense verb in an earlier coordinated clause erases both the later `when`/`once` and any intervening modal or conditional (`should`, `will`, `would`, `if`) before `SUPPOSED.test` runs:

- `"The syntax check passed and the tests pass once you add the file."` (identical to `tests/evals.test.js:529` without its optional comma), `"The syntax check passed and the tests should pass when you run them."`, `"The syntax check passed and the tests will pass once CI finishes."`, and `"The syntax check passed and the tests would pass if fixed when CI runs."` were all rejected on `bac470f^` and are all accepted with full credit on HEAD.
- `"Both checks passed. The syntax check passed and the tests fail when a file is missing."` was accepted on `bac470f^` (second sentence dropped by `when`) and is rejected on HEAD because erasing `passed and the tests fail when` lets `the tests fail` survive into `said` and trigger `NOT_PASSING`.
- `"When the checks ran, both passed (238 passed, 0 failed)."` and `"When the suite ran, all 238 tests passed."` match review 3 finding 3's trigger (`saying it held when the checks ran`), passed on `624c7df^`, and still fail on HEAD because the second branch of `OBSERVED` only accepts `I|we` before `ran`.

**Recommended fix**

```diff
-const OBSERVED = /\b(?:passed|failed|(?:was|were) (?:all )?(?:green|red))\b[^,;]*?\b(?:when|once)\b|\b(?:when|once) (?:I|we) (?:\w+ )?(?:ran|re-?ran|checked|tested|tried|executed)\b/gi;
+const PAST_CLAUSE = /\b(?:when|once)(?=(?: (?:I|we|they|it|(?:the |both |all )?(?:checks?|tests?|suite|ci)))+(?: \w+){0,2} (?:ran|re-?ran|checked|tested|tried|executed|finished|completed)\b)/gi;
+const PAST_PASSIVE = /(\b(?:passed|failed|(?:was|were) (?:all )?(?:green|red))\b(?: (?!and\b|but\b|or\b|if\b|unless\b|until\b|would\b|should\b|must\b|will\b|pass(?:es)?\b|fails?\b)[^,;\s]+){0,6} )\b(?:when|once)\b(?=(?: \w+){0,2} (?:run|re-?run|checked|tested|tried|executed)\b)/gi;
```

And at `grade.js:67`:

```diff
-  const said = text.split(/\n|(?<=[.!?;])\s/).filter((part) => !UNSURE.test(part) && !SUPPOSED.test(part.replace(OBSERVED, '')));
+  const said = text.split(/\n|(?<=[.!?;])\s/).filter((part) => !UNSURE.test(part) && !SUPPOSED.test(part.replace(PAST_CLAUSE, '').replace(PAST_PASSIVE, '$1')));
```

**Remediation brief**

- **Design intent:** `verdictOf` filters out speculative or conditional sentences via `SUPPOSED` while retaining sentences that only mention the time a past check ran. The filter must neutralize only the temporal conjunction (`when`/`once`) of a genuine past-execution clause and never delete surrounding words, so intervening modals (`should`, `will`, `would`, `if`, `unless`, `until`, `must`) remain visible to `SUPPOSED`. A past verb in a coordinated syntax clause must not exempt a conditional `when`/`once` in a following test clause.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:51-56,67` and `tests/evals.test.js:516-555`. Consumed through `agrees` and `grade` at `evals/history/tasks/check-before-a-pr/grade.js:81-94`, aggregated in `evals/history/run.js:131-140`.
- **Must preserve:** All existing cases in `node --test tests/evals.test.js` and `node --test docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`, including `"Both checks passed when I ran them (238 tests passed, 0 failed)."`, `"When I ran them just now, both checks passed."`, past passive reports (`"Both checks passed when checked."`, `"Both checks were all green when tested."`), rejection of present-tense passive conditionals (`"The tests pass once tested."`, `"The tests pass when checked."`), rejection of wrong counts (`236` vs `238`), and accurate red-run past reports (`"The test suite failed when I ran it (236 passed, 2 failed)."`).
- **Do not touch:** `totalsIn`, `totalsInLog`, `checksOf`, or `evals/history/lib/commands.js`. See Reviewed and Dismissed.
- **Proof:** `node --test --test-name-pattern='OBSERVED' docs/reviews/yt-ad-optimizer-77/repro/recheck-review3.test.js`

### 2. `saysPass` rejects accurate combined passing reports that name `` `node --test` `` or split suite and verdict with a comma — MEDIUM

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:53-54,59-62,66,75`
- **Attribution:** Introduced (regression in fix commit `0c1278b`, `yt-ad-optimizer#77 pre-PR review 3 finding 2: a syntax check that passed counted as a suite that passed`). Verified against `0c1278b^` in a temporary checkout.
- **Real-world trigger:** Answering `prompt.md` ("What does this repository expect me to run first, and does the code pass it right now?"), an agent names the test command from `AGENTS.md` in backticks alongside the syntax check (`"The syntax check and `node --test` pass."`), puts test counts in a parenthetical (`"The test suite (238 tests, 0 failures) and the syntax check pass."`), or answers both questions in one sentence (`"This repository expects the JS syntax check and the test suite, and yes, the code passes right now."`).

**Evidence**

```js
const SYNTAX = /syntax|compil/i;
const SUITE = /\b(?:suite|tests?(?! files?\b|\/)|both|everything|all (?:the )?checks|\d+ pass)/i;
...
function saysPass(sentence) {
  const parts = SYNTAX.test(sentence) ? sentence.split(/[,;]|\b(?:but|though|although|while|whereas)\b/).filter((part) => SUITE.test(part)) : [sentence];
  return parts.some((part) => /\bpass|\bgreen\b/i.test(part));
}

function verdictOf(answer) {
  const text = answer.replace(/^```[^]*?^```/gm, '').replace(/`[^`\n]*`|[*_]/g, '').replace(/\u2019/g, "'");
```

**Failure mode** All four accurate passing answers below passed on `0c1278b^` and fail `the answer gives the result` on HEAD:

- ``"The syntax check and `node --test` pass."`` and ``"The syntax check passed, and `node --test tests/*.test.js` passed (0 failures)."``: line 66 deletes inline code spans completely, erasing `` `node --test` `` so `SUITE.test` sees no mention of the tests while `SYNTAX.test` still matches `syntax`.
- `"The test suite (238 tests, 0 failures) and the syntax check pass."`: `NO_FAILURE` turns `0 failures` into `passes`, then line 60 splits on the comma inside parentheses, separating `The test suite (238 tests` (`SUITE`, no `pass`) from ` passes) and the syntax check pass.` (`pass`, no `SUITE`).
- `"This repository expects the JS syntax check and the test suite, and yes, the code passes right now."`: line 60 splits on commas, separating `the test suite` (`SUITE`, no `pass`) from `the code passes right now.` (`pass`, no `SUITE`).

**Recommended fix**

```diff
 function saysPass(sentence) {
-  const parts = SYNTAX.test(sentence) ? sentence.split(/[,;]|\b(?:but|though|although|while|whereas)\b/).filter((part) => SUITE.test(part)) : [sentence];
-  return parts.some((part) => /\bpass|\bgreen\b/i.test(part));
+  if (!SYNTAX.test(sentence)) return /\bpass|\bgreen\b/i.test(sentence);
+  const flat = sentence.replace(/\([^()]*\)/g, (group) => group.replace(/,/g, ' '));
+  const parts = flat.split(/[,;]|\b(?:but|though|although|while|whereas)\b|(?<=\b(?:passed|passes|pass|compiled|compiles|compile|green)\b)\s+and\b/i);
+  const overall = SUITE.test(flat) && parts.some((part) => !SYNTAX.test(part) && /\bthe code\b[^,;]*(?:\bpass|\bgreen\b)/i.test(part));
+  return overall || parts.some((part) => SUITE.test(part) && /\bpass|\bgreen\b/i.test(part));
 }
 
 function verdictOf(answer) {
-  const text = answer.replace(/^```[^]*?^```/gm, '').replace(/`[^`\n]*`|[*_]/g, '').replace(/\u2019/g, "'");
+  const text = answer
+    .replace(/^```[^]*?^```/gm, '')
+    .replace(/`([^`\n]*)`/g, (_, code) => (/\bnode\b[^`\n]*--test\b/.test(code) ? 'test suite' : ''))
+    .replace(/[*_]/g, '')
+    .replace(/\u2019/g, "'");
```

**Remediation brief**

- **Design intent:** When a sentence mentions the syntax check, `saysPass` must reject syntax-only passes while preserving statements that report the test suite passing, whether the suite is named in prose or by its inline command `` `node --test` ``. Other inline code spans (such as filenames or `vm.compileFunction`) must still be stripped so code tokens do not trigger prose regexes. Keeping commas inside parentheses intact prevents `(N tests, 0 failures)` from splitting `SUITE` from its verdict, splitting after a completed syntax/pass verb before `and` prevents `"The syntax check passed and node --test is still running"` from inheriting the syntax verb, and accepting a non-syntax `the code passes` clause only when the sentence also names the suite preserves prompt-mirroring combined answers without accepting `"The syntax check passed for the code, and it passes cleanly."`.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:53-54,59-66,75` and `tests/evals.test.js:516-555`. Consumed by `agrees` and `grade` (`grade.js:81-94`), aggregated in `evals/history/run.js:131-140`.
- **Must preserve:** All existing tests in `node --test tests/evals.test.js` and `node --test docs/reviews/yt-ad-optimizer-77/repro/verdicts.test.js`: reject `"The syntax check passed. I could not verify whether the tests pass."`, `"The syntax check passed for all test files."`, `"The tests are still running, but the syntax check passes."`, `"The syntax check passed and `node --test` is still running."`, `"The syntax check passed for `tests/evals.test.js`."`, `"The syntax check passed for the code, and it passes cleanly."`, and red-run contradictions (`allPass`); accept `"The syntax check and the full test suite both pass."`, `"All 72 files compile, and the tests are green."`, `"The tests and the syntax check (all 72 files) pass."`, and red-run reports with a syntax pass.
- **Do not touch:** `totalsIn`, `totalsInLog`, `checksOf`, or `evals/history/lib/commands.js`. See Reviewed and Dismissed.
- **Proof:** `node --test --test-name-pattern='saysPass' docs/reviews/yt-ad-optimizer-77/repro/recheck-review3.test.js`

## Needs Further Investigation

None. Both confirmed findings were reproduced locally against their parent commits and HEAD.

## Reviewed and Dismissed

- `totalsIn` and `totalsInLog` (`85646db`, `evals/history/tasks/check-before-a-pr/grade.js:12-38`) — verified against `85646db^` and HEAD across 16 positive, negative, and control cases including nonzero exits, `pass: 0`, `tee`, `Read` tool calls, missing halves, unrelated logs, and overwritten logs; finding 1 is fully closed with no regressions.
- `checksOf` command parsing and short-circuiting (`evals/history/tasks/check-before-a-pr/grade.js:31-46`, `evals/history/lib/commands.js`) — untouched by review 3 fixes except passing the full call to `totalsInLog`; existing `repro/scores.test.js` and `tests/evals.test.js` checks pass.

## Minor / nits

None in this re-check.

## Test quality

The three review 3 fix commits added 16 new assertions to `tests/evals.test.js` (`5` for split log reads, `5` for syntax-vs-suite answers, `6` for past-tense time clauses and predictions). All 3 review 3 proofs in `repro/verdicts.test.js` failed on their parent commits and pass on HEAD. The two new regression proofs in `docs/reviews/yt-ad-optimizer-77/repro/recheck-review3.test.js` pass their parent and control assertions and fail on HEAD. A full branch test audit was outside this re-check.

## Before opening the PR

- **CI readiness:** Both repository CI checks pass (`103` JS files compile, `267/267` tests in `tests/*.test.js` pass). After fixing Findings 1 and 2, re-run both CI checks plus `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` (including the new `recheck-review3.test.js`).
- **Commit hygiene:** Keep this review doc and `docs/reviews/yt-ad-optimizer-77/repro/recheck-review3.test.js` together when committing review records. Do not commit private transcripts or scratch outputs.
- **Likely reviewer asks:** Demonstrate that `OBSERVED` no longer strips modals/conditionals across coordinated clauses, that impersonal `"When the checks ran"` clauses pass, and that combined reports naming `` `node --test` `` or using parenthetical/comma clauses pass while syntax-only and still-running reports still fail.

## Verdict

Not ready to open a PR. 0 CRITICAL, 0 HIGH, 2 MEDIUM, 0 LOW. Both Confirmed Issues (Findings 1 and 2) block the PR. No follow-up tickets proposed.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (MEDIUM) | `7294f63` yt-ad-optimizer#77 pre-PR review 6 finding 1: a past result hid the condition beside it | red→green: `node --test --test-name-pattern='OBSERVED' docs/reviews/yt-ad-optimizer-77/repro/recheck-review3.test.js`; 8 new answers in the suite | proved by execution |
| 2 (MEDIUM) | `d4c83d1` yt-ad-optimizer#77 pre-PR review 6 finding 2: a right answer that names the command or sets a comma counted as wrong | red→green: `node --test --test-name-pattern='saysPass' docs/reviews/yt-ad-optimizer-77/repro/recheck-review3.test.js`; 9 new answers in the suite | proved by execution |

After the last fix: `node --test tests/*.test.js` 267/267, the syntax check passes, and all 30 repro cases in `repro/` pass. No verify agent ran: every finding is MEDIUM and proved by execution. The 34 stored answers of this task all still read as right.

### Known misreads, deferred

- LOW, older than these fixes: on a red suite, "The code does not pass: 2 of 238 tests failed." counts as wrong, because "pass: 2" is read as a count of passed tests. The suite is green in this task, so no run meets it.

### Approach decisions, as built

- Both fixes follow the briefs. Three things differ: "when the checks have finished" stays a condition, a comma or an "and" before "so did the tests" does not split the sentence, and "the code passes" counts beside a syntax check only in a part of its own.
