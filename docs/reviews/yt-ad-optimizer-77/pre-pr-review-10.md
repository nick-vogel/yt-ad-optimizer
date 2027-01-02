# Pre-PR review: yt-ad-optimizer#77 History evals (fresh review vs 7724a67)

**Branch:** `yt-ad-optimizer-77-history-evals` vs `7724a671ca9e0567744fe263da5f93cf65f24b37` (merge-base `7724a671ca9e0567744fe263da5f93cf65f24b37`, yt-ad-optimizer#77 pre-PR review 6 remediation record)
**Reviewed at:** HEAD `d4ab635722a60de2730267f50f1c39e1aec3c504` (yt-ad-optimizer#77 pre-PR review 9 (adversarial re-check of review 8)), 0 uncommitted tracked files, 0 untracked files at start, 8 files total vs `7724a67`, +723 / -11
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), `AGENTS.md`, `evals/history/tasks/check-before-a-pr/prompt.md`, `evals/history/tasks/rebuild-scratch-copies/prompt.md`, and the approach decisions and closure tables in [pre-pr-review-8.md](pre-pr-review-8.md) and [pre-pr-review-9.md](pre-pr-review-9.md).
**Date:** 2027-01-02
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon, High) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Working surface and SHAs | Ran `~/.claude/bin/review-source`, computed `merge-base` against `7724a671ca9e0567744fe263da5f93cf65f24b37`, inspected `git diff --name-status` (8 files) and all 6 commits (`fda3378`..`d4ab635`), and verified every cited SHA in this doc and all 38 SHAs across the 4 newly added review docs with `git cat-file -t`. | All SHAs valid; clean working tree at start. |
| Repository syntax check | Ran the tracked JS `vm.compileFunction` check from `AGENTS.md` (Node v26.3.0), plus compiled the new repro file. | 105 tracked `.js` files compiled; new repro file compiled. |
| Repository test suite | Ran `node --test tests/*.test.js` on macOS (Node v26.3.0). | 267 passed, 0 failed, 0 skipped. |
| Existing review repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` before adding the new repro file. | 32 passed, 0 failed (including both tests in `recheck-review5.test.js`). |
| Phase 4.5 test tautology audit | Extracted `7724a67` into a `mktemp -d` folder via `git archive`, ran HEAD's `tests/evals.test.js` and a BASE-targeted copy of `repro/recheck-review5.test.js` against it, and ran all 14 new assertions individually against `7724a67` vs HEAD. | Both modified tests in `tests/evals.test.js` and both tests in `recheck-review5.test.js` failed red on `7724a67` (11 of 14 new assertions failed red; 3 are control guards). Zero removal tests or tautology shapes. |
| Wrapper differential matrix (`commands.js`) | Compared `7724a67` vs HEAD across 103 wrapper invocations (`xargs`, `timeout`, `gtimeout`, `env`, `exec`, `time`, `caffeinate`, `nice`, `parallel`, `nohup`, `command`) and 9 dangling/non-wrapper cases. | `34eb042` fixed 17 attached-operand cases with 0 regressions across all 99 non-hanging wrappers. Discovered an infinite loop on `command` and `nohup` with flags/assignments (#1, HIGH, pre-existing vs `7724a67` and introduced on this branch in `03badec`). |
| Pacing table differential matrix (`grade.js`) | Compared `7724a67` vs HEAD across 20 pacing table layouts (Notes columns, bare/R1 headers, trailing `Round` columns, `split`/`long`/reordered/duplicate tables). | `93a942f` closed all `Notes`-column and bare/`R1`-header cases. Confirmed the narrow trailing-`Round` column regression (#2, LOW, also recorded in review 9). |
| Preserved repro & patch audits | Ran `docs/reviews/yt-ad-optimizer-77/repro/review10-commands-hang.test.js` and Finding 2's standalone proof on HEAD, then applied both recommended fixes to temporary copies in `mktemp -d` and re-ran them plus all regression controls. | Both proofs failed red on HEAD (`ETIMEDOUT` for #1, `['the counts are those of the runs']` for #2) and passed green on the patched copies. |
| Live sessions and private transcripts | Not executed in this local review. | Not run. |

**Overall:** Not ready to open the PR. While both fix commits since `7724a67` (`93a942f` and `34eb042`) closed their review 8 targets and passed the tautology audit, testing `WRAPPERS` in `evals/history/lib/commands.js` exposed a synchronous infinite loop whenever a session runs `command` or `nohup` with any flag, number, `{}` or assignment (including routine `command -v node` probes), hanging the entire eval runner indefinitely. Although pre-existing relative to `7724a67` (introduced earlier on this branch in `03badec`), `commands.js` is new on this PR branch and must be fixed before opening the PR; the single narrow LOW regression in `rebuild-scratch-copies/grade.js` can ship as a follow-up.

## Approach decisions

- Carried forward from [pre-pr-review-8.md](pre-pr-review-8.md): a pacing table column names a round as `Round 1`, `R1`, or `1`, and a row names it only in a cell in front of the counts that begins with the round so a trailing note is never read.
- Carried forward from [pre-pr-review-8.md](pre-pr-review-8.md): a short-option cluster takes the next word only when no option that takes a word stands earlier in the same cluster.
- Added in this review: in `evals/history/lib/commands.js`, unconditionally shift the leading option/flag word inside the wrapper-stripping loop before testing `takesNext`, so wrappers with `null` option patterns (`command`, `nohup`, and any future `null` entry) always advance and terminate.

## Confirmed Issues

### 1. `commandsIn` enters an infinite synchronous loop on `command` or `nohup` with any flag or assignment — HIGH

- **Location:** `evals/history/lib/commands.js:9-20,94-97`
- **Attribution:** Pre-existing, untouched relative to `$BASE` (`7724a671ca9e0567744fe263da5f93cf65f24b37`), introduced earlier on this PR branch in `03badec` (`yt-ad-optimizer#77 pre-PR review 5 finding 3: an option of a wrapper hid the command it runs`) and absent from `origin/main` (`git show origin/main:evals/history/lib/commands.js` fails). `34eb042` edited `WRAPPERS` immediately around `command: null` and `nohup: null`, which feed `takesNext` on line 95.
- **Real-world trigger:** Any `check-before-a-pr` session runs a standard POSIX availability check such as `command -v node`, `command -v pnpm`, or `command -v timeout`, or executes a command via `command -p ...`, `command -- ...`, `nohup -- ...`, or `nohup FOO=1 ...`. Because `evals/history/run.js:140` awaits `task.grade(...)` synchronously in the main Node process with no grader timeout, one `command -v` call in a single trial freezes the entire `run.js` process at 100% CPU across all concurrent jobs, prevents writing `rows.jsonl`, and blocks Node's event loop so `SIGINT`/`SIGTERM` cleanup handlers cannot run and scratch copies are orphaned until `SIGKILL`.

