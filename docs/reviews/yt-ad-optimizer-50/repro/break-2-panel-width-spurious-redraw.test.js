'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDom, runFiles } = require('../../../../tests/helpers/fake-dom.js');

const DURATION_MS = 600000;
const INTERVALS = { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 };

async function openEditor({ settings = INTERVALS } = {}) {
  const doc = createDom();
  const page = new Map();
  doc.addEventListener = (name, fn) => page.set(name, (page.get(name) || new Set()).add(fn));
  doc.removeEventListener = (name, fn) => page.has(name) && page.get(name).delete(fn);

  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  const insert = doc.createElement('button');
  insert.setAttribute('test-id', 'insert-ad-slot');
  panel.appendChild(insert);
  editor.appendChild(panel);
  editor.appendChild(doc.createElement('ytve-timeline'));
  doc.body.appendChild(editor);

  const renderData = [];
  const bridge = {
    snapshot: () => ({ panelFound: true, durationMs: DURATION_MS, fps: 30, renderData }),
    geometry: () => ({ waveform: { x: 159, y: 500, width: 825, height: 48 }, videoDurationMs: DURATION_MS, isZoomed: false }),
    seek: ({ ms }) => ({ playheadMs: ms }),
  };
  doc.dispatchEvent = (ev) => {
    if (ev.type !== 'ytadopt-request-v2') return;
    const { version, sessionId, requestId, operation, payload } = JSON.parse(ev.detail);
    const data = bridge[operation](payload);
    page.get('ytadopt-response-v2').forEach((fn) => fn({ detail: JSON.stringify({ version, sessionId, requestId, success: true, info: '', data }) }));
  };

  const timers = new Map();
  let timerId = 0;
  let clock = 1e12;
  const observers = [];
  const resizeCallbacks = [];
  const area = (data) => ({ get: (_k, cb) => cb(data), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() });
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    location: { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' },
    innerWidth: 1280,
    innerHeight: 900,
    Event,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe(el) { if (el === doc.body) observers.push(this.cb); } disconnect() {} },
    ResizeObserver: class { constructor(cb) { resizeCallbacks.push(cb); } observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(0, 0, 0)' }),
    setTimeout: (fn, ms) => { timers.set(++timerId, () => { clock += ms || 0; fn(); }); return timerId; },
    Date: { now: () => clock },
    clearTimeout: (id) => timers.delete(id),
    requestAnimationFrame: (fn) => { timers.set(++timerId, fn); return timerId; },
    cancelAnimationFrame: (id) => timers.delete(id),
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    chrome: {
      runtime: { id: 'test-extension', lastError: null, getManifest: () => ({ version: '0.0.0' }), sendMessage: () => {}, onMessage: { addListener: () => {} } },
      storage: { local: area({}), sync: area({ settingsV2: settings }), onChanged: { addListener: () => {}, removeListener: () => {} } },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  runFiles(sandbox, [
    'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js', 'lib/overlay-math.js',
    'lib/timeline-overlay.js', 'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  const promises = () => new Promise((resolve) => setImmediate(resolve));
  const runTimers = () => { const due = [...timers.values()]; timers.clear(); due.forEach((fn) => fn()); };
  async function settle() {
    for (let i = 0; i < 2000; i++) {
      await promises();
      if (!timers.size) return;
      runTimers();
    }
    throw new Error('the page did not settle');
  }
  await settle();

  const shadow = () => doc.getElementById('midroll-mgr-studio-host').shadowRoot;
  return {
    doc,
    shadow,
    settle,
    resizeCallbacks,
    studioMutation: () => observers.forEach((cb) => cb([])),
    add: () => shadow().querySelector('.btn-primary'),
    tool: (name) => shadow().querySelector('button[data-tool=' + name + ']'),
    rows: () => shadow().querySelectorAll('.row-left'),
  };
}

describe('repro: measurePanel() leaks needsDraw on panel width changes', () => {
  it('does not trigger a spurious redraw on the next no-op page change after opening Inspect at a new panel width', async () => {
    const page = await openEditor();
    const panel = page.doc.querySelector('ytve-ad-breaks-editor-options-panel');
    const now = panel.getBoundingClientRect();
    panel.getBoundingClientRect = () => Object.assign({}, now, { width: 400 });

    page.tool('inspect').click();
    await page.settle();

    const addBefore = page.add();
    const rowBefore = page.rows()[0];
    page.studioMutation();
    await page.settle();
    assert.ok(page.add() === addBefore, 'Add button was replaced after draw() already rendered at the new width');
    assert.ok(page.rows()[0] === rowBefore, 'Inspector row was replaced after draw() already rendered at the new width');
  });

  it('does not replace Add on a no-op page change after ResizeObserver sees a panel width change while the dock is closed', async () => {
    const page = await openEditor();
    const panel = page.doc.querySelector('ytve-ad-breaks-editor-options-panel');
    const now = panel.getBoundingClientRect();
    panel.getBoundingClientRect = () => Object.assign({}, now, { width: 440 });
    page.resizeCallbacks.forEach((cb) => cb());

    const addBefore = page.add();
    page.studioMutation();
    await page.settle();
    assert.ok(page.add() === addBefore, 'Add button was replaced after a closed-dock panel width change');
  });

  it('redraws the inspector waveform immediately when ResizeObserver reports a panel width change', async () => {
    const page = await openEditor();
    page.tool('inspect').click();
    await page.settle();
    const canvasBefore = page.shadow().querySelector('canvas');

    const panel = page.doc.querySelector('ytve-ad-breaks-editor-options-panel');
    const now = panel.getBoundingClientRect();
    panel.getBoundingClientRect = () => Object.assign({}, now, { width: 400 });
    page.resizeCallbacks.forEach((cb) => cb());
    await page.settle();

    assert.ok(page.shadow().querySelector('canvas') !== canvasBefore, 'Waveform canvas was not redrawn on ResizeObserver panel resize');
  });
});
