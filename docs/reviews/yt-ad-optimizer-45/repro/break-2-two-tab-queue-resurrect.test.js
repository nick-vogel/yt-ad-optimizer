'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const { createDom, runFiles } = require(path.join(ROOT, 'tests/helpers/fake-dom.js'));
const Queue = require(path.join(ROOT, 'lib/queue.js'));

function mountTab({ href, sharedLocal, deferFirstGet }) {
  const doc = createDom();
  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  editor.appendChild(panel);
  doc.body.appendChild(editor);

  const timers = new Map();
  let tid = 1;
  const msgListeners = [];
  const mutObservers = [];
  const writes = [];
  let pendingGet = null;
  let deferNextGet = false;

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    location: { href },
    Event,
    CustomEvent: class CustomEvent { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    MutationObserver: class {
      constructor(cb) { this.cb = cb; mutObservers.push(this); }
      observe() {}
      disconnect() {}
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(40,40,40)' }),
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, ms) => { const id = tid++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 999,
    clearInterval: () => {},
    innerWidth: 1200,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    chrome: {
      runtime: {
        id: 'ext',
        getManifest: () => ({ version: '2.0.5' }),
        lastError: null,
        sendMessage() {},
        onMessage: { addListener(fn) { msgListeners.push(fn); } },
      },
      storage: {
        sync: { get(_k, cb) { cb({}); }, set(_p, cb) { if (cb) cb(); } },
        local: {
          get(_k, cb) {
            const snap = JSON.parse(JSON.stringify(sharedLocal));
            if (deferNextGet) {
              deferNextGet = false;
              pendingGet = () => cb(snap);
            } else {
              cb(snap);
            }
          },
          set(p, cb) {
            writes.push(JSON.parse(JSON.stringify(p)));
            Object.assign(sharedLocal, JSON.parse(JSON.stringify(p)));
            if (cb) cb();
          },
          remove(k, cb) {
            delete sharedLocal[k];
            if (cb) cb();
          },
        },
        onChanged: { addListener() {}, removeListener() {} },
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  runFiles(sandbox, [
    'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js',
    'lib/executor.js', 'lib/overlay-math.js', 'lib/timeline-overlay.js',
    'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  return {
    writes,
    msgListeners,
    mutObservers,
    deferNextLocalGet() { deferNextGet = true; },
    flush() {
      for (let i = 0; i < 4; i++) {
        const list = [...timers.entries()];
        timers.clear();
        for (const [, t] of list) t.fn();
      }
    },
    deliverDeferredGet() { if (pendingGet) { const fn = pendingGet; pendingGet = null; fn(); } },
  };
}

const QUEUE_ITEMS = [
  { videoId: 'vid00001', title: 'First', durationSec: 600 },
  { videoId: 'vid00002', title: 'Second', durationSec: 600 },
  { videoId: 'vid00003', title: 'Third', durationSec: 600 },
];

test('two Studio tabs on different queued videos do not ping-pong writes on redraws', () => {
  const shared = { [Queue.QUEUE_STORAGE_KEY]: Queue.createQueue(QUEUE_ITEMS) };
  const tabA = mountTab({ href: 'https://studio.youtube.com/video/vid00001/monetization/ads', sharedLocal: shared });
  const tabB = mountTab({ href: 'https://studio.youtube.com/video/vid00002/monetization/ads', sharedLocal: shared });
  tabA.flush();
  tabB.flush();

  const writesAfterInit = tabA.writes.length + tabB.writes.length;
  for (let i = 0; i < 3; i++) {
    tabA.mutObservers[0].cb();
    tabA.flush();
    tabB.mutObservers[0].cb();
    tabB.flush();
  }
  assert.equal(
    tabA.writes.length + tabB.writes.length - writesAfterInit,
    0,
    'DOM redraws on two settled tabs should not keep overwriting guidedQueueV2'
  );
});

test('in-flight redraw on a settled tab does not resurrect a queue cleared in another tab', () => {
  const shared = { [Queue.QUEUE_STORAGE_KEY]: Queue.createQueue(QUEUE_ITEMS) };
  const tabA = mountTab({ href: 'https://studio.youtube.com/video/vid00001/monetization/ads', sharedLocal: shared });
  const tabB = mountTab({ href: 'https://studio.youtube.com/video/vid00002/monetization/ads', sharedLocal: shared });
  tabA.flush();
  tabB.flush();

  // Both tabs are settled (Tab A on vid00001, Tab B on vid00002).
  // A DOM mutation in Tab A starts a queue read right before Tab B ends the queue.
  tabA.deferNextLocalGet();
  tabA.mutObservers[0].cb();
  tabA.flush();

  tabB.msgListeners[0]({ type: 'clearQueue' }, {}, () => {});
  assert.equal(shared[Queue.QUEUE_STORAGE_KEY], undefined);

  tabA.deliverDeferredGet();
  assert.equal(
    shared[Queue.QUEUE_STORAGE_KEY],
    undefined,
    'in-flight redraw in Tab A must not resurrect the queue cleared by Tab B'
  );
});
