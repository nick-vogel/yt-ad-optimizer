#!/usr/bin/env node
'use strict';

// Repro for Finding 2: custom stepper buttons inside <label> pollute the accessible name of
// all six Studio bar number inputs in Chromium's accessibility tree.
// Run from repo root: node docs/reviews/yt-ad-optimizer-19/repro/repro-stepper-ax-name.js

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function findChromium() {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) {
    return process.env.CHROMIUM_PATH;
  }
  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    const entries = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
    for (const dir of entries) {
      for (const arch of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
        const bin = path.join(cacheDir, dir, arch, 'chrome-headless-shell');
        if (fs.existsSync(bin)) return bin;
      }
    }
  }
  throw new Error('Could not find Playwright chrome-headless-shell; set CHROMIUM_PATH');
}

async function main() {
  const root = process.cwd();
  const chrome = findChromium();
  const proc = spawn(chrome, [
    '--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const onData = (chunk) => {
      buf += chunk.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) resolve(m[1]);
    };
    proc.stderr.on('data', onData);
    proc.stdout.on('data', onData);
    proc.on('exit', (code) => reject(new Error('Chromium exited early: ' + code)));
  });

  const port = new URL(wsUrl).port;
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res) => ws.addEventListener('open', res, { once: true }));

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  try {
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('Accessibility.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });

    const { frameTree } = await cdp('Page.getFrameTree');
    await cdp('Page.setDocumentContent', {
      frameId: frameTree.frame.id,
      html: `<!doctype html><html><body style="background:#282828;margin:0;padding:40px;">
        <div id="editor" style="width:960px;">
          <div id="panel" style="width:360px;height:300px;background:#282828;"></div>
          <div id="timeline-wrap"><ytve-timeline style="display:block;height:200px;"></ytve-timeline></div>
        </div>
      </body></html>`,
    });

    for (const rel of ['lib/slot-model.js', 'lib/planner.js', 'lib/overlay-math.js', 'lib/timeline-overlay.js', 'lib/studio-ui.js']) {
      const r = await cdp('Runtime.evaluate', { expression: fs.readFileSync(path.join(root, rel), 'utf8') });
      if (r.exceptionDetails) throw new Error(rel + ': ' + JSON.stringify(r.exceptionDetails));
    }

    const checks = [
      ['interval', { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 }, false, ['Every s', 'Start s']],
      ['quiet_customize', { strategy: 'quiet' }, true, ['Min gap (s)', 'Min quiet (s)', 'Pacing (ms)']],
      ['cleanup_spacing', { strategy: 'cleanup', cleanupFlaggedOnly: false }, false, ['Min gap s']],
    ];

    for (const [label, patch, openCustomize, expectedNames] of checks) {
      await cdp('Runtime.evaluate', {
        expression: `(() => {
          if (!window.__ui) {
            window.__ui = window.MidRollStudioUI.createStudioUI({});
            window.__ui.mount(document.getElementById('panel'));
          }
          window.__ui.updateState({ settings: ${JSON.stringify(patch)} });
          const sr = document.getElementById('midroll-mgr-studio-host').shadowRoot;
          const dock = sr.querySelector('.dock');
          const wantOpen = ${openCustomize};
          if (wantOpen && dock.hidden) sr.querySelector('[data-tool="customize"]').click();
          if (!wantOpen && !dock.hidden) sr.querySelector('[data-tool="customize"]').click();
        })()`,
      });
      const ax = await cdp('Accessibility.getFullAXTree');
      const spins = ax.nodes.filter((n) => n.role?.value === 'spinbutton').map((n) => n.name?.value);
      assert.deepEqual(spins, expectedNames, `${label} spinbutton accessible names`);
    }
    console.log('PASS: all six Studio bar spinbuttons have clean accessible names');
  } finally {
    ws.close();
    proc.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
