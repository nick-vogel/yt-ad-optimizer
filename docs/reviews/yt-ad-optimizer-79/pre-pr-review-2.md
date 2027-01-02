# Pre-PR review: yt-ad-optimizer#79 Repository instructions and store packages (adversarial)

**Branch:** `yt-ad-optimizer-79-agents-md` vs `origin/main` (merge-base `4ef4835637d4d97d551b4d208c1cb545460ed35a`, yt-ad-optimizer#75 Release 2.1.0 (#76))
**Reviewed at:** HEAD `e6a2ec42e6db0e6f8a6aa7954a4136c9c120285a` (yt-ad-optimizer#79 pre-PR review 1), clean start, 4 files total, +81 / −1
**Files:** `AGENTS.md` (+18), `CLAUDE.md` (+1), `scripts/package.js` (+1 / −1), `docs/reviews/yt-ad-optimizer-79/pre-pr-review-1.md` (+61, excluded from the attack)
**Reviewed against:** [Issue #79](https://github.com/nick-vogel/yt-ad-optimizer/issues/79), repository instructions and CI
**Date:** 2027-01-02
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

## What was verified and how

| Check | Method | Result |
| --- | --- | --- |
| Checkout and scope | Checked the remote, loaded instructions, merge base and changed paths. Traced both package lists through the builder and tests. | Correct repository. No changes to the extension or CI. |
| Syntax | Ran the command in AGENTS.md on all 72 tracked JavaScript files. | Passed. |
| Suite | Ran `node --test tests/*.test.js` at HEAD and again after the scratch checks. | 238 passed, 0 skipped. |
| 1. Store contents | Built HEAD and the base in temporary folders using the real builder with a clean lint result supplied. Unzipped both store archives for each commit and compared every file with its base blob. | Held. Each contained the same 23 files, with neither instruction file. |
| 2. Lookalike exclusions | Passed mixed case, Unicode, nested paths, a backup suffix, trailing whitespace and a newline to the file checker. Also removed popup.js and duplicated both instruction names. | Held. All seven lookalikes required decisions and the missing file still stopped the check. |
| 3. Failed and repeated builds | Injected a lint error before a successful build, then tried the same version again on both commits. | Held. The failures left no output directory and the repeats refused the existing zips. |
| 4. Release reads | Ran the braced zsh form for both source files at the four release revisions used by the history grader. Compared bytes with Git blobs, then checked line counts, strategy and fallback version. | Held. All four rows matched. The unbraced control produced `v2.0.0ontent.js`. |
| 5. Invalid JavaScript | Added invalid syntax to the tracked queue module in a temporary copy and ran the documented syntax command. | Held. It failed at the injected line and passed after the line was removed. |
| 6. Red test | Added a deliberate failure to the manifest suite in an isolated archive and reran the documented test command. | Held. The isolated run reported exactly one failure. Its repository-only check skipped because the archive had no Git metadata. |
| 7. Missing instructions or build inputs | Resolved the root import against the tracked file per [Claude Code imports](https://code.claude.com/docs/en/memory). Checked the manifest version, content scripts, popup, icons and absence of a package manifest. | Held. The import resolves and extension inputs exist in the checkout. No new Claude session was launched. |
| 8. History scores and guards | Recounted the existing final-main and final-agents rows, checked unique trials and recomputed pass status from each check. Matched the candidate tree to HEAD's parent, whose only subsequent change was a review document. | Held. Both target tasks rose from 0/5 to 5/5. Both guards stayed at 5/5. |
| 9. Concurrent callers | Traced classification and archive creation to the selected commit. | Cleared. The change adds two constant names to a synchronous comparison with no shared writes. The instruction files are static. |

**Overall:** No proven break. The release reads and pre-PR commands worked, and both store packages preserved every shipped byte. The archive checks exercised file selection with injected lint results. They did not run the external add-on linter.

The history results cover five saved trials per task per arm on the same model, effort, user-settings mode and client version. The baseline included the evaluation harness and its package exclusion. The harness hides its tasks and test file from sessions. The results show what happened in those trials only. The two targets were `read-an-old-release` and `check-before-a-pr`. The guards were `time-box-a-script` and `rebuild-scratch-copies`.

**Review procedure:** The first scratch suite inherited the checkout's Git directory. A package fixture committed the deliberate failure locally and pointed the shared Git worktree setting at the scratch folder. I discarded that run, verified the commit contained only my two injected lines, returned the branch and index to the original HEAD and removed the scratch setting. Both checkouts were clean before writing this report. The isolated rerun omitted those Git variables. The accidental commit and its reversal remain in the local reflog.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: Both store archives at HEAD matched the base file by file.
- held: Similar names still require a decision and duplicate exclusions cannot hide a missing shipped file.
- held: Lint failures and repeated builds still prevent writes.
- held: The braced path preserved both filenames at all four release revisions.
- held: Invalid syntax caused the documented check to fail.
- held: A failing test made the documented suite exit unsuccessfully.
- held: The tracked import resolved and the manifest inputs existed without a build.
- held: The saved trials improved both target scores and preserved both guard scores.
- cleared: `scripts/package.js:43,53-59,106` compares exact names within one commit's file list. The changed data introduces no concurrent writer.

## Verdict

No proven break. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. No merge blocker from the branch changes.
