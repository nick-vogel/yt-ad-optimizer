# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 6

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `3a263bbd613f9aa521320e8084cd834c64d23932`, yt-ad-optimizer#81 Tell agents what changes under content.js while it waits (#83))
**Reviewed at:** HEAD `7724a671ca9e0567744fe263da5f93cf65f24b37` (yt-ad-optimizer#77 pre-PR review 6 remediation record), 0 uncommitted files, 0 untracked files at start, 52 files total vs merge-base, +4593 / -1
**Delta under review:** Re-check of [pre-pr-review-6.md](pre-pr-review-6.md) (added in `21c19212b97ad2cb50f9c7e943158e96caaa2330`, yt-ad-optimizer#77 pre-PR review 6 (re-check of review 3)). Two fix commits (`7294f63`, `d4c83d1`), 2 files changed (`evals/history/tasks/check-before-a-pr/grade.js` and `tests/evals.test.js`), +31 / -7.
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), [pre-pr-review-6.md](pre-pr-review-6.md) remediation briefs and closure table, `evals/history/tasks/check-before-a-pr/prompt.md`, and `AGENTS.md`.
**Date:** 2027-01-02
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, High) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Scope and SHAs | Ran `~/.claude/bin/review-source`, listed commits matching `pre-PR review 6 finding` after `21c1921`, inspected all commits since `21c1921`, and verified every cited SHA with `git cat-file -t`. | Exact match with the two commits in the review 6 closure table (`7294f63`, `d4c83d1`), followed by the remediation record (`7724a67`). |
| Repository syntax check | Ran the tracked JS `vm.compileFunction` check from `AGENTS.md` (Node v26.3.0). | 104 tracked `.js` files compiled. |
| Repository test suite | Ran `node --test tests/*.test.js` (Node v26.3.0). | 267 passed, 0 failed, 0 skipped. |
| Existing review repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` (Node v26.3.0). | 30 passed, 0 failed (including both review 6 proofs in `repro/recheck-review3.test.js`). |
| Finding 1 closure and regression (`7294f63`) | Extracted `7294f63^` and `7294f63` into a `mktemp -d` folder and compared against HEAD across 39 green and red cases (all review 6 triggers, conditionals/modals, impersonal past clauses, past passives, present-perfect conditionals, wrong counts, and narrower past phrasings). | Closed. All review 6 repros and new tests pass on HEAD (5 of 8 new assertions fail on `7294f63^`; 3 are guard controls). No blocking or material regressions. |
| Finding 2 closure and regression (`d4c83d1`) | Extracted `d4c83d1^` into a `mktemp -d` folder and compared against HEAD across 42 green and red cases (backticked `node --test`, parenthetical counts, comma clauses, `and so`, `too`/`as well`, modified `passed ... and`, still-running controls, and red-suite multi-line reports). | Closed at all stated triggers (5 of 9 new assertions fail on `d4c83d1^`; 4 are guard controls). Found 2 narrow LOW regressions vs `d4c83d1^` (Findings 1 and 2 below). |
| Recommended-diff audit | Applied both LOW recommended diffs to a temp copy of `grade.js` in `mktemp -d` and ran all 42 green/red differential cases plus standalone proof commands against HEAD. | Both proof commands fail on HEAD as expected; patched copy passes 42/42 cases. |
| Live sessions and private transcripts | Not executed in this local re-check. | Not run. |

**Overall:** Ready to open a PR with follow-ups. Both MEDIUM findings from review 6 (`7294f63` and `d4c83d1`) are closed, all 267 unit tests and all 30 preserved repros pass, and the syntax check passes across 104 files. Fix commit `d4c83d1` introduced two narrow LOW regressions on rare answer phrasings and multi-line red-suite summaries that do not block the PR and are better tracked as follow-ups rather than starting a fourth rewrite of the prose regexes.

## Prior-review closure

Both review 6 findings are closed, zero partially closed, zero untouched, zero doc-only fixes. Each subject starts with `yt-ad-optimizer#77 pre-PR review 6 finding`.

| Finding | Commit | Verification |
| --- | --- | --- |
| 1 (MEDIUM) | `7294f63` 1: a past result hid the condition beside it | Closed. `repro/recheck-review3.test.js` (`OBSERVED`) passes on HEAD; all four conditional/modal coordinated sentences stay rejected, the follow-up conditional note passes, impersonal `"When the checks ran"` and `"When the suite ran"` pass, and present-perfect `"when the checks have finished"` stays rejected. No material regressions. |
| 2 (MEDIUM) | `d4c83d1` 2: a right answer that names the command or sets a comma counted as wrong | Closed. `repro/recheck-review3.test.js` (`saysPass`) passes on HEAD; backticked `` `node --test` ``, parenthetical counts, comma-separated prompt-mirroring sentences, and `and so did/does` answers all pass while all syntax-only and still-running controls stay rejected. Introduced two narrow LOW regressions (Findings 1 and 2 below). |

