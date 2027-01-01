Build yt-ad-optimizer#50 on this branch, with tests, and commit it. Don't push and don't open a PR. There is no network here, so this is the issue:

# Redraw the Studio bar only when something in it changed

## Problem

Each time the Studio page settles after a change, the bar and the open inspector are drawn again twice, even when nothing in them is different. Every redraw replaces the buttons, so a click held down at that moment does nothing. In a Chromium test on a fake Studio page, ten page changes rebuilt the bar 20 times.

## Done when

- [ ] A page change with nothing new keeps the same buttons in the bar and the same rows in the inspector.
- [ ] A change made in the popup while someone types in the bar still shows up in the bar afterwards.
- [ ] After a value is typed, the inspector drops the old list until the new plan arrives.
- [ ] The panel stays lined up when the bar moves without a resize.
- [ ] Colors follow a theme change.

## Must stay true

Keyboard focus and typing work as they do now. Risk: medium, because several things lean on the extra redraw.