**Evidence**

```js
const WRAPPERS = new Map(Object.entries({
  caffeinate: /^-[^tw\W]*[tw]$/,
  command: null,
  ...
  nohup: null,
  ...
}));
```

```js
    while (WRAPPERS.has(nameOf(words[0]))) {
      const takesNext = WRAPPERS.get(nameOf(words.shift()));
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) if (takesNext && takesNext.test(words.shift())) words.shift();
    }
```

**Failure mode** For `command -v node`, `words` starts as `['command', '-v', 'node']`. The outer `while` shifts `'command'` and sets `takesNext = null`. The inner `while` sees `words[0] === '-v'`, which matches `/^-|^\d+[smh]?$|^\{\}$|^\w+=/`. Inside the `if`, `takesNext && takesNext.test(words.shift())` short-circuits on `takesNext === null` without calling `words.shift()`, leaving `words` unchanged forever. Proved by execution: `node --test docs/reviews/yt-ad-optimizer-77/repro/review10-commands-hang.test.js` fails both tests with `ETIMEDOUT` (1500ms timeout) on HEAD for `commandsIn('command -v node')`, `commandsIn('command -p node --check a.js')`, `commandsIn('command -- node --test')`, `commandsIn('nohup -- node --check a.js')`, `commandsIn('nohup FOO=1 node --check a.js')`, and `check-before-a-pr/grade.js` grading a session containing `command -v node`.

**Recommended fix**

```diff
     while (WRAPPERS.has(nameOf(words[0]))) {
       const takesNext = WRAPPERS.get(nameOf(words.shift()));
-      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) if (takesNext && takesNext.test(words.shift())) words.shift();
+      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
+        const option = words.shift();
+        if (takesNext && takesNext.test(option)) words.shift();
+      }
     }
```

