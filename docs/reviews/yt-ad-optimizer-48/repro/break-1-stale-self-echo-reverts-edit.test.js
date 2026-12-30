'use strict';

// Proves Break 1: a second Studio-bar settings edit arriving in the async IPC window between
// chrome.storage.sync.set() (at 250 ms) and its chrome.storage.onChanged echo is reverted back
// to the first edit, double-plans the first setting, and persists the reverted value.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDom, runFiles } = require('../../../../tests/helpers/fake-dom.js');

const DURATION_MS = 600000;

function createTimedBar({ settings, syncDelayMs }) {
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
  const plans = [];

  const cloneAlpha = (obj) => {
    const v = JSON.parse(JSON.stringify(obj));
    return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));
  };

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
            const snap = JSON.parse(JSON.stringify(obj));
            schedule(() => {
              const changes = {};
              for (const k of Object.keys(snap)) {
                const oldValue = syncData[k];
                const newValue = cloneAlpha(snap[k]);
                syncData[k] = newValue;
                changes[k] = { oldValue, newValue };
              }
              listeners.forEach((fn) => fn(changes, 'sync'));
            }, syncDelayMs);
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
    'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js',
  ]);
  const origBuildPlan = sandbox.MidRollPlanner.buildPlan;
  sandbox.MidRollPlanner.buildPlan = (snap, analysis, cfg) => {
    const res = origBuildPlan(snap, analysis, cfg);
    plans.push({ at: now, intervalSec: cfg.intervalSec });
    return res;
  };
  runFiles(sandbox, ['content.js']);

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
    plans,
    get stored() { return syncData.settingsV2; },
    shadow: () => doc.getElementById('midroll-mgr-studio-host').shadowRoot,
    advanceTo,
  };
}

describe('Break 1: stale self-echo during rapid bar edits across the 250 ms save boundary', () => {
  it('keeps the second edit instead of reverting to the first edit when the first save echoes', async () => {
    const bar = createTimedBar({
      settings: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 },
      syncDelayMs: 20,
    });
    await bar.advanceTo(2000);
    bar.plans.length = 0;

    // First edit at t=2000: intervalSec -> 120. persistSettingsSoon fires sync.set at t=2250,
    // whose onChanged echo arrives 20 ms later at t=2270.
    let everyIn = bar.shadow().querySelector('input[type="number"]');
    everyIn.value = '120';
    everyIn.dispatchEvent(new Event('change'));

    // Second edit at t=2255 (inside the 20 ms IPC window before t=2270): intervalSec -> 180.
    await bar.advanceTo(2255);
    everyIn = bar.shadow().querySelector('input[type="number"]');
    everyIn.value = '180';
    everyIn.dispatchEvent(new Event('change'));

    await bar.advanceTo(4000);
    everyIn = bar.shadow().querySelector('input[type="number"]');

    assert.equal(everyIn.value, '180', 'the bar reverted the second edit back to 120');
    assert.equal(bar.stored.intervalSec, 180, 'storage saved the reverted 120 instead of 180');
    assert.deepEqual(bar.plans.map((p) => p.intervalSec), [120, 180]);
  });
});
