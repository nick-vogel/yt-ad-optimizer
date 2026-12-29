'use strict';

const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../../../..');
const Audio = require(path.join(ROOT, 'lib/audio-analysis.js'));
const DURATION_MS = 10 * 60 * 1000;

function makeEnvelope(key) {
  const rms = Float32Array.from({ length: DURATION_MS / 50 }, (_, i) => ((i / 20) % 40 < 1 ? 0.002 : 0.2));
  return Object.assign(Audio.encodeRmsToBase64(rms), {
    key, hopMs: 50, windowMs: 100, durationMs: DURATION_MS, sampleRate: 100,
  });
}

it('resetEditorSession on navigation cancels armed embeddedRefreshTimer instead of repopulating cache', async () => {
  let studioCallbacks = null;
  const timers = [];
  const intervals = [];
  const docListeners = new Map();
  const panel = {
    isConnected: true,
    getBoundingClientRect: () => ({ width: 400, height: 600 }),
    querySelectorAll: () => [],
    querySelector: () => null,
    closest: () => null,
  };
  const envData = makeEnvelope('video-1');
  const doc = {
    hidden: false,
    body: {},
    querySelectorAll: (sel) => (sel === 'ytve-ad-breaks-editor-options-panel' ? [panel] : []),
    querySelector: () => null,
    getElementById: () => null,
    addEventListener: (name, fn) => {
      if (!docListeners.has(name)) docListeners.set(name, []);
      docListeners.get(name).push(fn);
    },
    removeEventListener() {},
    dispatchEvent: (ev) => {
      if (ev.type !== 'ytadopt-request-v2') return;
      const req = JSON.parse(ev.detail);
      const data = req.operation === 'snapshot'
        ? { panelFound: true, durationMs: DURATION_MS, fps: 30, renderData: [] }
        : (req.operation === 'envelope' ? envData : null);
      (docListeners.get('ytadopt-response-v2') || []).forEach((fn) => fn({
        detail: JSON.stringify({
          version: 2, sessionId: req.sessionId, requestId: req.requestId, success: !!data, info: '', data,
        }),
      }));
    },
  };
  const locationObj = { href: 'https://studio.youtube.com/video/v1/monetization/ads' };

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    atob,
    btoa,
    setTimeout: (fn, delay) => {
      const t = { fn, delay, cleared: false, ran: false };
      timers.push(t);
      return timers.length;
    },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
    setInterval: (fn, delay) => {
      const iv = { fn, delay, cleared: false };
      intervals.push(iv);
      return intervals.length;
    },
    clearInterval: (id) => { if (intervals[id - 1]) intervals[id - 1].cleared = true; },
    MutationObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    document: doc,
    location: locationObj,
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    SEL: { panel: 'ytve-ad-breaks-editor-options-panel', row: 'ytve-ad-break-row' },
    MidRollStudioUI: {
      detectStudioDarkTheme: () => true,
      createStudioUI: (cbs) => {
        studioCallbacks = cbs;
        return {
          mount() {}, unmount() {}, updateState() {}, resetSession() {}, focus: () => false,
          isDarkTheme: () => true, getExcludedKeys: () => new Set(), getSelectedKey: () => null,
        };
      },
    },
    MidRollTimelineOverlay: { createTimelineOverlay: () => ({ update() {}, hide() {}, destroy() {} }) },
    chrome: {
      runtime: {
        id: 'test-ext',
        lastError: null,
        getManifest: () => ({ version: '2.0.4' }),
        sendMessage: (_m, cb) => cb && cb(),
        onMessage: { addListener() {} },
      },
      storage: {
        local: { get: (_k, cb) => cb({}), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() },
        sync: { get: (_k, cb) => cb({}), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() },
        onChanged: { addListener() {}, removeListener() {} },
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  for (const rel of [
    'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js',
    'lib/executor.js', 'lib/queue.js', 'lib/queue-ui.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
  }
  let analyses = 0;
  const origAnalyze = sandbox.MidRollAudio.analyzeEnvelope;
  sandbox.MidRollAudio.analyzeEnvelope = (...args) => {
    analyses++;
    return origAnalyze(...args);
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'content.js'), 'utf8'), sandbox, { filename: 'content.js' });

  async function flushMicrotasks() {
    for (let m = 0; m < 10; m++) await Promise.resolve();
  }
  async function settle() {
    for (let g = 0; g < 30; g++) {
      let ran = false;
      for (const t of timers) {
        if (!t.cleared && !t.ran) { t.ran = true; t.fn(); ran = true; }
      }
      await flushMicrotasks();
      if (!ran) break;
    }
  }

  await settle();
  assert.equal(analyses, 1);

  // Arm embeddedRefreshTimer (120 ms) right before SPA navigation triggers resetEditorSession('navigation').
  studioCallbacks.onSettingsChange({ quietMinGapSec: 90 });
  locationObj.href = 'https://studio.youtube.com/video/v2/monetization/ads';
  intervals.forEach((iv) => iv.fn());
  await flushMicrotasks();

  // The pre-navigation 120 ms refresh timer should have been cleared by resetEditorSession.
  const armedRefresh = timers.find((t) => !t.cleared && !t.ran && t.delay === 120);
  if (armedRefresh) {
    armedRefresh.ran = true;
    armedRefresh.fn();
    await flushMicrotasks();
  }
  assert.equal(armedRefresh, undefined, 'resetEditorSession left the pre-navigation embeddedRefreshTimer armed');
  assert.equal(analyses, 1, 'pre-navigation refresh timer repopulated cachedAnalysis after resetEditorSession');
});
