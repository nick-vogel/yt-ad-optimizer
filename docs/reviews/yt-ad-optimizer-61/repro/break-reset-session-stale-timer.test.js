'use strict';

// Repro for break 2: resetEditorSession() clears waveformWait and increments embeddedRefreshSeq,
// but does not clearTimeout(embeddedRefreshTimer). A queued refresh from the previous video fires
// after resetEditorSession('navigation') and shows the old video's plan on a reused panel.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createDom, runFiles } = require(path.join(__dirname, '..', '..', '..', '..', 'tests', 'helpers', 'fake-dom.js'));

const QUIET = { strategy: 'quiet', preset: 'aggressive' };
const VIDEO = { durationMs: 1200000, waveform: speech(1200) };
const OTHER_VIDEO = { durationMs: 600000, waveform: speech(600) };
const PLAN = /^Add \d+ slots$/;

function speech(seconds) {
  return Float32Array.from({ length: seconds * 10 }, (_, i) => (i % 300 >= 280 ? 0.004 : 0.3) * (i % 2 ? 1 : -1));
}

async function openEditor({ settings = QUIET, durationMs = 0, waveform = null } = {}) {
  const doc = createDom();
  const listeners = new Map();
  doc.addEventListener = (name, fn) => listeners.set(name, (listeners.get(name) || new Set()).add(fn));
  doc.removeEventListener = (name, fn) => listeners.has(name) && listeners.get(name).delete(fn);
  doc.dispatchEvent = (ev) => { (listeners.get(ev.type) || []).forEach((fn) => fn(ev)); };

  const add = (parent, tag) => parent.appendChild(doc.createElement(tag)) && parent.lastChild;
  const editor = add(doc.body, 'ytve-video-editor');
  const panel = add(editor, 'ytve-ad-breaks-editor-options-panel');
  const insert = add(panel, 'button');
  insert.setAttribute('test-id', 'insert-ad-slot');
  const timeline = add(editor, 'ytve-timeline');
  const markers = add(timeline, 'ytve-timeline-markers');
  const wave = add(timeline, 'ytve-audio-waveform');
  markers.setPlayheadMs = (ms) => { markers.playheadPositionMs = ms; };
  panel.adBreaksRenderData = [];
  const deliver = (video) => {
    if ('durationMs' in video) timeline.videoDurationMs = video.durationMs;
    if ('waveform' in video) wave.audioWaveformData = video.waveform;
  };
  deliver({ durationMs, waveform });

  let clock = 1e12;
  let timerId = 0;
  const timers = new Map();
  const addTimer = (fn, ms, repeat) => { timers.set(++timerId, { fn, at: clock + (ms || 0), repeat }); return timerId; };
  const observers = [];
  const runtime = {
    id: 'test-extension',
    lastError: null,
    getManifest: () => ({ version: '0.0.0' }),
    sendMessage: () => {},
    onMessage: { addListener() {} },
  };
  const area = (data) => ({ get: (_k, cb) => cb(data), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() });
  const location = { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    location,
    innerWidth: 1280,
    innerHeight: 900,
    atob,
    btoa,
    Event,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe(el) { if (el === doc.body) observers.push(this.cb); } disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(0, 0, 0)' }),
    Date: { now: () => clock },
    setTimeout: (fn, ms) => addTimer(fn, ms),
    setInterval: (fn, ms) => addTimer(fn, ms, ms),
    clearTimeout: (id) => timers.delete(id),
    clearInterval: (id) => timers.delete(id),
    requestAnimationFrame: (fn) => addTimer(fn, 16),
    cancelAnimationFrame: (id) => timers.delete(id),
    addEventListener() {},
    removeEventListener() {},
    chrome: {
      runtime,
      storage: { local: area({}), sync: area({ settingsV2: settings }), onChanged: { addListener() {}, removeListener() {} } },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const shadow = () => doc.getElementById('midroll-mgr-studio-host')?.shadowRoot;
  const shownOnNav = new Set();
  const promises = () => new Promise((resolve) => { setImmediate(resolve); });
  async function wait(ms) {
    const end = clock + ms;
    for (;;) {
      await promises();
      const host = doc.getElementById('midroll-mgr-studio-host');
      if (host && location.href.includes('xyz98765')) {
        const addBtn = host.shadowRoot.querySelector('.btn-primary');
        if (addBtn && PLAN.test(addBtn.textContent)) shownOnNav.add(addBtn.textContent);
      }
      const [id, next] = [...timers].sort((a, b) => a[1].at - b[1].at)[0] || [];
      if (!next || next.at > end) break;
      clock = next.at;
      if (next.repeat) next.at = clock + next.repeat; else timers.delete(id);
      next.fn();
    }
    clock = end;
  }

  runFiles(sandbox, [
    'page-bridge.js', 'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js',
    'lib/overlay-math.js', 'lib/timeline-overlay.js', 'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  return {
    location,
    shownOnNav,
    deliver,
    wait,
    shadow,
    studioMutation: () => observers.forEach((cb) => cb([])),
    add: () => shadow()?.querySelector('.btn-primary'),
  };
}

describe('repro: resetEditorSession leaves embeddedRefreshTimer armed across navigation', () => {
  it('never shows the previous video plan when a queued refresh was pending before navigation', async () => {
    const ownOther = await openEditor(OTHER_VIDEO);
    await ownOther.wait(2000);
    const expected = ownOther.add().textContent;
    assert.match(expected, PLAN);

    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5450);
    // Studio mutates at t=5450 -> readinessDebounce fires at t=5900 -> arms embeddedRefreshTimer for t=6080.
    page.studioMutation();
    await page.wait(500); // t=5950 ms
    // Studio navigates to another video reusing the panel while the old video's data is still present.
    page.location.href = 'https://studio.youtube.com/video/xyz98765/monetization/ads';
    page.deliver(VIDEO);
    // At t=6000 ms urlTimer runs resetEditorSession('navigation'); at t=6080 ms the uncancelled timer fires.
    await page.wait(200); // t=6150 ms
    page.deliver(OTHER_VIDEO);
    await page.wait(2000);

    assert.equal(page.add().textContent, expected);
    assert.deepEqual([...page.shownOnNav], [expected], 'old video plan was shown on the reused panel after navigation');
  });
});
