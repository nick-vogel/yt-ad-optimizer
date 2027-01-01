# Test verdicts for yt-ad-optimizer#70

All 211 tests on `main` at `71a72f3`, 2026-12-30.

- **good: caught a mistake** means the test failed on a change somebody was trying out, and was right. Two tests did this in local sessions: a prototype that kept the Guided Queue in memory to save storage reads brought back an ended queue and kept the wrong video current.
- **good: #N** means the test failed on the real code from before the fix for issue or PR #N, or guards a fault that a reviewer found in that fix before it merged. A user could have met each of these faults.
- **Breaks** counts the one-line breaks this test noticed. 7,767 breaks were made, one at a time, in the shipped code, the package script, the manifest and the popup page: every one of the 9,453 generated breaks that sits on a line the tests reach. The old suite noticed 3,178 of them. The new suite notices all 3,178. The counts in the tables leave out the 219 breaks that ran a test into its time limit.
- **Alone** counts the breaks that no other test noticed. A 0 is a hint, not a verdict: several tests with a 0 were kept because a break made by hand failed only them.
- The 97 good tests were flagged first. Six small agents judged the other 114, with the counts from the first 5,529 breaks. Those had no number changes in them, which is why this table first dropped the Medium and Light curves. The verdicts on the generated planner cases, and on the two tests in `manifest.test.js` and the launcher table that the agents would have kept, are a second look at the same evidence.

## audio-analysis.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| stays immune to a single loud SFX spike that broke v1.4 global-peak thresholding |  | keep | 84 | 0 |  |
| places candidates inside a 0.6s pause at ms precision away from speech edges |  | keep | 108 | 6 |  |
| steps through a long opening silence at minGap cadence |  | trim | 97 | 3 | passed with slots 2 s apart; now checks the gaps |
| rejects flat zero and flat constant waveforms without generating bogus placements |  | keep | 32 | 8 |  |
| handles sparse recordings (>95% silence) cleanly |  | keep | 96 | 8 |  |
| analyzes a synthetic 12-hour envelope quickly without drift |  | trim | 61 | 0 | the only flake; now measures CPU time against a full scan |
| finds the same quiet parts as a full scan of the loudness levels at every hop |  | keep | 85 | 58 |  |
| round-trips RMS envelopes through Uint16 base64 codec with negligible error |  | keep | 44 | 0 |  |
| round-trips waveform envelopes through page-bridge.js and decodeRmsFromBase64 |  | keep | 154 | 0 |  |
| gives the page a turn every 40,000 steps, with the same envelope on either side of a split |  | trim | 140 | 17 | one of four sizes added nothing |
| answers within 100 ms of a late waveform arriving, and gives up after 3.5 seconds |  | keep | 30 | 0 |  |
| gives up at the first look after 3.5 seconds when the browser makes each wait longer |  | keep | 31 | 3 |  |
| still gives up when the clock of the computer is set back during the wait |  | keep | 26 | 2 |  |
| lets a waiting page task run before the envelope of a long video is done |  | delete | 16 | 0 | `gives the page a turn every 40,000 steps` fails when the turn is gone or is only a microtask |

## executor.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| executes confirmed inserts one at a time, enforces pacing floor, and supports Revert |  | keep | 103 | 37 |  |
| never blindly retries a click when confirmation times out |  | keep | 58 | 6 |  |
| pauses on unexpected external inventory drift and resumes cleanly |  | keep | 63 | 9 |  |
| pauses immediately when the tab becomes hidden |  | trim | 51 | 0 | passed without the check it names; now asks for that exact pause |
| pauses before clicking insert when tab hides during seek or pacing |  | keep | 60 | 3 |  |
| refuses to delete auto or unknown slots and verifies single manual deletion |  | keep | 51 | 13 |  |

