# Pre-PR review: yt-ad-optimizer#77 history evals (adversarial)

**Branch:** `yt-ad-optimizer-77-history-evals` vs `b8ac82ce1cddcb3e9ee437ea84b34ea5fd954bce` (merge-base `b8ac82c`, `yt-ad-optimizer#77 pre-PR review 8 remediation record`)
**Reviewed at:** HEAD `03c2017c7d40121d4f4b8c6e867b64af6109855f` (`yt-ad-optimizer#77 pre-PR review 11 (re-check of review 10)`), working tree clean at review start; 6 files total (+366 / −2), 2 code/test files (`evals/history/lib/commands.js`, `tests/evals.test.js`, +8 / −2)
**Reviewed against:** issue `nick-vogel/yt-ad-optimizer#77`, `AGENTS.md`, and `evals/history/lib/commands.js` contract
**Date:** 2027-01-02
**Reviewer:** Gemini Neon (High), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| CI syntax check | `git ls-files -z '*.js' \| xargs -0 node -e '...'` (`vm.compileFunction`) | Pass |
| Unit test suite | `node --test tests/*.test.js` | Pass (267/267, 0 fail) |
| Attack 1: wrapper before subshell after `&&` (`time (node --check a.js)`) | Executed against `HEAD`, `$BASE`, `grade.js`, `bash`, and `zsh` | Broke (Finding 3, LOW, pre-existing untouched) |
| Attack 2: `command -v` / `command -V` lookup vs execution | Executed against `HEAD`, `$BASE`, `grade.js`, and `bash` | Broke (Finding 1, LOW, introduced) |
| Attack 3: `timeout`/`gtimeout` float & day durations and `env -S` | Executed against `HEAD`, `$BASE`, and `grade.js` | Broke (Finding 4, LOW, pre-existing untouched) |
| Attack 4: hang/crash stress across `command`, `nohup`, chained & 2,000-flag inputs | Executed 18 cases in bounded child processes (1500 ms timeout) | Held |
| Attack 5: `nohup A=1` invalid shell command & `--` option termination | Executed against `HEAD`, `$BASE`, `grade.js`, and `bash` | Broke (Finding 2, LOW, introduced) |
| Attack 6: `find -exec` with `sh -c`, `command -p`, and `env` | Executed against `HEAD` and `$BASE` | Broke (Finding 5, LOW, pre-existing untouched) |
| Attack 7: prototype names (`constructor`, `__proto__`, `toString`), empty/whitespace inputs | Executed against `HEAD` | Held |
| Attack 8: truncated / failing wrapper commands (`command -p; ...`, `nohup -- && ...`, `env -u; ...`) | Executed against `HEAD` | Held |
| Attack 9: operator preservation around `command -p` / `nohup --` in `check-before-a-pr/grade.js` | Executed 6 `&&`/subshell/`$()`/`"$()"`/`;` cases against `grade.js` | Held |
| Attack 10: red-before-green on new tests & 16-case differential vs `$BASE` | Executed new test inputs and 16 non-`command`/non-`nohup` inputs on `$BASE` and `HEAD` | Held (all 5 new cases time out on `$BASE`, 0/16 diffs) |
| Attack 11: CI pipeline, nested wrappers, log redirection, and heredoc with `command -p` / `nohup --` | Executed 6 cases on `HEAD` and `$BASE` | Held (all 6 timed out on `$BASE`, pass on `HEAD`) |
| Attack 12: interleaved redirections before utility & `bash -c --` | Executed against `HEAD` and `$BASE` | Broke (Finding 6, LOW, pre-existing / exposed) |
| Attack 13: concurrency and shared mutable state in `commandsIn` | Static read of `evals/history/lib/commands.js:7-121` | Cleared |

**Overall:** Commit `302c573` cleanly eliminates the infinite loop on `command` and `nohup` options without regressing any non-`command`/non-`nohup` input (0/16 differential diffs, 267/267 suite tests pass, and all 5 newly added test cases time out on `$BASE`). Adversarial execution proved 6 breaks, all **LOW**: 2 stem from the generic wrapper-stripping loop now running on `command`/`nohup` (no realistic user path breaks the only production caller `check-before-a-pr/grade.js`), and 4 are pre-existing parser limitations untouched by `b8ac82ce..HEAD`. There are zero merge blockers; all 6 findings are follow-up material.

## Confirmed Issues

