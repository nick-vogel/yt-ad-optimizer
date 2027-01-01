# Mid-Roll Manager (v2.1.0)

Browser extension for planning, previewing, inserting, and cleaning up mid-roll ad slots in YouTube Studio. Runs 100% locally inside your active Studio tab with zero data collection and no external servers.

## Installation

### Chrome, Brave, Edge, Arc (Load Unpacked)

1. Clone or download this repository (`main` branch).
2. Open `chrome://extensions` in your browser and turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the repository folder (containing `manifest.json`).
4. Refresh any open YouTube Studio tab.

### Firefox (128+)

1. Clone or download this repository (`main` branch).
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.
3. Refresh any open YouTube Studio tab.

## How to Use

### Single Video (Embedded Studio Controls)

Open any video's mid-roll editor in YouTube Studio (**Monetization > Ads > Manage mid-rolls**, or inside the upload dialog). A Mid-Roll Manager bar appears directly above Studio's timeline, with proposed pins overlaid on the audio waveform at 1x zoom.

- **Quiet Breaks**: Picks natural pauses using adaptive audio calibration. Choose a tapered curve (**Aggressive**, **Medium**, **Light**, or **Every 1m**) to snap each target within +/-15 seconds to the quietest interior pause, or enter a custom minimum gap under **Customize**.
- **Intervals** (default): Places slots on a fixed schedule with a custom start time. Toggle **Avoid existing** off for dense placement before YouTube review, or on to skip positions near existing slots.
- **Cleanup**: Choose **Remove flagged** to delete only slots YouTube flagged as unlikely to show ads, or **Spacing** to thin out manual slots closer than your minimum gap. Automatic slots and pending reviews are always protected.
- **Inspect**: Click **Inspect** on the bar (or click any pin on the waveform) to open the 4-second zoomed waveform inspector, see why each break was chosen, seek Studio's playhead to it, or exclude individual slots before applying.
- **Customize**: Set an optional **Sponsor skip** range (`mm:ss` to `mm:ss`, automatically padded with a 35-second buffer), toggle start/end slots, and adjust **Placement pacing (ms)** (default 50 ms; increase if your browser or connection is slow).
- **Pause, Stop, and Revert**: Every placement waits for Studio to confirm before moving on. You can pause, stop, or revert confirmed additions from the current run before saving. You always click Studio's **Continue** and **Save** buttons yourself.

You can also click the Mid-Roll Manager toolbar icon at any time to check status, adjust settings, or jump to the embedded inspector.

### Multi-Video Guided Queue

1. Open your channel's **Content** list in YouTube Studio, open the Mid-Roll Manager popup, and click **Open Guided Queue**. A floating **Guided Queue** bar appears in the bottom-right corner. Click **×** to close it at any time.
2. Check specific videos, click **+ Add page** as you browse pages, or click **Collect all pages** to walk through your channel's pagination and queue all eligible 8m+ videos (videos under 8 minutes are skipped automatically).
3. Click **Start** to jump straight to the first video's monetization page.
4. Review and apply your ad slots, click Studio's **Continue** and **Save** buttons yourself, then click **Next Video** (or **Skip**) on the bottom-right queue pill to move to the next video.

## Permissions & Privacy

| Permission | Why |
|---|---|
| `activeTab` | Let the toolbar popup talk to the active Studio tab when clicked |
| `scripting` | Re-inject the extension if a Studio tab was already open on install or reload |
| `storage` | Save your settings (locally or via browser sync) and any active Guided Queue (locally only) |
| `host_permissions: studio.youtube.com` | Mount the embedded controls, waveform preview, and Guided Queue inside YouTube Studio |

No data is collected or transmitted. See [PRIVACY.md](PRIVACY.md) for details.

## Support

Mid-Roll Manager is free and open source under the [MIT License](LICENSE). If it saves you time, you can optionally [support development here](https://buy.stripe.com/cNi8wObpJ6nmdud23N93y02).

## Running Tests (Developers)

Requires Node.js (no `npm install` or build step needed):

```bash
node --test tests/*.test.js
```

## Building the Store Packages (Developers)

Set the new version in `manifest.json`, `README.md` and the fallback in `content.js`, and commit it. Then:

```bash
node scripts/package.js
```

This builds the Chrome and Firefox zips from the last commit into `dist/<version>/`. Add a commit after the command to build from another one. It uploads nothing, and it stops without writing a zip when the versions differ, a new file is on neither list in `scripts/package.js`, a zip for that version already exists, or Mozilla's add-on linter reports something new. The linter is downloaded with `npx`, so it needs a network connection.