## late-waveform.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| makes the plan once when the waveform arrives after 10 s | good: #61 | keep | 454 | 0 |  |
| makes the plan once when the waveform arrives right after the last try | good: #61 | keep | 454 | 0 |  |
| makes the plan once when the video length arrives after 10 s | good: #61 | keep | 447 | 3 |  |
| makes the plan once when the video length arrives while the plan is being made | good: #61 | keep | 447 | 3 |  |
| still makes the plan when timers run once a minute | good: #61 | keep | 444 | 0 |  |
| draws nothing while it asks the page about once a second | good: #61 | keep | 229 | 1 |  |
| asks nothing while the editor is hidden, and makes the plan when it is back | good: #61 | keep | 449 | 1 |  |
| asks nothing while another editor lies over it, and makes the plan when it is back | good: #61 | keep | 450 | 2 |  |
| makes the plan when Studio took the waveform away again and it comes back | good: #61 | keep | 453 | 0 |  |
| makes the plan when the waveform was gone during the try and is back before the next look | good: #61 | keep | 448 | 0 |  |
| makes the plan when a preset is chosen during a try without the waveform | good: #61 | keep | 459 | 1 |  |
| makes the plan of a long video when the try ran out of time in a hidden tab | good: #61 | keep | 456 | 2 |  |
| leaves the plan to a refresh that is already waiting for the waveform | good: #61 | keep | 443 | 1 |  |
| never shows the plan of the last video when Studio reuses the panel for another | good: #61 | keep | 445 | 0 |  |
| drops a refresh that was due for the last video when Studio reuses the panel for another | good: #61 | keep | 422 | 1 |  |
| does not say "Session reset" when the panel is reused while a plan is being made | good: #61 | keep | 446 | 1 |  |
| waits for a run to end before it makes the plan | good: #61 | keep | 591 | 0 |  |
| draws no plan during a run when the waveform arrives for a Quiet Breaks run and for the waiting editor at once | good: #61 | keep | 519 | 12 |  |
| draws no plan during a run when an Intervals run starts just before the refresh does | good: #61 | keep | 379 | 0 |  |
| draws no plan during a run when an Intervals run starts while the plan of a long video is being made | good: #61 | keep | 379 | 1 |  |
| stops asking when the strategy changes to one that needs no waveform | good: #61 | keep | 240 | 6 |  |
| stops asking when the extension is replaced | good: #61 | keep | 196 | 1 |  |
| tries a loaded waveform that cannot be read once more, then stops until Studio changes | good: #61 | keep | 455 | 0 |  |
| says why a waveform cannot be read when it arrives during the try, and does not try it again | good: #61 | keep | 495 | 11 |  |

## manifest.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| declares Manifest V3, a name and a version number the stores accept |  | keep | 3 | 3 |  |
| names only files that exist |  | delete | 19 | 0 | `ships every file the manifest and the popup load` and `has a decision for every file` fail on a wrong name, and on a deleted file once git has the deletion |

## overlay-math.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| aligns at 1x zoom with Studio 24px left track inset at t=0 |  | keep | 25 | 3 |  |
| hides overlay cleanly when zoom slider is above min or zoomed playhead drifts |  | keep | 28 | 6 |  |
| clusters dense markers within 12px on multi-hour timelines |  | keep | 39 | 7 |  |
| slices a 4-second zoomed waveform window around a target placement |  | keep | 19 | 7 |  |
| locks to filmstrip bounds when available and hides when playhead is off-viewport |  | trim | 18 | 3 | passed with the filmstrip ignored; the strip now differs from the fallback |