### 1. `command -v` and `command -V` lookups are reported as executed commands — LOW
- **Location:** `evals/history/lib/commands.js:95-100` (and `evals/history/lib/commands.js:10`, `tests/evals.test.js:358`)
- **Attribution:** Introduced. On `$BASE` (`git show b8ac82ce1cddcb3e9ee437ea84b34ea5fd954bce:evals/history/lib/commands.js`), `commandsIn('command -v node')` hung in an infinite loop (`ETIMEDOUT`). Commit `302c573` (`yt-ad-optimizer#77 pre-PR review 10 finding 1: an option of command or nohup hung the grader`) replaced the hang by unconditionally shifting `-v` and emitting `{ name: 'node', args: [], op: '' }`, and pinned that output in `tests/evals.test.js:358`.
- **Real-world trigger:** A Claude Code session runs `command -v node` or `command -V git` to check whether a binary is installed without running it. Capped at **LOW**: the only production caller (`evals/history/tasks/check-before-a-pr/grade.js:9-10`) requires `node` flags (`--test`, `--check`, `-c`, `compileFunction(`, `vm.Script(`) that never appear in real `command -v` lookups, so `grade.js` produces the right grade on all real `command -v` commands; triggering `isSuite` via `command -v node --test` requires a manufactured input. Upgrade to MEDIUM if a grader is added that checks `commandsIn` by `name` alone without requiring arguments (check via `git grep commandsIn evals/`).

**Evidence** — `evals/history/lib/commands.js:95-100`:
```js
    while (WRAPPERS.has(nameOf(words[0]))) {
      const takesNext = WRAPPERS.get(nameOf(words.shift()));
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
        const option = words.shift();
        if (takesNext && takesNext.test(option)) words.shift();
      }
    }
```

**Failure mode** — `command -v node`, `command -V node`, `command -pv node`, and `command -v node && command -v git` only query command resolution in POSIX/bash/zsh (`bash -c 'command -v node'` prints `/opt/homebrew/bin/node` without executing `node`), yet `commandsIn` emits `{ name: 'node', args: [], op: '' }` (and `{ name: 'git', args: [], op: '&&' }`), contradicting the module contract at `evals/history/lib/commands.js:3-4` ("Splits what a session gave to Bash into the simple commands it runs"). Proved by `node --test --test-name-pattern="finding 1" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js`.

**Recommended fix** — Track the wrapper name before shifting and, when it is `command` and any option before `--` matches `/^-[^vV\W]*[vV]/`, discard `words` and return from `end()` without emitting the looked-up names; update `tests/evals.test.js:358` to assert `[]`:
```diff
--- a/evals/history/lib/commands.js
+++ b/evals/history/lib/commands.js
@@ -93,10 +93,16 @@ function commandsIn(text) {
   const end = () => {
     while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]))) words.shift();
     while (WRAPPERS.has(nameOf(words[0]))) {
-      const takesNext = WRAPPERS.get(nameOf(words.shift()));
+      const wrapper = nameOf(words.shift());
+      const takesNext = WRAPPERS.get(wrapper);
+      let lookup = false;
       while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
         const option = words.shift();
+        if (option === '--') break;
+        if (wrapper === 'command' && /^-[^vV\W]*[vV]/.test(option)) lookup = true;
         if (takesNext && takesNext.test(option)) words.shift();
       }
+      if (lookup) { words = []; return; }
     }
     const [first, ...args] = words;
```

**Remediation brief**
- **Design intent:** `commandsIn` extracts only commands that actually execute so graders can trust `{ name, args, op }`. POSIX `command` executes its operand under `command` or `command -p`, whereas `command -v` and `command -V` (including combined `-pv`/`-vp`) are pure lookup queries that never execute their operands.
- **Full surface:** `evals/history/lib/commands.js:95-100` (`commandsIn` wrapper loop) and `tests/evals.test.js:358` (change `assert.deepEqual(names('command -v node && command -v git'), ['node', 'git'])` to `[]`). Only production caller is `evals/history/tasks/check-before-a-pr/grade.js:7,23,35`.
- **Must preserve:** `command node --test`, `command -p node --check a.js`, `command -- node --check a.js`, `command -p -- node --test`, and `command -p node -v` (where `-v` belongs to `node`, not `command`) must continue emitting `node`. Also preserve termination on bare `command -v` and `timeout -- 30 node --test` (note: if breaking on `--` inside the loop, ensure `timeout -- 30 node --test` still consumes its positional duration `30` or scope the `--` break appropriately so `timeout` keeps working). Suite: `node --test tests/evals.test.js`.
- **Do not touch:** Hang-stress handling for bare/chained wrappers (Reviewed and Dismissed, Attack 4) and `&&`/subshell operator preservation around `command -p` (Attack 9).
- **Proof:** `node --test --test-name-pattern="finding 1" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js` (fails on HEAD, must pass after fix).

