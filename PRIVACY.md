# Privacy Policy: Mid-Roll Manager

**Last updated:** 2026-12-30

## Data Collection

Mid-Roll Manager does **not** collect, transmit, or share any user data. Specifically:

- **No personal information** is collected (name, email, account details, etc.)
- **No browsing history** is tracked or recorded
- **No analytics or telemetry** data is sent to any server
- **No cookies** are set by this extension
- **Extension preferences are stored in browser extension storage.** The extension saves your placement preferences (strategy, presets, spacing, sponsor skip range, endpoints, and pacing) so they persist across visits. If your browser's built-in sync is enabled, the browser syncs those preferences across your signed-in devices. The extension never sends them anywhere itself.
- **Guided Queue stays local on this device.** If you use Guided Queue, the IDs, titles, and durations of the videos you queue are kept in local extension storage on this device only, never synced or sent anywhere. They are deleted when the queue finishes or you clear it. An unfinished queue expires after 24 hours. It is deleted the next time the extension reads it: when you open or change to another Studio page, open the extension's popup in Studio, or open Guided Queue on the Content list. Opening the Content list alone does not delete it. Removing the extension also deletes it.
- **No network requests** are made by this extension. All audio waveform analysis, planning, and preview rendering run locally in memory inside your active Studio tab. The latest waveform result stays in that tab's memory after you close the editor, until another video's waveform replaces it or you reload or close the tab. It is never saved or sent anywhere.

## How It Works

The extension reads Studio's in-page ad-break editor state and audio waveform data locally to preview and place mid-roll ad slot entries through Studio's own UI controls. All operations happen locally in your browser. No data leaves your machine.

## Permissions Used

- **activeTab**: Allows the toolbar popup to communicate with the active tab when you click the extension icon.
- **scripting**: Re-injects the content script if a Studio tab was already open when the extension was installed or reloaded.
- **storage**: Saves your preferences (locally or via browser sync) and any active Guided Queue (locally only).
- **host_permissions (`https://studio.youtube.com/*`)**: Required to mount the embedded controls and live timeline preview inside the YouTube Studio mid-roll editor.

These are the minimum permissions necessary for the extension to function. No broader access is requested.

## Third-Party Services

This extension does not communicate with any third-party services, APIs, or servers. The optional "Support Mid-Roll Manager" link in the toolbar popup opens a plain Stripe page in a new tab only when you click it, and the extension sends no data or parameters with it.

## Changes to This Policy

Any changes to this privacy policy will be reflected in this file and the extension listing.

## Contact

If you have questions about this privacy policy, open an issue at the extension's GitHub repository.