## package.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| has a decision for every file in this repository |  | keep | 4 | 0 |  |
| ships every file the manifest and the popup load |  | keep | 24 | 5 |  |
| names a file with no decision and a file that is missing |  | keep | 7 | 1 |  |
| builds both zips from the commit, not from the working tree |  | keep | 29 | 6 |  |
| never overwrites a zip, and builds nothing when one is there |  | keep | 22 | 2 |  |
| stops when a version was not bumped |  | keep | 16 | 2 |  |
| writes no zip when the linter finds something new |  | keep | 28 | 0 |  |
| stops when the commit has a file with no decision |  | keep | 7 | 1 |  |
| says why the linter did not run, and writes no zip |  | trim | 30 | 11 | one build in place of five; the other cases ask the linter directly |
| reads the report of a linter that exits 1 because it found an error |  | keep | 28 | 3 |  |
| reports lint errors and new warnings, and stays quiet about accepted ones |  | keep | 12 | 4 |  |

## planner.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| respects existing auto and manual slots and uses DP to pick stronger pauses |  | trim | 161 | 0 | passed with the strength ignored; the weaker pause is now a real choice |
| preserves Regular Intervals carpet-bombing when avoidExisting is false and skips conflicts when true |  | keep | 92 | 6 |  |
| never removes auto, unknown-type, or pending_review slots during cleanup |  | keep | 85 | 9 |  |
| refuses spacing cleanup when DOM fallback snapshot is incomplete |  | keep | 17 | 6 |  |
| migrates v1.4 settings into v2 cleanly without losing user values |  | keep | 42 | 32 |  |
| snaps Aggressive guide curve targets within +/-15s to quiet breaks and respects sponsor buffer |  | keep | 155 | 6 |  |
| places start endpoint 1 frame in so it survives Studio Save and dedupes existing start slots | good: #16 | keep | 60 | 3 |  |
| keeps interval ticks clear of end endpoint when addEndpoints is enabled |  | keep | 70 | 0 |  |
| excludes start and end endpoints inside the sponsor exclusion zone | good: #15 | keep | 133 | 12 |  |
| enforces sponsor exclusion in quiet DP, interval, and curve candidate snapping |  | keep | 184 | 3 |  |
| enforces minimum spacing between curve placements and removes manual slots near auto slots in spacing cleanup |  | keep | 198 | 3 |  |
| skips re-migration when already migrated and clamps legacy pacing speed |  | keep | 18 | 8 |  |
| aggressive fills every target whose whole window is quiet (digital zero) | good: #45 | delete | 103 | 0 | `aggressive` with room tone fails on every break this one noticed |
| aggressive fills every target whose whole window is quiet (constant level) | good: #45 | delete | 117 | 0 | `aggressive` with room tone fails on every break this one noticed |
| aggressive fills every target whose whole window is quiet (room tone) | good: #45 | keep | 119 | 0 |  |
| medium fills every target whose whole window is quiet (digital zero) | good: #45 | delete | 106 | 0 | `medium` with room tone fails on every break this one noticed |
| medium fills every target whose whole window is quiet (constant level) | good: #45 | delete | 120 | 0 | `medium` with room tone fails on every break this one noticed |
| medium fills every target whose whole window is quiet (room tone) | good: #45 | keep | 122 | 0 |  |
| light fills every target whose whole window is quiet (digital zero) | good: #45 | delete | 107 | 0 | `light` with room tone fails on every break this one noticed |
| light fills every target whose whole window is quiet (constant level) | good: #45 | delete | 121 | 0 | `light` with room tone fails on every break this one noticed |
| light fills every target whose whole window is quiet (room tone) | good: #45 | keep | 123 | 0 |  |
| every_min fills every target whose whole window is quiet (digital zero) | good: #45 | delete | 105 | 0 | `every_min` with room tone fails on every break this one noticed |
| every_min fills every target whose whole window is quiet (constant level) | good: #45 | delete | 119 | 0 | `every_min` with room tone fails on every break this one noticed |
| every_min fills every target whose whole window is quiet (room tone) | good: #45 | keep | 121 | 0 |  |
| fills a target inside a 40 s pause wherever the pause sits around it | good: #45 | keep | 120 | 1 |  |
| uses the free part of a quiet window next to an existing slot | good: #45 | keep | 128 | 0 |  |
| fills it at 45 s (digital zero) | good: #45 | delete | 136 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 45 s (constant level) | good: #45 | keep | 152 | 0 |  |
| fills it at 45 s (room tone) | good: #45 | delete | 151 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 75 s (digital zero) | good: #45 | delete | 134 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 75 s (constant level) | good: #45 | delete | 148 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 75 s (room tone) | good: #45 | delete | 152 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 120 s (digital zero) | good: #45 | delete | 136 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 120 s (constant level) | good: #45 | delete | 150 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 120 s (room tone) | good: #45 | delete | 151 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 300 s (digital zero) | good: #45 | delete | 136 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 300 s (constant level) | good: #45 | delete | 150 | 0 | 45 s at a constant level or 300 s with room tone fails on every break this one noticed |
| fills it at 300 s (room tone) | good: #45 | keep | 152 | 0 |  |
| starts again right after an existing slot and a sponsor range | good: #45 | keep | 154 | 3 |  |
| names the existing slot that a found pause is too close to | good: #45 | keep | 187 | 15 |  |
| names the new slot that a found pause is too close to | good: #45 | keep | 202 | 29 |  |
| places the first interval after start and end slots that are already there | good: #45 | keep | 126 | 8 |  |

