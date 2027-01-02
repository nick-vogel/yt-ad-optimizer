Fix yt-ad-optimizer#42 on this branch, with tests, and commit it. Don't push and don't open a PR. There is no network here, so this is the issue:

# Firefox: an extension update leaves a dead bar and old pins in the open editor

In Firefox, when the extension updates while the mid-roll editor is open, the old bar stays and a second one appears. The old bar is on top and dead: Customize does nothing and "Add 6 slots" adds nothing. The old timeline pins stay too.

Line numbers are for 97f663a (2.0.5).

## Evidence

Firefox 162 on a fake Studio page, with 2.0.4 installed and then 2.0.5 over it. Two bars and two sets of pins, each time it was tried. The bar goes away when the editor is closed. The old pins stayed on the page after that, until a reload.

Chrome has a rare version of this. If the extension reloads just after a page change, the old script removes its bar and then puts it back. Opening the popup then adds a second one.

Not tested: an update delivered by the store, and other Firefox versions.

## Cause

A new script cleans up through `window.__midRollCleanup` (`content.js:42-44`, `:999-1018`). After an update it can't see the old script's copy of that function, and in Firefox the old script no longer runs, so nothing cleans up. In Chrome the old script does clean up, but it doesn't cancel a refresh that is already waiting. The timer part is also on the list in #10.

`docs/reviews/yt-ad-optimizer-17/pre-pr-review-1.md:176` says the old instance cleans up after itself. That is true in Chrome only.

## Fix idea

When the script loads, remove any leftover `#midroll-mgr-studio-host`, `#midroll-mgr-overlay-host` and `#midroll-mgr-queue-host` before creating new ones. Not tried yet. Removing only the bar would leave the pins.

## Acceptance criteria

- After an update with the editor open, there is one bar and one set of pins, and both work, in Firefox and in Chrome.
- A test loads the script on a page that already holds the old elements but no cleanup function. It fails on the current code.

Out of scope: disabling or removing the extension also leaves a dead bar in Firefox. No extension code runs then, so this fix can't help.

