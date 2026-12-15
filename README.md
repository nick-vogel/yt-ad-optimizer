# Mid-Roll Manager (v2.5 Beta)

> **Beta notice:** This is an early beta build. Anything can break and anything can change, including the layout, presets, settings, and features. Always review your placed ad slots in YouTube Studio before clicking Continue and Save.

Browser extension for planning, previewing, inserting, and cleaning up mid-roll ad slots in YouTube Studio. Runs 100% locally inside your active Studio tab with zero data collection and no external servers.

## Beta Installation (Chrome, Brave, Edge, Arc)

1. If you already have Mid-Roll Manager installed from the Chrome Web Store, open `chrome://extensions` and toggle it **off** so two versions do not run at the same time.
2. Download the beta zip from GitHub:
   https://github.com/nick-vogel/yt-ad-optimizer/archive/refs/heads/feat/v2-engine-and-planner.zip
3. Unzip the downloaded file. Open the unzipped folder so you see `manifest.json` inside it.
4. Open `chrome://extensions` in your browser and turn on **Developer mode** (top-right toggle).
5. Click **Load unpacked** and select that unzipped folder (the one containing `manifest.json`).
6. Refresh any open YouTube Studio tab.

### Firefox (128+)

1. Disable any existing Mid-Roll Manager copy in `about:addons`.
2. Download and unzip the beta zip above.
3. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.
4. Refresh any open YouTube Studio tab. Note that Firefox clears temporary add-ons when you close the browser.

## How to Use

### Single Video (Embedded Studio Controls)

Open any video's mid-roll editor in YouTube Studio (**Monetization > Ads > Manage mid-rolls**, or inside the upload dialog). A Mid-Roll Manager bar appears directly above Studio's timeline, with proposed pins overlaid on the audio waveform at 1x zoom.

- **Quiet Breaks** (default): Picks natural pauses using adaptive audio calibration. Choose a tapered curve (**Aggressive**, **Medium**, **Light**, or **Every 1m**) to snap each target within +/-15 seconds to the quietest interior pause, or enter a custom minimum gap under **Customize**.
- **Intervals**: Places slots on a fixed schedule (down to 15s intervals) with a custom start time. Toggle **Avoid existing** off for dense placement before YouTube review, or on to skip positions near existing slots.
- **Cleanup**: Choose **Remove flagged** to delete only slots YouTube flagged as unlikely to show ads, or **Spacing** to thin out manual slots closer than your minimum gap. Automatic slots and pending reviews are always protected.
- **Inspect**: Click the summary pill (or any pin on the waveform) to open the 4-second zoomed waveform inspector, see why each break was chosen, seek Studio's playhead to it, or exclude individual slots before applying.
- **Customize**: Set an optional **Sponsor skip** range (`mm:ss` to `mm:ss`, automatically padded with a 35-second buffer), toggle start/end slots, and adjust **Placement pacing (ms)** (default 50 ms; increase if your browser or connection is slow).
- **Pause, Stop, and Revert**: Every placement waits for Studio to confirm before moving on. You can pause, stop, or revert confirmed additions from the current run before saving. You always click Studio's **Continue** and **Save** buttons yourself.

You can also click the Mid-Roll Manager toolbar icon at any time to check status, adjust settings, or jump to the embedded inspector.

### Multi-Video Guided Queue

1. Open your channel's **Content** list in YouTube Studio. A floating **Mid-Roll Queue** bar appears in the bottom-right corner.
2. Check specific videos, click **+ Add page** as you browse pages, or click **Collect all pages** to walk through your channel's pagination and queue all eligible 8m+ videos (videos under 8 minutes are skipped automatically).
3. Click **Start** to jump straight to the first video's monetization page.
4. Review and apply your ad slots, click Studio's **Continue** and **Save** buttons yourself, then click **Next Video** (or **Skip**) on the bottom-right queue pill to move to the next video.

## Permissions & Privacy

| Permission | Why |
|---|---|
| `activeTab` | Let the toolbar popup talk to the active Studio tab when clicked |
| `scripting` | Re-inject the extension if a Studio tab was already open on install or reload |
| `storage` | Save your settings and active Guided Queue locally (settings sync if browser sync is enabled) |
| `host_permissions: studio.youtube.com` | Mount the embedded controls, waveform preview, and Guided Queue inside YouTube Studio |

No data is collected or transmitted. See [PRIVACY.md](PRIVACY.md) for details.

## Support

Mid-Roll Manager is free and open source. If it saves you time, you can optionally [support development here](https://buy.stripe.com/5kQfZgdxR9zydudgYH93y00).

## Running Tests (Developers)

Requires Node.js (no `npm install` or build step needed):

```bash
node --test tests/*.test.js
```