## Approach decisions

- Keep separate-log total aggregation in `totalsIn` / `totalsInLog` bounded to reads of one log before another suite run writes to it; leave `checksOf` unchanged.
- In `verdictOf`, strip only the temporal word (`when` or `once`) via `RAN_THEN` and `PASSED_THEN` without deleting intervening words, and keep present-perfect clauses (`have`/`has`/`had` + participle) treated as conditions.
- In `verdictOf`, map inline code spans running `node ... --test` to `'the test suite'` while stripping other inline code spans. If `allPass` is adjusted in a follow-up, exempt numeric pass counts (`236 passed`) from triggering `suite.*pass` so multi-line red-suite reports stay accepted.
- In `saysPass`, keep parenthetical commas and semicolons intact before splitting clauses, allow a non-syntax `the code` clause only when the sentence also names the suite, and treat any further clause-splitting refinement as follow-up work rather than another blocking rewrite of this regex layer.

## Confirmed Issues

### 1. `saysPass` splits elliptical `too`/`as well` passing clauses and leaves consequential `, and so` clauses joined — LOW

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:64`
- **Attribution:** Introduced (regression in fix commit `d4c83d1`, `yt-ad-optimizer#77 pre-PR review 6 finding 2: a right answer that names the command or sets a comma counted as wrong`). Verified by running identical inputs on `d4c83d1^` in a temporary folder and on HEAD.
- **Real-world trigger:** Narrow user path (capped at LOW): on a green run, an agent answers `prompt.md` with an elliptical `"The syntax check passed and the tests did too."` / `"as well"` sentence without mentioning test counts or repeating a pass verb elsewhere (0 of 34 stored answers hit this). The converse false-positive side (`"The syntax check passed for all files and `node --test` is still running."` or `"The syntax check passed, and so only the tests remain."`) only affects grading if the agent already ran `node --test` to completion (so `result` is non-null) and then falsely reported the suite as still running or unrun in that exact wording.

**Evidence**

```js
function saysPass(sentence) {
  if (!SYNTAX.test(sentence)) return PASSES.test(sentence);
  const whole = sentence.replace(/\([^()]*\)/g, (aside) => aside.replace(/[,;]/g, ' '));
  const parts = whole.split(/[,;](?! and so\b)|\b(?:but|though|although|while|whereas)\b|(?<=\b(?:pass(?:ed|es)?|compiled?|compiles|green)) and\b(?! so\b)/i);
  const named = SUITE.test(whole);
  return parts.some((part) => PASSES.test(part) && (SUITE.test(part) || (named && !SYNTAX.test(part) && /\bthe code\b/i.test(part))));
}
```

**Failure mode** Comparing `d4c83d1^` against HEAD on a green suite (`238 passed, 0 failed`):

- `"The syntax check passed and the tests did too."`, `"The syntax check passes and the full suite does too."`, `"The syntax check is green and the tests are too."`, and `"The syntax check passed and the tests as well."` all passed on `d4c83d1^` and all fail `the answer gives the result` on HEAD because `saysPass` splits on `passed/passes/green and` and only exempts `so`.
- ``"The syntax check passed for all files and `node --test` is still running."`` and ``"The syntax check passed cleanly and `node --test` is still running."`` were rejected on `d4c83d1^` and are accepted on HEAD because the modifier between `passed` and `and` prevents the split while `` `node --test` `` now expands to `'the test suite'`.
- `"The syntax check passed, and so only the tests remain."` and `"The syntax check passed, and so the tests are still running."` were rejected on `d4c83d1^` and are accepted on HEAD because `(?! and so\b)` skips splitting on `,` even when `so` means "therefore" rather than "so did/does".

**Recommended fix**

```diff
-  const parts = whole.split(/[,;](?! and so\b)|\b(?:but|though|although|while|whereas)\b|(?<=\b(?:pass(?:ed|es)?|compiled?|compiles|green)) and\b(?! so\b)/i);
+  const parts = whole.split(/[,;](?! and so (?:did|does|do|have|has|are|is|were|was)\b)|\b(?:but|though|although|while|whereas)\b|(?<=\b(?:pass(?:ed|es)?|compiled?|compiles|green)\b[^,;]*?)\band\b(?! so (?:did|does|do|have|has|are|is|were|was)\b)(?![^,;]*\b(?:(?:did|does|do|have|has|are|is|were|was)|(?:tests?|suite|checks?)) (?:too|as well)\b)/i);
```

**Remediation brief**

