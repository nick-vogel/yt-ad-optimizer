# Pre-PR review: yt-ad-optimizer#33 Build the store zips with one command (adversarial)

**Branch:** `yt-ad-optimizer-33-package-script` vs `origin/main` (merge-base `96cfc63`)
**Reviewed at:** HEAD `01d27d9` (yt-ad-optimizer#33 Build the store zips with one command), clean working tree, 4 files total vs `origin/main`, +287 / −0 (`.gitignore`, `README.md`, `scripts/package.js`, `tests/package.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#33`, `README.md`, `manifest.json`, `content.js`, `popup.html`, `popup.js`, and global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-29
**Reviewer:** Gemini 4 Neon (high), adversarial pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Full unit suite at HEAD | `node --test tests/*.test.js` | 72/72 tests pass across 9 files (14 suites) |
| Attack A1: `runLinter` when `npx` is absent (`ENOENT`) | Ran `scripts/package.js` with a minimal `PATH` containing only `node` and `git` | **held** (exited 1 with `the add-on linter did not run, so no zip was written: spawnSync npx ENOENT`, wrote no `dist/`) |
| Attack A2: Partial write when the second zip copy fails (`EEXIST` race during lint or dangling symlink) | Executed `Package.build` when `mid-roll-manager-3.1.0-firefox.zip` appears during `lint()` or pre-exists as a dangling symlink (`docs/reviews/yt-ad-optimizer-33/repro/partial-write.test.js`) | **broke** (left `mid-roll-manager-3.1.0-chrome.zip` written on disk after throwing `EEXIST` on the Firefox zip) |
| Attack A3: Real `addons-linter@10.18.0` on real manifest error and new JS warning | Ran `Package.build` with default `runLinter` on commits missing manifest `name` and adding `eval("1+1")` to `popup.js` | **held** (both threw with linter error and `new warning: DANGEROUS_EVAL popup.js`, wrote no `dist/`) |
| Attack A4: End-to-end CLI on `HEAD` (`01d27d9`) and `origin/main` (`96cfc63`), cold `npx` cache, determinism, and exclusion | Ran `node scripts/package.js` from `/tmp` on a temp clone (plus cold `npm_config_cache` run), verified zip hashes, rerun refusal, and zip entry list | **held** (built deterministic, byte-identical 22-file zips for Chrome and Firefox on both commits, refused rerun overwrite, excluded `scripts/`, `tests/`, `.gitignore`, `docs/`, `silence-probe.js`) |
| Attack A5: `readVersion` edge inputs | Executed `Package.build` against missing/empty/numeric/invalid-JSON `manifest.json`, CRLF `README.md`, 4-part version `3.1.0.1`, beta suffix, double-quoted `content.js` fallback, and synthetic `"not found"`/`".."` sentinels | **held** (all mismatched/malformed versions rejected; CRLF and 4-part versions accepted; synthetic `"not found"`/`".."` sentinels are manufactured inputs and rejected by real `addons-linter`) |
| Attack A6: `checkFiles` edge inputs and historical commits | Tested prefix collision (`docs-extra/a.md`), file named `docs`, nested `LEAVE_OUT` paths, spaces/unicode filename (`lib/my file ü.js`) in a git commit, empty list, and older commits `a85ffce`, `2422be6`, `5363307` (`v2.0.1`), `3af91c2` (`v2.0.0`) | **held** (prefix collision, root `docs` file, and unicode filename rejected; nested `LEAVE_OUT` and all four historical commits built cleanly) |
| Attack A7: `ref` and CLI argument edge inputs | Ran CLI with `--help`, `--all`, `HEAD:manifest.json`, `HEAD~1..HEAD`, `nonexistent`, `""`, and `Package.build(dir, undefined, cleanLint)` | **held** (all invalid/non-commit/flag-like refs failed safely with no `dist/` written; `""` falls back to `HEAD`) |
| Attack A8: Concurrent `node scripts/package.js` race | Spawned two parallel `node scripts/package.js` processes against the same temp clone | **held** (one succeeded writing both valid, byte-identical zips; the other failed with `EEXIST` on `chrome.zip` without overwriting or corrupting either zip) |
| Attack A9: `lintProblems` edge inputs and immutability | Passed `notices`, `null`/`undefined` `file` fields, and verified `ACCEPTED_WARNINGS.length` before/after | **held** (`notices` ignored, missing `file` still reported as error/new warning, `ACCEPTED_WARNINGS` not mutated) |
| Attack A10: Promises check (`.gitignore`, runtime asset completeness, version locations, extension diff, `README.md`) | Verified `git check-ignore -v dist/2.0.4/...`, scanned all `manifest.json`/`popup.html`/`popup.js` `executeScript` paths against `SHIP`, grepped `2.0.4`, checked diff vs `96cfc63` | **held** (`dist/` ignored, all 12 `executeScript` files and all manifest/popup assets are in `SHIP`, no extension runtime files changed, `README.md` matches script behavior) |
| Attack A11: Repo path with spaces/metacharacters, staged/deleted/untracked working-tree state, and offline `npx` | Cloned into `my repo (test) $1` with staged `popup.js`, deleted `selectors.js`, and untracked `secret.txt`; ran CLI normally and with `npm_config_offline=true` + empty cache | **held** (built strictly from commit tree despite special path and dirty index/worktree; offline run exited 1 with `ENOTCACHED` and wrote no `dist/`) |
| Attack A12: `dist/<version>` pre-existing as a file and extra trailing CLI argument | Pre-created `dist/2.0.4` as a file and tested `node scripts/package.js HEAD --dry-run` | **held** (`mkdirSync` threw `EEXIST` leaving the file untouched; `--dry-run` as `argv[2]` fails safely via `--end-of-options`, and no CLI flags or multi-arg interface are promised) |
| Attack A13: Byte-for-byte comparison of `ea5134f` output against the 2.0.4 store zips (AC #6) | Checked `git cat-file -t ea5134f` and working tree for untracked `dist/2.0.4/` | **not run** (`ea5134f` was the pre-squash tip of PR #26, absent from this clone whose `origin/main` is squash-merge `96cfc63`, and the untracked store zips are not present in this checkout; building `96cfc63` succeeded in A4) |

**Overall:** The packaging script, `.gitignore`, `README.md`, and unit suite held against 11 of 12 executed adversarial checks, including real `addons-linter@10.18.0` runs, cold cache downloads, offline failures, dirty working trees, path metacharacters, historical commits, and two simultaneous CLI processes. One low-severity break was proved by execution: when copying the second store zip (`firefox.zip`) fails after `chrome.zip` has already been written (for example, if `firefox.zip` appears during the multi-second `npx` lint window, is a dangling symlink missed by `fs.existsSync`, or hits a write error), `build()` leaves the newly written `chrome.zip` behind in `dist/<version>/` instead of rolling it back. No merge blockers were found.

## Confirmed Issues
### 1. `build()` leaves a partial Chrome zip behind when copying the Firefox zip fails — LOW
- **Location:** `scripts/package.js:111-121`
- **Attribution:** introduced — `scripts/package.js` does not exist at `$BASE` (`git show 96cfc63:scripts/package.js` fails; `git log --oneline --reverse -S'COPYFILE_EXCL' 96cfc63..HEAD` returns `01d27d9 yt-ad-optimizer#33 Build the store zips with one command`).
- **Real-world trigger:** If `mid-roll-manager-<version>-firefox.zip` is placed into `dist/<version>/` during the multi-second `npx addons-linter` run, if copying the second zip fails on disk full (`ENOSPC`) or I/O error after the first ~88 KB copy succeeds, or if `firefox.zip` is a dangling symlink (`fs.existsSync` returns `false`, then `COPYFILE_EXCL` fails with `EEXIST`), `build()` throws and exits 1 while leaving a newly created `chrome.zip` behind. Capped at LOW because `COPYFILE_EXCL` still prevents overwriting any existing zip, two concurrent `node scripts/package.js` runs do not hit this (both write `chrome.zip` first, proven in A8), the failure is loud (exit 1), and the orphaned zip is a valid lint-passed archive rather than corrupted or silently wrong output.

**Evidence** — `scripts/package.js:110-121`:
```js
  const zips = STORES.map((store) => path.join(out, 'mid-roll-manager-' + version + '-' + store + '.zip'));
  const existing = zips.find((zip) => fs.existsSync(zip));
  if (existing) throw new Error(existing + ' already exists. It may be the one a store has: raise the version, or move it away first.');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mid-roll-manager-'));
  try {
    const built = path.join(tmp, 'package.zip');
    git('archive', '--format=zip', '-o', built, commit, ...SHIP);
    const found = lintProblems(lint(built));
    if (found.length) throw new Error('the add-on linter found something new, so no zip was written:\n' + found.join('\n'));
    fs.mkdirSync(out, { recursive: true });
    for (const zip of zips) fs.copyFileSync(built, zip, fs.constants.COPYFILE_EXCL);
```

**Failure mode** — When `mid-roll-manager-3.1.0-firefox.zip` appears during `lint()` or pre-exists as a dangling symlink, the upfront `fs.existsSync` check passes, `fs.copyFileSync(built, chromeZip, COPYFILE_EXCL)` creates `mid-roll-manager-3.1.0-chrome.zip`, and `fs.copyFileSync(built, firefoxZip, COPYFILE_EXCL)` throws `EEXIST` without removing `mid-roll-manager-3.1.0-chrome.zip`. `dist/3.1.0/` is left containing `['mid-roll-manager-3.1.0-chrome.zip', 'mid-roll-manager-3.1.0-firefox.zip']`, which also causes the next run to trip on the orphaned `chrome.zip` after `firefox.zip` is moved away. Proved by `node --test docs/reviews/yt-ad-optimizer-33/repro/partial-write.test.js` (2/2 failing assertions showing `mid-roll-manager-3.1.0-chrome.zip` left behind).

**Recommended fix** — Use `fs.lstatSync` in the upfront existence check so dangling symlinks are caught before archiving/linting (while rethrowing non-`ENOENT`/`ENOTDIR` errors such as `EACCES`), track each zip created by the current call in `written`, and unlink only `written` inside a `catch` block before rethrowing:
```diff
--- a/scripts/package.js
+++ b/scripts/package.js
@@ -108,16 +108,29 @@ function build(dir, ref, lint = runLinter) {
 
   const out = path.join(dir, 'dist', version);
   const zips = STORES.map((store) => path.join(out, 'mid-roll-manager-' + version + '-' + store + '.zip'));
-  const existing = zips.find((zip) => fs.existsSync(zip));
+  const exists = (file) => {
+    try {
+      fs.lstatSync(file);
+      return true;
+    } catch (err) {
+      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return false;
+      throw err;
+    }
+  };
+  const existing = zips.find(exists);
   if (existing) throw new Error(existing + ' already exists. It may be the one a store has: raise the version, or move it away first.');
 
   const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mid-roll-manager-'));
+  const written = [];
   try {
     const built = path.join(tmp, 'package.zip');
     git('archive', '--format=zip', '-o', built, commit, ...SHIP);
     const found = lintProblems(lint(built));
     if (found.length) throw new Error('the add-on linter found something new, so no zip was written:\n' + found.join('\n'));
     fs.mkdirSync(out, { recursive: true });
-    for (const zip of zips) fs.copyFileSync(built, zip, fs.constants.COPYFILE_EXCL);
+    for (const zip of zips) {
+      fs.copyFileSync(built, zip, fs.constants.COPYFILE_EXCL);
+      written.push(zip);
+    }
+  } catch (error) {
+    for (const zip of written) {
+      try { fs.rmSync(zip, { force: true }); } catch (_) {}
+    }
+    throw error;
   } finally {
     fs.rmSync(tmp, { recursive: true, force: true });
   }
```

**Remediation brief**
- **Design intent:** `build()` validates the commit tree and version consistency, refuses to write when either store zip already exists, builds and lints a single archive in a temp directory, and then materializes both store zips in `dist/<version>/` atomically enough that a failed run leaves zero newly written zips behind and never touches pre-existing files. Only paths pushed to `written` after `COPYFILE_EXCL` succeeds may be unlinked on rollback; if rollback itself fails (for example, filesystem turns read-only), its error is swallowed so the original write failure still surfaces and `COPYFILE_EXCL` continues to protect any remaining file on later runs.
- **Full surface:** `scripts/package.js:111-121` (existence check and copy loop), `tests/package.test.js:93-100` (add regression cases covering a second-zip failure during copy and a dangling symlink).
- **Must preserve:** Never overwrite any pre-existing zip (`COPYFILE_EXCL` stays); still throw the `already exists` message when a zip or dangling symlink is already present before archiving/linting; still surface `EEXIST` from `mkdirSync` when `dist/<version>` itself is a regular file (`ENOTDIR` from `lstatSync` returns `false` rather than claiming a zip exists); still remove `tmp` in `finally`; keep `node --test tests/*.test.js` (all 9 tests in `tests/package.test.js` and 72 total tests) green.
- **Do not touch:** `runLinter` (`scripts/package.js:85-93`, cleared by A1/A3/A11), `readVersion` (`scripts/package.js:61-72`, cleared by A5), `checkFiles` (`scripts/package.js:52-59`, cleared by A6), and `lintProblems` (`scripts/package.js:74-83`, cleared by A9).
- **Proof:** `node --test docs/reviews/yt-ad-optimizer-33/repro/partial-write.test.js` fails on HEAD `01d27d9` (both tests fail because `mid-roll-manager-3.1.0-chrome.zip` remains in `dist/3.1.0/`) and must pass after the fix alongside `node --test tests/*.test.js`.

## Reviewed and Dismissed
- `held:` A1 (`runLinter` missing `npx` / `ENOENT`): running `scripts/package.js` with `PATH` restricted to `node` and `git` exited 1 with `the add-on linter did not run, so no zip was written: spawnSync npx ENOENT` and wrote no `dist/` (`spawnSync` left `run.stdout` as `undefined`, so `JSON.parse` threw into the `catch` branch as intended).
- `held:` A3 (real `addons-linter@10.18.0` on manifest error and JS `eval()`): both commits failed cleanly before writing `dist/`, reporting `error: MANIFEST_FIELD_REQUIRED manifest.json` / `error: ADDON_ID_REQUIRED manifest.json` and `new warning: DANGEROUS_EVAL popup.js`.
- `held:` A4 (end-to-end CLI on `HEAD` `01d27d9` and `origin/main` `96cfc63`, cold `npx` cache, determinism, exclusion): invoking `node scripts/package.js` from `/tmp` on a temp clone built deterministic, byte-identical 22-file zips for Chrome and Firefox on both commits (including with a fresh `npm_config_cache`), refused overwrite on rerun, and excluded `scripts/`, `tests/`, `.gitignore`, `docs/`, and `silence-probe.js`.
- `held:` A5 (`readVersion` edge inputs): missing, empty, numeric, and invalid-JSON `manifest.json`, beta suffixes, and double-quoted `content.js` fallback all threw without writing `dist/`; CRLF `README.md` and 4-part `3.1.0.1` succeeded; setting all three files to synthetic `"not found"` or `".."` is a manufactured input and is additionally rejected by `addons-linter` manifest validation in real runs.
- `held:` A6 (`checkFiles` edge inputs and historical commits): `docs-extra/a.md`, root file `docs`, and a committed `lib/my file ü.js` were all rejected as undecided; nested `LEAVE_OUT` paths (`tests/deep/a.test.js`, `.github/workflows/ci.yml`) and historical commits `a85ffce` (2.0.3), `2422be6` (2.0.2), `5363307` (`v2.0.1`), and `3af91c2` (`v2.0.0`) all built cleanly.
- `held:` A7 (`ref` and CLI arg edge inputs): `--help`, `--all`, `HEAD:manifest.json`, `HEAD~1..HEAD`, `nonexistent`, and `Package.build(dir, undefined, cleanLint)` all failed cleanly via `git rev-parse --verify --end-of-options` with no `dist/` created; `""` falls back to `HEAD`.
- `held:` A8 (concurrent `node scripts/package.js` race): two parallel CLI processes racing on the same temp clone produced one exit-0 winner with two valid, byte-identical zips (`unzip -tq` passed) and one exit-1 loser failing on `chrome.zip` with `EEXIST`, leaving neither zip overwritten or corrupted.
- `held:` A9 (`lintProblems` edge inputs and immutability): `notices` are ignored, errors/warnings with `null` or `undefined` `file` still fail the build, and `ACCEPTED_WARNINGS` is copied via `.slice()` and remains unmutated across calls.
- `held:` A10 (promises check): `.gitignore` ignores `dist/2.0.4/mid-roll-manager-2.0.4-chrome.zip`, every file loaded by `manifest.json`, `popup.html`, and `popup.js` (`chrome.scripting.executeScript`) is in `SHIP`, version `2.0.4` exists only in the three checked files plus a comment in `scripts/package.js`, no extension runtime files changed, and `README.md` accurately documents the command and failure conditions.
- `held:` A11 (spaces/metacharacters in repo path, dirty index/worktree, and offline `npx`): cloning into `my repo (test) $1` with a staged edit to `popup.js`, deleted `selectors.js`, and untracked `secret.txt` still archived the exact committed tree; running with `npm_config_offline=true` and an empty cache exited 1 with `ENOTCACHED` and wrote no `dist/`.
- `held:` A12 (`dist/<version>` as a regular file and extra trailing CLI argument): pre-creating `dist/2.0.4` as a file threw `EEXIST` from `mkdirSync` leaving the file untouched; trailing `process.argv[3]` (e.g. `node scripts/package.js HEAD --dry-run`) is ignored, while `--dry-run` as `argv[2]` fails safely via `--end-of-options`, and neither issue #33 nor `README.md` promises CLI flags or multi-argument parsing.
- `not run:` A13 (byte-for-byte match of `ea5134f` against the 2.0.4 store zips): `ea5134f` (pre-squash PR #26 tip) is not in this clone's object store (replaced by squash-merge `96cfc63` on `origin/main`) and the untracked 2.0.4 store zips are absent from this checkout, so neither the plain script nor a test runner could compare against them; building `96cfc63` (same tree) succeeded in A4.

## Verdict
**1 LOW break** (0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW). No merge blockers; Finding 1 (partial write rollback when the second zip copy fails) is a follow-up item.