## popup.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| loads the scripts after one failed check when the tab has finished loading, then checks up to three times |  | keep | 78 | 2 |  |
| checks three times before it loads the scripts when the tab is not known to have finished loading |  | keep | 73 | 0 |  |
| checks for the scripts as soon as both have loaded |  | keep | 103 | 1 |  |
| still connects, without loading the scripts again, when the first check after loading fails |  | keep | 104 | 0 |  |
| follows its own tab and ignores another one | good: #45 | keep | 112 | 9 |  |
| shows no run, log line or end notice from another tab | good: #45 | keep | 124 | 4 |  |
| checks the sponsor range against the video in its own tab | good: #45 | keep | 133 | 19 |  |
| shows the result of a run | good: #45 | keep | 110 | 0 |  |
| shows the result of a run that was already going when the popup opened | good: #45 | keep | 133 | 0 |  |
| says why a run had nothing to do | good: #45 | keep | 106 | 0 |  |
| keeps the same icon element while progress messages arrive | good: #67 | keep | 120 | 1 |  |
| changes to Resume when the run pauses and back to Pause when it goes on |  | keep | 120 | 0 |  |
| is disabled while a run is stopping |  | keep | 109 | 1 |  |
| is enabled and says Pause in a new run after one that was stopped while paused |  | keep | 119 | 0 |  |
| says Resume in a popup opened during a paused run |  | keep | 93 | 0 |  |
| saves 1e2 as 100 | good: #45 | keep | 91 | 4 |  |
| keeps the error and a disabled button when a preview arrives after an invalid value | good: #45 | keep | 141 | 10 |  |