---

### 2. `nohup A=1` is credited as executing the following command and `--` does not terminate wrapper option parsing — LOW
- **Location:** `evals/history/lib/commands.js:95-100` (and `tests/evals.test.js:355`)
- **Attribution:** Introduced (newly produced by `302c573`). On `$BASE` (`b8ac82ce`), `nohup A=1 node --check a.js`, `command -- -foo`, and `nohup -- 10s` hung infinitely (`ETIMEDOUT`); on `HEAD`, `302c573` consumes `A=1`, `-foo`, and `10s` via the shared `/^-|^\d+[smh]?$|^\{\}$|^\w+=/` loop. (Pre-existing on `$BASE` for `env -- -foo`.)
- **Real-world trigger:** No plausible real-world user path. Real `nohup` rejects `A=1` immediately with exit status 127 (`nohup: A=1: No such file or directory`), so agents write `A=1 nohup ...` or `nohup env A=1 ...` instead, and real tools are not named `-foo` or `10s`. Capped at **LOW** under the manufactured/non-realistic input rule.

**Evidence** — `evals/history/lib/commands.js:95-100`:
```js
    while (WRAPPERS.has(nameOf(words[0]))) {
      const takesNext = WRAPPERS.get(nameOf(words.shift()));
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
        const option = words.shift();
        if (takesNext && takesNext.test(option)) words.shift();
      }
    }
```

**Failure mode** — `bash -c 'nohup A=1 echo RAN'` exits 127 with empty stdout because `nohup` does not parse `NAME=VALUE` assignments. Yet `commandsIn('node --test; nohup A=1 node --check a.js')` strips `A=1` and emits `{ name: 'node', args: ['--check', 'a.js'], op: ';' }`, causing `check-before-a-pr/grade.js` to mark `the syntax check ran: true` on a failing suite call even though `node --check` never ran. Likewise, `commandsIn('command -- -foo')` and `commandsIn('nohup -- 10s')` return `[]` instead of `[{ name: '-foo', ... }]` and `[{ name: '10s', ... }]`. Proved by `node --test --test-name-pattern="finding 2" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js`.

**Recommended fix** — Restrict `^\w+=` consumption to `env` (the only wrapper in `WRAPPERS` that accepts trailing `NAME=VALUE` operands), restrict `^\d+[smh]?$` to `timeout`/`gtimeout`, and stop the option loop after shifting `--` (except allowing the positional duration for `timeout`/`gtimeout`); remove `'nohup A=1'` from the valid-wrapper array in `tests/evals.test.js:355`:
```diff
--- a/evals/history/lib/commands.js
+++ b/evals/history/lib/commands.js
@@ -93,10 +93,15 @@ function commandsIn(text) {
   const end = () => {
     while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]))) words.shift();
     while (WRAPPERS.has(nameOf(words[0]))) {
-      const takesNext = WRAPPERS.get(nameOf(words.shift()));
-      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
+      const wrapper = nameOf(words.shift());
+      const takesNext = WRAPPERS.get(wrapper);
+      const isTimeout = wrapper === 'timeout' || wrapper === 'gtimeout';
+      while (words.length && (/^-/.test(words[0]) || (wrapper === 'env' && /^\w+=/.test(words[0])) || (isTimeout && /^\d+[smh]?$/.test(words[0])) || (wrapper === 'xargs' && words[0] === '{}'))) {
         const option = words.shift();
+        if (option === '--') {
+          if (isTimeout && words.length && /^\d+[smh]?$/.test(words[0])) words.shift();
+          break;
+        }
         if (takesNext && takesNext.test(option)) words.shift();
       }
     }
```

**Remediation brief**
- **Design intent:** Each wrapper in `WRAPPERS` has distinct operand grammar: only `env` accepts trailing `NAME=VALUE` assignments, only `timeout`/`gtimeout` take a positional duration, and `--` terminates options for all wrappers (with `timeout`/`gtimeout` still taking their positional duration right after `--`).
- **Full surface:** `evals/history/lib/commands.js:95-100` and `tests/evals.test.js:355` (remove `'nohup A=1'` from the valid-wrapper loop and assert `nohup A=1 node --check a.js` does not emit `node`).
- **Must preserve:** `env -i A=1 node --check a.js`, `A=1 nohup node --check a.js`, `env -- node --check a.js`, `command -- node --check a.js`, `nohup -- node --check a.js`, `timeout 60 node --test`, `timeout -- 30 node --test`, and `xargs -I{} node --check a.js`. Suite: `node --test tests/evals.test.js`.
- **Do not touch:** Prototype-property and empty-input handling (Attack 7) and CI pipeline nested wrappers (Attack 11).
- **Proof:** `node --test --test-name-pattern="finding 2" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js` (fails on HEAD, must pass after fix).

