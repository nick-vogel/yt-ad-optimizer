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
    shadow,
    settle,
    studioMutation: () => observers.forEach((cb) => cb([])),
    add: () => shadow().querySelector('.btn-primary'),
    tool: (name) => shadow().querySelector('button[data-tool=' + name + ']'),
    rows: () => shadow().querySelectorAll('.row-left'),
  };
}

describe('repro: draw() latches needsDraw while focus sits in a bar or Customize input', () => {
  it('keeps the same Add button on no-op page changes while focus sits in a Customize number box', async () => {
    const page = await openEditor();
    page.tool('customize').click();
    const paceUp = page.shadow().querySelectorAll('#customize-drawer .num').at(-1).querySelector('.steps button');
    page.shadow().querySelector('.mrm-root').dispatchEvent(new Event('change'));
    paceUp.click();
    await page.settle();

    const addBefore = page.add();
    page.studioMutation();
    await page.settle();
    assert.ok(page.add() === addBefore, 'Add button was replaced on a no-op page change while Customize input had focus');
  });

  it('keeps the same Add button when focus moves from Customize to Add before a no-op page change', async () => {
    const page = await openEditor();
    page.tool('customize').click();
    const paceUp = page.shadow().querySelectorAll('#customize-drawer .num').at(-1).querySelector('.steps button');
    page.shadow().querySelector('.mrm-root').dispatchEvent(new Event('change'));
    paceUp.click();
    await page.settle();

    const addBefore = page.add();
    addBefore.focus();
    page.studioMutation();
    await page.settle();
    assert.ok(page.add() === addBefore, 'Add button was replaced on mousedown/focus after stepping a Customize input');
  });

  it('keeps the same inspector rows on no-op page changes while focus sits in a bar number box', async () => {
    const page = await openEditor();
    page.tool('inspect').click();
    await page.settle();
    const everyUp = page.shadow().querySelector('.quick .steps button');
    page.shadow().querySelector('.mrm-root').dispatchEvent(new Event('change'));
    everyUp.click();
    await page.settle();

    const rowBefore = page.rows()[0];
    page.studioMutation();
    await page.settle();
    assert.ok(page.rows()[0] === rowBefore, 'Inspector rows were replaced on a no-op page change while bar input had focus');
  });
});
