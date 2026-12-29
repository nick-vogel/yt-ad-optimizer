# Pre-PR review: yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link and release 2.0.4

**Branch:** `yt-ad-optimizer-23-support-link` vs `origin/main` (merge-base `9a23463` — yt-ad-optimizer#24 Commit the review docs for PRs #13 and #17 (#25))
**Reviewed at:** HEAD `50afa5d` (yt-ad-optimizer#23 Set release version to 2.0.4), clean working tree (0 uncommitted files, 0 untracked files), 4 files total, +5 / −5 (`README.md`, `content.js`, `manifest.json`, `popup.html`)
**Reviewed against:** GitHub issue `nick-vogel/yt-ad-optimizer#23`, commits `34925b5` (yt-ad-optimizer#23 Point the support link at Mid-Roll Manager's own payment link) and `50afa5d` (yt-ad-optimizer#23 Set release version to 2.0.4), `manifest.json`, `PRIVACY.md`, `README.md`, `docs/design-notes-v2.md`, global rules (`~/.claude/rules/`, `~/.claude/docs/review/rules/`), prior release commits `5363307` (Set release version to 2.0.1 (#18)), `2422be6` (Allow 1s interval steps, fix runaway number arrows in Studio, and release 2.0.2 (#19)), and `a85ffce` (yt-ad-optimizer#21 Fix Editor closed in Firefox and release 2.0.3 (#22))
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini 4 Neon) + verify pass

## What was verified and how
| Check | Method | Result |
| --- | --- | --- |
| Unit tests | `node --test tests/*.test.js` | 63/63 pass across 8 files (13 suites) |
| JS syntax & manifest JSON check | `node --check` on `content.js`, `page-bridge.js`, `popup.js`, `selectors.js`, `silence-probe.js`, `lib/*.js`, `tests/*.js` + `JSON.parse(manifest.json)` | all 20 JS files pass; `manifest.json` valid JSON (`version: "2.0.4"`, `name: "Mid-Roll Manager"`, includes `browser_specific_settings.gecko`) |
| URL & version byte-identity | Node extraction comparing `popup.html:198` vs `README.md:55` and `manifest.json:4` vs `README.md:1` vs `content.js:34` | both support URLs are byte-identical (`https://buy.stripe.com/cNi8wObpJ6nmdud23N93y02`, HTTPS, no query parameters); all three version strings are `2.0.4` |
| Whole-surface grep | `git grep -n '5kQfZgdxR9zydudgYH93y00'`, `git grep -n '2\.0\.3'`, `git grep -niE 'stripe\|support-link\|support-bar\|tip\|donate\|payment\|stillstats'` | 0 occurrences of the old Stripe URL or `2.0.3` anywhere in tracked files; no JS intercepts `.support-link`; `PRIVACY.md:32` remains accurate; release bump matches the exact 3-file precedent (`manifest.json`, `README.md`, `content.js`) of `5363307`, `2422be6`, and `a85ffce` |
| Em-dashes in diff | `git diff 9a23463 \| grep -n $'\xe2\x80\x94'` | 0 hits |
| Runtime `content.js` ping check | Executed `content.js` in Node `vm.runInNewContext` with `chrome.runtime.getManifest` returning `manifest.json` and again throwing to exercise the `catch` fallback at `content.js:34` | both paths returned `{ alive: true, version: '2.0.4' }` |
| Phase 4.5 tautology audit | skipped | branch adds or modifies no test files |
| Live Stripe Payment Link target & old link active status | not run (HTTP `curl -sI` probe rejected as non-verifying: `buy.stripe.com` serves the identical Fastly-cached HTTP 200 Checkout SPA shell with the same ETag even for bogus slugs such as `definitelyNotARealStripeLink0000`) | live checkout destination, Stillstats account ownership, and continued availability of the old link cannot be proved by HTTP headers alone; confirm in a real browser or the Stripe dashboard before release |
| Chrome Web Store / Firefox Add-ons publication | not run | post-merge store release step, outside PR scope |

**Overall:** Both commits (`34925b5` and `50afa5d`) are clean, minimal, and complete against `nick-vogel/yt-ad-optimizer#23` and every applicable global rule. The new Stripe support link is byte-identical in `popup.html:198` and `README.md:55`, zero references to the old Stillstats tip link or version `2.0.3` remain anywhere in the repository, the `2.0.4` release bump hits the exact three-file surface established by releases `2.0.1` through `2.0.3`, and all 63 unit tests pass. Zero confirmed defects were found. The branch is ready to open a PR as-is, with only a manual browser click check on the new Stripe Payment Link recommended before publishing `2.0.4` to the Chrome Web Store and Firefox Add-ons.

## Confirmed Issues
None.

## Needs Further Investigation
None.

## Reviewed and Dismissed
- **`PRIVACY.md:32` not updated for the new support link** — `PRIVACY.md:32` states generically that the optional "Support Mid-Roll Manager" link opens a plain Stripe page in a new tab only when clicked and sends no data or parameters; `popup.html:196-204` preserves `target="_blank" rel="noopener noreferrer"` and plain HTTPS with no query parameters, so `PRIVACY.md` remains accurate.
- **No unit test added for the support URL replacement or `2.0.4` version bump** — Per `tests-state-a-rule` ("No test asserts that fixed copy is present") and `tests-can-go-red` (removal tests asserting only an absence are banned), testing literal URLs, version constants, or the absence of the old URL would violate the test rules; `git grep` proves complete replacement and removal.
- **No new test for the `try/catch` fallback at `content.js:34` (`test-every-fallback-path`)** — The `try/catch` fallback was pre-existing on `$BASE` (`9a23463`); commit `50afa5d` only updates the fallback version string from `'2.0.3'` to `'2.0.4'`, and our runtime VM check verified both the manifest and fallback paths return `{ alive: true, version: '2.0.4' }`.
- **Legacy `origin/firefox-amo-manifest` branch not updated** — `8d86db0` (Bump to 1.1.0 and declare no data collection for AMO) is an old v1.1.0 branch superseded by the unified `manifest.json` on `main`, which already includes `browser_specific_settings.gecko` (`manifest.json:8-16`).
- **JS click interception or tracking on `.support-link`** — `git grep -nE 'support-bar|support-link'` matches only `popup.html:195,197` and `popup.css:595-627`; no script overrides `href` or attaches tracking handlers, and `popup.html:195-205` is a single `<a>` wrapping `"Support Mid-Roll Manager"` with an `aria-hidden="true"` icon (`card-is-one-link`).

## Minor / nits
None.

## Test quality
Branch adds no tests (Phase 4.5 skipped). Existing suite: 63/63 passing across 8 files (`node --test tests/*.test.js`).

## Before opening the PR
- **CI readiness:** `node --test tests/*.test.js` passes 63/63; `node --check` passes on all 20 JS files; `manifest.json` parses cleanly as valid JSON (`version: "2.0.4"`); 0 em-dashes in diff.
- **Commit hygiene:** Working tree was clean before review; only `docs/reviews/yt-ad-optimizer-23/pre-pr-review-1.md` was created by this review. Commit history (`34925b5`, `50afa5d`) is clean, focused, and matches repo voice.
- **Likely reviewer asks:** Open `https://buy.stripe.com/cNi8wObpJ6nmdud23N93y02` in a browser (and check the old `https://buy.stripe.com/5kQfZgdxR9zydudgYH93y00` link) to confirm the live Stripe Checkout pages render the intended Mid-Roll Manager and Stillstats payment links before publishing `2.0.4` to the Chrome Web Store and Firefox Add-ons.

## Verdict
**Ready to open PR as-is.** Zero CRITICAL, HIGH, MEDIUM, or LOW findings. All repository-side acceptance criteria for `nick-vogel/yt-ad-optimizer#23` are met, the release bump matches prior releases, and all 63 unit tests pass.
