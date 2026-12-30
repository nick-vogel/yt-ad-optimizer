'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '../../../..');
const BRIDGE_SRC = fs.readFileSync(path.join(REPO, 'page-bridge.js'), 'utf8');
const CONTENT_SRC = fs.readFileSync(path.join(REPO, 'content.js'), 'utf8');

function runBridgeAndContent({ clampMs = 0, lagMs = 0, runLimitMs = 15000 }) {
  let nowMs = 0;
  let nextId = 1;
  const timers = new Map();
  const docListeners = {};
  const barErrors = [];
  const bridgeResponses = [];

  const visibleBox = () => ({ x: 0, y: 0, width: 960, height: 100 });
  const panel = {
    isConnected: true,
    getBoundingClientRect: visibleBox,
    closest: () => null,
    querySelectorAll: () => [],
    adBreaksRenderData: [],
    adBreaks: [],
    shouldDisableAdBreaksEditor: false,
  };
  const timeline = { isConnected: true, getBoundingClientRect: visibleBox, videoDurationMs: 600000 };
  const waveform = {
    isConnected: true,
    getBoundingClientRect: visibleBox,
    audioDurationMs: 600000,
    audioWaveformData: null,
  };

  const doc = {
    hidden: clampMs > 0,
    body: {},
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      if (docListeners[type]) docListeners[type] = docListeners[type].filter((f) => f !== fn);
    },
    dispatchEvent(ev) {
      if (ev.type === 'ytadopt-response-v2') {
        const msg = JSON.parse(ev.detail);
        if (msg.operation === 'envelope') bridgeResponses.push({ at: nowMs, msg });
      }
      for (const fn of (docListeners[ev.type] || []).slice()) fn(ev);
    },
    querySelectorAll(sel) {
      if (sel === 'ytve-ad-breaks-editor-options-panel') return [panel];
      if (sel === 'ytve-timeline') return [timeline];
      if (sel === 'ytve-audio-waveform') return [waveform];
      return [];
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };

  const VirtualDate = class extends Date {
    static now() { return nowMs; }
  };

  function schedule(tag, fn, ms) {
    const raw = ms || 0;
    const eff = tag === 'bridge'
      ? (clampMs > 0 ? Math.max(raw, clampMs) : raw + lagMs)
      : (clampMs > 0 && raw > 0 ? Math.max(raw, clampMs) : raw);
    const id = nextId++;
    timers.set(id, { tag, fn, dueMs: nowMs + eff });
    return id;
  }

  const bridgeSandbox = {
    window: null,
    document: doc,
    Date: VirtualDate,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    setTimeout: (fn, ms) => schedule('bridge', fn, ms),
    clearTimeout: (id) => timers.delete(id),
    Float32Array, Uint8Array, Number, Math, JSON, Array, String, isFinite,
  };
  bridgeSandbox.window = bridgeSandbox;
  vm.runInNewContext(BRIDGE_SRC, bridgeSandbox);

  const contentSandbox = {
    console: { log() {}, warn() {}, error() {} },
    atob,
    btoa,
    Date: VirtualDate,
    setTimeout: (fn, ms) => schedule('content', fn, ms),
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0,
    clearInterval() {},
    MutationObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    document: doc,
    location: { href: 'https://studio.youtube.com/video/abc123/monetization/ads' },
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    SEL: { panel: 'ytve-ad-breaks-editor-options-panel', row: 'ytve-ad-break-row' },
    MidRollStudioUI: {
      detectStudioDarkTheme: () => true,
      createStudioUI: () => ({
        mount() {},
        unmount() {},
        updateState(patch) {
          if (patch.errorText) barErrors.push({ at: nowMs, errorText: patch.errorText });
        },
        resetSession() {},
        focus: () => false,
        isDarkTheme: () => true,
        getExcludedKeys: () => new Set(),
        getSelectedKey: () => null,
      }),
    },
    MidRollTimelineOverlay: { createTimelineOverlay: () => ({ update() {}, hide() {}, destroy() {} }) },
    chrome: {
      runtime: {
        id: 'test-ext',
        lastError: null,
        getManifest: () => ({ version: '2.0.5' }),
        sendMessage: (_m, cb) => { if (cb) cb(); },
        onMessage: { addListener() {} },
      },
      storage: {
        local: { get: (_k, cb) => cb({}), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() },
        sync: {
          get: (_k, cb) => cb({ settingsV2: { strategy: 'quiet', preset: 'medium' } }),
          set: (_o, cb) => cb && cb(),
          remove: (_k, cb) => cb && cb(),
        },
        onChanged: { addListener() {}, removeListener() {} },
      },
    },
  };
  contentSandbox.window = contentSandbox;
  contentSandbox.globalThis = contentSandbox;

  for (const file of [
    'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js',
    'lib/executor.js', 'lib/queue.js', 'lib/queue-ui.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(REPO, file), 'utf8'), contentSandbox, { filename: file });
  }
  vm.runInNewContext(CONTENT_SRC, contentSandbox, { filename: 'content.js' });

  return (async () => {
    while (timers.size > 0) {
      let minDue = Infinity;
      for (const t of timers.values()) if (t.dueMs < minDue) minDue = t.dueMs;
      if (minDue > runLimitMs) break;
      nowMs = minDue;
      const dueIds = [];
      for (const [id, t] of timers) if (t.dueMs <= nowMs) dueIds.push(id);
      for (const id of dueIds) {
        const t = timers.get(id);
        if (!t) continue;
        timers.delete(id);
        t.fn();
        await new Promise((r) => setImmediate(r));
      }
      for (let k = 0; k < 4; k++) await new Promise((r) => setImmediate(r));
    }
    const remainingBridgeTimers = [...timers.values()].filter((t) => t.tag === 'bridge').length;
    return { barErrors, bridgeResponses, remainingBridgeTimers };
  })();
}

describe('break 1: handleEnvelope retry loop under throttled or lagged timers', () => {
  it('gives up before callBridge 8 s timeout under 1000 ms background-tab timer clamping', async () => {
    const res = await runBridgeAndContent({ clampMs: 1000, runLimitMs: 15000 });
    assert.equal(res.barErrors.length, 1);
    assert.match(
      res.barErrors[0].errorText,
      /still loading/,
      `expected user-facing still-loading message, got "${res.barErrors[0].errorText}"`
    );
    assert.equal(
      res.remainingBridgeTimers,
      0,
      'page-bridge.js should not leave orphaned polling timers running past 15 s'
    );
  });

  it('gives up before callBridge 8 s timeout under 150 ms per-tick main-thread lag', async () => {
    const res = await runBridgeAndContent({ lagMs: 150, runLimitMs: 15000 });
    assert.equal(res.barErrors.length, 1);
    assert.match(
      res.barErrors[0].errorText,
      /still loading/,
      `expected user-facing still-loading message, got "${res.barErrors[0].errorText}"`
    );
    assert.ok(
      res.bridgeResponses.length === 1 && res.bridgeResponses[0].at < 8000,
      `expected bridge response before 8000 ms, got ${JSON.stringify(res.bridgeResponses)}`
    );
  });
});