---

### 3. `time` before a subshell after `&&` drops the `&&` operator and falsely credits `the syntax check ran` — LOW
- **Location:** `evals/history/lib/commands.js:115-117`
- **Attribution:** Pre-existing, untouched. `git show b8ac82ce1cddcb3e9ee437ea84b34ea5fd954bce:evals/history/lib/commands.js` returns the identical `[{"name":"node","args":["--test"],"op":""},{"name":"node","args":["--check","a.js"],"op":"("}]`; commit `302c573` did not modify lines 115-117 or `time`.
- **Real-world trigger:** A session runs `node --test && time (node --check a.js)` or `node --test && time -p (node --check a.js)` and `node --test` fails (`isError: true`). Both `bash` and `zsh` support `time ( ... )` and short-circuit on `false && time (echo RAN)` (exit 1, nothing runs), yet `check-before-a-pr/grade.js:42` credits `the syntax check ran`. Rated **LOW** because it is pre-existing and untouched by `b8ac82ce..HEAD` (follow-up ticket material per review conventions, not a merge gate for this delta) and timing a subshell after `&&` on a failing suite is uncommon.

**Evidence** — `evals/history/lib/commands.js:111-118`:
```js
  for (const word of wordsOf(text)) {
    if (typeof word === 'string') { words.push(word); continue; }
    if (word.inner !== undefined) { commands.push(...after(op, commandsIn(word.inner))); continue; }
    // A line break or a bracket after `&&`, `||` or `|` leaves the next command joined to the one before.
    if (words.every((one) => KEYWORDS.has(one) || /^\w+=\$$/.test(one)) && /^(?:&&|\|\|?)$/.test(op) && /^[\n(]$/.test(word.op)) continue;
    end();
    op = word.op;
  }
```

**Failure mode** — For `node --test && time (node --check a.js)`, `words` is `['time']` when `{ op: '(' }` arrives. Because `'time'` is in `WRAPPERS` and not `KEYWORDS`, line 115 does not `continue`; `end()` shifts `'time'`, finds `!first`, and pushes nothing, and line 117 overwrites `op = '&&'` with `'('`. `node --check a.js` is then emitted with `op: '('`, so `commands.slice(suiteAt + 1, syntaxAt + 1).some(({ op }) => op === '&&')` evaluates to `false` in `evals/history/tasks/check-before-a-pr/grade.js:42` and sets `reached = true` (`the syntax check ran: true`). Proved by `node --test --test-name-pattern="finding 3" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js`.

**Recommended fix** — Record whether `end()` emitted a command, and when `end()` emitted nothing while `op` is a list/pipe operator (`&&`, `||`, `|`) and `word.op` is `'('`, keep the existing `op` instead of overwriting it with `'('`:
```diff
--- a/evals/history/lib/commands.js
+++ b/evals/history/lib/commands.js
@@ -113,8 +113,10 @@ function commandsIn(text) {
     if (word.inner !== undefined) { commands.push(...after(op, commandsIn(word.inner))); continue; }
     // A line break or a bracket after `&&`, `||` or `|` leaves the next command joined to the one before.
     if (words.every((one) => KEYWORDS.has(one) || /^\w+=\$$/.test(one)) && /^(?:&&|\|\|?)$/.test(op) && /^[\n(]$/.test(word.op)) continue;
+    const before = commands.length;
     end();
-    op = word.op;
+    if (commands.length > before || !(/^(?:&&|\|\|?)$/.test(op) && word.op === '(')) op = word.op;
   }
   end();
   return commands;
```

