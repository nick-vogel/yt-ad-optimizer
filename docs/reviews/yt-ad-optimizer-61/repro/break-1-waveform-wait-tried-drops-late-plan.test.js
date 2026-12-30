'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '../../../..');
const { createDom } = require(path.join(REPO, 'tests/helpers/fake-dom.js'));

const QUIET = { strategy: 'quiet', preset: 'aggressive' };

function speech(seconds) {
  return Float32Array.from({ length: seconds * 10 }, (_, i) => (i % 300 >= 280 ? 0.004 : 0.3) * (i % 2 ? 1 : -1));
}

const VIDEO = { durationMs: 1200000, waveform: speech(1200) };
const LONG_VIDEO = { durationMs: 4200000, waveform: speech(4200) }; // 70 min -> 84,000 hops -> 3 chunks

function openEditor({ durationMs = 0, waveform = null, strictHiddenClamp = false } = {}) {
  const doc = createDom();
  const listeners = new Map();
  doc.addEventListener = (name, fn) => listeners.set(name, (listeners.get(name) || new Set()).add(fn));
  doc.removeEventListener = (name, fn) => listeners.has(name) && listeners.get(name).delete(fn);
  doc.dispatchEvent = (ev) => {
    (listeners.get(ev.type) || []).forEach((fn) => fn(ev));
  };

  const add = (parent, tag) => parent.appendChild(doc.createElement(tag)) && parent.lastChild;
  const editor = add(doc.body, 'ytve-video-editor');
  const panel = add(editor, 'ytve-ad-breaks-editor-options-panel');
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
  let everyMs = 1;
  let timerId = 0;
  const timers = new Map();
  const addTimer = (fn, ms, repeat) => {
    const delay = strictHiddenClamp && everyMs > 1 ? Math.max(ms || 0, 1) : (ms || 0);
    timers.set(++timerId, { fn, at: clock + delay, repeat });
    return timerId;
  };
  const firesAt = (t) => Math.max(clock, Math.ceil(t.at / everyMs) * everyMs);

  const area = (data) => ({ get: (_k, cb) => cb(data), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() });
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    location: { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' },
    innerWidth: 1280,
    innerHeight: 900,
    atob,
    btoa,
    Event,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    MutationObserver: class { observe() {} disconnect() {} },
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
      runtime: {
        id: 'test-extension',
        lastError: null,
        getManifest: () => ({ version: '0.0.0' }),
        sendMessage() {},
        onMessage: { addListener() {} },
      },
      storage: { local: area({}), sync: area({ settingsV2: QUIET }), onChanged: { addListener() {}, removeListener() {} } },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const promises = () => new Promise((resolve) => { setImmediate(resolve); });
  async function wait(ms) {
    const end = clock + ms;
    for (;;) {
      await promises();
      const [id, next] = [...timers].sort((a, b) => firesAt(a[1]) - firesAt(b[1]) || a[1].at - b[1].at)[0] || [];
      if (!next || firesAt(next) > end) break;
      clock = firesAt(next);
      if (next.repeat) next.at = clock + next.repeat; else timers.delete(id);
      next.fn();
    }
    clock = end;
  }

  for (const rel of [
    'page-bridge.js', 'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js',
    'lib/overlay-math.js', 'lib/timeline-overlay.js', 'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(REPO, rel), 'utf8'), sandbox, { filename: rel });
  }

  const shadow = () => doc.getElementById('midroll-mgr-studio-host').shadowRoot;
  return {
    deliver,
    wait,
    shadow,
    slowTimers: (ms) => { everyMs = ms; },
    add: () => shadow().querySelector('.btn-primary'),
  };
}

const PLAN = /^Add \d+ slots$/;

describe('break 1: waveformWait.tried permanently stops waiting after transient failures', () => {
  it('still makes the plan when Studio removes the waveform and returns it before the next 1 s tick', async () => {
    const page = openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5900);
    page.deliver(VIDEO);
    await page.wait(100); // checkForWaveform sees ready, sets tried=true, schedules refresh at +1 ms
    page.deliver({ waveform: null });
    await page.wait(3600); // retry fails at ~3501 ms with missing waveform, before the next 1 s tick
    page.deliver(VIDEO);
    await page.wait(5000);
    assert.match(page.add().textContent, PLAN);
  });

  it('still makes the plan when a chunked envelope times out under 60 s hidden-tab throttling and the tab returns to foreground', async () => {
    const page = openEditor({ durationMs: LONG_VIDEO.durationMs, strictHiddenClamp: true });
    await page.wait(5900);
    page.slowTimers(60000);
    page.deliver(LONG_VIDEO);
    await page.wait(360000); // chunked envelope times out at 8 s before chunk 3 finishes, then caches
    page.slowTimers(1); // tab returns to foreground
    await page.wait(5000);
    assert.match(page.add().textContent, PLAN);
  });

  it('still makes the plan when a preset change interrupts a tried=true retry that fails before the waveform returns', async () => {
    const page = openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5900);
    page.deliver(VIDEO);
    await page.wait(100);
    page.deliver({ waveform: null });
    await page.wait(50);
    page.shadow().querySelector('button[data-focus-key="preset:medium"]').click();
    await page.wait(3700);
    page.deliver(VIDEO);
    await page.wait(5000);
    assert.match(page.add().textContent, PLAN);
  });
});
