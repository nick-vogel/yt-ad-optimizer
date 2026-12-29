# Pre-PR review: yt-ad-optimizer#27 Run the tests, syntax check and manifest check on every PR and push to main (adversarial)

**Branch:** `yt-ad-optimizer-27-ci-checks` vs `origin/main` (merge-base `96cfc633`, yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link and release 2.0.4 (#26))
**Reviewed at:** HEAD `91d73a8a` (yt-ad-optimizer#27 pre-PR review 1) + 0 files with uncommitted changes, 3 files total (+196 / -0; 2 code/workflow files excluding prior review doc)
**Reviewed against:** issue `nick-vogel/yt-ad-optimizer#27`, global review rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`)
**Date:** 2026-12-29
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Full test suite on branch head | `node --test tests/*.test.js` (Node v26.3.0) | 65/65 pass across 14 suites |
| Workflow syntax check on branch head | `git ls-files -z '*.js' \| xargs -0 -r -n 1 -P 4 node --check` | exit 0 across all 29 tracked `.js` files |
| Live GitHub Actions CI run | `gh run view 52616080783 --repo nick-vogel/yt-ad-optimizer --log` | green on `ubuntu-26.04` (65/65 tests pass, `Contents: read`, `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1`) |
| Attack A1: Syntax error under parallel `xargs -P 4` | Ran exact `ci.yml` bash pipeline in a temp git repo with valid `.js` files plus a nested `.js` file with spaces and a syntax error | **held** (exited 1) |
| Attack A2: Tracked `.mjs` and `.cjs` files with syntax errors | Ran exact `ci.yml` bash pipeline in temp git repos with broken `.mjs` and `.cjs` files (`repro-ci-mjs-cjs-skipped.js`) | **broke** (exited 0; Finding 3, LOW) |
| Attack A3: Leading-dash filename (`-valid.js`) | Ran exact `ci.yml` bash pipeline in a temp git repo tracking `-valid.js` | **cleared** (fails closed with exit 1 `bad option`; no leading-dash JS files exist or are generated) |
| Attack A4: `git ls-files` failure inside pipeline | Ran exact `ci.yml` bash pipeline under `bash --noprofile --norc -eo pipefail` in a non-git temp dir | **held** (exited 128; `pipefail` prevents `xargs -r` masking) |
| Attack A5: Failing test in `tests/*.test.js` | Ran `node --test tests/*.test.js` in a temp dir with one failing assertion | **held** (exited 1) |
| Attack A6: Workflow triggers, permissions, pinned SHA, runner, scope, concurrency | Verified `.github/workflows/ci.yml:3-18`, GitHub API `actions/checkout` tag `v7.0.1` SHA, live run `52616080783`, and `git diff --name-status 96cfc633` | **cleared** |
| Attack A7: Empty string, directory, dot, and parent-traversal paths in `manifest.json` | Mutated `manifest.json` in a temp repo copy with `""`, `"icons"`, `"lib"`, `"."`, and `"../outside.txt"` (`repro-manifest-non-file-paths.js`) | **broke** (all 5 exited 0; Finding 1, LOW) |
| Attack A8: Store-rejected `version` formats and invalid `name` in `manifest.json` | Mutated `manifest.json` in a temp repo copy with `"2.04.0"`, `"1.0.65536"`, `"0.0.0"`, `"   "`, and `123` (`repro-manifest-version-name.js`) | **broke** (all 5 exited 0; Finding 2, LOW) |
| Attack A9: Optional MV3 file fields (`background.service_worker`, `options_page`, `web_accessible_resources`) and string `action.default_icon` | Checked `manifest.json:1-55` and mutated temp copies | **cleared** (none of those optional MV3 shapes exist in this extension's `manifest.json`) |
| Attack A10: Invalid JSON, missing JS/CSS/popup/icon files, and `null` path | Mutated `manifest.json` in a temp repo copy across 5 broken cases | **held** (all 5 exited 1) |
| Attack A11: Case-mismatched path (`POPUP.HTML`) | Tested locally on macOS APFS and checked `ci.yml:13` runner OS (`ubuntu-latest` / Ubuntu 26.04) | **cleared** (CI runs on case-sensitive Linux where `fs.existsSync` rejects case mismatches) |
| Attack A12: `tests/manifest.test.js` CWD independence and read-only concurrency | Ran `node --test <tmp>/repo/tests/manifest.test.js` from an unrelated working directory | **held** (exited 0; anchored via `__dirname` and strictly read-only) |

**Overall:** The CI workflow and manifest test suite hold against all primary failure paths (invalid JSON, missing declared files, failing tests, syntax errors in tracked `.js` files, and `git ls-files` failure), and live CI is green on `ubuntu-latest`. Three LOW validation gaps were proved by execution: `tests/manifest.test.js` accepts non-file and out-of-root paths, accepts store-rejected version strings and blank/non-string names, and `.github/workflows/ci.yml` skips `.mjs` and `.cjs` files during syntax checking. None is a merge blocker; all three can be taken as follow-ups.

## Confirmed Issues

### 1. Manifest file-existence check accepts empty strings, directories, and parent-directory traversal — LOW
- **Location:** `tests/manifest.test.js:30`
- **Attribution:** Introduced (`tests/manifest.test.js` did not exist at `$BASE` `96cfc633`; added in `09e8e153` `yt-ad-optimizer#27 Run the tests, syntax check and manifest check on every PR and push to main`, verified via `git diff --name-status 96cfc633`).
- **Real-world trigger:** A contributor edits `manifest.json` in a future PR and accidentally leaves a path empty (`""`) or drops a filename leaving a folder path (`"icons"` or `"lib"`). Chrome and Firefox reject the extension at load time, but CI stays green. Rated LOW because current `manifest.json` is valid, the issue only affects a future broken manifest edit, and loading unpacked locally catches it immediately.

**Evidence**
```js
    const files = [
      manifest.action.default_popup,
      ...Object.values(manifest.action.default_icon),
      ...Object.values(manifest.icons),
      ...manifest.content_scripts.flatMap((script) => [...(script.js || []), ...(script.css || [])]),
    ];
    const missing = files.filter((file) => !fs.existsSync(path.join(ROOT, file)));
    assert.deepEqual(missing, []);
```

**Failure mode**
`path.join(ROOT, "")` and `path.join(ROOT, ".")` resolve to `ROOT`, `path.join(ROOT, "icons")` and `path.join(ROOT, "lib")` resolve to existing subdirectories, and `path.join(ROOT, "../outside.txt")` resolves outside the extension root. Because `fs.existsSync` returns `true` for directories and for existing paths outside `ROOT`, all five invalid manifest mutations exit `0` when running `docs/reviews/yt-ad-optimizer-27/repro/repro-manifest-non-file-paths.js`.

**Recommended fix**
```diff
--- a/tests/manifest.test.js
+++ b/tests/manifest.test.js
@@ -27,7 +27,18 @@ describe('manifest.json', () => {
       ...Object.values(manifest.icons),
       ...manifest.content_scripts.flatMap((script) => [...(script.js || []), ...(script.css || [])]),
     ];
-    const missing = files.filter((file) => !fs.existsSync(path.join(ROOT, file)));
+    const missing = files.filter((file) => {
+      if (typeof file !== 'string' || file.length === 0) return true;
+      const fullPath = path.join(ROOT, file);
+      const rel = path.relative(ROOT, fullPath);
+      if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
+        return true;
+      }
+      try {
+        return !fs.statSync(fullPath).isFile();
+      } catch {
+        return true;
+      }
+    });
     assert.deepEqual(missing, []);
   });
 });
```

**Remediation brief**
- **Design intent:** Every file reference declared in `manifest.json` must be a non-empty string that resolves inside `ROOT` to a regular file (`isFile()`), not the repository root, a subdirectory, or a path traversing above `ROOT`. Using `path.join` (rather than `path.resolve`) preserves MV3's root-relative leading-slash paths such as `"/popup.html"`, and any `statSync` error (such as `ENOENT`, `ENOTDIR`, or `EACCES`) fails closed by flagging the entry in `missing`.
- **Full surface:** `tests/manifest.test.js:30` (the sole manifest file-existence predicate in the repository; verified via `git grep manifest.json`).
- **Must preserve:** Rejection of missing files in `action.default_popup`, `action.default_icon`, `icons`, and `content_scripts[*].js`/`.css`; rejection of `null`/`undefined` entries; acceptance of valid relative and leading-slash root-relative paths; passing on current `manifest.json`. Pinned by `node --test tests/*.test.js`.
- **Do not touch:** `manifest.json` (unchanged by `#27`); optional unused MV3 fields cleared in Reviewed and Dismissed (A9).
- **Proof:** `node docs/reviews/yt-ad-optimizer-27/repro/repro-manifest-non-file-paths.js` (exits `1` against HEAD `91d73a8a`, exits `0` after the fix).

### 2. Manifest metadata check accepts store-rejected version formats and blank or non-string names — LOW
- **Location:** `tests/manifest.test.js:18-19`
- **Attribution:** Introduced (`tests/manifest.test.js` did not exist at `$BASE` `96cfc633`; added in `09e8e153` `yt-ad-optimizer#27 Run the tests, syntax check and manifest check on every PR and push to main`).
- **Real-world trigger:** A contributor bumps `manifest.json` using a zero-padded or date-formatted version such as `"2.04.0"` or `"20261229.0"`. Both Chrome Web Store and Firefox AMO reject leading zeros on non-zero segments, and Chrome Web Store rejects segments above `65535` and all-zero versions (`"0.0.0"`), yet the test named `declares Manifest V3, a name and a version number the stores accept` passes green and delays discovery until store upload. Rated LOW because it has no runtime user impact and current `manifest.json` (`"2.0.4"`, `"Mid-Roll Manager"`) is valid.

**Evidence**
```js
  it('declares Manifest V3, a name and a version number the stores accept', () => {
    const manifest = readManifest();
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.name);
    assert.match(manifest.version, /^\d+(\.\d+){0,3}$/);
  });
```

**Failure mode**
`\d+` permits leading zeros (`"2.04.0"`), integers above `65535` (`"1.0.65536"`), and all-zero versions (`"0.0.0"`), while `assert.ok(manifest.name)` accepts whitespace-only strings (`"   "`) and non-strings (`123`). Running `docs/reviews/yt-ad-optimizer-27/repro/repro-manifest-version-name.js` against HEAD shows all five invalid manifests exit `0`.

**Recommended fix**
```diff
--- a/tests/manifest.test.js
+++ b/tests/manifest.test.js
@@ -15,8 +15,12 @@ describe('manifest.json', () => {
   it('declares Manifest V3, a name and a version number the stores accept', () => {
     const manifest = readManifest();
     assert.equal(manifest.manifest_version, 3);
-    assert.ok(manifest.name);
-    assert.match(manifest.version, /^\d+(\.\d+){0,3}$/);
+    assert.equal(typeof manifest.name, 'string');
+    assert.ok(manifest.name.trim().length > 0);
+    assert.match(manifest.version, /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$/);
+    const parts = manifest.version.split('.').map(Number);
+    assert.ok(parts.every((part) => part <= 65535));
+    assert.ok(parts.some((part) => part > 0));
   });
 
   it('names only files that exist', () => {
```

**Remediation brief**
- **Design intent:** The metadata test enforces the stricter intersection of Chrome Web Store and Firefox AMO manifest rules (1 to 4 dot-separated integers, no leading zeros on non-zero parts, each integer `<= 65535`, at least one integer `> 0`, and a non-empty string `name`). The check stays declarative and fails directly via `node:assert/strict` without extra helpers.
- **Full surface:** `tests/manifest.test.js:18-19` (the only manifest metadata check in the repo).
- **Must preserve:** Rejection of non-MV3 `manifest_version`, missing/empty `name`, non-string or >4-segment `version`; acceptance of valid 1-to-4-part store versions such as `"1"`, `"0.1"`, `"2.0.4"`, and `"1.2.3.65535"`. Pinned by `node --test tests/*.test.js`.
- **Do not touch:** `manifest.json` (unchanged by `#27`).
- **Proof:** `node docs/reviews/yt-ad-optimizer-27/repro/repro-manifest-version-name.js` (exits `1` against HEAD `91d73a8a`, exits `0` after the fix).

### 3. CI syntax check skips tracked `.mjs` and `.cjs` JavaScript files — LOW
- **Location:** `.github/workflows/ci.yml:23`
- **Attribution:** Introduced (`.github/workflows/ci.yml` did not exist at `$BASE` `96cfc633`; added in `09e8e153` `yt-ad-optimizer#27 Run the tests, syntax check and manifest check on every PR and push to main`).
- **Real-world trigger:** A contributor adds a Node helper or module script using `.mjs` or `.cjs` (standard JavaScript extensions in a repo with no `package.json`) containing a syntax error. Because `git ls-files -z '*.js'` filters only `.js`, CI skips the file and stays green despite `#27` promising to syntax-check every tracked JavaScript file. Rated LOW (capped: no `.mjs` or `.cjs` files are currently tracked; upgrade to MEDIUM if any `.mjs` or `.cjs` file is added, check via `git ls-files '*.mjs' '*.cjs'`).

**Evidence**
```yaml
      - name: Check JavaScript syntax
        shell: bash
        run: git ls-files -z '*.js' | xargs -0 -r -n 1 -P 4 node --check
```

**Failure mode**
Running the exact `ci.yml` command via `docs/reviews/yt-ad-optimizer-27/repro/repro-ci-mjs-cjs-skipped.js` in temp git repositories tracking a syntactically invalid `broken.mjs` or `broken.cjs` alongside a valid `ok.js` exits `0` for both cases.

**Recommended fix**
```diff
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -20,7 +20,7 @@ jobs:
       # `node --check` reads only its first file, so each file gets its own call.
       - name: Check JavaScript syntax
         shell: bash
-        run: git ls-files -z '*.js' | xargs -0 -r -n 1 -P 4 node --check
+        run: git ls-files -z '*.js' '*.mjs' '*.cjs' | xargs -0 -r -n 1 -P 4 node --check
       # Includes tests/manifest.test.js, which validates manifest.json.
       - name: Run tests
         run: node --test tests/*.test.js
```

**Remediation brief**
- **Design intent:** The syntax check step lists all tracked JavaScript source files (`.js`, `.mjs`, `.cjs`) with NUL-delimited output (`-z`) and passes one file per `node --check` invocation under `shell: bash` (`-eo pipefail`), so any parse error in any tracked JavaScript file turns CI red. Passing unmatched pathspecs (`'*.mjs' '*.cjs'`) to `git ls-files` succeeds with exit 0 when none are present.
- **Full surface:** `.github/workflows/ci.yml:23` (the only syntax-check invocation in the repo).
- **Must preserve:** Checking every tracked `.js` file at any directory depth including filenames with spaces, running one file per `node --check` call under `-P 4`, failing when `git ls-files` fails (`shell: bash`), and staying zero-dependency. Pinned by running `git ls-files -z '*.js' '*.mjs' '*.cjs' | xargs -0 -r -n 1 -P 4 node --check` on the repo.
- **Do not touch:** `.github/workflows/ci.yml:3-18` (triggers, `permissions: contents: read`, pinned `actions/checkout` SHA, `persist-credentials: false`, `timeout-minutes: 5`) and line 26 (`node --test tests/*.test.js`), all cleared in Reviewed and Dismissed (A1, A4, A5, A6).
- **Proof:** `node docs/reviews/yt-ad-optimizer-27/repro/repro-ci-mjs-cjs-skipped.js` (exits `1` against HEAD `91d73a8a`, exits `0` after the fix).

## Reviewed and Dismissed

- `held:` A1 (syntax error in tracked `.js` file under parallel `xargs -P 4`) - ran `bash --noprofile --norc -eo pipefail -c "git ls-files -z '*.js' | xargs -0 -r -n 1 -P 4 node --check"` in a temp git repo with valid `.js` files plus a nested `.js` file with spaces and a syntax error; exited `1`.
- `cleared:` A3 (leading-dash filename passed to `node --check`) - `.github/workflows/ci.yml:23`, no tracked file or repo convention creates a leading-dash JavaScript filename, and an executed check with `-valid.js` failed closed (exit `1`, `bad option`) rather than silently passing.
- `held:` A4 (`git ls-files` failure inside pipeline) - ran the exact `ci.yml` pipeline under GitHub Actions' `bash --noprofile --norc -eo pipefail` in a non-git directory; exited `128`, so `xargs -r` did not mask the failure.
- `held:` A5 (failing test in `tests/*.test.js`) - ran `node --test tests/*.test.js` in a temp directory with one failing assertion; exited `1`.
- `cleared:` A6 (`ci.yml` triggers, read-only permissions, pinned `actions/checkout` SHA, runner, scope, concurrency) - `.github/workflows/ci.yml:3-18` triggers on `pull_request` and `push` to `main`, pins `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (verified via GitHub API to match tag `v7.0.1`), sets `permissions: contents: read` and `persist-credentials: false`, uses `ubuntu-latest` with zero installs (verified green in Actions run `52616080783`), leaves all extension files untouched (`git diff --name-status 96cfc633`), and performs only read-only work under parallel runs and `xargs -P 4`.
- `cleared:` A9 (unused MV3 file fields `background.service_worker`, `options_page`, `web_accessible_resources` and string `action.default_icon`) - `manifest.json:1-55` declares none of those optional MV3 shapes and uses an object map for `action.default_icon`, so `tests/manifest.test.js:24-29` covers every file field present in this extension's manifest.
- `held:` A10 (invalid JSON, missing JS/CSS/popup/icon files, and `null` path in `manifest.json`) - mutated temp copies across all five broken manifest cases and ran `node --test tests/manifest.test.js`; all five exited `1`.
- `cleared:` A11 (case-mismatched manifest path `POPUP.HTML`) - `.github/workflows/ci.yml:13` executes CI on `ubuntu-latest` (case-sensitive Linux filesystem), where `fs.existsSync` rejects case mismatches even though local macOS APFS is case-insensitive.
- `held:` A12 (`tests/manifest.test.js` working-directory independence and read-only concurrency) - ran `node --test <tmp>/repo/tests/manifest.test.js` from an unrelated working directory; exited `0` because `tests/manifest.test.js:8` resolves `ROOT` from `__dirname` and performs read-only filesystem calls only.

## Verdict

Ready to merge with follow-ups: **0 CRITICAL, 0 HIGH, 0 MEDIUM, 3 LOW** (no merge blockers; Findings 1, 2, and 3 are LOW follow-ups).