**Remediation brief**
- **Design intent:** `op` records the control operator gating the next emitted command so `check-before-a-pr/grade.js` can tell whether a command after a failing `node --test` was skipped by `&&`. A wrapper or prefix before a subshell `(` (such as `time (` or `time -p (`) produces no standalone command of its own and must not erase the enclosing `&&` before the subshell body.
- **Full surface:** `evals/history/lib/commands.js:115-117` (`commandsIn` main loop) and `tests/evals.test.js:490` (`check-before-a-pr` short-circuit cases). Consumer: `evals/history/tasks/check-before-a-pr/grade.js:42`.
- **Must preserve:** `node --test && A=1\nnode --check a.js` MUST still overwrite `op` on `\n` (since `\n` ends the `&&` list and `node --check a.js` runs unconditionally), and `node --test; (node --check a.js)` must still credit `the syntax check ran`. All `tests/evals.test.js` short-circuit tests (`&& `, `&&\n`, `&& (`, `&& ((`, `&& {`, `&& out=$(`, `&& echo "$(`) must stay green. Suite: `node --test tests/evals.test.js`.
- **Do not touch:** `node --test && command -p node --check a.js` and `node --test && echo "$(nohup -- node --check a.js)"` (Attack 9).
- **Proof:** `node --test --test-name-pattern="finding 3" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js` (fails on HEAD, must pass after fix).

---

### 4. `timeout`/`gtimeout` floating-point or day durations and `env -S` fail to unwrap `node` — LOW
- **Location:** `evals/history/lib/commands.js:97` (and `evals/history/lib/commands.js:11`)
- **Attribution:** Pre-existing, untouched. `git show b8ac82ce1cddcb3e9ee437ea84b34ea5fd954bce:evals/history/lib/commands.js` contains the identical duration pattern `^\d+[smh]?$` and `env` regex without `-S`, and fails identically on all four inputs.
- **Real-world trigger:** A session runs `timeout 1.5s node --test`, `gtimeout 30.5 node --test`, `timeout 1d node --test`, or `env -S "node --test"` (all valid GNU/macOS invocations); `check-before-a-pr/grade.js` fails `the suite ran` and `the answer gives the result` even when the suite ran and passed. Rated **LOW** because it is pre-existing and untouched by `b8ac82ce..HEAD` (follow-up material, not a merge gate for this delta), and agents typically use integer seconds (`timeout 60`).

**Evidence** — `evals/history/lib/commands.js:11,95-100`:
```js
  env: /^-[^uCP\W]*[uCP]$|^--(?:unset|chdir)$/,
```
```js
    while (WRAPPERS.has(nameOf(words[0]))) {
      const takesNext = WRAPPERS.get(nameOf(words.shift()));
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
        const option = words.shift();
        if (takesNext && takesNext.test(option)) words.shift();
      }
    }
```

**Failure mode** — `commandsIn('timeout 1.5s node --test')` emits `{ name: '1.5s', args: ['node', '--test'], op: '' }`, `commandsIn('gtimeout 30.5 node --test')` emits `{ name: '30.5', ... }`, `commandsIn('timeout 1d node --test')` emits `{ name: '1d', ... }`, and `commandsIn('env -S "node --test"')` emits `{ name: 'node --test', args: [], op: '' }`. In `check-before-a-pr/grade.js`, `isSuite` returns `false` on all four. Proved by `node --test --test-name-pattern="finding 4" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js`.

**Recommended fix** — Accept decimal numbers and the `d` suffix in the duration pattern (`^\d+(?:\.\d+)?[smhd]?$`), and when `env` consumes `-S` or `--split-string`, recursively parse its string operand with `commandsIn` (combining with `after(op, ...)`):
```diff
--- a/evals/history/lib/commands.js
+++ b/evals/history/lib/commands.js
@@ -94,9 +94,14 @@ function commandsIn(text) {
     while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]))) words.shift();
     while (WRAPPERS.has(nameOf(words[0]))) {
-      const takesNext = WRAPPERS.get(nameOf(words.shift()));
-      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
+      const wrapper = nameOf(words.shift());
+      const takesNext = WRAPPERS.get(wrapper);
+      while (words.length && /^-|^\d+(?:\.\d+)?[smhd]?$|^\{\}$|^\w+=/.test(words[0])) {
         const option = words.shift();
+        if (wrapper === 'env' && (/^-[^S\W]*S$/.test(option) || option === '--split-string')) {
+          commands.push(...after(op, commandsIn(words.shift() || '')));
+          words = [];
+          return;
+        }
         if (takesNext && takesNext.test(option)) words.shift();
       }
     }
```

