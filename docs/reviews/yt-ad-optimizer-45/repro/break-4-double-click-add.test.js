'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const { createDom, runFiles } = require(path.join(ROOT, 'tests/helpers/fake-dom.js'));

test('double-clicking Add in the Studio bar while planning awaits the bridge does not start a second apply', async () => {
  const doc = createDom();
  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  const timeline = doc.createElement('ytve-timeline');
  const insertBtn = doc.createElement('ytcp-button');
  insertBtn.setAttribute('test-id', 'insert-ad-break-button');
  editor.appendChild(panel);
  editor.appendChild(timeline);
  panel.appendChild(insertBtn);
  doc.body.appendChild(editor);

  const docListeners = new Map();
  doc.addEventListener = (n, f) => { if (!docListeners.has(n)) docListeners.set(n, new Set()); docListeners.get(n).add(f); };
  doc.removeEventListener = (n, f) => { if (docListeners.has(n)) docListeners.get(n).delete(f); };
  doc.dispatchEvent = (ev) => { const s = docListeners.get(ev.type); if (s) for (const f of [...s]) f(ev); };

  const slots = [];
  let lastSeekMs = 0;
  insertBtn.addEventListener('click', () => {
    slots.push({ placementTimeMs: lastSeekMs, type: 'AD_BREAK_TYPE_MANUAL_MIDROLL' });
  });

  let delayBridge = false;
  const pendingBridge = [];
  function answer(req) {
    if (req.operation === 'snapshot') return { success: true, data: { panelFound: true, durationMs: 600000, renderData: slots.slice() } };
    if (req.operation === 'seek') { lastSeekMs = req.payload.ms; return { success: true, data: { playheadMs: lastSeekMs } }; }
    return { success: false, info: 'none' };
  }
  doc.addEventListener('ytadopt-request-v2', (e) => {
    const req = JSON.parse(e.detail);
    if (delayBridge) pendingBridge.push(req);
    else doc.dispatchEvent({ type: 'ytadopt-response-v2', detail: JSON.stringify(Object.assign({ version: 2, sessionId: req.sessionId, requestId: req.requestId }, answer(req))) });
  });

  const logs = [];
  const timers = new Map();
  let tid = 1;
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    location: { href: 'https://studio.youtube.com/video/vid00001/monetization/ads' },
    Event,
    CustomEvent: class CustomEvent { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(40,40,40)' }),
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, ms) => { const id = tid++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 999,
    clearInterval: () => {},
    innerWidth: 1200,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    chrome: {
      runtime: {
        id: 'ext',
        getManifest: () => ({ version: '2.0.5' }),
        lastError: null,
        sendMessage(m, cb) { if (m && m.type === 'log') logs.push(m.text); if (cb) cb(); },
        onMessage: { addListener() {} },
      },
      storage: {
        sync: {
          get(_k, cb) { cb({ settingsV2: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 } }); },
          set(_p, cb) { if (cb) cb(); },
        },
        local: { get(_k, cb) { cb({}); }, set(_p, cb) { if (cb) cb(); }, remove(_k, cb) { if (cb) cb(); } },
        onChanged: { addListener() {}, removeListener() {} },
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

  async function flushAll() {
    for (let i = 0; i < 6; i++) {
      const list = [...timers.entries()];
      timers.clear();
      for (const [, t] of list) t.fn();
      await new Promise((r) => setImmediate(r));
    }
  }
  await flushAll();

  const cta = doc.getElementById('midroll-mgr-studio-host').shadowRoot.querySelector('.btn-primary');
  delayBridge = true;
  cta.click();
  cta.click();
  delayBridge = false;
  for (const req of pendingBridge.splice(0)) {
    doc.dispatchEvent({ type: 'ytadopt-response-v2', detail: JSON.stringify(Object.assign({ version: 2, sessionId: req.sessionId, requestId: req.requestId }, answer(req))) });
  }
  await flushAll();

  assert.equal(logs.filter((t) => t.includes('=== Starting')).length, 1, 'should start only one run');
  assert.equal(logs.some((t) => t.includes('undefined/undefined')), false, 'must not log Added undefined/undefined slots');
});
