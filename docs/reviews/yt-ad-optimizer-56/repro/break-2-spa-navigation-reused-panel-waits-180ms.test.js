'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '../../../..');
const CONTENT_SRC = fs.readFileSync(path.join(REPO, 'content.js'), 'utf8');

describe('break 2: SPA navigation with reused panel element', () => {
  it('starts the first plan after resetEditorSession("navigation") without the 180 ms wait', async () => {
    let nowMs = 0;
    let nextId = 1;
    const timers = new Map();
    const intervals = new Map();
    const docListeners = {};
    const barPlans = [];

    const visibleBox = () => ({ width: 960, height: 100 });
    const panel = {
      isConnected: true,
      getBoundingClientRect: visibleBox,
      closest: () => null,
      querySelectorAll: () => [],
    };

    const doc = {
      hidden: false,
      body: {},
      addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
      removeEventListener(type, fn) {
        if (docListeners[type]) docListeners[type] = docListeners[type].filter((f) => f !== fn);
      },
      dispatchEvent(ev) {
        if (ev.type !== 'ytadopt-request-v2') return;
        const req = JSON.parse(ev.detail);
        const data = req.operation === 'snapshot'
          ? { panelFound: true, durationMs: 600000, fps: 30, renderData: [] }
          : null;
        for (const fn of (docListeners['ytadopt-response-v2'] || []).slice()) {
          fn({
            detail: JSON.stringify({
              version: 2,
              sessionId: req.sessionId,
              requestId: req.requestId,
              operation: req.operation,
              success: !!data,
              info: '',
              data,
            }),
          });
        }
      },
      querySelectorAll(sel) {
        return sel === 'ytve-ad-breaks-editor-options-panel' ? [panel] : [];
      },
    };

    const sb = {
      console: { log() {}, warn() {}, error() {} },
      atob,
      btoa,
      setTimeout: (fn, ms) => {
        const id = nextId++;
        timers.set(id, { fn, dueMs: nowMs + (ms || 0) });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
      setInterval: (fn, ms) => {
        const id = nextId++;
        intervals.set(id, { fn, ms });
        return id;
      },
      clearInterval: (id) => intervals.delete(id),
      MutationObserver: class { observe() {} disconnect() {} },
      CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
      document: doc,
      location: { href: 'https://studio.youtube.com/video/videoA/monetization/ads' },
      innerHeight: 900,
      addEventListener() {},
      removeEventListener() {},
      SEL: { panel: 'ytve-ad-breaks-editor-options-panel', row: 'ytve-ad-break-row' },
      MidRollStudioUI: {
        detectStudioDarkTheme: () => true,
        createStudioUI: () => ({
          mount() {},
          unmount() {},
          updateState(patch) { if (patch.plan) barPlans.push({ at: nowMs, plan: patch.plan }); },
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
            get: (_k, cb) => cb({ settingsV2: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 } }),
            set: (_o, cb) => cb && cb(),
            remove: (_k, cb) => cb && cb(),
          },
          onChanged: { addListener() {}, removeListener() {} },
        },
      },
    };
    sb.window = sb;
    sb.globalThis = sb;

    for (const file of [
      'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js',
      'lib/executor.js', 'lib/queue.js', 'lib/queue-ui.js',
    ]) {
      vm.runInNewContext(fs.readFileSync(path.join(REPO, file), 'utf8'), sb, { filename: file });
    }
    vm.runInNewContext(CONTENT_SRC, sb, { filename: 'content.js' });

    async function drain() {
      while (timers.size > 0) {
        let minDue = Infinity;
        for (const t of timers.values()) if (t.dueMs < minDue) minDue = t.dueMs;
        nowMs = minDue;
        const dueIds = [...timers.entries()].filter(([, t]) => t.dueMs <= nowMs).map(([id]) => id);
        for (const id of dueIds) {
          const t = timers.get(id);
          if (!t) continue;
          timers.delete(id);
          t.fn();
          await new Promise((r) => setImmediate(r));
        }
        for (let k = 0; k < 4; k++) await new Promise((r) => setImmediate(r));
      }
    }

    await drain();
    assert.equal(barPlans.length, 1);
    assert.equal(barPlans[0].at, 451);

    // SPA navigation to another video while Studio reuses the same panel element.
    sb.location.href = 'https://studio.youtube.com/video/videoB/monetization/ads';
    const navStart = nowMs;
    for (const iv of intervals.values()) iv.fn();
    await drain();

    assert.equal(barPlans.length, 2);
    assert.equal(
      barPlans[1].at - navStart,
      451,
      `expected first plan after navigation reset in 451 ms, got ${barPlans[1].at - navStart} ms`
    );
  });
});
