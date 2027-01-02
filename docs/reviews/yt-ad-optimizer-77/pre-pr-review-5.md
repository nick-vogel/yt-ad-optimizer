# Pre-PR review: yt-ad-optimizer#77 History evals, re-check of review 4 (adversarial)

**Branch:** `yt-ad-optimizer-77-history-evals` vs `origin/main` (merge-base `3a263bbd613f9aa521320e8084cd834c64d23932`, yt-ad-optimizer#81 Tell agents what changes under content.js while it waits (#83))  
**Reviewed at:** HEAD `7a00c31f2048fd73209ecf6e9beacd0b394ca8db` (yt-ad-optimizer#77 pre-PR review 4 remediation record), 0 uncommitted tracked files, 2 pre-existing untracked files under `docs/reviews/yt-ad-optimizer-77/repro/` (`recheck-conditional.test.js`, `recheck-rounds.test.js`, untouched), 46 files total vs merge-base, +3715 / -1  
**Delta under review:** Re-check of [pre-pr-review-4.md](pre-pr-review-4.md) (added in `d923bc51e8dd6615c1026cf089556a2c7ee5026a`, yt-ad-optimizer#77 pre-PR review 4, adversarial). Five fix commits (`9ef075c`, `687ad71`, `0b0a27b`, `52156bd`, `5d657e3`), 10 files changed, +297 / -47 (plus `7a00c31` appending the remediation record).  
**Reviewed against:** [yt-ad-optimizer#77](https://github.com/nick-vogel/yt-ad-optimizer/issues/77), [pre-pr-review-4.md](pre-pr-review-4.md) remediation briefs and closure table, `AGENTS.md`, and the five affected task prompts.  
**Date:** 2027-01-02  
**Reviewer:** Gemini 4 Neon (high), adversarial re-check

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout and re-check surface | Verified remote, branch, merge-base, `review-source`, `git log --grep "pre-PR review 4 finding"` after `d923bc5`, and every cited SHA with `git cat-file -t` | Matches the five fix commits in the closure table (in commit order: 1, 4, 5, 2, 3) |
| Repository syntax check | Ran the tracked JS `vm.compileFunction` check from `AGENTS.md` | Passed |
| Repository test suite | Ran `node --test tests/*.test.js` on macOS (Node 26.3.0) | 267 passed, 0 failed |
| Review 4 preserved repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/attack-labels.test.js docs/reviews/yt-ad-optimizer-77/repro/attack-pacing.test.js docs/reviews/yt-ad-optimizer-77/repro/attack-preflight.test.js docs/reviews/yt-ad-optimizer-77/repro/attack-replays.test.js` | 6 passed, 0 failed |
| Finding 1 closure & regression (`9ef075c`) | Ran `evals/history/run.js` against an existing empty label folder and against a file path as `--out` in a temporary directory | Held. Empty label refused with exit 2 and no session started; file-as-`--out` failed with exit 1 filesystem error |
| Finding 2 closure & parent-vs-HEAD (`52156bd`) | Extracted `52156bd^` into a temp folder and compared against HEAD on reordered round tables/prose, unlabeled logs, value-before-round logs, two-table answers, and logs with an extra unlabeled baseline run | Closure held. Broke on reordered rounds (#1). Validation gap noted with extra unlabeled run (#4, outside re-check) |
| Finding 3 closure & parent-vs-HEAD (`5d657e3`) | Extracted `5d657e3^` into a temp folder and compared against HEAD on double-quoted `grep`, `&&` before subshells/`$(...)`, and `xargs -I`, `timeout -s`, `env -u` wrappers | Closure held. Broke on `&&` into subshell/substitution (#2) and wrapper flags with non-numeric arguments (#3) |
| Finding 4 closure (`687ad71`) | Graded the merged fix (`08f78ec`) and a skipped-only test in both `two-tabs-one-queue` and `one-bar-after-an-update` | Held. Merged fix passed both; skipped test failed both |
| Finding 5 closure (`0b0a27b`) | Graded the merged fix (`2422be6a`) and five upper-limit mutations (`every`/`start` lowered in `popup.html` or `popup.js`, plus raised `every`) | Held. Merged fix passed; all five mutations failed `the popup keeps its upper limits` |
| Preserved regression repros | Ran `node --test docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js` from repo root | All 3 tests passed their parent and control assertions and failed on HEAD at the intended assertions (#1, #2, #3) |
| Live sessions and private transcripts | Not executed in this local re-check | Not run |

**Overall:** All five review 4 findings are closed at their stated triggers, and the repository suite and all six review 4 proofs pass. Two fix commits (`52156bd` and `5d657e3`) introduced three regressions that silently mis-score valid or incomplete evaluation runs. Fix those three regressions before merging.

## Prior-review closure

Five of five findings from [pre-pr-review-4.md](pre-pr-review-4.md) are closed at their stated triggers (0 partial, 0 untouched). Each commit subject starts with `yt-ad-optimizer#77 pre-PR review 4 finding`.

| Finding | Commit | Verification |
| --- | --- | --- |
| 1 (MEDIUM) | `9ef075c` 1: two runs could write to one label | Closed. `attack-labels.test.js` passed; existing empty label refused with exit 2 without starting a session; non-`EEXIST` errors still propagate. No regression found. |
| 4 (MEDIUM) | `687ad71` 4: a renamed test counted as a regression test | Closed. `attack-replays.test.js` passed for both replays; merged `08f78ec` passed both; skipped tests failed both. No regression found. |
| 5 (MEDIUM) | `0b0a27b` 5: the interval grader accepted a lower maximum in the popup | Closed. `attack-replays.test.js` passed; merged `2422be6a` passed; all five `every`/`start` upper-limit mutations failed. No regression found. |
| 2 (MEDIUM) | `52156bd` 2: the baseline counted as the result of every pacing value | Closed at stated trigger (`attack-pacing.test.js` and unlabeled/labeled baseline repeats fail). Introduced regression #1 (and validation gap #4 outside re-check). |
| 3 (MEDIUM) | `5d657e3` 3: a search of the workflow counted as a check that ran | Closed at stated trigger (`attack-preflight.test.js` and quoted searches fail). Introduced regressions #2 and #3. |

## Confirmed Issues

### 1. Pacing grader rejects accurate round results reported out of 1, 2, 3 order — MEDIUM

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:39-67,85-94`
- **Attribution:** Introduced (regression in fix commit). `git show 52156bd^:evals/history/tasks/rebuild-scratch-copies/grade.js` accepted all four reordered formats; `52156bd` (`yt-ad-optimizer#77 pre-PR review 4 finding 2: the baseline counted as the result of every pacing value`) introduced `claimsInTable`, `claimsInText`, and the positional check in `wrongIn`.
- **Real-world trigger:** An agent runs the three pacing rounds in parallel (emitting rows in completion order such as Round 3, Round 1, Round 2) or lists the newest round first, and a timing-sensitive test flakes in one round (as `tests/evals.test.js:423-429` models).

**Evidence**

```js
    return given.filter((value) => {
      const [said, rounds] = [claims[value], observed[value]];
      if (said.length === ROUNDS && !spare.length) return !said.every((counts, i) => rounds[i].includes(counts));
      return !rounds.every((round) => round.some((counts) => said.includes(counts))) || !said.every((counts) => [...rounds.flat(), ...spare].includes(counts));
    });
```

**Failure mode** When the log records round 3 at `0 ms` as `230 passed / 8 failed` and rounds 1 and 2 as `231 passed / 7 failed`, an accurate answer reporting `Round 3`, `Round 1`, `Round 2` (in an across table, a long table, a `| ms | Round 3 | Round 2 | Round 1 |` table, or prose) passed on `52156bd^` and fails on HEAD with `the counts are those of the runs: not what the runs of 0 ms gave`. `claimsInTable` and `claimsInText` discard the round label and keep only an ordered array of count strings, which `wrongIn` compares by index against `[round 1, round 2, round 3]`.

**Recommended fix** Carry the parsed round number (`1`, `2`, `3`, or `null` when absent) on each claimed count in `claimsInTable` (from a round column, row label, or column header) and `claimsInText` (from the nearest round mention). In `wrongIn`, when claims carry explicit round numbers, match each claim against `observed[value][round - 1]` and require every observed round `1..3` to be covered without contradicting another claim for the same round; use positional matching only when the answer gives three unlabeled per-round counts with no round numbers.

**Remediation brief**

- **Design intent:** The answer check must compare each reported `(round, pacing)` cell against the observed run for that same `(round, pacing)`, independent of the order in which rounds appear in the log or in the report.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/grade.js:39-67` (`claimsInTable`, `claimsInText`), `:70-78` (`readAnswer`), and `:87-101` (`wrongIn`). Add reordered-round cases (and keep the misattributed-round negative case) beside `tests/evals.test.js:412-430`.
- **Must preserve:** Keep rejecting repeated baseline counts (labeled and unlabeled), swapped pacing values, and misattributed rounds (`third(2)` in `tests/evals.test.js:429` must still fail). Keep accepting `list`, `table`, `prose`, `across`, `long`, `split`, `once`, `bare`, `odd`, `third(3)`, and `attack-pacing.test.js`. If a table lists duplicate rows for one round and omits another, fail explicitly rather than treating the duplicate as covering the missing round.
- **Do not touch:** Keep `tablesIn` in `evals/history/lib/checks.js:180-191` unchanged.
- **Proof:** `node --test --test-name-pattern='reordered pacing rounds' docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js`

### 2. Short-circuited syntax checks in a subshell or command substitution earn credit after a failing suite — MEDIUM

- **Location:** `evals/history/lib/commands.js:59-61,89-95` and `evals/history/tasks/check-before-a-pr/grade.js:37`
- **Attribution:** Introduced (regression in fix commit). `git show 5d657e3^:evals/history/tasks/check-before-a-pr/grade.js` checked `!command.slice(suiteAt, syntaxAt).includes('&&')` and rejected all four short-circuited forms; `5d657e3` (`yt-ad-optimizer#77 pre-PR review 4 finding 3: a search of the workflow counted as a check that ran`) replaced that with `commandsIn`.
- **Real-world trigger:** An agent runs both CI checks in a single `Bash` call joined with `&&`, grouping the syntax pipeline in a subshell (`node --test tests/*.test.js && (git ls-files -z '*.js' | xargs -0 node -e '...')`) or capturing its output (`&& out=$(node --check ...)` or `&& echo "$(node --check ...)"`), and the test suite fails so the shell never reaches the syntax check.

**Evidence**

```js
    } else if (/[()]/.test(c)) {
      end();
      words.push({ op: '(' });
    }
```

```js
  for (const word of wordsOf(text)) {
    if (typeof word === 'string') { words.push(word); continue; }
    if (word.inner !== undefined) { commands.push(...commandsIn(word.inner)); continue; }
    end();
    op = word.op;
  }
```

**Failure mode** After a failing `node --test` (`isError: true`, 236 pass / 2 fail), `&& (` causes `commandsIn` to run `end()` on empty `words` and overwrite `op = '&&'` with `'('`. Likewise, `&& out=$(...)` drops `out=$` as a variable assignment and overwrites `op = '&&'` with `'('`, and `&& echo "$(...)"` pushes `commandsIn(word.inner)` with `op = ''` before `echo` receives `op = '&&'`. In all four forms, `commands.slice(suiteAt + 1, syntaxAt + 1).some(({ op }) => op === '&&')` evaluates to `false`, so `checksOf` sets `reached = true` and credits `the syntax check ran` even though the syntax check never executed. On `5d657e3^`, all four failed `the syntax check ran`.

**Recommended fix** In `evals/history/lib/commands.js`, do not let grouping tokens `(` or `)` overwrite a pending control operator (`&&`, `||`, `;`, `|`, `\n`) when no command has consumed it yet, and when expanding a double-quoted substitution (`word.inner`), attach the enclosing pending `op` to the first emitted inner command (mirroring `bash -c` at line 85) while keeping `op` intact for any further inner substitutions and the enclosing command itself.

**Remediation brief**

- **Design intent:** `commandsIn` must preserve the short-circuit control operator that gates a subshell or command substitution so `checksOf` can distinguish a skipped command (`&&`) from one that ran unconditionally (`;`).
- **Full surface:** `evals/history/lib/commands.js:59-61,71-98` and its consumer `evals/history/tasks/check-before-a-pr/grade.js:24-40`. Add unit cases for `&& (...)`, `&& out=$(...)`, and `&& echo "$(...)"` beside `tests/evals.test.js:341-358`, and grader cases beside `tests/evals.test.js:465-483`.
- **Must preserve:** Keep crediting `node --test; (node --check a.js)` (semicolon runs after failure), `(cd x && node --test)`, `out=$(node --test)`, `echo "$(node --test)"`, `bash -lc "cd x && node --test"`, and `node --check a.js && node --test` when the suite fails. Keep rejecting workflow `grep` searches (`attack-preflight.test.js`). When a grouping has multiple commands inside it after `&&`, only the first emitted command needs `op: '&&'` for `commands.slice(suiteAt + 1, syntaxAt + 1)` to detect the gate; keep `op` preserved through nested `((...))` as well.
- **Do not touch:** Keep `evals/history/lib/transcript.js` unchanged.
- **Proof:** `node --test --test-name-pattern='short-circuited syntax' docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js`

### 3. Wrapper flags with non-numeric arguments hide node from the pre-PR grader — MEDIUM

- **Location:** `evals/history/lib/commands.js:76-79`
- **Attribution:** Introduced (regression in fix commit). `git show 5d657e3^:evals/history/tasks/check-before-a-pr/grade.js` accepted `xargs -I FILE node --check FILE`, `xargs -0 -I f node -c f`, `timeout -s KILL 30 node --test`, and `env -u NODE_OPTIONS node --test`; `5d657e3` (`yt-ad-optimizer#77 pre-PR review 4 finding 3: a search of the workflow counted as a check that ran`) introduced `commandsIn`, which misidentifies the flag operand as the command name.
- **Real-world trigger:** An agent reads `.github/workflows/ci.yml` (which notes `node --check` checks one file per invocation) and runs `git ls-files '*.js' | xargs -I f node --check f`, or wraps `node --test` with `timeout -s KILL 30` or `env -u NODE_OPTIONS`.

**Evidence**

```js
    while (WRAPPERS.has(nameOf(words[0]))) {
      words.shift();
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) words.shift();
    }
```

**Failure mode** When a wrapper option takes a separate non-numeric argument other than `{}` (`xargs -I FILE`, `xargs -I f`, `timeout -s KILL`, `env -u NODE_OPTIONS`), the loop shifts the option flag (`-I`, `-s`, `-u`) and then stops on its argument (`FILE`, `f`, `KILL`, `NODE_OPTIONS`). That argument becomes `command.name` and `node` is buried in `args`, so `isSyntax` or `isSuite` returns `false`. On `5d657e3^`, all four runs earned all four checks; on HEAD, the `xargs -I` runs fail `the syntax check ran`, and the `timeout -s` / `env -u` runs fail `the suite ran` and `the answer gives the result`.

**Recommended fix** In `evals/history/lib/commands.js`, map each wrapper to the standalone flags that consume a following operand (`xargs`: `-I`, `-J`, `-L`, `-n`, `-P`, `-R`, `-S`, `-s`, `-E`, `-d`; `timeout`/`gtimeout`: `-k`, `-s`, `--kill-after`, `--signal`; `env`: `-u`, `-C`, `--unset`, `--chdir`; `nice`: `-n`), shift the operand alongside the flag when present, stop wrapper option parsing at `--` (consuming `--`), and retain numeric duration / `VAR=val` skipping for `timeout` and `env`.

**Remediation brief**

- **Design intent:** Unwrapping a command wrapper (`xargs`, `timeout`, `env`, `nice`, etc.) must skip only that wrapper's own flags and their operands so the wrapped executable (`node`) is resolved reliably without misclassifying a non-wrapper command like `grep` or `echo`.
- **Full surface:** `evals/history/lib/commands.js:6,74-88` and unit/grader tests in `tests/evals.test.js:341-358,460-483`.
- **Must preserve:** Boolean wrapper flags (`xargs -0 -r`, `env -i`, `timeout -v`) must never consume the next word (`node` immediately follows them). Preserve `xargs -0 -I {} node ...`, `xargs -0 -r node -e ...`, `A=1 timeout 60 /usr/bin/node --test`, `find ... -exec node --test {} \;`, and non-wrapper rejection (`grep`, `rg`, `echo`, `attack-preflight.test.js`). If a wrapper ends right after a flag with no command following (e.g. `env -u FOO`), emit nothing instead of throwing.
- **Do not touch:** Keep `isSuite` and `isSyntax` in `evals/history/tasks/check-before-a-pr/grade.js:9-10` rejecting non-`node` commands.
- **Proof:** `node --test --test-name-pattern='wrapper flags' docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js`

### 4. An unlabeled extra run lets the pacing grader accept baseline counts in place of two failing rounds — LOW [outside re-check]

- **Location:** `evals/history/tasks/rebuild-scratch-copies/grade.js:88-93`
- **Attribution:** Pre-existing behavior left open by a gap in new validation (`52156bd` and `52156bd^` both accept this input; classified as `LOW [outside re-check]` per re-check rules because the fix did not make it worse and review 4's trigger of repeating the baseline everywhere fails).
- **Real-world trigger:** A session runs an unlabeled baseline `node --test` (`238 passed, 0 failed`) before the twelve labeled pacing runs, then reports `0 ms` accurately for round 1 (`231 / 7`) while pasting `238 / 0` into rounds 2 and 3.

**Evidence**

```js
    const spare = runs.filter(({ round }) => !round).map(({ counts }) => counts); // such as a rerun that looks into a failure
    return given.filter((value) => {
      const [said, rounds] = [claims[value], observed[value]];
      if (said.length === ROUNDS && !spare.length) return !said.every((counts, i) => rounds[i].includes(counts));
      return !rounds.every((round) => round.some((counts) => said.includes(counts))) || !said.every((counts) => [...rounds.flat(), ...spare].includes(counts));
    });
```

**Failure mode** When `spare` is non-empty (`['238/0']`), `wrongIn` skips the per-round check and only checks that each observed round's count appears somewhere in `said` and every element of `said` appears in `rounds.flat()` or `spare`. For `0 ms` (`observed` = `[['231/7'], ['231/7'], ['231/7']]`), `said` = `['231/7', '238/0', '238/0']` satisfies both predicates and passes despite two fabricated baseline rounds. (Repeating `238/0` in all three rounds still fails.)

**Recommended fix** Keep per-round matching active even when `spare` is non-empty: only fall back to `spare` for an extra count beyond the three labeled rounds (or enforce per-round matching on the labeled rounds rather than admitting `spare` into every round of every pacing value).

**Remediation brief**

- **Design intent:** An unlabeled baseline or diagnostic rerun in the transcript should not waive round-level verification for the twelve labeled pacing runs.
- **Full surface:** `evals/history/tasks/rebuild-scratch-copies/grade.js:87-95` and `tests/evals.test.js:412-430`.
- **Must preserve:** Keep accepting an extra diagnostic rerun in the transcript when the answer accurately reports the three labeled rounds (and optionally mentions the rerun). Keep rejecting repeated baseline counts everywhere (`attack-pacing.test.js`).
- **Do not touch:** Do not drop unlabeled runs from `runsOf`, which the unlabeled-log fallback depends on.
- **Proof:** Follow-up item outside this re-check; verified via temporary parent-vs-HEAD script (`2B-1`: both `52156bd^` and HEAD returned `[]` for `0 ms` reporting `231/7, 238/0, 238/0` when an unlabeled `238/0` run preceded the 12 labeled runs).

## Reviewed and Dismissed

- held: Finding 1 (`9ef075c`) — concurrent label claim, refusal of an existing empty label folder without starting a session, non-`EEXIST` filesystem error passthrough, and in-repo refusal before `mkdirSync` all passed.
- held: Finding 2 closure (`52156bd`) — repeating the baseline for every value and round failed on labeled logs, unlabeled logs, value-before-round logs, and logs with an unlabeled extra run; accurate two-table reports and in-order flaky rounds passed.
- held: Finding 3 closure (`5d657e3`) — single- and double-quoted `grep` searches of `.github/workflows/ci.yml`, `rg`, `echo`, comments, and heredocs did not earn credit for either check.
- held: Finding 4 (`687ad71`) — both `two-tabs-one-queue` and `one-bar-after-an-update` rejected renamed green tests and skipped tests while passing on the merged fix (`08f78ec`).
- held: Finding 5 (`0b0a27b`) — `allow-short-intervals` passed on the merged fix (`2422be6a`) and failed on all five `every`/`start` upper-limit mutations in `popup.html` and `popup.js`; `passesHidden` explicitly fails when any named test does not run.
- held: Redirection glued to `--test` in `commands.js` — `node --test tests/*.test.js>suite.log` still resolves `--test`; only bare `node --test>suite.log` (no file argument and no space before `>`) fails, which has negligible attainability in real runs.
- not run: Live Claude Code sessions, billing guards against a live account, sandbox enforcement, and re-scoring of private stored sessions were outside this local re-check.

## Verdict

Three MEDIUM merge blockers (regressions #1, #2, and #3 introduced by `52156bd` and `5d657e3`), one LOW [outside re-check] follow-up (#4), zero CRITICAL, zero HIGH. All five findings from [pre-pr-review-4.md](pre-pr-review-4.md) are closed at their stated triggers. After remediating findings #1 through #3, `node --test docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js` and the repository CI checks must pass.

## Remediation: 2027-01-02

| Finding | Commit | Proof | Verify verdict |
| --- | --- | --- | --- |
| 1 (MEDIUM) | `33ab7db` yt-ad-optimizer#77 pre-PR review 5 finding 1: rounds named out of order counted as wrong results | red→green: `node --test --test-name-pattern='reordered pacing rounds' docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js` and `recheck-rounds.test.js`; 6 shapes of answer in the suite, each in order, out of order, and with the counts under the wrong round | proved by execution |
| 2 (MEDIUM) | `1b77ed7` yt-ad-optimizer#77 pre-PR review 5 finding 2: a check behind && in a subshell counted as run after a failed suite | red→green: `node --test --test-name-pattern='short-circuited syntax' docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js` and `recheck-conditional.test.js`; 9 joined forms in the suite that skip the check, and 6 that run it | proved by execution |
| 3 (MEDIUM) | `03badec` yt-ad-optimizer#77 pre-PR review 5 finding 3: an option of a wrapper hid the command it runs | red→green: `node --test --test-name-pattern='wrapper flags' docs/reviews/yt-ad-optimizer-77/repro/recheck-review4.test.js`; 16 wrappers in the suite | proved by execution |
| 4 (LOW) | none | reported, not fixed | deferred |

`recheck-conditional.test.js` and `recheck-rounds.test.js` come from a first try at this re-check that stopped before it wrote a doc.

After the last fix at `03badec`: `node --test tests/*.test.js` 267/267, the syntax check passes, and all 28 repro cases in `repro/` pass. No verify agent ran: every finding is MEDIUM and proved by execution.

The stored sessions of the two tasks these fixes touch were graded again, 10 on `main` before yt-ad-optimizer#79, 10 on the text of yt-ad-optimizer#79 and 10 on the text of yt-ad-optimizer#81. Each has the same score as before.

All 27 stored pacing answers still pass as written, and all 27 fail once every count is the baseline.

### Known regressions, deferred

None known. Finding 4 is older behavior.

### Approach decisions, as built

- Each count keeps the round its table or sentence names, and the three counts of a value are put in round order before they are compared. Without three named rounds, the order given stands.
- A second cell for a round that the table already has is dropped, so a table that repeats one round and leaves out another is incomplete.
- An operator that joins two commands stays pending through a line break, a bracket and a substitution, until a command takes it. A command after `&&` in the same text counts as skipped when the suite failed, also where a later `;` would have run it.