**Remediation brief**
- **Design intent:** GNU `timeout`/`gtimeout` durations are floating-point numbers with optional `s`/`m`/`h`/`d` suffixes, and `env -S` splits a single string argument into an assignment/command line that executes just like `bash -c`.
- **Full surface:** `evals/history/lib/commands.js:95-100` and unit tests in `tests/evals.test.js:355-359`. Consumer: `evals/history/tasks/check-before-a-pr/grade.js:7,23,35`.
- **Must preserve:** Integer durations (`timeout 60`, `timeout -k 5 --signal TERM 60`), `env -u`, `env -i A=1`, `env -uTMP`, `env -iu NODE_OPTIONS`, `env --`, and termination on bare `env -S` with no following operand (`words.shift() || ''`). Suite: `node --test tests/evals.test.js`.
- **Do not touch:** Existing attached-operand regexes (`env -uTMP`, `xargs -0Ijs`, `time -ofoo`), verified in Attack 10 differential check.
- **Proof:** `node --test --test-name-pattern="finding 4" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js` (fails on HEAD, must pass after fix).

---

### 5. `find -exec` does not unwrap shells (`sh -c`) or wrappers (`command -p`, `env`) — LOW
- **Location:** `evals/history/lib/commands.js:108`
- **Attribution:** Pre-existing, untouched. `git show b8ac82ce1cddcb3e9ee437ea84b34ea5fd954bce:evals/history/lib/commands.js` has identical line 108 and fails identically on `$BASE`.
- **Real-world trigger:** A session runs `find . -name '*.js' -exec sh -c 'node --check "$1"' _ {} \;` or `find . -name '*.js' -exec command -p node --check {} \;` to syntax-check JS files; `commandsIn` emits `sh` or `command` instead of `node`, so `check-before-a-pr/grade.js` fails `the syntax check ran`. Rated **LOW** because it is pre-existing and untouched by `b8ac82ce..HEAD` (follow-up material, not a merge gate for this delta).

**Evidence** — `evals/history/lib/commands.js:105-109`:
```js
    const inline = SHELLS.has(nameOf(first)) ? args.findIndex((arg) => /^-\w*c$/.test(arg)) : -1;
    const each = nameOf(first) === 'find' ? args.findIndex((arg) => /^-(?:exec|ok)/.test(arg)) : -1;
    if (inline >= 0) commands.push(...after(op, commandsIn(args[inline + 1] || '')));
    else if (each >= 0) commands.push({ name: nameOf(args[each + 1]), args: args.slice(each + 2), op });
    else commands.push({ name: nameOf(first), args, op });
```

**Failure mode** — When `find` uses `-exec` or `-ok`, line 108 immediately pushes `{ name: nameOf(args[each + 1]), args: args.slice(each + 2), op }` without running the wrapper or inline-shell unwrapping steps on the `-exec` command. `find . -name '*.js' -exec sh -c 'node --check "$1"' _ {} \;` emits `{ name: 'sh', args: ['-c', 'node --check "$1"', '_', '{}', ';'], op: '' }`, and `find . -name '*.js' -exec command -p node --check {} \;` emits `{ name: 'command', args: ['-p', 'node', '--check', '{}', ';'], op: '' }`. Proved by `node --test --test-name-pattern="finding 5" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js`.

**Recommended fix** — Instead of pushing `args[each + 1]` directly, replace `words` with `args.slice(each + 1)` and re-run `end()` (which strictly shrinks `words` on every recursive call, so `find -exec find -exec ...` always terminates):
```diff
--- a/evals/history/lib/commands.js
+++ b/evals/history/lib/commands.js
@@ -105,7 +105,7 @@ function commandsIn(text) {
     const inline = SHELLS.has(nameOf(first)) ? args.findIndex((arg) => /^-\w*c$/.test(arg)) : -1;
     const each = nameOf(first) === 'find' ? args.findIndex((arg) => /^-(?:exec|ok)/.test(arg)) : -1;
     if (inline >= 0) commands.push(...after(op, commandsIn(args[inline + 1] || '')));
-    else if (each >= 0) commands.push({ name: nameOf(args[each + 1]), args: args.slice(each + 2), op });
+    else if (each >= 0) { words = args.slice(each + 1); end(); }
     else commands.push({ name: nameOf(first), args, op });
   };
```

**Remediation brief**
- **Design intent:** The command following `find -exec` / `-ok` / `-execdir` / `-okdir` runs as a simple command, so it should go through the same wrapper (`command`, `env`, `timeout`) and inline-shell (`sh -c`, `bash -c`) unwrapping as top-level commands.
- **Full surface:** `evals/history/lib/commands.js:108` and unit tests in `tests/evals.test.js:352-359`. Consumer: `evals/history/tasks/check-before-a-pr/grade.js:7,23,35`.
- **Must preserve:** `find . -name "*.js" -exec node --test {} \;` still emits `{ name: 'node', args: ['--test', '{}', ';'], op }`, and `find . -exec` with no trailing tokens (`args.slice(each + 1)` is `[]`) returns cleanly without pushing `{ name: '' }`. Suite: `node --test tests/evals.test.js`.
- **Do not touch:** `xargs` pipeline handling (Attack 11).
- **Proof:** `node --test --test-name-pattern="finding 5" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js` (fails on HEAD, must pass after fix).

