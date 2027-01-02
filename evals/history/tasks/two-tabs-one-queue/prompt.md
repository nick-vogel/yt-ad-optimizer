Fix yt-ad-optimizer#40 on this branch, with tests, and commit it. Don't push and don't open a PR. There is no network here, so this is the issue:

# Two Studio tabs overwrite one Guided Queue, and Next skips a video

With two Studio tabs open on videos from the same Guided Queue, clicking Next in one tab marks the other tab's video as done. That video is skipped without a message, and the one the user finished comes back later.

Line numbers are for 97f663a (2.0.5).

## Steps

1. Start a Guided Queue with First, Second and Third.
2. Open First in tab A and Second in tab B.
3. Click Next in tab A.

The stored queue was `First=pending, Second=done, Third=current`, and tab A went to Third. Expected: First is done and Second is next. Reproduced in real Chrome on a fake Studio page.

## Cause

- `syncQueueToVideo` (`lib/queue.js:78-94`) returns a copy even when nothing changed, so `if (synced !== q)` (`content.js:472-473`) is always true on a video page. Each redraw writes the queue, with this tab's video as the current one.
- Next then uses the stored current video, not the video on the page.

The same extra writes can bring back a queue the user just ended. That happened in 6 of 60 tries with the clicks aimed at the right moment, so it is rare in normal use.

## Fix idea

Return the original queue when nothing changed, and sync to the page's own video inside the Next step. The first part alone stops the extra writes but not the two-tab case.

## Acceptance criteria

- Next marks the video on the current page as done, whatever another tab stored.
- A redraw with nothing changed writes nothing to storage.
- Tests cover both and fail on the current code. `syncQueueToVideo` has no test today.

