'use strict';

// Proves Break 1 in pre-pr-review-3.md:
// measurePanel() unconditionally latches needsDraw = true and runs inside draw() after
// needsDraw = false and renderBar(), and is skipped by updateState() when needsDraw is true.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDom, runFiles } = require('../../../../tests/helpers/fake-dom.js');

const INTERVALS = { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 };
const DURATION_MS = 600000;

async function openEditor() {
  const doc = createDom();
  const page = new Map();
  doc.addEventListener = (name, fn) => page.set(name, (page.get(name) || new Set()).add(fn));
  doc.removeEventListener = (name, fn) => page.has(name) && page.get(name).delete(fn);

  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  editor.appendChild(panel);
  editor.appendChild(doc.createElement('ytve-timeline'));
  doc.body.appendChild(editor);

  const bridge = {
    snapshot: () => ({ panelFound: true, durationMs: DURATION_MS, fps: 30, renderData: [] }),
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
  const resizeObservers = [];
  let onStorageChanged = null;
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
    ResizeObserver: class {
      constructor(cb) { this.cb = cb; this.targets = []; resizeObservers.push(this); }
      observe(el) { this.targets.push(el); }
      disconnect() { this.targets = []; }
    },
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
      runtime: { id: 'test-extension', lastError: null, getManifest: () => ({ version: '0.0.0' }), sendMessage() {}, onMessage: { addListener() {} } },
      storage: { local: area({}), sync: area({ settingsV2: INTERVALS }), onChanged: { addListener: (fn) => { onStorageChanged = fn; }, removeListener() {} } },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  runFiles(sandbox, [
    'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js', 'lib/overlay-math.js',
    'lib/timeline-overlay.js', 'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  const promises = () => new Promise((resolve) => { setImmediate(resolve); });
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

  const host = () => doc.getElementById('midroll-mgr-studio-host');
  const shadow = () => host().shadowRoot;
  const resize = (el, rect) => { const now = el.getBoundingClientRect(); el.getBoundingClientRect = () => Object.assign({}, now, rect); };
  return {
    panel, host, shadow, resize, settle,
    fireResize: () => resizeObservers.forEach((ro) => { if (ro.targets.length) ro.cb([]); }),
    pageChange: async () => { observers.forEach((cb) => cb([])); await settle(); },
    storageChange: (next) => onStorageChanged({ settingsV2: { newValue: next } }, 'sync'),
    add: () => shadow().querySelector('.btn-primary'),
    tool: (name) => shadow().querySelector('button[data-tool=' + name + ']'),
    rows: () => shadow().querySelectorAll('.row-left'),
    click: (el) => { el.focus(); el.click(); },
  };
}

describe('Break 1: measurePanel() latches needsDraw and runs too late in draw()', () => {
  it('keeps the Add button on an unchanged page change after ResizeObserver sees a panel width change while the dock is closed', async () => {
    const page = await openEditor();
    page.resize(page.panel, { width: 400 });
    page.fireResize();
    const addBefore = page.add();
    await page.pageChange();
    assert.ok(page.add() === addBefore, 'Add button was replaced on an unchanged page change after panel resize while dock was closed');
  });

  it('redraws the open inspector waveform immediately when ResizeObserver sees a panel width change', async () => {
    const page = await openEditor();
    page.click(page.tool('inspect'));
    await page.settle();
    const canvasBefore = page.shadow().querySelector('canvas');
    page.resize(page.panel, { width: 400 });
    page.fireResize();
    await page.settle();
    assert.ok(page.shadow().querySelector('canvas') !== canvasBefore, 'inspector waveform was not redrawn when ResizeObserver reported a new panel width');
  });

  it('does not leave needsDraw latched after opening Inspect when panel width changed before draw()', async () => {
    const page = await openEditor();
    page.resize(page.panel, { width: 400 });
    page.click(page.tool('inspect'));
    await page.settle();
    const addBefore = page.add();
    const rowBefore = page.rows()[0];
    await page.pageChange();
    assert.ok(page.add() === addBefore, 'Add button was replaced on an unchanged page change');
    assert.ok(page.rows()[0] === rowBefore, 'Inspector rows were replaced on an unchanged page change');
  });

  it('does not mount duplicate quick controls when bar narrows before a state change with Customize open', async () => {
    const page = await openEditor();
    page.click(page.tool('customize'));
    page.resize(page.host(), { width: 700 });
    page.storageChange(Object.assign({}, INTERVALS, { pacingMs: 100 }));
    assert.equal(page.shadow().querySelectorAll('#main-bar .quick').length, 0, 'bar kept stale quick controls');
    assert.equal(page.shadow().querySelectorAll('#customize-drawer .quick').length, 1, 'Customize missing quick controls');
    await page.settle();
    const addBefore = page.add();
    await page.pageChange();
    assert.ok(page.add() === addBefore, 'Add button was replaced on the next unchanged page change');
  });

  it('updates compact layout and panel height during a state change when the dock is closed', async () => {
    const page = await openEditor();
    const style = {};
    page.shadow().querySelector('.mrm-root').style.setProperty = (k, v) => { style[k] = v; };
    page.resize(page.host(), { width: 700, top: 560 });
    page.resize(page.panel, { top: 100 });
    page.storageChange(Object.assign({}, INTERVALS, { pacingMs: 100 }));
    assert.equal(page.shadow().querySelectorAll('#main-bar .quick').length, 0, 'quick controls stayed in narrow bar');
    assert.equal(style['--panel-height'], '461px');
  });
});
