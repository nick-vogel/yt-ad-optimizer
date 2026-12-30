'use strict';

// Proves Break 2: when an external chrome.storage.onChanged update arrives during the 250 ms
// persistSettingsSoon debounce window, settingsSaveTimer stays armed and writes the externally
// authored settings back to chrome.storage.sync (and overwrites any newer external write that
// lands in the interim).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDom, runFiles } = require('../../../../tests/helpers/fake-dom.js');

const DURATION_MS = 600000;

function createTimedBar({ settings }) {
  const doc = createDom();
  const page = new Map();
  doc.addEventListener = (name, fn) => {
    if (!page.has(name)) page.set(name, new Set());
    page.get(name).add(fn);
  };
  doc.removeEventListener = (name, fn) => page.has(name) && page.get(name).delete(fn);

  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  editor.appendChild(panel);
  editor.appendChild(doc.createElement('ytve-timeline'));
  doc.body.appendChild(editor);

  doc.dispatchEvent = (ev) => {
    if (ev.type !== 'ytadopt-request-v2') return;
    const { version, sessionId, requestId, operation } = JSON.parse(ev.detail);
    const data = operation === 'snapshot'
      ? { panelFound: true, durationMs: DURATION_MS, fps: 30, renderData: [] }
      : operation === 'geometry'
        ? { waveform: { x: 159, y: 500, width: 825, height: 48 }, videoDurationMs: DURATION_MS, isZoomed: false }
        : null;
    (page.get('ytadopt-response-v2') || []).forEach((fn) =>
      fn({ detail: JSON.stringify({ version, sessionId, requestId, success: !!data, info: '', data }) })
    );
  };

  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const schedule = (fn, ms = 0) => {
    const id = nextId++;
    timers.set(id, { due: now + Math.max(0, ms || 0), fn });
    return id;
  };
  const cancel = (id) => timers.delete(id);

  let syncData = { settingsV2: JSON.parse(JSON.stringify(settings)) };
  const listeners = [];
  const barWrites = [];

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    atob,
    document: doc,
    location: { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' },
    innerWidth: 1280,
    innerHeight: 900,
    Event,
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(0, 0, 0)' }),
    setTimeout: schedule,
    clearTimeout: cancel,
    requestAnimationFrame: (fn) => schedule(fn, 16),
    cancelAnimationFrame: cancel,
    setInterval: () => 0,
    clearInterval() {},
    Date: { now: () => now },
    addEventListener() {},
    removeEventListener() {},
    chrome: {
      runtime: {
        id: 'test-ext',
        lastError: null,
        getManifest: () => ({ version: '2.0.5' }),
        sendMessage: (_m, cb) => cb && cb(),
        onMessage: { addListener() {} },
      },
      storage: {
        local: { get: (_k, cb) => cb({}), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() },
        sync: {
          get: (_k, cb) => cb(JSON.parse(JSON.stringify(syncData))),
          set: (obj, cb) => {
            barWrites.push({ at: now, intervalSec: obj.settingsV2.intervalSec });
            syncData = Object.assign({}, syncData, JSON.parse(JSON.stringify(obj)));
            if (cb) cb();
          },
          remove: (_k, cb) => cb && cb(),
        },
        onChanged: {
          addListener: (fn) => listeners.push(fn),
          removeListener: (fn) => {
            const i = listeners.indexOf(fn);
            if (i >= 0) listeners.splice(i, 1);
          },
        },
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  runFiles(sandbox, [
    'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js',
    'lib/executor.js', 'lib/overlay-math.js', 'lib/timeline-overlay.js',
    'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  async function advanceTo(targetMs) {
    for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
    while (true) {
      let bestId = null;
      let bestDue = Infinity;
      for (const [id, t] of timers.entries()) {
        if (t.due <= targetMs && t.due < bestDue) { bestDue = t.due; bestId = id; }
      }
      if (bestId === null) break;
      const t = timers.get(bestId);
      timers.delete(bestId);
      now = t.due;
      t.fn();
      for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
    }
    now = Math.max(now, targetMs);
  }

  return {
    barWrites,
    shadow: () => doc.getElementById('midroll-mgr-studio-host').shadowRoot,
    externalChange: (next) => {
      const oldValue = syncData.settingsV2;
      syncData.settingsV2 = JSON.parse(JSON.stringify(next));
      listeners.forEach((fn) => fn({ settingsV2: { oldValue, newValue: syncData.settingsV2 } }, 'sync'));
    },
    advanceTo,
  };
}

describe('Break 2: external storage update during the 250 ms debounce window', () => {
  it('cancels the pending local save timer instead of writing externally authored settings back', async () => {
    const bar = createTimedBar({
      settings: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 },
    });
    await bar.advanceTo(2000);
    bar.barWrites.length = 0;

    // Bar edits intervalSec -> 120 at t=2000 (arms 250 ms save timer for t=2250).
    const everyIn = bar.shadow().querySelector('input[type="number"]');
    everyIn.value = '120';
    everyIn.dispatchEvent(new Event('change'));

    // External writer (popup or another tab) saves intervalSec -> 300 at t=2100.
    await bar.advanceTo(2100);
    bar.externalChange({ strategy: 'interval', intervalSec: 300, intervalStartSec: 60 });

    // Advance past t=2250. The bar should not fire a stale sync.set write.
    await bar.advanceTo(3000);
    assert.deepEqual(bar.barWrites, [], 'stale settingsSaveTimer still wrote to chrome.storage.sync');
  });
});
