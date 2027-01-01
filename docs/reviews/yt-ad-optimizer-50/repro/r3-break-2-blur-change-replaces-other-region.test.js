'use strict';

// Proves Break 2 in pre-pr-review-3.md:
// The blanket rootEl capture 'change' listener sets global needsDraw = true, so in real-browser
// blur-then-change order, leaving a Customize box for Add (with either a valid Pacing change or a
// refused value) replaces the Add button, and leaving a refused bar box for an Inspector row
// replaces every row in the Inspector.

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
    ResizeObserver: class { observe() {} disconnect() {} },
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
      storage: { local: area({}), sync: area({ settingsV2: INTERVALS }), onChanged: { addListener() {}, removeListener() {} } },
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

  const shadow = () => doc.getElementById('midroll-mgr-studio-host').shadowRoot;
  return {
    shadow, settle,
    pageChange: async () => { observers.forEach((cb) => cb([])); await settle(); },
    add: () => shadow().querySelector('.btn-primary'),
    tool: (name) => shadow().querySelector('button[data-tool=' + name + ']'),
    rows: () => shadow().querySelectorAll('.row-left'),
    click: (el) => { el.focus(); el.click(); },
    // Real-browser order: focus moves to nextTarget first, then change fires on input
    blurChange: (input, nextTarget) => {
      nextTarget.focus();
      shadow().querySelector('.mrm-root').dispatchEvent(new Event('change'));
      input.dispatchEvent(new Event('change'));
    },
  };
}

describe('Break 2: blanket change capture replaces buttons/rows in the other region on blur', () => {
  it('keeps the Add button when valid Pacing (ms) in Customize commits on blur to Add', async () => {
    const page = await openEditor();
    page.click(page.tool('customize'));
    const pace = page.shadow().querySelectorAll('#customize-drawer input[type=number]').at(-1);
    pace.focus();
    pace.value = '500';
    const addBefore = page.add();
    page.blurChange(pace, addBefore);
    await page.settle();
    assert.ok(page.add() === addBefore, 'Add button was replaced when Pacing committed on blur');
  });

  it('keeps the Add button when a refused Customize input blurs to Add and an unchanged page change arrives', async () => {
    const page = await openEditor();
    page.click(page.tool('customize'));
    const pace = page.shadow().querySelectorAll('#customize-drawer input[type=number]').at(-1);
    pace.focus();
    pace.value = '0';
    const addBefore = page.add();
    page.blurChange(pace, addBefore);
    await page.pageChange();
    assert.equal(page.shadow().querySelectorAll('#customize-drawer input[type=number]').at(-1).value, '50');
    assert.ok(page.add() === addBefore, 'Add button was replaced while restoring a refused Customize input');
  });

  it('keeps Inspector rows when a refused bar input blurs to an Inspector row and an unchanged page change arrives', async () => {
    const page = await openEditor();
    page.click(page.tool('inspect'));
    await page.settle();
    const every = page.shadow().querySelector('.quick input');
    every.focus();
    every.value = '0';
    const rowBefore = page.rows()[0];
    page.blurChange(every, rowBefore);
    await page.pageChange();
    assert.equal(page.shadow().querySelector('.quick input').value, '60');
    assert.ok(page.rows()[0] === rowBefore, 'Inspector rows were replaced while restoring a refused bar input');
  });
});
