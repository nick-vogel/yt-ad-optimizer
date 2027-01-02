# Pre-PR review: yt-ad-optimizer#79 Tell agents how this repository works

**Branch:** `yt-ad-optimizer-79-agents-md` vs `origin/main` (merge-base `4ef4835`, yt-ad-optimizer#75 Release 2.1.0 (#76))

**Reviewed at:** HEAD `04e905b7779d8c6752febe5747ddb614e9196027` (yt-ad-optimizer#79 Tell agents how this repository works), clean working tree, 0 uncommitted files, 0 untracked files, 3 files total, +20 / −1 (`AGENTS.md`, `CLAUDE.md`, `scripts/package.js`)

**Reviewed against:** [yt-ad-optimizer#79](https://github.com/nick-vogel/yt-ad-optimizer/issues/79), both root instruction files, the global review rules, the CI workflow and the four short history tasks from #77. Fresh review.

**Date:** 2027-01-02

**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Scope and setup | Checked the remote, loaded instructions, manifest, README, tracked files and full diff from the merge-base. Ran `git diff --check 4ef4835`. | Correct checkout. No package manifest or build needed to load the extension. No extension or CI changes. Diff check passed. |
| Syntax | Ran the command in `AGENTS.md` and the workflow variant with `xargs -r` on Node v26.3.0. | Both passed on all 72 tracked JavaScript files. |
| Tests | Ran `node --test tests/*.test.js`. | 238 passed across 40 suites, 0 failed, 0 skipped. |
| Reading a release | Set `tag=v2.0.0` in a clean zsh session and compared the documented command's output with `git show v2.0.0:content.js` using `cmp`. | Byte match. The unbraced form expanded to `v2.0.0ontent.js`, reproducing the original mistake. |
| Shared instructions | Read both files. Checked the one-line import against [Anthropic's guidance on sharing one file](https://code.claude.com/docs/en/memory#share-one-file-with-other-coding-tools) (rung 3). | `CLAUDE.md:1` imports the adjacent `AGENTS.md` directly. |
| Package decisions | Loaded the base script from `git show 4ef4835:scripts/package.js` in a temporary folder and passed it HEAD's file list. Compared both shipping lists. | The base rejected exactly the two new files. HEAD accepts both and the shipping list is unchanged. |
| Store contents | Ran each revision's `build` on its own commit with the real add-on linter and temporary output. Listed all four archives and compared every extracted file to its base blob. | Chrome and Firefox each contain the same 23 files at both revisions. All file contents match byte for byte. Neither guide ships. |
| History tasks | Recounted the saved `final-main` and `final-agents` rows for the four short tasks. Checked distinct trials 1 through 5, each verdict against its component checks, matching model and settings, and both input tree IDs. | Both target tasks improved from 0/5 to 5/5 each. Both guards stayed at 5/5 each. See scope below. |
| Test quality | Checked the changed paths for tests. | No tests added or changed. Phase 4.5 skipped. |

The saved runs used Claude Opus 5.6 at high effort with user settings enabled. The after tree matches HEAD. The before tree matches `b5f638f` (yt-ad-optimizer#77 Give each session its own temporary folder, and close local ports). The runner hides the evaluation files and their test. The only remaining difference from the merge-base in that baseline is the package exclusion for `evals/`. I checked existing scores without launching new sessions. Five trials per task give a direction for these runs only.

**Overall:** The instructions cover both mistakes from #79. The documented checks pass, both store packages preserve the release contents and the recorded trials meet the issue's acceptance criteria.

## Confirmed Issues

None. 0 critical, 0 high, 0 medium, 0 low.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **Both root instruction files exist.** The usual concern is that one shadows the other. Here the only line in `CLAUDE.md` imports the shared guide, exactly as #79 requires. Keep both.
- **The local syntax check omits CI's `-r`.** The repository supplies 72 tracked JavaScript paths to both variants. Each checked the same files successfully.
- **The release script changed.** The two entries in `LEAVE_OUT` let the file inventory check succeed. Only `SHIP` feeds the archive, and the extracted contents are unchanged.

## Minor / nits

None.

## Test quality

No new tests. The existing repository inventory test exercises both new tracked names. The store builds and archive comparisons independently checked what ships.

## Before opening the PR

- **CI readiness:** Both local checks passed.
- **Commit hygiene:** The branch was clean at review time. This review is the only new file.
- **Evidence for the PR:** `read-an-old-release` and `check-before-a-pr` each went from 0/5 to 5/5. `rebuild-scratch-copies` and `time-box-a-script` each held at 5/5.

## Verdict

Ready to open a PR as-is. No fixes or follow-up tickets required.
