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

function makePanel() {
  return {
    isConnected: true,
    getBoundingClientRect: () => ({ width: 400, height: 600 }),
    querySelectorAll: () => [],
    querySelector: () => null,
    closest: () => null,
  };
}

it('new editor session starts with nothing cached even when session 1 previewed before readinessDebounce settled', async () => {
  const panels = [makePanel()];
  const timers = [];
  const observers = [];
  const docListeners = new Map();
  let onMessage = null;
  const envData = makeEnvelope('video-1');

  const doc = {
    hidden: false,
    body: {},
    querySelectorAll: (sel) => (sel === 'ytve-ad-breaks-editor-options-panel' ? panels.slice() : []),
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
    setInterval: () => 0,
    clearInterval() {},
    MutationObserver: class {
      constructor(cb) { observers.push(cb); }
      observe() {}
      disconnect() {}
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    document: doc,
    location: { href: 'https://studio.youtube.com/video/v1/monetization/ads' },
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    SEL: { panel: 'ytve-ad-breaks-editor-options-panel', row: 'ytve-ad-break-row' },
    MidRollStudioUI: {
      detectStudioDarkTheme: () => true,
      createStudioUI: () => ({
        mount() {}, unmount() {}, updateState() {}, resetSession() {}, focus: () => false,
        isDarkTheme: () => true, getExcludedKeys: () => new Set(), getSelectedKey: () => null,
      }),
    },
    MidRollTimelineOverlay: { createTimelineOverlay: () => ({ update() {}, hide() {}, destroy() {} }) },
    chrome: {
      runtime: {
        id: 'test-ext',
        lastError: null,
        getManifest: () => ({ version: '2.0.4' }),
        sendMessage: (_m, cb) => cb && cb(),
        onMessage: { addListener: (fn) => { onMessage = fn; } },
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

  const ask = (msg) => new Promise((resolve) => onMessage(msg, {}, resolve));
  const previewCfg = { strategy: 'quiet', minGapSec: 75, minSilenceMs: 600, excludedKeys: [] };

  // Session 1: popup preview runs before the 450 ms readinessDebounce settles activePanelRef.
  const first = await ask({ type: 'preview', config: previewCfg });
  assert.equal(first.ok, true);
  assert.equal(analyses, 1);

  // User closes session 1; readinessDebounce settles with no panel present.
  panels.length = 0;
  observers.forEach((cb) => cb([]));
  for (const t of timers) {
    if (!t.cleared && !t.ran) { t.ran = true; t.fn(); }
  }
  for (let m = 0; m < 10; m++) await Promise.resolve();

  // Session 2 opens with a new panel for the same video and previews.
  panels.push(makePanel());
  const second = await ask({ type: 'preview', config: previewCfg });
  assert.equal(second.ok, true);
  assert.equal(analyses, 2, 'session 2 reused session 1 cachedAnalysis instead of starting with nothing cached');
});
