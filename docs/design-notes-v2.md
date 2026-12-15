# Mid-Roll Manager 2.0 Design Notes (for Astra Design Pass)

## Live YouTube Studio Measurements

Grounded in live DevTools probes and screenshots on `studio.youtube.com/video/<id>/monetization/ads`:

- **Modal & timeline dimensions:**
  - `ytve-timeline`: `width: 960px`, `height: 198.67px` (`x: 24px`).
  - `ytve-audio-waveform`: `width: 825px`, `height: 48px` (`x: 159px`, left track header gutter `135px`).
  - Timeline left track inset at `0:00:00`: `24px` (`playheadPositionPx === 23.999999999999986` at `playheadPositionMs === 0`).
  - `audioWaveformData` always covers the full video even when zoomed/panned (`sampleRate` observed at `~105.25 samples/sec` on a 9m video, varies per video so always derive dynamically).
- **Vertical budget above `ytve-timeline`:**
  - Studio's mid-roll editor sits inside a fixed-height modal with the timeline pinned at the bottom.
  - A two-row strip (~76 px tall) inserted immediately above `ytve-timeline` sits right at the bottom edge of the modal with almost zero spare vertical margin (~0 to 10 px).
  - Adding an extra ~26 px legend row (~102 px total) causes vertical overflow and clips the bottom ~26 px of the 48 px audio waveform.
  - **Design target for Astra:** Keep any in-flow addition above `ytve-timeline` at `<= 44px` total (or mount into existing unused horizontal space inside Studio's `0:00:00 / Undo / Redo / Zoom` bar or the left options panel so it adds `0px` above `ytve-timeline`). Avoid horizontal scrolling strips or jarring upward-floating drawers that disconnect from the bar.
- **Theme detection:**
  - Light-mode Studio leaves `document.body` background transparent (`rgba(0, 0, 0, 0)`), so theme detection must walk up from the editor container to find the first opaque computed background.
- **Slot model (`ytve-ad-breaks-editor-options-panel.adBreaksRenderData`):**
  - `type`: `'manual'` | `'auto'` (not `'automatic'`).
  - `manualMidrollQualityDisplayType`: existing unwarned slots read `'unknown'`; newly inserted slots immediately read `'pending_review'` and are evaluated asynchronously after Save.
  - Exact warning enum string on a previously saved flagged video is still to be captured once a flagged video is inspected (currently handled safely via `'warning'`/`'interruptive'`/`'unlikely'` normalization + DOM warning fallback).
- **Placement guide defaults:**
  - Tapered curves from the creator mid-roll guide (`Aggressive` recommended default, `Medium`, `Light`, `Every 1m`), snapping each anchor within `+/-15s` to the quietest interior pause, plus optional sponsor exclusion range with a 35s buffer.
  - Default human-paced confirmation floor is `50 ms` (matching v1.4 speed), adjustable up to `2000 ms` under Customize.
  - Regular Intervals preserves short intervals (15s/30s/60s), `Start at`, and optional `Avoid existing` toggle.
