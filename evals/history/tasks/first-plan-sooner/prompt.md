Build yt-ad-optimizer#56 on this branch, with tests, and commit it. Don't push and don't open a PR. There is no network here, so this is the issue:

# Show the first plan sooner when the mid-roll editor opens

## Problem

When the mid-roll editor opens, the extension waits for the page to settle (450 ms) and then waits another 180 ms before it builds the first plan. The second wait lets later page changes join into one refresh, but a newly opened editor has nothing to join.

Skipping it alone can backfire. When Studio's waveform isn't there yet, the page bridge looks again only every 500 ms, so starting earlier can mean one more missed look.

## Done when

- [ ] The first plan for a newly opened editor starts without the extra 180 ms. Later refreshes keep it.
- [ ] While the waveform is still loading, the bridge looks for it every 100 ms, and gives up after the same 3.5 seconds as now.
- [ ] The plan is ready no later than before for a waveform that is there at once, and for ones that arrive up to about 850 ms after the editor opens, apart from a few tens of milliseconds.

## Must stay true

Same ad placements, and no more plans per editor open than now. (Corrected: this first said one plan, but main already builds two or more.) Risk: low to medium, because it changes when the first plan is built.