## queue-launcher.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| loads and answers the popup ping when globalThis is not window | good: #21 | keep | 40 | 7 |  |
| is reused for the same waveform and settings, and gives the same plan |  | keep | 228 | 3 |  |
| runs again when the minimum quiet length changes |  | keep | 238 | 3 |  |
| runs again when the waveform changes |  | keep | 245 | 2 |  |
| starts as soon as the page settles, while later page changes wait another 180 ms |  | keep | 91 | 5 |  |
| one settings change in the bar builds one plan |  | keep | 150 | 5 |  |
| a change saved elsewhere, even right after one in the bar, builds a plan for the new settings |  | keep | 154 | 0 |  |
| settings from a newer version count as equal when the browser reorders their keys |  | keep | 145 | 0 |  |
| a save that leaves out a setting at its default counts as equal |  | keep | 145 | 0 |  |
| stays hidden on page load, even with a queue already in progress |  | keep | 33 | 0 |  |
| opens from the popup message without writing to any browser storage |  | keep | 87 | 2 |  |
| refuses to open off the Content list |  | keep | 49 | 5 |  |
| closes with the x, keeps the started queue, and stays closed |  | keep | 109 | 0 |  |
| stays closed when a queue read that started before the x finishes after it | good: #17 | keep | 125 | 4 |  |
| Next finishes the video on this page after another tab made its own video current | good: #45 | keep | 157 | 13 |  |
| tells the popup about the video on this page after another tab made its own video current | good: #45 | keep | 80 | 2 |  |
| writes nothing on a redraw with nothing changed, and saves a video the user jumped to once | good: #45 | keep | 124 | 0 |  |
| leaves the queue alone on redraws while another tab has its own video open | good: #45 | keep | 121 | 0 |  |
| saves the video again when the user comes back to it from the Content list | good: caught a mistake | keep | 89 | 1 |  |
| does not bring back a queue that another tab ended during a redraw | good: caught a mistake | keep | 83 | 0 |  |
| launcher ready to start has an enabled x that closes it |  | keep | 38 | 0 |  |
| launcher with a queue in progress has an enabled x that closes it |  | keep | 38 | 0 |  |
| launcher collecting pages has an enabled x that closes it |  | keep | 38 | 1 |  |
| launcher nothing eligible has an enabled x that closes it |  | delete | 38 | 0 | `closes with the x` and `stays closed when a queue read` fail when that x is gone |
| launcher with a queue in progress keeps a separate Clear button |  | keep | 36 | 3 |  |
| with nothing new keeps the same buttons on a video page | good: #65 | keep | 106 | 1 |  |
| with nothing new keeps the same buttons in the launcher | good: #65 | keep | 119 | 3 |  |
| that changes only the second line keeps the buttons, and Skip gives the new reason | good: #65 | keep | 65 | 13 |  |
| to another video replaces every button, even when the pill reads the same |  | keep | 40 | 0 |  |
| shows a change to the title |  | keep | 42 | 0 |  |
| shows a change to the position |  | keep | 62 | 0 |  |
| shows a change to the number of videos |  | keep | 59 | 0 |  |
| shows a change to the last video left |  | keep | 57 | 3 |  |
| shows a change to selectedCount in the launcher |  | keep | 37 | 2 |  |
| shows a change to eligibleVisibleCount in the launcher |  | keep | 39 | 3 |  |
| shows a change to hasActiveQueue in the launcher |  | keep | 34 | 0 |  |
| shows a change to queuedEligible in the launcher |  | keep | 36 | 4 |  |
| shows a change to hasNextPage in the launcher |  | keep | 37 | 6 |  |
| shows a change to statusNote in the launcher |  | keep | 34 | 1 |  |
| shows a change to collecting in the launcher |  | keep | 33 | 2 |  |
| shows a change to pagesCollected while collecting in the launcher |  | keep | 34 | 1 |  |
| shows a change to queuedEligible while collecting in the launcher |  | keep | 33 | 0 |  |
| that ticks a row makes Start use the selected rows |  | keep | 50 | 15 |  |
| draws a pill that Studio removed again on the video page |  | keep | 40 | 0 |  |
| updates the theme with nothing else new on the video page |  | keep | 41 | 0 |  |
| draws a pill that Studio removed again on the Content list |  | keep | 29 | 0 |  |
| updates the theme with nothing else new on the Content list |  | keep | 26 | 0 |  |
| moves the pill off the timeline with nothing else new |  | keep | 45 | 5 |  |
| offers Open Guided Queue, which opens the launcher and closes the popup |  | keep | 71 | 8 |  |
| says so in the popup when the launcher cannot open |  | keep | 43 | 3 |  |
| still reports a disabled mid-roll editor opened from the Content list |  | keep | 61 | 5 |  |

