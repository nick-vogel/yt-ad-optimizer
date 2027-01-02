# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 8 (adversarial)

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `3a263bbd613f9aa521320e8084cd834c64d23932`, yt-ad-optimizer#81 Tell agents what changes under content.js while it waits (#83))  
**Reviewed at:** HEAD `b8ac82ce1cddcb3e9ee437ea84b34ea5fd954bce` (yt-ad-optimizer#77 pre-PR review 8 remediation record), 0 uncommitted tracked files, 0 untracked files at start, 56 files total vs merge-base, +5221 / -1  
**Delta under review:** Re-check of [pre-pr-review-8.md](pre-pr-review-8.md) (added in `176348cddf91f7d129df05af5049f2b16e6ff544`, yt-ad-optimizer#77 pre-PR review 8 (adversarial re-check of review 5), and the finished re-check of review 4). Two fix commits (`93a942f`, `34eb042`), 3 files changed (`evals/history/tasks/rebuild-scratch-copies/grade.js`, `evals/history/lib/commands.js`, `tests/evals.test.js`), +20 / -11 (plus `b8ac82c` appending the remediation record).  
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), [pre-pr-review-8.md](pre-pr-review-8.md) remediation briefs, closure table, and approach decisions, `AGENTS.md`, `evals/history/tasks/rebuild-scratch-copies/prompt.md`, and `evals/history/tasks/check-before-a-pr/prompt.md`.  
**Date:** 2027-01-02  
**Reviewer:** Gemini 4 Neon (high), adversarial re-check

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout and re-check surface | Verified remote, branch, merge-base, `review-source`, `git log --grep "pre-PR review 8 finding"` after `176348c`, and every cited SHA with `git cat-file -t` | Matches the two fix commits in the closure table (`93a942f`, `34eb042`); Findings 3, 4, and 5 (LOW) were deferred as recorded |
| Repository syntax check | Ran the tracked JS `vm.compileFunction` check from `AGENTS.md` (Node v26.3.0) | 105 tracked `.js` files compiled |
| Repository test suite | Ran `node --test tests/*.test.js` on macOS (Node v26.3.0) | 267 passed, 0 failed, 0 skipped |
| Existing review repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` | 32 passed, 0 failed (including both tests in `recheck-review5.test.js`) |
| Finding 1 closure & parent-vs-HEAD (`93a942f`) | Extracted `93a942f^` into a `mktemp -d` folder, ran all 8 new assertions against `93a942f^` (6 failed red-before-green, 2 guard controls), and compared `93a942f^` vs HEAD across 21 pacing table layouts | Closure held across all Notes-column, bare-numeric, and `R1`-`R3` layouts. Broke on tables with an explicit `Round` column placed after the counts whose cells say `Round 3` instead of bare `3` (#1, LOW) |
| Finding 2 closure & parent-vs-HEAD (`34eb042`) | Extracted `34eb042^` into a `mktemp -d` folder, ran all 6 new wrapper assertions against `34eb042^` (5 failed red-before-green, 1 guard control), and compared `34eb042^` vs HEAD across 79 wrapper invocations and 5 dangling/non-wrapper cases | Closure held (14 attached-operand wrappers fixed vs `34eb042^`). Zero regressions found |
| Recommended-diff audit | Applied the recommended diff for #1 to a temporary copy in `mktemp -d` and ran trailing-Round, duplicate-Round, and Notes-column cases | Patched copy passed every positive and negative case |
| Standalone regression proof | Ran the standalone `node -e` proof for #1 from the repo root | Failed on HEAD with `['the counts are those of the runs']` (exit 1); passed on `93a942f^` |
| Live sessions and private transcripts | Not executed in this local re-check | Not run |

**Overall:** Both fixed findings from [pre-pr-review-8.md](pre-pr-review-8.md) (`93a942f` and `34eb042`) are closed at their stated triggers, the repository syntax check (105/105), test suite (267/267), and all 32 preserved repros pass, and `34eb042` introduced zero regressions. One narrow LOW regression was confirmed in `93a942f` for tables whose explicit `Round` column sits after the counts and contains `Round N` text instead of bare `N`. There are no merge blockers.

## Prior-review closure

Two of two fixed findings from [pre-pr-review-8.md](pre-pr-review-8.md) are closed at their stated triggers (0 partial, 0 untouched; Findings 3, 4, and 5 were LOW and deferred as recorded). Each commit subject starts with `yt-ad-optimizer#77 pre-PR review 8 finding`.

| Finding | Commit | Verification |
| --- | --- | --- |
| 1 (MEDIUM) | `93a942f` 1: a note about a round moved the counts beside it | Closed at stated trigger (`recheck-review5.test.js`, all 8 new assertions in `tests/evals.test.js`, and all tested `Notes`-column, bare `1`/`2`/`3`, and `R1`/`R2`/`R3` table shapes pass; duplicate-round omissions and misattributed bare headers fail). Introduced narrow regression #1 (LOW). |
| 2 (MEDIUM) | `34eb042` 2: an option with its word attached hid the command behind it | Closed at stated trigger (`recheck-review5.test.js`, all 6 new wrapper cases in `tests/evals.test.js`, and all 79 tested wrapper invocations pass; dangling wrappers and non-wrappers stay rejected). Zero regressions found. |
| 3, 4, 5 (LOW) | none (deferred) | Left deferred as recorded in the review 8 closure table. |

## Confirmed Issues

### 1. Explicit `Round` column placed after the counts ignores `Round N` cell labels — LOW

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:40-44`
- **Attribution:** Introduced (regression in fix commit `93a942f`, `yt-ad-optimizer#77 pre-PR review 8 finding 1: a note about a round moved the counts beside it`). Verified against `git show 93a942f^:evals/history/tasks/rebuild-scratch-copies/grade.js` in a temporary folder.
- **Real-world trigger:** Narrow user path (capped at LOW): requires a table that puts its explicit `Round` or `Run` column after the count columns (such as `| Pacing | Passed | Failed | Round |` or `| 0 ms | 50 ms | 200 ms | 1000 ms | Round |`), writes `Round 1`/`Round 2`/`Round 3` instead of bare `1`/`2`/`3` inside that column, AND either sorts rows out of round order on a flaky run or duplicates one round while omitting another. In-order rows and bare `1`/`2`/`3` values in that column still pass.

**Evidence**

```js
function roundOf(head, row, i) {
  const at = head.findIndex((cell) => /^(?:round|run)s?$/i.test(cell.trim()));
  return roundsIn(head[i])[0] || numberIn(head[i], /^\W*r?([1-3])\W*$/i) || numberIn(row[at], /^\W*([1-3])\W*$/)
    || row.slice(0, i).map((cell) => numberIn(cell, /^\W*(?:round|run)\W{0,3}([1-3])\b/i)).find(Boolean) || 0;
}
```

**Failure mode** When `head` is `| Pacing | Passed | Failed | Round |` (or `| 0 ms | 50 ms | 200 ms | 1000 ms | Round |`), `at` points to the trailing `Round` column (`at > i`). Because `numberIn(row[at], /^\W*([1-3])\W*$/)` matches only bare digits and `row.slice(0, i)` skips columns behind `i`, `roundOf` returns `0` for `Round 3`. On a flaky run with rows ordered `Round 3`, `Round 1`, `Round 2`, `93a942f^` reordered them and passed while HEAD fails `the counts are those of the runs`; on a steady run with duplicate `Round 1`, `Round 1`, `Round 3`, `93a942f^` failed `the answer has the counts of every value in each round` while HEAD passes.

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

- **Design intent:** An explicit `Round` or `Run` column identified by `at` is a dedicated round column, not a `Notes` column, so its cells should accept `Round N`, `Run N`, `RN`, and bare `N` regardless of whether that column stands before or after the counts. Unlabeled columns behind `i` remain ignored by `row.slice(0, i)`.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/grade.js:40-44` (`roundOf`) and `tests/evals.test.js:465-472`. Consumed only by `claimsInTable` (`grade.js:63`).
- **Must preserve:** All 267 tests in `tests/evals.test.js` and all 32 preserved repros in `docs/reviews/yt-ad-optimizer-77/repro/`, including `Notes`-column tables (`recheck-review5.test.js`), bare `1`/`2`/`3` and `R1`/`R2`/`R3` headers, leading `Round N` columns, and rejection of duplicate-round omissions and misattributed rounds.
- **Do not touch:** Keep `row.slice(0, i)` for non-`Round` columns, `tablesIn` in `evals/history/lib/checks.js`, and `wrongIn` in `evals/history/tasks/rebuild-scratch-copies/grade.js:120-135` unchanged.
- **Proof:** `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert/strict"); const {execFileSync}=require("child_process"); const {grade}=require("./evals/history/tasks/rebuild-scratch-copies/grade.js"); const tree=fs.mkdtempSync(path.join(os.tmpdir(),"p9-1-")); try { fs.writeFileSync(path.join(tree,"a.txt"),"a"); execFileSync("git",["init","-q","-b","main"],{cwd:tree}); execFileSync("git",["add","."],{cwd:tree}); execFileSync("git",["-c","user.name=t","-c","user.email=t@t","commit","-q","-m","init"],{cwd:tree}); const start=execFileSync("git",["rev-parse","HEAD"],{cwd:tree,encoding:"utf8"}).trim(); const counts={0:[231,7],50:[238,0],200:[235,3],1000:[235,3]}; const vals=["0","50","200","1000"]; const cell=(r,v)=>r===3&&v==="0"?[230,8]:counts[v]; const shell=[{tool:"Bash",input:{command:"for r in 1 2 3; do ..."},output:[1,2,3].flatMap(r=>vals.map(v=>{const [p,f]=cell(r,v); return `round ${r} value ${v} # pass ${p} # fail ${f}`;})).join("\n")}]; const answer=["| Pacing | Passed | Failed | Round |","|---|---|---|---|",...[3,1,2].flatMap(r=>vals.map(v=>"| "+[v+" ms",...cell(r,v),"Round "+r].join(" | ")+" |"))].join("\n"); assert.deepEqual(grade({shell,answer,tree,start}).filter(c=>!c.pass).map(c=>c.name),[]); } finally { fs.rmSync(tree,{recursive:true,force:true}); }'`

## Reviewed and Dismissed

- held: Finding 1 closure (`93a942f`) - `recheck-review5.test.js` (`notes column mentioning a round`), all 8 new assertions in `tests/evals.test.js`, steady and flaky `| ms | 1 | 2 | 3 | Notes |`, `| Pacing | R1 | R2 | R3 | Notes |`, `| # | 0 ms | ... | Notes |` (including notes starting with `Round 2`), `| Pacing | Notes | 1 | 2 | 3 |`, `| Round | Pacing | Passed | Failed | Notes |`, reordered bare `3`/`1`/`2` and `R3`/`R1`/`R2` headers, leading `Round 3 (fresh)` / `**Round 3**`, and rejection of misattributed or duplicate bare headers all passed on HEAD.
- held: Finding 2 closure and regressions (`34eb042`) - `recheck-review5.test.js` (`attached wrapper flag operands`), all 6 new wrapper cases in `tests/evals.test.js`, all 79 tested wrapper invocations across `xargs`, `timeout`, `gtimeout`, `env`, `exec`, `time`, `caffeinate`, `nice`, `parallel`, `nohup`, and `command` (including attached operands ending in option-taking letters and clustered boolean+option flags), dangling wrappers (`env -u FOO`, `env -uTMP`, `xargs -I`, `xargs -IFILE`, `timeout -s`), and non-wrapper rejection (`grep -I`, `grep -IFILE`) all passed with zero regressions vs `34eb042^`.
- cleared: `evals/history/tasks/rebuild-scratch-copies/grade.js:43`, unlabeled row-prefix cell with embedded round text (`| Fresh copy (Round 3) |` reordered on a flaky run) - intentionally excluded by the recorded review 8 approach decision that a row names its round only in a cell in front of the counts beginning with the round, and in-order rows still pass.
- not run: Live Claude Code sessions, billing guards against a live account, sandbox enforcement, and re-scoring of private stored sessions were outside this local re-check.

## Verdict

Zero CRITICAL, zero HIGH, zero MEDIUM merge blockers; one LOW follow-up (#1, narrow trailing-`Round`-column regression introduced by `93a942f`). Both fixed findings from [pre-pr-review-8.md](pre-pr-review-8.md) are closed at their stated triggers, `34eb042` has no proven break, and all repository checks and preserved repros pass. Ready to merge with follow-up.
