'use strict';

// Repro for break 1: checkForWaveform() schedules a refresh while the executor is idle (or a
// multi-chunk refresh it started is still awaiting buildCurrentPlanDetailed), and
// refreshEmbeddedSurface() runs or finishes after a run has started, issuing snapshot/envelope/
// geometry bridge requests and updating the UI/overlay during an active run.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createDom, runFiles } = require(path.join(__dirname, '..', '..', '..', '..', 'tests', 'helpers', 'fake-dom.js'));

const QUIET = { strategy: 'quiet', preset: 'aggressive' };
const VIDEO = { durationMs: 1200000, waveform: speech(1200) };
const LONG_VIDEO = { durationMs: 4200000, waveform: speech(4200) };

function speech(seconds) {
  return Float32Array.from({ length: seconds * 10 }, (_, i) => (i % 300 >= 280 ? 0.004 : 0.3) * (i % 2 ? 1 : -1));
}

async function openEditor({ settings = QUIET, durationMs = 0, waveform = null } = {}) {
  const doc = createDom();
  const listeners = new Map();
  doc.addEventListener = (name, fn) => listeners.set(name, (listeners.get(name) || new Set()).add(fn));
  doc.removeEventListener = (name, fn) => listeners.has(name) && listeners.get(name).delete(fn);
  const asked = [];
  doc.dispatchEvent = (ev) => {
    if (ev.type === 'ytadopt-request-v2') asked.push({ t: clock - 1e12, op: JSON.parse(ev.detail).operation });
    (listeners.get(ev.type) || []).forEach((fn) => fn(ev));
  };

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
  insert.addEventListener('click', () => panel.adBreaksRenderData.push({
    placementTimeMs: markers.playheadPositionMs, type: 'manual', manualMidrollQualityDisplayType: 'pending_review',
  }));
  const deliver = (video) => {
    if ('durationMs' in video) timeline.videoDurationMs = video.durationMs;
    if ('waveform' in video) wave.audioWaveformData = video.waveform;
  };
  deliver({ durationMs, waveform });

  let clock = 1e12;
  let everyMs = 1;
  let timerId = 0;
  const timers = new Map();
  const addTimer = (fn, ms, repeat) => { timers.set(++timerId, { fn, at: clock + (ms || (everyMs > 1 ? 1 : 0)), repeat }); return timerId; };
  const firesAt = (t) => Math.max(clock, Math.ceil(t.at / everyMs) * everyMs);
  let onMessage = null;
  const runtime = {
    id: 'test-extension',
    lastError: null,
    getManifest: () => ({ version: '0.0.0' }),
    sendMessage: () => {},
    onMessage: { addListener: (fn) => { onMessage = fn; } },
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
      runtime,
      storage: { local: area({}), sync: area({ settingsV2: settings }), onChanged: { addListener() {}, removeListener() {} } },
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

  runFiles(sandbox, [
    'page-bridge.js', 'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js',
    'lib/overlay-math.js', 'lib/timeline-overlay.js', 'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  return {
    asked,
    deliver,
    wait,
    slowTimers: (ms) => { everyMs = ms; },
    send: (msg) => new Promise((resolve) => onMessage(msg, {}, resolve)),
    count: (op) => asked.filter((a) => a.op === op).length,
  };
}

describe('repro: checkForWaveform refresh runs during an active run', () => {
  it('does not run refreshEmbeddedSurface during a Quiet Breaks run that started when the waveform arrived', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5500);
    assert.ok(page.count('capabilities') > 0, 'expected waveformWait to be polling');

    // Popup starts a Quiet Breaks apply while the waveform is still loading; applyPlan awaits fetchEnvelope.
    page.send({ type: 'apply', config: { strategy: 'quiet', curve: 'aggressive', minGapSec: 75, minSilenceMs: 500, pacingMs: 50 } });
    await page.wait(450); // t=5950 ms, 50 ms before both urlTimer and applyPlan's next envelope poll
    page.deliver(VIDEO);
    const opsStart = page.asked.length;
    await page.wait(100); // t=6050 ms: executor is actively running
    const pauseRes = await page.send({ type: 'pause' });
    assert.equal(pauseRes.runState.state, 'paused');

    const opsDuringRun = page.asked.slice(opsStart);
    assert.equal(opsDuringRun.filter((o) => o.op === 'envelope').length, 0, 'refresh requested envelope during an active run');
    assert.equal(opsDuringRun.filter((o) => o.op === 'geometry').length, 0, 'refresh updated overlay geometry during an active run');
  });

  it('does not start a queued checkForWaveform refresh after an Intervals run has started', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5900);
    page.deliver(VIDEO);
    await page.wait(100); // t=6000 ms: checkForWaveform armed scheduleEmbeddedRefresh(1) for t=6001 ms

    const beforeEnv = page.count('envelope');
    page.send({ type: 'apply', config: { strategy: 'interval', intervalSec: 300, startSec: 300, pacingMs: 200 } });
    await page.wait(0);
    const pauseRes = await page.send({ type: 'pause' });
    assert.equal(pauseRes.runState.state, 'paused');

    await page.wait(50);
    assert.equal(page.count('envelope'), beforeEnv, 'queued waveform refresh started during an active run');
  });

  it('does not finish an in-flight multi-chunk refresh after an Intervals run has started', async () => {
    const page = await openEditor({ durationMs: LONG_VIDEO.durationMs });
    await page.wait(5900);
    page.deliver(LONG_VIDEO);
    await page.wait(100); // t=6000 ms: checkForWaveform armed scheduleEmbeddedRefresh(1)
    page.slowTimers(20);
    await page.wait(20); // t=6020 ms: refreshEmbeddedSurface started chunk 1 and yielded chunk 2

    const beforeGeo = page.count('geometry');
    page.send({ type: 'apply', config: { strategy: 'interval', intervalSec: 300, startSec: 300, pacingMs: 200 } });
    await page.wait(0);
    const pauseRes = await page.send({ type: 'pause' });
    assert.equal(pauseRes.runState.state, 'paused');

    await page.wait(100);
    assert.equal(page.count('geometry'), beforeGeo, 'in-flight refresh completed and updated overlay during an active run');
  });
});