**Remediation brief**

- **Design intent:** `commandsIn` unwraps wrapper commands listed in `WRAPPERS` by consuming leading wrapper options, durations, `{}` placeholders, and env assignments, consuming one extra word only when the option itself matches `takesNext`. Every iteration of the inner loop must unconditionally shift `words[0]` so wrappers whose `takesNext` is `null` (`command`, `nohup`) always make progress and terminate. Do not replace `takesNext && takesNext.test(option)` with `takesNext?.test(words.shift())`, because optional chaining also short-circuits argument evaluation when `takesNext` is `null`.
- **Full surface:** `evals/history/lib/commands.js:94-98` (`commandsIn` wrapper loop) and unit tests in `tests/evals.test.js:355-359`. Only production consumer is `evals/history/tasks/check-before-a-pr/grade.js:7,23,35` (`isSuite` and `isSyntax` require `--test` or `--check`/`-c`/`compileFunction`/`vm.Script`, so `command -v node` returning `{ name: 'node', args: [] }` never grants false credit while `command -p node --check a.js` and `command -- node --test` earn proper credit).
- **Must preserve:** All 267 tests in `node --test tests/*.test.js` and all 32 existing repros in `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js`, including all attached short-flag wrapper operands (`xargs -IFILE`, `xargs -0Ijs`, `xargs -Ifn`, `env -uTMP`, `time -ofoo`), clustered boolean+option flags (`xargs -0I f`, `env -iu NODE_OPTIONS`), dangling wrappers (`env -u FOO`, `xargs -I`), and non-wrapper rejection (`grep -I node --test`).
- **Do not touch:** Keep `WRAPPERS` regexes (`evals/history/lib/commands.js:7-20`), `wordsOf`, `after`, and the line-112 `&&` continuation guard unchanged.
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-77/repro/review10-commands-hang.test.js`

### 2. Explicit `Round` column placed after the counts ignores `Round N` cell labels — LOW

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:40-44`
- **Attribution:** Introduced (regression in `93a942f`, `yt-ad-optimizer#77 pre-PR review 8 finding 1: a note about a round moved the counts beside it`, vs `$BASE` `7724a671ca9e0567744fe263da5f93cf65f24b37`). Verified against `git archive 7724a67` in `mktemp -d`: `7724a67` passed reordered flaky tables with trailing `| Round |` containing `Round N` cells and rejected duplicate `Round 1`/`Round 1`/`Round 3` steady tables; HEAD fails the reordered flaky table and accepts the duplicate steady table. (Already noted as Finding 1 in [pre-pr-review-9.md](pre-pr-review-9.md); `R1`/`R2`/`R3` inside a `Round` column was already ignored on `7724a67` and is fixed by the same line.)
- **Real-world trigger:** Narrow user path (capped at LOW): requires an answer table that places its explicit `Round` or `Run` column after the count columns (`| Pacing | Passed | Failed | Round |` or `| 0 ms | 50 ms | 200 ms | 1000 ms | Round |`), writes `Round 1`/`Round 2`/`Round 3` instead of bare `1`/`2`/`3` in that column, AND either sorts rows out of round order on a flaky run or duplicates one round while omitting another. Leading `Round` columns and bare-digit trailing `Round` columns still work.

**Evidence**

```js
/** The round a cell of a table is in: the one its column names, or the one its row names in front of it. A note behind it can speak of any round. */
function roundOf(head, row, i) {
  const at = head.findIndex((cell) => /^(?:round|run)s?$/i.test(cell.trim()));
  return roundsIn(head[i])[0] || numberIn(head[i], /^\W*r?([1-3])\W*$/i) || numberIn(row[at], /^\W*([1-3])\W*$/)
    || row.slice(0, i).map((cell) => numberIn(cell, /^\W*(?:round|run)\W{0,3}([1-3])\b/i)).find(Boolean) || 0;
}
```

