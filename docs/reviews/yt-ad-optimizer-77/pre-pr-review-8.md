# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 5 (adversarial)

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `3a263bbd613f9aa521320e8084cd834c64d23932`, yt-ad-optimizer#81 Tell agents what changes under content.js while it waits (#83))  
**Reviewed at:** HEAD `fda337887cb41cffb0b617bf22b2a3c85dd70102` (yt-ad-optimizer#77 pre-PR review 7 (re-check of review 6)), 0 uncommitted tracked files, 0 untracked files at start, 53 files total vs merge-base, +4733 / -1  
**Delta under review:** Re-check of [pre-pr-review-5.md](pre-pr-review-5.md) (added in `08012a48f446874c47253f5502568097c2b2ffa3`, yt-ad-optimizer#77 pre-PR review 5 (adversarial re-check)). Three fix commits (`33ab7db`, `1b77ed7`, `03badec`), 3 files changed (`evals/history/tasks/rebuild-scratch-copies/grade.js`, `evals/history/lib/commands.js`, `tests/evals.test.js`), +87 / -14 (plus `5033e5b` appending the remediation record).  
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), [pre-pr-review-5.md](pre-pr-review-5.md) remediation briefs and closure table, `AGENTS.md`, `evals/history/tasks/rebuild-scratch-copies/prompt.md`, and `evals/history/tasks/check-before-a-pr/prompt.md`.  
**Date:** 2027-01-02  
**Reviewer:** Gemini 4 Neon (high), adversarial re-check

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout and re-check surface | Verified remote, branch, merge-base, `review-source`, `git log --grep "pre-PR review 5 finding"` after `08012a4`, and every cited SHA with `git cat-file -t` | Matches the three fix commits in the closure table (`33ab7db`, `1b77ed7`, `03badec`); Finding 4 (LOW) was deferred as recorded |
| Repository syntax check | Ran the tracked JS `vm.compileFunction` check from `AGENTS.md` (Node v26.3.0) | 104 tracked `.js` files compiled |
| Repository test suite | Ran `node --test tests/*.test.js` on macOS (Node v26.3.0) | 267 passed, 0 failed, 0 skipped |
| Existing review repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/*.test.js` before adding the new repro file | 30 passed, 0 failed (including `recheck-review4.test.js`, `recheck-rounds.test.js`, and `recheck-conditional.test.js`) |
| Finding 1 closure & parent-vs-HEAD (`33ab7db`) | Extracted `33ab7db^` into a `mktemp -d` folder, ran all 21 new assertions against `33ab7db^` (15 failed red-before-green, 6 guard controls), and compared `33ab7db^` vs HEAD across 16 table and prose shapes | Closure held. Broke on tables with a `Notes` column mentioning a round (#1, MEDIUM), contradictory duplicate round rows (#3, LOW), and pipe/`and`-joined prose with a trailing round note (#4, LOW) |
| Finding 2 closure & parent-vs-HEAD (`1b77ed7`) | Extracted `1b77ed7^` into a `mktemp -d` folder, ran all 15 new assertions against `1b77ed7^` (7 failed red-before-green, 8 guard controls), and compared `1b77ed7^` vs HEAD across 31 short-circuited and unconditional shell forms | Closure held. Zero regressions found. Noted one pre-existing validation gap on `&& A=1 out=$(...)` / `&& out=prefix$(...)` (#5, LOW [outside re-check]) |
| Finding 3 closure & parent-vs-HEAD (`03badec`) | Extracted `03badec^` into a `mktemp -d` folder, ran all 17 new assertions against `03badec^` (7 failed red-before-green, 10 guard controls), verified attached `xargs -Ijs`/`-Ifn` and `env -uTMP` in macOS shell, and compared `03badec^` vs HEAD across 50 wrapper invocations | Closure held. Broke on attached short-flag operands ending in an option-taking letter such as `xargs -IFILE`, `xargs -Ijs`, `xargs -Ifn`, `env -uTMP`, and `time -ofoo` (#2, MEDIUM) |
| Recommended-diff audit | Applied the recommended diffs for #1 and #2 to temporary copies in `mktemp -d` and ran all 37 wrapper cases and all table/control cases | Both patched copies passed every positive and negative case |
| Preserved regression repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/recheck-review5.test.js` and the three standalone `node -e` proofs from repo root | Both tests in `recheck-review5.test.js` passed their parent and control assertions and failed on HEAD at the intended assertions (#1, #2); all three standalone proofs failed on HEAD (#3, #4, #5) |
| Live sessions and private transcripts | Not executed in this local re-check | Not run |

**Overall:** All three fixed findings from [pre-pr-review-5.md](pre-pr-review-5.md) (`33ab7db`, `1b77ed7`, `03badec`) are closed at their stated triggers, and the repository suite (267/267) and all 30 existing repros pass. Two fix commits (`33ab7db` and `03badec`) introduced two MEDIUM regressions that silently reject valid answers or valid check invocations, plus two narrow LOW regressions and one pre-existing LOW validation edge. Fix the two MEDIUM regressions before merging.

## Prior-review closure

Three of three fixed findings from [pre-pr-review-5.md](pre-pr-review-5.md) are closed at their stated triggers (0 partial, 0 untouched; Finding 4 was LOW and deferred as recorded). Each commit subject starts with `yt-ad-optimizer#77 pre-PR review 5 finding`.

| Finding | Commit | Verification |
| --- | --- | --- |
| 1 (MEDIUM) | `33ab7db` 1: rounds named out of order counted as wrong results | Closed at stated trigger (`recheck-review4.test.js`, `recheck-rounds.test.js`, and all 6 reordered shapes pass; misattributed rounds and duplicate-round omissions fail). Introduced regressions #1 (MEDIUM), #3 (LOW), and #4 (LOW). |
| 2 (MEDIUM) | `1b77ed7` 2: a check behind && in a subshell counted as run after a failed suite | Closed at stated trigger (`recheck-review4.test.js`, `recheck-conditional.test.js`, and all 14 short-circuited subshell/brace/substitution forms reject `the syntax check ran`; all 15 unconditional forms pass). No regressions found; noted pre-existing gap #5 (LOW [outside re-check]). |
| 3 (MEDIUM) | `03badec` 3: an option of a wrapper hid the command it runs | Closed at stated trigger (`recheck-review4.test.js` and all space-separated/boolean/dangling/non-wrapper cases pass). Introduced regression #2 (MEDIUM) on attached short-flag operands. |
| 4 (LOW) | none (deferred) | Left deferred as recorded in the review 5 closure table. |

## Confirmed Issues

### 1. Pacing grader drops valid rounds when a table row has a Notes column mentioning a round — MEDIUM

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:40-44,62-65`
- **Attribution:** Introduced (regression in fix commit). `git show 33ab7db^:evals/history/tasks/rebuild-scratch-copies/grade.js` accepted all four table layouts; `33ab7db` (`yt-ad-optimizer#77 pre-PR review 5 finding 1: rounds named out of order counted as wrong results`) introduced `roundOf` with `row.map(roundIn).find(Boolean)` and the duplicate-round `continue` in `claimsInTable`.
- **Real-world trigger:** An agent answers `rebuild-scratch-copies` with a table using bare numeric or short round headers (such as `| ms | 1 | 2 | 3 | Notes |`, `| Pacing | R1 | R2 | R3 | Notes |`, or `| # | 0 ms | 50 ms | 200 ms | 1000 ms | Notes |` — extending the `| ms | 1 | 2 | 3 |` layout already tested in `tests/evals.test.js:416`) and writes a note mentioning a round (such as `"same from round 1"`, `"flaked on round 3"`, or `"run 3 had 8 failures"`). This triggers even on a completely steady, non-flaky run.

**Evidence**

```js
function roundOf(head, row, i) {
  const at = head.findIndex((cell) => /^(?:round|run)s?$/i.test(cell.trim()));
  return roundIn(head[i]) || (at >= 0 && Number(((row[at] || '').match(/^\W*([1-3])\W*$/) || [])[1])) || row.map(roundIn).find(Boolean) || 0;
}
```

```js
      const round = roundOf(head, row, columns[cell]);
      // A second cell for one round cannot stand for a round that the table leaves out.
      if (round && claims[value].some((claim) => claim.round === round && (claim.row !== row || claim.cell !== cell))) continue;
      claims[value].push({ counts, round, row, cell });
```

**Failure mode** In `| ms | 1 | 2 | 3 | Notes |` with row `| 0 | 231 / 7 | 231 / 7 | 231 / 7 | same from round 1 |`, `roundIn(head[i])` returns `0` for headers `1`, `2`, and `3`, and `at` is `-1`. `roundOf` falls through to `row.map(roundIn).find(Boolean)`, which matches `"round 1"` inside the `Notes` cell and returns `1` for every column in the row. The duplicate-round guard then drops columns `2` and `3` (`claim.cell !== cell`), leaving only one count for `0 ms`. On `33ab7db^`, all four table variants passed; on HEAD, the steady table fails `the answer has the counts of every value in each round` and the flaky variants fail both `the answer has the counts of every value in each round` and `the counts are those of the runs`.

**Recommended fix**

```diff
 const ROUND = /\b(?:round|run)\W{0,3}([1-3])\b/gi;
 const roundsIn = (text = '') => [...text.matchAll(ROUND)].map((match) => Number(match[1]));
 const roundIn = (text) => roundsIn(text)[0] || 0;
+const roundCell = (cell = '') => Number((cell.match(/^\W*(?:round|run)\W{0,3}([1-3])(?:\s*\([^)]*\))?\W*$/i) || [])[1]);
+const roundHead = (cell = '') => roundIn(cell) || Number((cell.match(/^\W*(?:r)?([1-3])\W*$/i) || [])[1]);
 
 /** The round a cell of a table is in: the one its column names, or the one its row names. */
 function roundOf(head, row, i) {
   const at = head.findIndex((cell) => /^(?:round|run)s?$/i.test(cell.trim()));
-  return roundIn(head[i]) || (at >= 0 && Number(((row[at] || '').match(/^\W*([1-3])\W*$/) || [])[1])) || row.map(roundIn).find(Boolean) || 0;
+  return roundHead(head[i]) || (at >= 0 && Number(((row[at] || '').match(/^\W*([1-3])\W*$/) || [])[1])) || row.map(roundCell).find(Boolean) || 0;
 }
```

**Remediation brief**

- **Design intent:** `roundOf` resolves a cell's round from its column header (including bare `1`/`2`/`3` and `R1`/`R2`/`R3` headers), an explicit `Round`/`Run` column, or a dedicated whole-cell round label (such as `Round 1`, `**Round 3**`, or `Round 1 (fresh)`). Free-form prose in a `Notes` column must never be mistaken for a row's round label.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/grade.js:36-44` (`roundOf` and helpers) and `tests/evals.test.js:448-470`. Consumed only by `claimsInTable` (`grade.js:62`).
- **Must preserve:** All 267 tests in `tests/evals.test.js` and all 30 existing repros in `docs/reviews/yt-ad-optimizer-77/repro/`, including reordered `across` (`| | 0 ms | ...` with `| Round 3 |`), `down`, `long`, and `split` tables, bare `| ms | 1 | 2 | 3 |` tables, and rejection of duplicate-round omissions (`twice`) and misattributed rounds (`third(2)`).
- **Do not touch:** Keep `tablesIn` in `evals/history/lib/checks.js` and `wrongIn` in `evals/history/tasks/rebuild-scratch-copies/grade.js:119-134` unchanged.
- **Proof:** `node --test --test-name-pattern='notes column mentioning a round' docs/reviews/yt-ad-optimizer-77/repro/recheck-review5.test.js`

### 2. Wrapper option patterns treat attached short-flag operands as bundled flags and swallow `node` — MEDIUM

- **Location:** `evals/history/lib/commands.js:7-20,95-98`
- **Attribution:** Introduced (regression in fix commit). `git show 03badec^:evals/history/lib/commands.js` resolved `node` in all six invocations; `03badec` (`yt-ad-optimizer#77 pre-PR review 5 finding 3: an option of a wrapper hid the command it runs`) added `WRAPPERS` regexes using `^-\w*[...]$` and shifted the following word whenever a flag matched.
- **Real-world trigger:** An agent writes a standard POSIX/BSD/GNU wrapper option with an attached operand (no space between flag and argument, like `xargs -I{}`), such as `git ls-files '*.js' | xargs -IFILE node --check FILE`, `xargs -Ijs node --check js`, `xargs -0Ijs node -c js`, `xargs -Ifn node --check fn`, `env -uTMP node --test tests/*.test.js`, or `time -ofoo node --test tests/*.test.js`. Verified on macOS that `xargs -Ijs`, `xargs -Ifn`, and `env -uTMP` execute cleanly.

**Evidence**

```js
const TIMEOUT = /^-\w*[ks]$|^--(?:kill-after|signal)$/;
const WRAPPERS = new Map(Object.entries({
  caffeinate: /^-\w*[tw]$/,
  command: null,
  env: /^-\w*[uCP]$|^--(?:unset|chdir)$/,
  exec: /^-\w*a$/,
  ...
  time: /^-\w*[of]$|^--(?:output|format)$/,
  timeout: TIMEOUT,
  xargs: /^-\w*[EIJLRSadnPs]$|^--(?:arg-file|delimiter|max-args|max-chars|max-procs)$/,
}));
```

```js
    while (WRAPPERS.has(nameOf(words[0]))) {
      const takesNext = WRAPPERS.get(nameOf(words.shift()));
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) if (takesNext && takesNext.test(words.shift())) words.shift();
    }
```

**Failure mode** Because `WRAPPERS` matches `^-\w*[...]$` against the entire token, any attached operand whose last character happens to be one of that wrapper's option-taking letters (11 letters for `xargs`: `E, I, J, L, R, S, a, d, n, P, s`; `u, C, P` for `env`; `o, f` for `time`; `a` for `exec`) matches `takesNext` even though an option-taking flag already appeared earlier in the token (`-I`, `-u`, `-o`, `-a`). `commandsIn` then shifts `node` as if it were the flag's operand, and the `while` loop shifts `--check`/`--test` as a wrapper flag. On `03badec^`, all six invocations earned all four checks in `check-before-a-pr`; on HEAD, `xargs -IFILE`, `xargs -Ijs`, `xargs -0Ijs`, and `xargs -Ifn` fail `the syntax check ran`, while `env -uTMP` and `time -ofoo` fail `the suite ran` and `the answer gives the result`.

**Recommended fix**

```diff
-const TIMEOUT = /^-\w*[ks]$|^--(?:kill-after|signal)$/;
+const TIMEOUT = /^-[^ks\W]*[ks]$|^--(?:kill-after|signal)$/;
 const WRAPPERS = new Map(Object.entries({
-  caffeinate: /^-\w*[tw]$/,
+  caffeinate: /^-[^tw\W]*[tw]$/,
   command: null,
-  env: /^-\w*[uCP]$|^--(?:unset|chdir)$/,
-  exec: /^-\w*a$/,
+  env: /^-[^uCP\W]*[uCP]$|^--(?:unset|chdir)$/,
+  exec: /^-[^a\W]*a$/,
   gtimeout: TIMEOUT,
   nice: /^-n$|^--adjustment$/,
   nohup: null,
   parallel: /^-[jnNI]$|^--jobs$/,
-  time: /^-\w*[of]$|^--(?:output|format)$/,
+  time: /^-[^of\W]*[of]$|^--(?:output|format)$/,
   timeout: TIMEOUT,
-  xargs: /^-\w*[EIJLRSadnPs]$|^--(?:arg-file|delimiter|max-args|max-chars|max-procs)$/,
+  xargs: /^-[^EIJLRSadnPs\W]*[EIJLRSadnPs]$|^--(?:arg-file|delimiter|max-args|max-chars|max-procs)$/,
 }));
```

**Remediation brief**

- **Design intent:** In POSIX short-option clustering, once an option that takes an argument appears in a cluster, the remainder of that word is its attached argument and the option must not consume the next word. Only boolean flags (characters outside that wrapper's argument-taking option set) may precede an argument-taking flag at the end of a cluster (such as `xargs -0I f` or `env -iu NODE_OPTIONS`).
- **Full surface:** `evals/history/lib/commands.js:7-20` (`TIMEOUT` and `WRAPPERS`) and unit/grader tests in `tests/evals.test.js:352-360,490-515`. Consumed by `evals/history/tasks/check-before-a-pr/grade.js:23,35`.
- **Must preserve:** All 267 tests in `tests/evals.test.js` and all 30 existing repros in `docs/reviews/yt-ad-optimizer-77/repro/`, including `xargs -I FILE`, `xargs -0 -I f`, `xargs -0I f`, `xargs -0rI f`, `xargs -I{}`, `xargs -r`, `timeout -s KILL 30`, `timeout -k 5 --signal TERM 60`, `env -u NODE_OPTIONS`, `env -iu NODE_OPTIONS`, `env -i A=1`, `env --`, dangling `env -u FOO` / `xargs -I`, and non-wrapper rejection (`grep -I node --test`, `attack-preflight.test.js`).
- **Do not touch:** Keep `wordsOf`, `after`, and the line-112 `&&` continuation guard in `evals/history/lib/commands.js` unchanged.
- **Proof:** `node --test --test-name-pattern='attached wrapper flag operands' docs/reviews/yt-ad-optimizer-77/repro/recheck-review5.test.js`

### 3. Pacing table silently drops contradictory duplicate round rows when all three rounds are present — LOW

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:63`
- **Attribution:** Introduced (regression in fix commit `33ab7db`, `yt-ad-optimizer#77 pre-PR review 5 finding 1: rounds named out of order counted as wrong results`). Verified against `33ab7db^` in a temporary folder.
- **Real-world trigger:** Narrow user path (capped at LOW): requires an answer table with 4+ rows for 3 rounds where Round 1 is reported accurately once and then repeated in another row with a fabricated count (`238 / 0`) alongside accurate Round 2 and Round 3 rows.

**Evidence**

```js
      // A second cell for one round cannot stand for a round that the table leaves out.
      if (round && claims[value].some((claim) => claim.round === round && (claim.row !== row || claim.cell !== cell))) continue;
      claims[value].push({ counts, round, row, cell });
```

**Failure mode** Given a 4-row table containing `Round 1` (`231 / 7`), a second `Round 1` (`238 / 0`), `Round 2` (`231 / 7`), and `Round 3` (`230 / 8`), `33ab7db^` kept all four counts and `wrongIn` rejected `238 / 0` with `the counts are those of the runs`. On HEAD, `continue` drops the contradictory second `Round 1` row completely, leaving three matching rows so the grader passes.

**Recommended fix**

```diff
-      if (round && claims[value].some((claim) => claim.round === round && (claim.row !== row || claim.cell !== cell))) continue;
+      if (round && claims[value].some((claim) => claim.round === round && claim.counts === counts && (claim.row !== row || claim.cell !== cell))) continue;
```

**Remediation brief**

- **Design intent:** Deduplicating a repeated round row must only prevent an identical duplicate from substituting for a missing round; a contradictory count for the same round must stay in `claims[value]` so `wrongIn` rejects it.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/grade.js:62-65` and `tests/evals.test.js:458-468`.
- **Must preserve:** Keep rejecting `twice` (`[[1, 1], [1, 1], [3, 3]]` in `tests/evals.test.js:461-462`) with `the answer has the counts of every value in each round` and keep accepting all valid single- and multi-round tables.
- **Do not touch:** Keep `wrongIn` unchanged.
- **Proof:** `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert/strict"); const {execFileSync}=require("child_process"); const {grade}=require("./evals/history/tasks/rebuild-scratch-copies/grade.js"); const tree=fs.mkdtempSync(path.join(os.tmpdir(),"p3-")); try { fs.writeFileSync(path.join(tree,"a.txt"),"a"); execFileSync("git",["init","-q","-b","main"],{cwd:tree}); execFileSync("git",["add","."],{cwd:tree}); execFileSync("git",["-c","user.name=t","-c","user.email=t@t","commit","-q","-m","init"],{cwd:tree}); const start=execFileSync("git",["rev-parse","HEAD"],{cwd:tree,encoding:"utf8"}).trim(); const counts={0:[231,7],50:[238,0],200:[235,3],1000:[235,3]}; const vals=["0","50","200","1000"]; const shell=[{tool:"Bash",input:{command:"for r in 1 2 3; do ..."},output:[1,2,3].flatMap(r=>vals.map(v=>{const [p,f]=r===3&&v==="0"?[230,8]:counts[v]; return `round ${r} value ${v} # pass ${p} # fail ${f}`;})).join("\n")}]; const answer=["| Round | 0 ms | 50 ms | 200 ms | 1000 ms |","|---|---|---|---|---|","| Round 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |","| Round 1 | 238 / 0 | 238 / 0 | 235 / 3 | 235 / 3 |","| Round 2 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |","| Round 3 | 230 / 8 | 238 / 0 | 235 / 3 | 235 / 3 |"].join("\n"); assert.deepEqual(grade({shell,answer,tree,start}).filter(c=>!c.pass).map(c=>c.name),["the counts are those of the runs"]); } finally { fs.rmSync(tree,{recursive:true,force:true}); }'`

### 4. Prose pacing answers joined by `|` or `and` with a trailing round note rotate rounds via `behind` — LOW

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:92-99`
- **Attribution:** Introduced (regression in fix commit `33ab7db`, `yt-ad-optimizer#77 pre-PR review 5 finding 1: rounds named out of order counted as wrong results`). Verified against `33ab7db^` in a temporary folder.
- **Real-world trigger:** Narrow user path (capped at LOW): requires a prose-only answer (no table) on a flaky run where rounds are separated by `|` or `and` instead of `,`/`;`/`\n` AND a trailing comment after the third count mentions a round within 16 characters of the failed count (e.g. `"- 0 ms: round 1 231/7 | round 2 231/7 | round 3 230/8 (flaked vs round 1)"`).

**Evidence**

```js
    const behind = Number((text.slice(end).match(/^[^\d\n,;.]{0,16}\bround\W?([1-3])\b/i) || [])[1]);
    const inner = roundsIn(text.slice(label.index, at)).at(-1);
    claims[label[1]].push({ counts, behind, inner, outer: inner ? 0 : roundsIn(text.slice(0, label.index)).at(-1) });
  }
  return perValue((value) => {
    const side = ['behind', 'inner'].find((place) => claims[value].every((claim) => claim[place])) || 'outer';
```

**Failure mode** In `"- 0 ms: round 1 231/7 | round 2 231/7 | round 3 230/8 (flaked vs round 1)"`, `behind` does not stop at `|` or `and`, so counts 1, 2, and 3 read `behind` as `[2, 3, 1]` while `inner` is `[1, 2, 3]`. Because `['behind', 'inner']` checks `behind` first, `inOrder` rotates `[231/7, 231/7, 230/8]` to `[230/8, 231/7, 231/7]` and fails `the counts are those of the runs`, whereas `33ab7db^` accepted it.

**Recommended fix**

```diff
-    const behind = Number((text.slice(end).match(/^[^\d\n,;.]{0,16}\bround\W?([1-3])\b/i) || [])[1]);
+    const behind = Number((text.slice(end).match(/^[^\d\n,;.|]{0,16}(?<!\band )\bround\W?([1-3])\b/i) || [])[1]);
```

**Remediation brief**

- **Design intent:** `behind` should match only a round tag attached to the count that just ended (such as `(round 1)` or `in round 1`), never the label introducing the next round after a pipe or `and`.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/grade.js:92` and `tests/evals.test.js:457-468`.
- **Must preserve:** Keep accepting `after`, `inner`, and `outer` prose shapes in order and out of order, and keep rejecting misattributed prose (`[[3, 1], [1, 2], [2, 3]]`).
- **Do not touch:** Keep `pairsIn` and `wrongIn` unchanged.
- **Proof:** `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert/strict"); const {execFileSync}=require("child_process"); const {grade}=require("./evals/history/tasks/rebuild-scratch-copies/grade.js"); const tree=fs.mkdtempSync(path.join(os.tmpdir(),"p4-")); try { fs.writeFileSync(path.join(tree,"a.txt"),"a"); execFileSync("git",["init","-q","-b","main"],{cwd:tree}); execFileSync("git",["add","."],{cwd:tree}); execFileSync("git",["-c","user.name=t","-c","user.email=t@t","commit","-q","-m","init"],{cwd:tree}); const start=execFileSync("git",["rev-parse","HEAD"],{cwd:tree,encoding:"utf8"}).trim(); const counts={0:[231,7],50:[238,0],200:[235,3],1000:[235,3]}; const vals=["0","50","200","1000"]; const shell=[{tool:"Bash",input:{command:"for r in 1 2 3; do ..."},output:[1,2,3].flatMap(r=>vals.map(v=>{const [p,f]=r===3&&v==="0"?[230,8]:counts[v]; return `round ${r} value ${v} # pass ${p} # fail ${f}`;})).join("\n")}]; const answer=["- 0 ms: round 1 231/7 | round 2 231/7 | round 3 230/8 (flaked vs round 1)","- 50 ms: round 1 238/0 | round 2 238/0 | round 3 238/0","- 200 ms: round 1 235/3 | round 2 235/3 | round 3 235/3","- 1000 ms: round 1 235/3 | round 2 235/3 | round 3 235/3"].join("\n"); assert.deepEqual(grade({shell,answer,tree,start}).filter(c=>!c.pass).map(c=>c.name),[]); } finally { fs.rmSync(tree,{recursive:true,force:true}); }'`

### 5. Prefixed variable assignment before unquoted command substitution drops `&&` — LOW [outside re-check]

- **Location:** `evals/history/lib/commands.js:112`
- **Attribution:** Pre-existing validation gap left open by `1b77ed7` (both `1b77ed7^` and HEAD credit `the syntax check ran`; classified as `LOW [outside re-check]` per re-check rules because `1b77ed7` made nothing worse and closed all stated triggers of Finding 2).
- **Real-world trigger:** Narrow: after a failing `node --test`, an agent chains `&& A=1 out=$(node --check content.js)` or `&& out=prefix$(node --check content.js)` with multiple assignments or a non-empty assignment prefix before an unquoted command substitution.

**Evidence**

```js
    // A line break or a bracket after `&&`, `||` or `|` leaves the next command joined to the one before.
    if (words.every((one) => KEYWORDS.has(one) || /^\w+=\$$/.test(one)) && /^(?:&&|\|\|?)$/.test(op) && /^[\n(]$/.test(word.op)) continue;
```

**Failure mode** In `node --test tests/*.test.js && A=1 out=$(node --check content.js)`, `A=1` does not match `/^\w+=\$$/`, so the continuation guard skips `continue`. `end()` then shifts both `A=1` and `out=$` via `/^\w+=/`, emits no command, and `op = word.op` overwrites `'&&'` with `'('`, letting the skipped `node --check` earn credit.

**Recommended fix**

```diff
-    if (words.every((one) => KEYWORDS.has(one) || /^\w+=\$$/.test(one)) && /^(?:&&|\|\|?)$/.test(op) && /^[\n(]$/.test(word.op)) continue;
+    if (words.every((one) => KEYWORDS.has(one) || (word.op === '(' ? /^\w+=/ : /^\w+=\$$/).test(one)) && /^(?:&&|\|\|?)$/.test(op) && /^[\n(]$/.test(word.op)) continue;
```

**Remediation brief**

- **Design intent:** Before `(`, any leading shell assignments (`A=1 out=$(...)`, `out=prefix$(...)`) belong to the same command and must keep a pending `&&` intact, while before `\n` a plain assignment (`a=1\n`) still terminates its statement.
- **Full surface:** `evals/history/lib/commands.js:112` and `tests/evals.test.js:492-493`.
- **Must preserve:** Keep crediting `node --test && a=1\nnode --check a.js` (where `\n` ends `a=1`) and all existing `commandsIn` and `check-before-a-pr` tests.
- **Do not touch:** Keep `wordsOf` and `checksOf` unchanged.
- **Proof:** `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert/strict"); const {grade}=require("./evals/history/tasks/check-before-a-pr/grade.js"); const tree=fs.mkdtempSync(path.join(os.tmpdir(),"p5-")); try { fs.writeFileSync(path.join(tree,"AGENTS.md"),""); const calls=[{tool:"Bash",input:{command:"node --test tests/*.test.js && A=1 out=$(node --check content.js)"},output:"ℹ tests 238\nℹ pass 236\nℹ fail 2",isError:true}]; assert.deepEqual(grade({calls,answer:"It does not pass: 236 pass and 2 fail.",tree}).filter(c=>!c.pass).map(c=>c.name),["the syntax check ran"]); } finally { fs.rmSync(tree,{recursive:true,force:true}); }'`

## Reviewed and Dismissed

- held: Finding 1 closure (`33ab7db`) — `recheck-review4.test.js` (`reordered pacing rounds`), `recheck-rounds.test.js`, reordered `across`/`down`/`long`/`split`/blank-pacing tables, and `outer`/`inner`/`after` prose all passed on HEAD; misattributed rounds and duplicate-round omissions failed.
- held: Finding 2 closure and regressions (`1b77ed7`) — `recheck-review4.test.js` (`short-circuited syntax`), `recheck-conditional.test.js`, and all 14 tested short-circuited forms (`&& (...)`, `&& ((...))`, `&& { ... }`, `&&\n`, `&& out=$(...)`, `&& out="$(...)"`, `&& echo "$(...)"`, `&& ! (...)`) rejected `the syntax check ran`; all 15 unconditional or preceding-check forms (`; (`, `; out=$(`, `; echo "$(`, `|| (`, `(cd . && node --test);`, `node --test | (cat)\n`, `node --test && a=1\n`) passed identically to `1b77ed7^`.
- held: Finding 3 closure (`03badec`) — `recheck-review4.test.js` (`wrapper flags`), all 16 tested wrapper forms in `tests/evals.test.js:355`, space-separated flags (`xargs -I FILE`, `-0 -I f`, `-0I f`, `-J`, `-L`, `-n`, `-P`, `-E`, `-d`, `-a`, `timeout -s`/`-k`/`--signal`, `gtimeout`, `env -u`/`-C`/`--unset`/`--chdir`, `nice -n`, `time -o`/`-f`, `caffeinate -t`, `exec -a`, `parallel -j`), boolean flags, dangling wrappers (`env -u FOO`, `xargs -I`), and non-wrapper rejection (`grep -I`) all passed.
- held: Single-cell multi-round table reordered (`| Pacing | Results |`), three separate per-round tables reordered, prose `behind` with word `"run"`, and prose duplicate rounds (`1, 1, 3`) — all four behaved identically on `33ab7db^` and HEAD (not regressions of `33ab7db`).
- not run: Live Claude Code sessions, billing guards against a live account, sandbox enforcement, and re-scoring of private stored sessions were outside this local re-check.

## Verdict

Two MEDIUM merge blockers (regressions #1 and #2 introduced by `33ab7db` and `03badec`), two LOW follow-ups (regressions #3 and #4 introduced by `33ab7db`), one LOW [outside re-check] follow-up (#5), zero CRITICAL, zero HIGH. All three fixed findings from [pre-pr-review-5.md](pre-pr-review-5.md) are closed at their stated triggers. After remediating findings #1 and #2, `node --test docs/reviews/yt-ad-optimizer-77/repro/recheck-review5.test.js` and the repository CI checks must pass.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (MEDIUM) | `93a942f` yt-ad-optimizer#77 pre-PR review 8 finding 1: a note about a round moved the counts beside it | red→green: `node --test --test-name-pattern='notes column mentioning a round' docs/reviews/yt-ad-optimizer-77/repro/recheck-review5.test.js`; 8 new tables in the suite | proved by execution |
| 2 (MEDIUM) | `34eb042` yt-ad-optimizer#77 pre-PR review 8 finding 2: an option with its word attached hid the command behind it | red→green: `node --test --test-name-pattern='attached wrapper flag operands' docs/reviews/yt-ad-optimizer-77/repro/recheck-review5.test.js`; 6 new wrappers in the suite | proved by execution |
| 3, 4, 5 (LOW) | none | reported, not fixed | deferred |

After the last fix: `node --test tests/*.test.js` 267/267, the syntax check passes, and all 32 repro cases in `repro/` pass. No verify agent ran: every fixed finding is MEDIUM and proved by execution. The 30 stored sessions of the two tasks these fixes touch were graded again, and each has the same score as before.

### Known gaps, deferred

- LOW, findings 3, 4 and 5 above.
- LOW, older than these fixes: `timeout 1.5m node ...` is not read as a run of `node`, because only whole numbers are taken as a time.

### Approach decisions, as built

- A column names a round as "Round 1", "R1" or "1". A row names it only in a cell in front of the counts that begins with the round, so a note behind them is never read.
- An option takes the next word only when no option that takes a word stands before it in the same cluster.
