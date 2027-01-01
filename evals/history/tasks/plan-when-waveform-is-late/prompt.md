Build yt-ad-optimizer#61 on this branch, with tests, and commit it. Don't push and don't open a PR. There is no network here, so this is the issue:

# Make the plan when the waveform arrives late

## Problem

If a video's waveform reaches the page more than about 9 seconds after the mid-roll editor opens, the bar never makes a Quiet Breaks plan by itself. It says "Audio waveform still loading. Wait a few seconds after opening the editor, then try again", but nothing tries again until Studio adds or removes something on its page, or a setting changes.

Seen on a fake Studio page with a waveform that arrives after 10 seconds. I don't know how often real Studio is that slow, or whether it changes its page when the waveform arrives.

## Done when

- [ ] After a plan fails because the waveform or the video length is not there yet, a light check asks the page about once a second whether both have arrived, and the plan is made once when they have.
- [ ] Nothing in the bar or the inspector is redrawn while it waits.
- [ ] It decides on a flag from the page, not on the wording of an error, so slow timers in a hidden tab can't end it.
- [ ] It stops when the editor closes, is hidden or changes to another panel, when a newer refresh starts, and when the extension is replaced.
- [ ] It never refreshes during a run.

## Must stay true

Intervals and Cleanup need no waveform and start no check. A panel that Studio reuses for another video never shows a plan for the wrong one. Risk: low to medium.