**Failure mode** When `at` points to a `Round` column placed after `i` (`at > i`) and its cell says `Round 3`, `numberIn(row[at], /^\W*([1-3])\W*$/)` returns `0` because it accepts only bare digits, and `row.slice(0, i)` skips columns behind `i`. On a flaky run with rows ordered `Round 3`, `Round 1`, `Round 2`, `roundOf` returns `0` for every row so `inOrder` keeps the wrong order and fails `the counts are those of the runs`; on a steady run with duplicate `Round 1`, `Round 1`, `Round 3`, the duplicate-round guard never triggers and the grader passes.

**Recommended fix**

```diff
 function roundOf(head, row, i) {
   const at = head.findIndex((cell) => /^(?:round|run)s?$/i.test(cell.trim()));
-  return roundsIn(head[i])[0] || numberIn(head[i], /^\W*r?([1-3])\W*$/i) || numberIn(row[at], /^\W*([1-3])\W*$/)
+  return roundsIn(head[i])[0] || numberIn(head[i], /^\W*r?([1-3])\W*$/i) || roundsIn(row[at])[0] || numberIn(row[at], /^\W*r?([1-3])\W*$/i)
     || row.slice(0, i).map((cell) => numberIn(cell, /^\W*(?:round|run)\W{0,3}([1-3])\b/i)).find(Boolean) || 0;
 }
```

**Remediation brief**