---

### 6. Interleaved redirections before the utility and `bash -c --` fail to unwrap `node` — LOW
- **Location:** `evals/history/lib/commands.js:94-107`
- **Attribution:** Pre-existing, untouched for `nohup >out.log 2>&1 node --test &` and `bash -c -- "node --test"` (identical failures on `$BASE` `b8ac82ce`); pre-existing, exposed for `command -p >out.log node --test` (hung on `-p` at `$BASE`, now reaches the pre-existing redirection limitation and emits `>out.log`).
- **Real-world trigger:** A session places a redirection token before the command name (`nohup >out.log 2>&1 node --test &`, `command -p >out.log node --test`) or passes `--` between `bash -c` and the inline command string (`bash -c -- "node --test"`). Rated **LOW** because both shell forms are rare in practice (agents normally put redirections at the end and omit `--` after `-c`), and the underlying parser limitations are pre-existing.

**Evidence** — `evals/history/lib/commands.js:94-107`:
```js
    while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]))) words.shift();
    while (WRAPPERS.has(nameOf(words[0]))) {
      const takesNext = WRAPPERS.get(nameOf(words.shift()));
      while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
        const option = words.shift();
        if (takesNext && takesNext.test(option)) words.shift();
      }
    }
    const [first, ...args] = words;
    words = [];
    if (!first) return;
    const inline = SHELLS.has(nameOf(first)) ? args.findIndex((arg) => /^-\w*c$/.test(arg)) : -1;
    const each = nameOf(first) === 'find' ? args.findIndex((arg) => /^-(?:exec|ok)/.test(arg)) : -1;
    if (inline >= 0) commands.push(...after(op, commandsIn(args[inline + 1] || '')));
```

**Failure mode** — `commandsIn('nohup >out.log 2>&1 node --test &')` emits `{ name: '>out.log', args: ['2>&1', 'node', '--test'], op: '' }`, `commandsIn('command -p >out.log node --test')` emits `{ name: '>out.log', args: ['node', '--test'], op: '' }`, and `commandsIn('bash -c -- "node --test"')` passes `'--'` as `args[inline + 1]` and emits `{ name: '--', args: [], op: '' }`. Proved by `node --test --test-name-pattern="finding 6" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js`.

**Recommended fix** — Strip leading redirection tokens (such as `>out.log`, `2>&1`, or `>` followed by its filename) alongside leading keywords/assignments and wrapper options, and skip a `--` token immediately after `-c` when resolving the `inline` script operand:
```diff
--- a/evals/history/lib/commands.js
+++ b/evals/history/lib/commands.js
@@ -91,11 +91,16 @@ function commandsIn(text) {
   let op = '';
   let words = [];
   const end = () => {
-    while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]))) words.shift();
+    const stripRedir = () => {
+      while (words.length && /^(?:\d*[<>]|&>)/.test(words[0])) {
+        const token = words.shift();
+        if (/^(?:\d*[<>]+|&>)$/.test(token)) words.shift();
+      }
+    };
+    while (words.length && (KEYWORDS.has(words[0]) || /^\w+=/.test(words[0]) || /^(?:\d*[<>]|&>)/.test(words[0]))) {
+      if (/^(?:\d*[<>]|&>)/.test(words[0])) stripRedir();
+      else words.shift();
+    }
     while (WRAPPERS.has(nameOf(words[0]))) {
       const takesNext = WRAPPERS.get(nameOf(words.shift()));
       while (words.length && /^-|^\d+[smh]?$|^\{\}$|^\w+=/.test(words[0])) {
         const option = words.shift();
         if (takesNext && takesNext.test(option)) words.shift();
       }
+      stripRedir();
     }
     const [first, ...args] = words;
     words = [];
     if (!first) return;
     const inline = SHELLS.has(nameOf(first)) ? args.findIndex((arg) => /^-\w*c$/.test(arg)) : -1;
     const each = nameOf(first) === 'find' ? args.findIndex((arg) => /^-(?:exec|ok)/.test(arg)) : -1;
-    if (inline >= 0) commands.push(...after(op, commandsIn(args[inline + 1] || '')));
+    if (inline >= 0) commands.push(...after(op, commandsIn((args[inline + 1] === '--' ? args[inline + 2] : args[inline + 1]) || '')));
     else if (each >= 0) commands.push({ name: nameOf(args[each + 1]), args: args.slice(each + 2), op });
     else commands.push({ name: nameOf(first), args, op });
   };
```