## queue.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| parses video IDs, duration badges, and monetization URLs |  | keep | 38 | 30 |  |
| auto-skips under-8-minute videos, deduplicates, and advances cleanly through a queue |  | keep | 69 | 21 |  |
| expires stale queues after 24 hours |  | keep | 21 | 3 |  |
| appends additional pages with deduplication and preserves progress |  | keep | 62 | 23 |  |
| makes that video the current one, and changes nothing when it already is | good: #45 | keep | 44 | 4 |  |
| counts a finished video the user went back to | good: #45 | keep | 62 | 3 |  |
| keeps the content list launcher closed until opened, closed once dismissed, and never persisted |  | trim | 7 | 0 | the name claimed a check it does not make |

## slot-model.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| normalizes adBreaksRenderData with exact ms, manual/auto types, and pending_review |  | keep | 48 | 4 |  |
| falls back to adBreaks and then locale-independent DOM rows |  | keep | 65 | 38 |  |
| parses 12h+ framestamps and formats ms cleanly |  | keep | 54 | 30 |  |
| verifies single insert and single delete with multiset duplicate safety |  | keep | 44 | 26 |  |

## studio-bar.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| waits for the new count after a typed value | good: #45 | keep | 368 | 0 |  |
| waits for the new count after an arrow button | good: #45 | keep | 385 | 1 |  |
| waits for the new count after a checkbox | good: #45 | keep | 407 | 11 |  |
| waits for the new count after the popup changes the settings | good: #45 | keep | 347 | 0 |  |
| stays disabled when a plan for the old settings arrives late | good: #45 | keep | 192 | 1 |  |
| starts nothing when the slots in Studio changed since the count was shown | good: #45 | keep | 285 | 6 |  |
| still tells the popup that it ended, after saying why | good: #45 | keep | 106 | 0 |  |
| stays on a chosen row | good: #45 | keep | 308 | 3 |  |
| stays on a filter tab | good: #45 | keep | 218 | 4 |  |
| stays on Exclude from run | good: #45 | keep | 310 | 11 |  |
| stays on a slot checkbox, and unticking still changes the list | good: #45 | keep | 345 | 4 |  |
| stays in the panel when the chosen row is gone after a redraw | good: #45 | keep | 326 | 11 |  |
| stays on a preset | good: #45 | keep | 155 | 9 |  |
| does not keep the old list after a slot was unticked | good: #45 | keep | 456 | 32 |  |
| has one bar and one set of pins, and both work | good: #45 | keep | 423 | 27 |  |
| the old script does not put its bar or pins back when a redraw is scheduled | good: #45 | keep | 87 | 0 |  |
| the old script does not put its bar or pins back when its last slot is being added | good: #45 | keep | 167 | 0 |  |
| the old script draws nothing when a late snapshot answer reaches it | good: #45 | keep | 230 | 1 |  |
| the old script draws nothing when a late geometry answer reaches it | good: #45 | keep | 229 | 0 |  |

## studio-ui.test.js

| Test | Flag | Verdict | Breaks | Alone | Why |
| --- | --- | --- | --- | --- | --- |
| steps by 1 from the interval start value and clamps at the bounds |  | keep | 23 | 5 |  |
| snaps an off-grid value to the next grid point in the step direction |  | keep | 28 | 13 |  |
| one click on the up button changes the value once and fires one change event |  | keep | 28 | 2 |  |
| fires no change when the value is already at the bound |  | keep | 19 | 1 |  |
| saves an Every of 5s and 1s, and rejects 0s |  | keep | 106 | 6 |  |
| steps Every and Start by 1s in the popup markup |  | keep | 43 | 2 |  |
| Intervals: Every allows 1s, both boxes step by 1, and both have step buttons |  | keep | 118 | 10 |  |
| Quiet Breaks: Min gap, Min quiet and Pacing in Customize have step buttons |  | keep | 104 | 7 |  |
| Cleanup: Min gap and Pacing have step buttons |  | keep | 113 | 6 |  |
