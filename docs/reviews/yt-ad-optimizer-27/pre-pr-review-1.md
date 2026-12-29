# Pre-PR review: yt-ad-optimizer#27 Run the tests, syntax check and manifest check on every PR and push to main

**Branch:** `yt-ad-optimizer-27-ci-checks` vs `origin/main` (merge-base `96cfc63` — yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link and release 2.0.4 (#26))
**Reviewed at:** HEAD `09e8e15` (yt-ad-optimizer#27 Run the tests, syntax check and manifest check on every PR and push to main), clean working tree (0 uncommitted files, 0 untracked files), 2 files total, +59 / −0 (`.github/workflows/ci.yml`, `tests/manifest.test.js`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#27`, commit `09e8e15` (yt-ad-optimizer#27 Run the tests, syntax check and manifest check on every PR and push to main), `manifest.json`, `README.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`), Chrome extension manifest `version` docs (`developer.chrome.com`), and Firefox AMO / MDN manifest `version` docs (`developer.mozilla.org`, `extensionworkshop.com`)
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests (local) | `node --test tests/*.test.js` on Node v26.3.0 | 65/65 pass across 9 files / 14 suites (including 2 new tests in `tests/manifest.test.js`) |
| Syntax check (local) | `git ls-files -z '*.js' \| xargs -0 -n 1 node --check` | all 29 tracked `.js` files pass (12 extension scripts, 9 test files, 8 review repro scripts) |
| Live GitHub Actions workflow run | `gh run view 52615094706 --repo nick-vogel/yt-ad-optimizer --log` and `gh api repos/nick-vogel/yt-ad-optimizer/actions/runs/52615094706` | `CI / check` passed on `ubuntu-26.04` (`pull_request` event for PR #28 at `09e8e15`); token permissions `Contents: read`, `Metadata: read`; syntax step ran under `bash --noprofile --norc -e -o pipefail`; `Run tests` passed 65/65 in 555 ms |
| Pinned action SHA verification | `gh api repos/actions/checkout/git/ref/tags/v7.0.1` and `git/commits/3d3c42e5aac5ba805825da76410c181273ba90b1` | exact match: `3d3c42e5aac5ba805825da76410c181273ba90b1` is tag `v7.0.1` (released 2026-07-20) |
| Syntax-check failure propagation | Tested `node --check good.js bad.js` vs `printf '%s\0%s\0' good.js bad.js \| xargs -0 -n 1 -P 4 node --check` in a temp directory | confirmed `node --check` silently ignores a second file (making `-n 1` and the comment at `.github/workflows/ci.yml:20` load-bearing), and `xargs -0 -n 1 -P 4 node --check` exits non-zero when any file has a syntax error |
| Phase 4.5 tautology audit & base-checkout oracle | Reconstructed `$BASE` (`96cfc63`) `manifest.json` and all 16 referenced files via `git show "$BASE":<path>` in a temp directory and ran `tests/manifest.test.js` (full `git worktree add` base checkout not run per non-Claude review rules); then ran an 18-case mutation matrix against `manifest.json` | passes 2/2 against `$BASE` as expected (Issue #27 leaves extension files untouched and introduces `tests/manifest.test.js` as a new manifest validator); mutation matrix proved tests go red on invalid JSON, `manifest_version !== 3`, empty `name`, invalid version formats (`v2.0.4`, `2.0.4-beta`, `1.2.3.4.5`), and missing popup/icon/content-script files, and exposed two LOW gaps (Findings 1 and 2) |
| Em-dashes in diff | `git diff 96cfc63 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Extension files untouched | `git diff --name-status 96cfc63` | only `.github/workflows/ci.yml` and `tests/manifest.test.js` added; 0 extension files changed |

**Overall:** The branch meets every acceptance criterion of `nick-vogel/yt-ad-optimizer#27`, and the live GitHub Actions run (`52615094706`) on PR #28 already passed cleanly on `ubuntu-latest` with read-only permissions, SHA-pinned `actions/checkout`, no installed dependencies, `pipefail` on the syntax pipeline, and all 65 tests green. Zero CRITICAL, HIGH, or MEDIUM defects were found. Two LOW edge-case gaps exist in `tests/manifest.test.js` where store-invalid version strings (leading zeros or segments above `65535`) and empty-string or directory paths pass the manifest assertions; neither blocks merging.

## Confirmed Issues

### 1. Version regex accepts leading zeros and out-of-range segments that Chrome Web Store and Firefox AMO reject — LOW
- **Location:** `tests/manifest.test.js:19`
- **Attribution:** introduced — `tests/manifest.test.js` is added by `09e8e15` (`git show 96cfc63:tests/manifest.test.js` does not exist; `git log --oneline --reverse -S 'assert.match(manifest.version' 96cfc63..HEAD` returns `09e8e15`).
- **Real-world trigger:** A release bump introduces a zero-padded version segment (such as `"2.0.05"` or a date-style `"2026.01.05"`) or a segment above `65535` (or all zeros `"0.0.0"`). CI passes green on `manifest.json`, and the package is rejected only when uploaded to the Chrome Web Store (requires integers `0..65535`, no leading zeros on non-zero segments) or Firefox AMO (requires `^(0|[1-9][0-9]{0,8})([.](0|[1-9][0-9]{0,8})){0,3}$`, forbidding leading zeros on non-zero segments). Consequence is a failed store upload with no user data harm; attainability is low given the repo's semver release history (`1.1.0` through `2.0.4`).
**Evidence** — `tests/manifest.test.js:15-20`
```js
  it('declares Manifest V3, a name and a version number the stores accept', () => {
    const manifest = readManifest();
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.name);
    assert.match(manifest.version, /^\d+(\.\d+){0,3}$/);
  });
```
**Failure mode** — Mutating `manifest.json` `version` to `"2.0.04"`, `"2.0.70000"`, or `"0.0.0"` in a temp copy and running `node --test tests/manifest.test.js` exited `0` (all assertions passed) instead of failing red.
**Recommended fix**
```diff
--- a/tests/manifest.test.js
+++ b/tests/manifest.test.js
@@ -16,7 +16,10 @@ describe('manifest.json', () => {
     const manifest = readManifest();
     assert.equal(manifest.manifest_version, 3);
     assert.ok(manifest.name);
-    assert.match(manifest.version, /^\d+(\.\d+){0,3}$/);
+    assert.match(manifest.version, /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$/);
+    const parts = manifest.version.split('.').map(Number);
+    assert.ok(parts.every((part) => part <= 65535));
+    assert.ok(parts.some((part) => part > 0));
   });
```
**Remediation brief**
- **Design intent:** `tests/manifest.test.js` enforces the intersection of Chrome Web Store and Firefox AMO `manifest.json` version rules (1 to 4 dot-separated base-10 integers, no leading zeros on non-zero segments, each segment `0..65535`, and at least one non-zero segment) so a store-rejected version turns CI red before release.
- **Full surface:** `tests/manifest.test.js:15-20` (single manifest version test; no other file in the repository validates `manifest.json` version format).
- **Must preserve:** Rejection of non-string versions, `"v2.0.4"`, `"2.0.4-beta"`, and 5-segment versions (`"1.2.3.4.5"`); acceptance of valid versions including single-segment (`"1"`), leading-zero-free `0` segments (`"0.1.0"`, `"2.0.4"`), and boundary values (`"65535.0.0.1"`). Pinned by `node --test tests/*.test.js`.
- **Do not touch:** `.github/workflows/ci.yml` and `manifest.json` (both cleared in Reviewed and Dismissed).
- **Proof:** Run from the repo root (exits `1` now because `"2.0.04"` and `"2.0.70000"` pass; must exit `0` after the fix, and `node --test tests/*.test.js` must still pass 65/65):
  ```sh
  node -e 'const fs=require("fs"),os=require("os"),path=require("path"),{spawnSync}=require("child_process");const d=fs.mkdtempSync(path.join(os.tmpdir(),"m1-"));try{fs.cpSync(".",d,{recursive:true,filter:p=>path.basename(p)!==".git"});for(const v of ["2.0.04","2.0.70000"]){const m=JSON.parse(fs.readFileSync(path.join(d,"manifest.json"),"utf8"));m.version=v;fs.writeFileSync(path.join(d,"manifest.json"),JSON.stringify(m));const r=spawnSync(process.execPath,["--test",path.join(d,"tests/manifest.test.js")]);if(r.status===0){console.error("ESCAPED:",v);process.exitCode=1;}}}finally{fs.rmSync(d,{recursive:true,force:true});}'
  ```

### 2. File-existence check passes for empty strings and directory paths — LOW
- **Location:** `tests/manifest.test.js:30`
- **Attribution:** introduced — `tests/manifest.test.js` is added by `09e8e15` (`git show 96cfc63:tests/manifest.test.js` does not exist; `git log --oneline --reverse -S 'fs.existsSync(path.join(ROOT, file))' 96cfc63..HEAD` returns `09e8e15`).
- **Real-world trigger:** An edit to `manifest.json` leaves an empty string `""` (for example clearing `action.default_popup` or leaving an empty entry in `content_scripts[*].js`) or a bare directory path such as `"lib"` or `"icons/"` instead of a file. `path.join(ROOT, "")` resolves to `ROOT` and `fs.existsSync` returns `true` for any existing directory, so CI stays green while Chrome and Firefox reject the manifest on load. Consequence is a broken manifest escaping CI with immediate browser load failure and no silent user harm; attainability is low because misspelled filenames are already caught.
**Evidence** — `tests/manifest.test.js:22-32`
```js
  it('names only files that exist', () => {
    const manifest = readManifest();
    const files = [
      manifest.action.default_popup,
      ...Object.values(manifest.action.default_icon),
      ...Object.values(manifest.icons),
      ...manifest.content_scripts.flatMap((script) => [...(script.js || []), ...(script.css || [])]),
    ];
    const missing = files.filter((file) => !fs.existsSync(path.join(ROOT, file)));
    assert.deepEqual(missing, []);
  });
```
**Failure mode** — Setting `manifest.action.default_popup = ""` or pushing `""` or `"lib"` into `manifest.content_scripts[0].js` in a temp copy and running `node --test tests/manifest.test.js` exited `0` (passed) instead of failing red.
**Recommended fix**
```diff
--- a/tests/manifest.test.js
+++ b/tests/manifest.test.js
@@ -27,7 +27,12 @@ describe('manifest.json', () => {
       ...Object.values(manifest.icons),
       ...manifest.content_scripts.flatMap((script) => [...(script.js || []), ...(script.css || [])]),
     ];
-    const missing = files.filter((file) => !fs.existsSync(path.join(ROOT, file)));
+    const missing = files.filter((file) => {
+      if (typeof file !== 'string' || file.length === 0) return true;
+      const fullPath = path.join(ROOT, file);
+      if (!fullPath.startsWith(ROOT + path.sep)) return true;
+      return !fs.statSync(fullPath, { throwIfNoEntry: false })?.isFile();
+    });
     assert.deepEqual(missing, []);
   });
 });
```
**Remediation brief**
- **Design intent:** Every file reference collected from `manifest.json` must be a non-empty string resolving inside `ROOT` to a regular file (`isFile()`), not the repository root, a subdirectory, or a path traversing above `ROOT`. Using `path.join` (not `path.resolve`) preserves MV3's root-relative leading-slash paths such as `"/popup.html"`.
- **Full surface:** `tests/manifest.test.js:22-32` (single manifest file-existence test; no other test validates manifest file references).
- **Must preserve:** Detection of missing files in `action.default_popup`, `action.default_icon`, `icons`, and `content_scripts[*].js`/`.css`; acceptance of valid root-relative paths with or without a leading `/`; passing on current `manifest.json`. Pinned by `node --test tests/*.test.js`.
- **Do not touch:** `.github/workflows/ci.yml` and `manifest.json` (both cleared in Reviewed and Dismissed).
- **Proof:** Run from the repo root (exits `1` now because empty `default_popup` and `"lib"` pass; must exit `0` after the fix, and `node --test tests/*.test.js` must still pass 65/65):
  ```sh
  node -e 'const fs=require("fs"),os=require("os"),path=require("path"),{spawnSync}=require("child_process");const d=fs.mkdtempSync(path.join(os.tmpdir(),"m2-"));try{fs.cpSync(".",d,{recursive:true,filter:p=>path.basename(p)!==".git"});for(const [label,mut] of [["empty default_popup",m=>{m.action.default_popup="";}],["directory lib in content_scripts",m=>{m.content_scripts[0].js.push("lib");}]]){const m=JSON.parse(fs.readFileSync("manifest.json","utf8"));mut(m);fs.writeFileSync(path.join(d,"manifest.json"),JSON.stringify(m));const r=spawnSync(process.execPath,["--test",path.join(d,"tests/manifest.test.js")]);if(r.status===0){console.error("ESCAPED:",label);process.exitCode=1;}}}finally{fs.rmSync(d,{recursive:true,force:true});}'
  ```

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **`tests/manifest.test.js` passes green against `$BASE` (`96cfc63`)** — Expected for this issue (`yt-ad-optimizer#27`), which explicitly keeps all extension files unchanged and adds manifest validation as a new CI check; the 18-case mutation matrix proved both tests go red on invalid JSON, wrong `manifest_version`, empty `name`, bad versions (`v2.0.4`, `2.0.4-beta`, `1.2.3.4.5`), and missing popup/icon/content-script files. Neither test is a removal test, copy test, or tautology.
- **`git ls-files -z '*.js'` includes `docs/reviews/*/repro/*.js` in the syntax check** — Matches Issue #27's literal requirement ("syntax-checks every tracked JavaScript file"); all 8 tracked repro `.js` files pass `node --check` locally and on GitHub Actions run `52615094706`.
- **No `.mjs` or `.cjs` globs in `.github/workflows/ci.yml:23`** — `git ls-files '*.mjs' '*.cjs'` is empty and all 29 tracked JavaScript files use `.js` with no ESM `import`/`export` syntax.
- **`shell: bash` set on `Check JavaScript syntax` but omitted on `Run tests` (`.github/workflows/ci.yml:22,25-26`)** — Deliberate and verified in run `52615094706`: `shell: bash` enables `-e -o pipefail` for the piped `git ls-files | xargs` command, while `node --test tests/*.test.js` is a single command where the default `bash -e` is sufficient.
- **Comments in `.github/workflows/ci.yml:16,19-20,24` (`comments-must-be-load-bearing`)** — All three comment blocks carry non-obvious constraints: line 16 names the `v7.0.1` tag behind the pinned SHA, lines 19-20 explain why no `setup-node`/install step exists and why `-n 1` is required (verified that `node --check good.js bad.js` silently ignores `bad.js`), and line 24 explains why there is no separate manifest-check step.
- **Missing MV3 file fields (`background.service_worker`, `web_accessible_resources`, `options_page`, string `action.default_icon`) in `tests/manifest.test.js:24-29`** — `manifest.json` uses none of those fields today; `tests/manifest.test.js` covers 100% of the file paths currently declared in `manifest.json`.
- **No `paths:` filter or `concurrency:` block in `.github/workflows/ci.yml`** — Omitting `paths:` ensures the `check` job can be required on `main` without hanging on docs-only PRs, and runs finish in ~5 seconds so omitting `concurrency:` has negligible cost.
- **`xargs -r` portability on BSD/macOS** — `.github/workflows/ci.yml` targets `runs-on: ubuntu-latest` (GNU `xargs`), verified live in run `52615094706`.

## Minor / nits
- `tests/manifest.test.js:18`: `assert.ok(manifest.name)` would accept a whitespace-only string (`"   "`) or non-string truthy value (`123`); `assert.equal(typeof manifest.name, 'string')` plus `assert.ok(manifest.name.trim())` is tighter if the file is touched for Findings 1 and 2.

## Test quality
Tests added: 2 (`tests/manifest.test.js`) · green against `$BASE` (expected — Issue #27 leaves `manifest.json` unchanged and adds a new manifest validator): 2 · removal tests: 0 · tautology shapes found: 0 · mutation-exposed assertion gaps: 2 (Findings 1 and 2, both LOW). Note: full `git worktree add` base checkout was not run per non-Claude review rules; `$BASE` `manifest.json` and all 16 referenced files were extracted via `git show 96cfc63:<path>` into a temp directory and tested there.

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 65/65 locally and on GitHub Actions run `52615094706` (PR #28); `git ls-files -z '*.js' | xargs -0 -n 1 node --check` passes all 29 tracked `.js` files; 0 em-dashes in diff.
- **Commit hygiene:** Working tree was clean before review; only `docs/reviews/yt-ad-optimizer-27/pre-pr-review-1.md` was created by this review. Commit `09e8e15` is clean, minimal, and matches the repo's commit voice.
- **Likely reviewer asks:** Whether to tighten the two LOW manifest-validation edge cases (store version bounds/leading zeros and empty-string/directory paths) in `tests/manifest.test.js` now or leave them as follow-ups.

## Verdict
**Ready with follow-ups.** Zero CRITICAL, HIGH, or MEDIUM findings (0 merge blockers). PR #28 is already open and green on GitHub Actions (`CI / check` run `52615094706`). Both confirmed findings are LOW edge-case tightenings in `tests/manifest.test.js` that can either be fixed optionally via `/pr-review-remediate` or tracked as follow-ups.