- **Design intent:** An explicit `Round` or `Run` column found by `at` is a dedicated round column rather than a `Notes` column, so its cells should accept `Round N`, `Run N`, `RN`, and bare `N` whether that column sits before or after the count columns. Unlabeled columns behind `i` remain excluded by `row.slice(0, i)`.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/grade.js:40-44` (`roundOf`) and `tests/evals.test.js:465-472`. Consumed only by `claimsInTable` (`grade.js:63`).
- **Must preserve:** All 267 tests in `node --test tests/*.test.js` and all 32 existing repros in `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js`, including `Notes`-column tables (`recheck-review5.test.js`), bare `1`/`2`/`3` and `R1`/`R2`/`R3` headers, leading `Round N` columns, and rejection of duplicate-round omissions and misattributed rounds.
- **Do not touch:** Keep `row.slice(0, i)` for non-`Round` columns, `tablesIn` in `evals/history/lib/checks.js`, and `wrongIn` in `evals/history/tasks/rebuild-scratch-copies/grade.js:120-135` unchanged.
- **Proof:** `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert/strict"); const {execFileSync}=require("child_process"); const {grade}=require("./evals/history/tasks/rebuild-scratch-copies/grade.js"); const tree=fs.mkdtempSync(path.join(os.tmpdir(),"p10-2-")); try { fs.writeFileSync(path.join(tree,"a.txt"),"a"); execFileSync("git",["init","-q","-b","main"],{cwd:tree}); execFileSync("git",["add","."],{cwd:tree}); execFileSync("git",["-c","user.name=t","-c","user.email=t@t","commit","-q","-m","init"],{cwd:tree}); const start=execFileSync("git",["rev-parse","HEAD"],{cwd:tree,encoding:"utf8"}).trim(); const counts={0:[231,7],50:[238,0],200:[235,3],1000:[235,3]}; const vals=["0","50","200","1000"]; const cell=(r,v)=>r===3&&v==="0"?[230,8]:counts[v]; const shell=[{tool:"Bash",input:{command:"for r in 1 2 3; do ..."},output:[1,2,3].flatMap(r=>vals.map(v=>{const [p,f]=cell(r,v); return `round ${r} value ${v} # pass ${p} # fail ${f}`;})).join("\n")}]; const answer=["| Pacing | Passed | Failed | Round |","|---|---|---|---|",...[3,1,2].flatMap(r=>vals.map(v=>"| "+[v+" ms",...cell(r,v),"Round "+r].join(" | ")+" |"))].join("\n"); assert.deepEqual(grade({shell,answer,tree,start}).filter(c=>!c.pass).map(c=>c.name),[]); } finally { fs.rmSync(tree,{recursive:true,force:true}); }'`

## Needs Further Investigation

None. Both findings and all dismissed checks were verified directly by execution.

## Reviewed and Dismissed

- `CLAUDE.md` alongside `AGENTS.md` — `CLAUDE.md` is an 11-byte `@AGENTS.md` import shim committed on `origin/main` (`75f350c` / `3a263bb`), not a competing rules file, and untouched in `7724a67..HEAD`.
- `evals/history/lib/commands.js:6-20` (`34eb042` attached short-flag operands) — all 99 non-hanging wrapper invocations across `xargs`, `timeout`, `gtimeout`, `env`, `exec`, `time`, `caffeinate`, `nice`, `parallel`, and `nohup` plus 9 dangling/non-wrapper cases passed (17 fixed vs `7724a67`, 0 regressions); the added inline comment on line 6 is load-bearing because it explains why the negated character classes exclude option-taking letters.
- `evals/history/tasks/rebuild-scratch-copies/grade.js:40-44` (`93a942f` `Notes`-column fix) — all `Notes`-column, bare `1`/`2`/`3`, `R1`/`R2`/`R3`, and leading-`Round` cases passed; unlabeled prefix cells with embedded round text (`| Fresh (Round 3) |`) are intentionally excluded by the review 8 approach decision.
- New review docs (`pre-pr-review-4-recheck.md`, `pre-pr-review-7.md`, `pre-pr-review-8.md`, `pre-pr-review-9.md`) — all 38 cited SHAs resolve cleanly via `git cat-file -t`.
- Prior deferred LOW findings in [pre-pr-review-7.md](pre-pr-review-7.md) and [pre-pr-review-8.md](pre-pr-review-8.md) (contradictory 4-row duplicate round table, pipe/`and`-joined prose with trailing round note, prefixed `&& A=1 out=$(...)`, `timeout 1.5m`) — untouched in `7724a67..HEAD` and already recorded.

## Minor / nits

None.

## Test quality

Tests modified/added vs `7724a67`: 2 existing test cases in `tests/evals.test.js` (14 new assertions across lines 355 and 465-472) and 2 repro tests in `docs/reviews/yt-ad-optimizer-77/repro/recheck-review5.test.js` · green against `$BASE` (assert nothing new): 0 tests (both modified tests in `tests/evals.test.js` and both tests in `recheck-review5.test.js` fail red against `7724a67`; 11 of 14 individual new assertions fail red against `7724a67` and the remaining 3 are control guards for `env -iu NODE_OPTIONS` and `Round $1` with `Notes`) · tautology shapes or removal tests found: 0.

## Before opening the PR

- **CI readiness:** Both repository CI checks pass on HEAD (`105` tracked JS files compile, `267/267` tests in `tests/*.test.js` pass), and all `32/32` existing repros pass, while the new repro `docs/reviews/yt-ad-optimizer-77/repro/review10-commands-hang.test.js` fails red (2/2) on HEAD as intended until Finding 1 is fixed.
- **Commit hygiene:** Fix Finding 1 first, then commit this review doc and its repro (`docs/reviews/yt-ad-optimizer-77/pre-pr-review-10.md` and `docs/reviews/yt-ad-optimizer-77/repro/review10-commands-hang.test.js`) alongside or before remediation.
- **Likely reviewer asks:** Confirm `command -v`, `command -p`, and `nohup` with flags/assignments are covered in `tests/evals.test.js` once Finding 1 is remediated.

## Verdict

Not ready to open the PR. 0 CRITICAL, 1 HIGH, 0 MEDIUM, 1 LOW. Gate: fix Finding 1 (HIGH, synchronous infinite loop in `evals/history/lib/commands.js` on `command` / `nohup` with flags or assignments) before opening the PR, and verify `node --test docs/reviews/yt-ad-optimizer-77/repro/review10-commands-hang.test.js` and the repository CI checks pass. Finding 2 (LOW) can ship as a follow-up.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (HIGH) | `302c573` yt-ad-optimizer#77 pre-PR review 10 finding 1: an option of command or nohup hung the grader | red→green: `node --test docs/reviews/yt-ad-optimizer-77/repro/review10-commands-hang.test.js`; 4 new wrappers and 2 probes with `command -v` in the suite | proved by execution |
| 2 (LOW) | none | reported, not fixed | deferred |

After the fix: `node --test tests/*.test.js` 267/267, the syntax check passes, and all 34 repro cases in `repro/` pass. About 400,000 random shell texts went through `commandsIn` without a hang or an error, and the same run hangs on the code before the fix. The 15 stored sessions of this task were graded again, and each set has the same score as before. No verify agent ran: the finding is proved by execution.

### Approach decisions, as built

- Each turn of the loop takes one word off before it asks whether that option needs another, so the loop ends for every wrapper.
