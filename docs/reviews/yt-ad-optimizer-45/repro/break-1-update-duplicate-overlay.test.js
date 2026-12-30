'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const { createDom, runFiles } = require(path.join(ROOT, 'tests/helpers/fake-dom.js'));

test('old content script does not re-mount a duplicate overlay after an extension update during refresh', async () => {
  const doc = createDom();
  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  const timeline = doc.createElement('ytve-timeline');
  editor.appendChild(panel);
  editor.appendChild(timeline);
  doc.body.appendChild(editor);

  const docListeners = new Map();
  doc.addEventListener = (name, fn) => {
    if (!docListeners.has(name)) docListeners.set(name, new Set());
    docListeners.get(name).add(fn);
  };
  doc.removeEventListener = (name, fn) => {
    if (docListeners.has(name)) docListeners.get(name).delete(fn);
  };
  doc.dispatchEvent = (ev) => {
    const set = docListeners.get(ev.type);
    if (set) for (const fn of [...set]) fn(ev);
  };

  const pendingBridge = [];
  doc.addEventListener('ytadopt-request-v2', (e) => pendingBridge.push(JSON.parse(e.detail)));

  function respondBridge(req, resp) {
    doc.dispatchEvent({
      type: 'ytadopt-response-v2',
      detail: JSON.stringify(Object.assign({
        version: 2,
        sessionId: req.sessionId,
        requestId: req.requestId,
      }, resp)),
    });
  }

  const rafQueue = [];
  const flushRaf = () => { while (rafQueue.length) rafQueue.shift()(); };

  function loadContent(runtimeRef) {
    const timers = new Map();
    let tid = 1;
    const sandbox = {
      console: { log() {}, warn() {}, error() {} },
      document: doc,
      location: { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' },
      Event,
      CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
      MutationObserver: class { observe() {} disconnect() {} },
      ResizeObserver: class { observe() {} disconnect() {} },
      getComputedStyle: () => ({ backgroundColor: 'rgb(40,40,40)', borderRadius: '0px' }),
      requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
      cancelAnimationFrame: () => {},
      setTimeout: (fn, ms) => { const id = tid++; timers.set(id, { fn, ms }); return id; },
      clearTimeout: (id) => timers.delete(id),
      setInterval: () => 999,
      clearInterval: () => {},
      chrome: {
        runtime: {
          get id() { return runtimeRef.alive ? 'ext-id' : undefined; },
          getManifest: () => ({ version: '2.0.5' }),
          lastError: null,
          sendMessage() {},
          onMessage: { addListener() {} },
        },
        storage: {
          sync: {
            get(_k, cb) { cb({ settingsV2: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 } }); },
            set(_p, cb) { if (cb) cb(); },
          },
          local: {
            get(_k, cb) { cb({}); },
            set(_p, cb) { if (cb) cb(); },
            remove(_k, cb) { if (cb) cb(); },
          },
          onChanged: { addListener() {}, removeListener() {} },
        },
      },
      innerWidth: 1200,
      innerHeight: 800,
      devicePixelRatio: 1,
      addEventListener() {},
      removeEventListener() {},
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    runFiles(sandbox, [
      'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js',
      'lib/executor.js', 'lib/overlay-math.js', 'lib/timeline-overlay.js',
      'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
    ]);
    return {
      flushTimers() {
        const list = [...timers.entries()];
        timers.clear();
        for (const [, t] of list) t.fn();
      },
    };
  }

  const validGeometry = {
    timeline: { x: 20, y: 500, width: 1000, height: 80 },
    waveform: { x: 44, y: 520, width: 952, height: 40 },
    filmstrip: { x: 44, y: 500, width: 952, height: 20 },
    playheadCenterX: 44,
    isZoomed: false,
    isPlayheadHiddenLeft: false,
    isPlayheadHiddenRight: false,
    timelineWidth: 1000,
    videoDurationMs: 600000,
    playheadPositionMs: 0,
    playheadPositionPx: 0,
  };

  // 1. Old script starts refreshEmbeddedSurface() and awaits snapshot from MAIN-world page-bridge.
  const oldRuntime = { alive: true };
  const oldInst = loadContent(oldRuntime);
  oldInst.flushTimers();
  oldInst.flushTimers();
  const oldInFlight = pendingBridge.splice(0);

  // 2. Extension updates: old runtime is invalidated, new script loads in a fresh isolated world.
  oldRuntime.alive = false;
  const newInst = loadContent({ alive: true });
  newInst.flushTimers();
  newInst.flushTimers();
  for (const r of pendingBridge.splice(0)) {
    if (r.operation === 'snapshot') {
      respondBridge(r, { success: true, data: { panelFound: true, durationMs: 600000, renderData: [] } });
    }
  }
  await new Promise((r) => setImmediate(r));
  for (const r of pendingBridge.splice(0)) {
    if (r.operation === 'geometry') respondBridge(r, { success: true, data: validGeometry });
  }
  await new Promise((r) => setImmediate(r));
  flushRaf();

  assert.equal(doc.querySelectorAll('#midroll-mgr-studio-host').length, 1);
  assert.equal(doc.querySelectorAll('#midroll-mgr-overlay-host').length, 1);

  // 3. MAIN-world page-bridge resolves the old script's in-flight snapshot (and any geometry call).
  for (const r of oldInFlight) {
    if (r.operation === 'snapshot') {
      respondBridge(r, { success: true, data: { panelFound: true, durationMs: 600000, renderData: [] } });
    }
  }
  await new Promise((r) => setImmediate(r));
  for (const r of pendingBridge.splice(0)) {
    if (r.operation === 'geometry') respondBridge(r, { success: true, data: validGeometry });
  }
  await new Promise((r) => setImmediate(r));
  flushRaf();

  assert.equal(doc.querySelectorAll('#midroll-mgr-studio-host').length, 1, 'should keep one Studio bar');
  assert.equal(doc.querySelectorAll('#midroll-mgr-overlay-host').length, 1, 'dead old script must not mount a second overlay host');
});