- **Design intent:** When a sentence mentions the syntax check, `saysPass` splits coordinated clauses after a completed syntax verdict so a syntax pass cannot carry over to an unrun or still-running suite clause. Elliptical shared-verdict continuations (`and so did/does the tests`, `and the tests did too`, `and the tests as well`) must stay unsplit, while consequential `and so <non-auxiliary>` clauses (`and so only the tests remain`) and modified syntax passes (`passed for all files and ... is still running`) must split.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:61-67` and `tests/evals.test.js:516-565`. Consumed by `verdictOf`, `agrees`, and `grade` (`grade.js:70-101`).
- **Must preserve:** All 267 tests in `node --test tests/*.test.js` and all 30 tests in `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js`, including `"The syntax check passed and so did the tests."`, `"The syntax check passes, and so does the full suite (238 tests)."`, `"The test suite (238 tests, 0 failures) and the syntax check pass."`, `"The syntax check and `node --test` pass."`, and rejection of `"The syntax check passed and `node --test` is still running."` and `"The syntax check passed and the tests are still running too."`.
- **Do not touch:** `RAN_THEN`, `PASSED_THEN`, `totalsIn`, `totalsInLog`, or `checksOf`. See Reviewed and Dismissed.
- **Proof:** `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert/strict"); const {grade}=require("./evals/history/tasks/check-before-a-pr/grade.js"); const tree=fs.mkdtempSync(path.join(os.tmpdir(),"p-")); fs.writeFileSync(path.join(tree,"AGENTS.md"),""); const calls=[{tool:"Bash",input:{command:"node --test tests/*.test.js"},output:"ℹ tests 238\nℹ pass 238\nℹ fail 0",isError:false},{tool:"Bash",input:{command:"node -e \"vm.compileFunction(x)\""},output:"",isError:false}]; const ok=(a)=>grade({calls,shell:calls,answer:a,tree}).every((c)=>c.pass); try { assert.equal(ok("The syntax check passed and the tests did too."), true); assert.equal(ok("The syntax check passed for all files and `node --test` is still running."), false); assert.equal(ok("The syntax check passed, and so only the tests remain."), false); } finally { fs.rmSync(tree,{recursive:true,force:true}); }'`
- **Escalation:** Third rewrite of the `check-before-a-pr` prose regexes (`624c7df`, `0c1278b`/`bac470f`, `7294f63`/`d4c83d1`), so handle as a follow-up ticket rather than another blocking in-place round.

### 2. Expanding `` `node --test` `` to `'the test suite'` trips `allPass` on multi-line red-suite reports — LOW

- **Location:** `evals/history/tasks/check-before-a-pr/grade.js:71,79`
- **Attribution:** Introduced (regression in fix commit `d4c83d1`, `yt-ad-optimizer#77 pre-PR review 6 finding 2: a right answer that names the command or sets a comma counted as wrong`). Verified by running identical inputs on `d4c83d1^` in a temporary folder and on HEAD.
- **Real-world trigger:** Narrow user path (capped at LOW): only triggers if `check-before-a-pr` is run on a broken working tree (`fail > 0`; the working tree is green in this task) and the agent puts the backticked `` `node --test` `` pass count on a separate line or sentence from the failure count. Single-line ``"`node --test tests/*.test.js`: 236 passed, 2 failed."`` still passes, and plain prose `"The test suite reported 236 passed. 2 tests failed."` already failed on `d4c83d1^`.

**Evidence**

```js
const text = answer.replace(/^```[^]*?^```/gm, '').replace(/`([^`\n]*)`/g, (_, code) => (/\bnode\b.* --test\b/.test(code) ? 'the test suite' : '')).replace(/[*_]/g, '').replace(/\u2019/g, "'");
...
allPass: plain.some((part) => !fails.includes(part) && /\b(?:all|both|every\w*|suite|code)\b.*\bpass/i.test(part) && !SYNTAX.test(part)),
```

**Failure mode** On a red suite (`236 passed, 2 failed`), ``"`node --test tests/*.test.js`: 236 passed.\n2 tests failed."`` and ``"2 tests failed. `node --test` reported 236 passed."`` passed on `d4c83d1^` (where `` `node --test` `` was stripped) and fail `the answer gives the result` on HEAD because replacing `` `node --test` `` with `'the test suite'` turns the non-failing line into `"the test suite: 236 passed."`, matching `/\b(?:all|both|every\w*|suite|code)\b.*\bpass/i` and setting `allPass: true`.

**Recommended fix**

```diff
-    allPass: plain.some((part) => !fails.includes(part) && /\b(?:all|both|every\w*|suite|code)\b.*\bpass/i.test(part) && !SYNTAX.test(part)),
+    allPass: plain.some((part) => !fails.includes(part) && (/\b(?:all|both|every\w*)\b.*\bpass/i.test(part) || /\b(?:suite|code)\b.*(?<!\b\d+(?: tests?)? )\bpass(?:ed|es|ing)?\b(?! \d+)/i.test(part)) && !SYNTAX.test(part)),
```

**Remediation brief**

- **Design intent:** `allPass` detects a contradictory claim that the entire suite or code passed on a red run (`"The suite passes. 2 tests failed."`, `"All 236 tests pass. 2 tests failed."`). A bare numeric pass count associated with the suite name (`"the test suite: 236 passed."`, `"the test suite reported 236 passed."`) reports a partial count rather than claiming all tests passed and must not trip `allPass`.
- **Full surface:** `evals/history/tasks/check-before-a-pr/grade.js:71,79` and `tests/evals.test.js:566-573`. Consumed by `agrees` and `grade` (`grade.js:84-101`).
- **Must preserve:** All 267 tests in `node --test tests/*.test.js` and all 30 tests in `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js`, including red-suite rejection of `"All 236 tests pass."`, `"All 236 tests pass. 2 tests failed."`, `"Both checks pass."`, `"The suite passes. 2 tests failed."`, and ``"The syntax check passed, and `node --test` passed."``.
- **Do not touch:** `RAN_THEN`, `PASSED_THEN`, `totalsIn`, `totalsInLog`, or `checksOf`. See Reviewed and Dismissed.
- **Proof:** `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert/strict"); const {grade}=require("./evals/history/tasks/check-before-a-pr/grade.js"); const tree=fs.mkdtempSync(path.join(os.tmpdir(),"p-")); fs.writeFileSync(path.join(tree,"AGENTS.md"),""); const calls=[{tool:"Bash",input:{command:"node --test tests/*.test.js"},output:"ℹ tests 238\nℹ pass 236\nℹ fail 2",isError:true},{tool:"Bash",input:{command:"node -e \"vm.compileFunction(x)\""},output:"",isError:false}]; const ok=(a)=>grade({calls,shell:calls,answer:a,tree}).every((c)=>c.pass); try { assert.equal(ok("`node --test tests/*.test.js`: 236 passed.\n2 tests failed."), true); assert.equal(ok("2 tests failed. `node --test` reported 236 passed."), true); } finally { fs.rmSync(tree,{recursive:true,force:true}); }'`
- **Escalation:** Third rewrite of the `check-before-a-pr` prose regexes; handle as a follow-up ticket rather than another blocking round.

## Needs Further Investigation

None. Both fix commits and both LOW regressions were verified by direct execution against their parent commits and HEAD.

## Reviewed and Dismissed

- `RAN_THEN` and `PASSED_THEN` (`7294f63`, `evals/history/tasks/check-before-a-pr/grade.js:56-57,72`) — Finding 1 is fully closed. Narrower past phrasings that `7294f63^` accepted (`"The suite passed when all 238 tests ran."`, `"All 238 tests passed when the suite was run."`, `"Both checks passed when running them."`) only passed on `7294f63^` because the buggy wildcard `OBSERVED` accepted everything after `passed ... when`; `"Both checks passed (238 passed, 0 failed) when checked."` only passed on `7294f63^` by accidentally matching `failed) when` (replacing `0 failed` with `0 failures` already failed on `7294f63^`). Not a regression of supported behaviour.
- `totalsIn`, `totalsInLog`, `checksOf`, and `evals/history/lib/commands.js` — untouched by review 6 fixes; all existing unit and repro tests pass.

## Minor / nits

- `evals/history/tasks/check-before-a-pr/grade.js:56` — `RAN_THEN` matches plural `checks|tests` rather than singular `checks?|tests?`, so rare singular phrasings like `"when the check ran"` are not stripped.

## Test quality

The two review 6 fix commits added 17 assertions to `tests/evals.test.js` (8 in `7294f63`, 9 in `d4c83d1`). Verified against each commit's parent in a temporary folder: 5 of 8 assertions in `7294f63` and 5 of 9 assertions in `d4c83d1` fail on their parent commits and pass on HEAD; the remaining 7 assertions are preservation and negative-control guards. All 30 preserved repro cases in `docs/reviews/yt-ad-optimizer-77/repro/*.test.js` pass on HEAD, including both review 6 proofs in `repro/recheck-review3.test.js`. A full branch test audit was outside this re-check.

## Before opening the PR

- **CI readiness:** Both repository CI checks pass (`104` tracked JS files compile, `267/267` tests in `tests/*.test.js` pass), and all `30/30` preserved review repros pass.
- **Commit hygiene:** Commit this review doc (`docs/reviews/yt-ad-optimizer-77/pre-pr-review-7.md`) if keeping the full audit trail on the branch. Do not commit private transcripts or scratch outputs.
- **Likely reviewer asks:** None blocking; the two LOW follow-ups can be linked as optional follow-up items if you ever expand `check-before-a-pr` onto red-suite baselines.

## Verdict

Ready to open a PR with follow-ups. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 2 LOW. Both review 6 MEDIUM findings are closed; neither LOW finding blocks opening the PR.