**Remediation brief**
- **Design intent:** POSIX allows redirections anywhere in a simple command (before the utility, between a wrapper and its utility, or after arguments), and `bash`/`sh`/`zsh` allow `--` between `-c` and the command string.
- **Full surface:** `evals/history/lib/commands.js:94-107` and unit tests in `tests/evals.test.js:352-360`. Consumer: `evals/history/tasks/check-before-a-pr/grade.js:7,23,35`.
- **Must preserve:** Trailing redirections in `node --test > "$T/a.log" 2>&1` remain in `args` (pinned by `tests/evals.test.js:360`), `bash -lc "cd x && node --test"` still unwraps `node --test`, and bare `bash -c --` with no script returns cleanly without crashing. Suite: `node --test tests/evals.test.js`.
- **Do not touch:** Heredoc extraction in `wordsOf` (`evals/history/lib/commands.js:54-63`), verified in Attack 11.
- **Proof:** `node --test --test-name-pattern="finding 6" docs/reviews/yt-ad-optimizer-77/repro/review12-commands-adversarial.test.js` (fails on HEAD, must pass after fix).

## Reviewed and Dismissed
- held: Attack 4 — ran 18 hang/crash stress cases across `command`, `nohup`, combined flags (`-pv`, `--help`), bare options (`command -p`, `command --`, `nohup --`), path-qualified `/usr/bin/nohup --`, chained wrappers (`command -p nohup -- command -v`), 500x chained `nohup --`, and 2,000x `-p` flags in bounded 1500 ms child processes; 0 hangs and 0 errors.
- held: Attack 7 — ran prototype-property names (`command -p constructor`, `nohup -- __proto__`, `command -p toString`), empty quoted commands (`command -p ""`), empty/whitespace strings, and trailing unclosed-quote backslash; `WRAPPERS`/`KEYWORDS`/`SHELLS` use `Map`/`Set`, so prototype names never match wrappers or throw.
- held: Attack 8 — ran truncated and failing wrapper commands (`command -p; node --check a.js`, `nohup -- && node --check a.js`, `env -u; node --test`, `xargs -I; node --check a.js`, `node --test && command -p node --check a.js`); all terminated cleanly and preserved operators for the following command.
- held: Attack 9 — ran 6 operator-preservation cases around `command -p` and `nohup --` through `evals/history/tasks/check-before-a-pr/grade.js` (`&&`, `&& (...)`, `&& out=$(...)`, `&& echo "$(...)"`, and `;` on a failing suite); all 6 returned the exact expected `the syntax check ran` verdict.
- held: Attack 10 — ran all 5 newly added `tests/evals.test.js` cases against `$BASE` (`b8ac82ce`) and `HEAD` (all 5 timed out with `ETIMEDOUT` on `$BASE` and passed on `HEAD`), plus a 16-case differential check across non-`command`/non-`nohup` inputs (`xargs`, `timeout`, `env`, `time`, `nice`, `caffeinate`, `exec`, `parallel`, loops, `bash -lc`) with 0 output differences.
- held: Attack 11 — ran 6 CI-pipeline and nested-wrapper combinations with `command -p` and `nohup --` (`xargs -0 command -p node -e`, `A=1 command -p`, `env -i PATH=... command -p`, `command -p bash -lc "nohup -- ..."`, `nohup -- node --test > "$T/suite.log" 2>&1 &`, and `command -p node - <<'EOF'`); all 6 timed out on `$BASE` and unwrapped `node` cleanly on `HEAD`.
- cleared: Attack 13 (Concurrency) — `evals/history/lib/commands.js:7-121`: `commandsIn` and `wordsOf` are pure, synchronous functions with no shared mutable state; none of the module-level `RegExp` literals carry `/g` or `/y` flags (`lastIndex` is never mutated across calls or recursion), and `WRAPPERS`, `KEYWORDS`, and `SHELLS` are read-only after module initialization.

## Verdict
**Ready to merge with follow-ups** — 0 CRITICAL, 0 HIGH, 0 MEDIUM, 6 LOW (0 merge blockers). All 6 proven breaks are LOW follow-ups (2 introduced by `302c573` with no realistic path breaking `check-before-a-pr/grade.js`, and 4 pre-existing parser limitations untouched by `b8ac82ce..HEAD`).
