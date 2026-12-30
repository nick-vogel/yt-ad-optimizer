'use strict';

// Runs the real content.js, lib/queue-ui.js and popup.js in a Node vm sandbox with a minimal DOM
// and chrome stubs, the way tests/audio-analysis.test.js runs page-bridge.js.
//
// Not covered here, and left to a manual pass in a real browser on YouTube Studio: real
// popup-to-tab messaging, Studio's own DOM and pagination, and the pill's CSS layout.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Audio = require('../lib/audio-analysis.js');

const ROOT = path.join(__dirname, '..');
const CONTENT_LIST_URL = 'https://studio.youtube.com/channel/UC123/videos/upload';
const HOST_ID = 'midroll-mgr-queue-host';
const QUEUE_KEY = 'guidedQueueV2';

function runFiles(sandbox, files) {
  for (const rel of files) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
  }
}

class FakeElement {
  constructor(doc, tag, id) {
    this.ownerDoc = doc;
    this.tagName = String(tag).toUpperCase();
    this.id = id || '';
    this.className = '';
    this.title = '';
    this.type = '';
    this.hidden = false;
    this.disabled = false;
    this.dataset = {};
    this.style = { cssText: '' };
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.shadowRoot = null;
    this._text = '';
    const classes = new Set();
    this.classList = {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
      contains: (c) => classes.has(c),
    };
  }
  get isConnected() {
    for (let cur = this; cur; cur = cur.parentNode) if (cur === this.ownerDoc.body) return true;
    return false;
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text;
  }
  set innerHTML(v) {
    // queue-ui.js builds each pill from one fixed template; mirror the parts it queries.
    this.children = [];
    if (String(v).includes('q-title')) {
      const text = new FakeElement(this.ownerDoc, 'div');
      text.className = 'q-text';
      const title = new FakeElement(this.ownerDoc, 'span');
      title.className = 'q-title';
      const sub = new FakeElement(this.ownerDoc, 'span');
      sub.className = 'q-sub';
      text.appendChild(title);
      text.appendChild(sub);
      this.appendChild(text);
    }
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  hasAttribute(k) { return this.attributes.has(k); }
  attachShadow() { this.shadowRoot = new FakeElement(this.ownerDoc, '#shadow-root'); return this.shadowRoot; }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  replaceChildren(...nodes) {
    this.children.slice().forEach((c) => this.removeChild(c));
    nodes.forEach((n) => this.appendChild(n));
  }
  addEventListener(name, fn) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(fn);
  }
  removeEventListener() {}
  click() {
    if (this.disabled) return;
    (this.listeners.get('click') || []).forEach((fn) => fn({ target: this, stopPropagation() {} }));
  }
  focus() {}
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        const match = sel.startsWith('.')
          ? c.className.split(/\s+/).includes(sel.slice(1))
          : c.tagName.toLowerCase() === sel;
        if (match) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  getBoundingClientRect() { return { top: 0, left: 0, width: 100, height: 40, bottom: 200 }; }
  closest() { return null; }
}

function createDocument() {
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    createElement: (tag) => new FakeElement(doc, tag),
    createElementNS: (_ns, tag) => new FakeElement(doc, tag),
    createTextNode: (text) => ({ textContent: String(text), parentNode: null, children: [] }),
    getElementById: (id) => {
      const find = (node) => {
        for (const c of node.children) {
          if (c.id === id) return c;
          const hit = c.children && find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.body);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  };
  doc.body = new FakeElement(doc, 'body');
  return doc;
}

function activeQueue() {
  return {
    active: true,
    createdAt: Date.now(),
    currentIndex: 0,
    items: [
      { videoId: 'vid00001', title: 'First', durationSec: 600, status: 'current', skipReason: '' },
      { videoId: 'vid00002', title: 'Second', durationSec: 900, status: 'pending', skipReason: '' },
    ],
  };
}

// Puts a mid-roll editor panel on the page and answers page-bridge.js requests with bridge[operation].
function openEditor(doc, bridge) {
  const panel = new FakeElement(doc, 'ytve-ad-breaks-editor-options-panel');
  doc.body.appendChild(panel);
  doc.querySelectorAll = (sel) => (sel === 'ytve-ad-breaks-editor-options-panel' ? [panel] : []);
  let onResponse = null;
  doc.addEventListener = (name, fn) => { if (name === 'ytadopt-response-v2') onResponse = fn; };
  doc.dispatchEvent = (ev) => {
    if (ev.type !== 'ytadopt-request-v2') return;
    const { version, sessionId, requestId, operation } = JSON.parse(ev.detail);
    const data = bridge[operation] || null;
    onResponse({ detail: JSON.stringify({ version, sessionId, requestId, success: !!data, info: '', data }) });
  };
}

// Loads the real content script on a Studio page. Every write to any browser storage is recorded.
function loadContentScript({ url = CONTENT_LIST_URL, storedQueue = null, deferLocalGets = false, firefoxRealm = false, bridge = null, settings = null } = {}) {
  const doc = createDocument();
  if (bridge) openEditor(doc, bridge);
  const writes = [];
  const local = storedQueue ? { [QUEUE_KEY]: storedQueue } : {};
  const pendingGets = [];
  const timers = new Map();
  let timerId = 0;
  let nowMs = 0;
  const observers = [];
  let onMessage = null;
  let onStorageChanged = null;
  const sync = settings ? { settingsV2: settings } : {};
  const bar = { callbacks: null, plans: [], settings: null };

  // Chromium hands back stored objects with their keys in alphabetical order.
  function saveSync(items) {
    for (const key of Object.keys(items)) {
      const value = JSON.parse(JSON.stringify(items[key]));
      sync[key] = Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
      onStorageChanged({ [key]: { newValue: sync[key] } }, 'sync');
    }
  }

  function webStorage(name) {
    return {
      getItem: () => null,
      setItem: (k) => writes.push(name + '.setItem ' + k),
      removeItem: (k) => writes.push(name + '.removeItem ' + k),
      clear: () => writes.push(name + '.clear'),
    };
  }

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    atob,
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, dueMs: nowMs + (ms || 0) }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0,
    clearInterval() {},
    performance: { now: () => nowMs },
    MutationObserver: class {
      constructor(cb) { observers.push(cb); }
      observe() {}
      disconnect() {}
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    document: doc,
    location: { href: url },
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    localStorage: webStorage('localStorage'),
    sessionStorage: webStorage('sessionStorage'),
    SEL: { panel: 'ytve-ad-breaks-editor-options-panel', row: 'ytve-ad-break-row' },
    MidRollStudioUI: {
      detectStudioDarkTheme: () => true,
      createStudioUI: (callbacks) => ({
        mount() { bar.callbacks = callbacks; },
        unmount() {},
        updateState(patch) {
          if (patch.settings) bar.settings = patch.settings;
          if (patch.plan) bar.plans.push(patch.plan);
        },
        resetSession() {}, focus: () => false,
        isDarkTheme: () => true, getExcludedKeys: () => new Set(), getSelectedKey: () => null,
      }),
    },
    MidRollTimelineOverlay: { createTimelineOverlay: () => ({ update() {}, hide() {}, destroy() {} }) },
    chrome: {
      runtime: {
        id: 'test-extension',
        lastError: null,
        getManifest: () => ({ version: '0.0.0' }),
        sendMessage: (_msg, cb) => { if (cb) cb(); },
        onMessage: { addListener: (fn) => { onMessage = fn; } },
      },
      storage: {
        local: {
          get: (_key, cb) => {
            // A browser reads the storage when it is asked, not when the answer arrives.
            const items = JSON.parse(JSON.stringify(local));
            const answer = () => cb(items);
            if (deferLocalGets) pendingGets.push(answer); else answer();
          },
          set: (obj, cb) => { writes.push('chrome.storage.local.set ' + Object.keys(obj)); Object.assign(local, obj); if (cb) cb(); },
          remove: (key, cb) => { writes.push('chrome.storage.local.remove ' + key); delete local[key]; if (cb) cb(); },
        },
        sync: {
          get: (_key, cb) => cb(sync),
          set: (obj, cb) => { writes.push('chrome.storage.sync.set ' + Object.keys(obj)); sandbox.setTimeout(() => saveSync(obj)); if (cb) cb(); },
          remove: (key, cb) => { writes.push('chrome.storage.sync.remove ' + key); if (cb) cb(); },
        },
        onChanged: { addListener: (fn) => { onStorageChanged = fn; }, removeListener() {} },
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (firefoxRealm) {
    // Firefox runs content scripts in a sandbox whose globalThis is a separate object from the
    // page's window, so a global set on one is not an own property of the other. Model that by
    // giving content scripts a window that carries the page's DOM surface but none of the
    // extension's globals.
    const pageWindow = {};
    for (const key of Object.keys(sandbox)) {
      if (key !== 'chrome' && key !== 'SEL' && key.indexOf('MidRoll') !== 0) pageWindow[key] = sandbox[key];
    }
    sandbox.window = pageWindow;
  }

  runFiles(sandbox, [
    'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js',
    'lib/queue.js', 'lib/queue-ui.js',
  ]);
  const analyses = [];
  const analyzeEnvelope = sandbox.MidRollAudio.analyzeEnvelope;
  sandbox.MidRollAudio.analyzeEnvelope = (envelope, opts) => {
    analyses.push(opts.minSilenceMs);
    return analyzeEnvelope(envelope, opts);
  };
  runFiles(sandbox, ['content.js']);

  function runTimers() {
    const due = [...timers.values()];
    timers.clear();
    due.forEach((timer) => timer.fn());
  }

  // Unlike runTimers(), waits out each timer's delay, so it can tell a short wait from a long one.
  async function advanceOneMs() {
    nowMs++;
    for (const [id, timer] of [...timers]) {
      if (timer.dueMs <= nowMs && timers.delete(id)) timer.fn();
    }
    await new Promise((resolve) => { setImmediate(resolve); });
  }

  // Run queued timers (the status broadcast debounce) until none are left.
  function settle() {
    for (let guard = 0; guard < 20 && timers.size; guard++) runTimers();
  }
  settle();

  return {
    doc,
    location: sandbox.location,
    writes,
    local,
    pendingGets,
    settle,
    pill: () => doc.getElementById(HOST_ID),
    send: (msg) => {
      let response;
      onMessage(msg, {}, (res) => { response = res; });
      return JSON.parse(JSON.stringify(response));
    },
    ask: (msg) => new Promise((resolve) => {
      onMessage(msg, {}, (res) => resolve(JSON.parse(JSON.stringify(res))));
    }),
    analyses,
    bar,
    saveSync,
    // Lets each plan finish before the next timers run, as in a page that answers quickly.
    settlePlans: async () => {
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => { setImmediate(resolve); });
        runTimers();
      }
    },
    advance: async (ms) => { for (let i = 0; i < ms; i++) await advanceOneMs(); },
    // How long after a Studio page change the bar gets its next plan.
    msUntilPlanAfterMutation: async () => {
      const plansBefore = bar.plans.length;
      observers.forEach((cb) => cb([]));
      for (let ms = 1; ms <= 2000; ms++) {
        await advanceOneMs();
        if (bar.plans.length > plansBefore) return ms;
      }
      return null;
    },
    studioMutation: () => { observers.forEach((cb) => cb([])); settle(); },
  };
}

function pillButtons(pill) {
  return pill.shadowRoot.querySelectorAll('button');
}

function closeButton(pill) {
  return pillButtons(pill).find((b) => b.getAttribute('aria-label') === 'Close Guided Queue') || null;
}

describe('Content script in a Firefox realm', () => {
  it('loads and answers the popup ping when globalThis is not window', () => {
    let page;
    assert.doesNotThrow(() => { page = loadContentScript({ firefoxRealm: true }); });
    assert.equal(page.send({ type: 'ping' }).alive, true);
  });
});

describe('Waveform analysis in the mid-roll editor', () => {
  const DURATION_MS = 20 * 60 * 1000;

  // Speech with a one second pause every `everySec` seconds, the way page-bridge.js sends it.
  function waveform(key, everySec) {
    const rms = Float32Array.from({ length: DURATION_MS / 50 }, (_, i) => ((i / 20) % everySec < 1 ? 0.002 : 0.2 + (i % 7) / 100));
    return Object.assign(Audio.encodeRmsToBase64(rms), { key, hopMs: 50, windowMs: 100, durationMs: DURATION_MS, sampleRate: 100 });
  }

  function editorPage() {
    const bridge = { snapshot: { panelFound: true, durationMs: DURATION_MS, fps: 30, renderData: [] }, envelope: waveform('a', 40) };
    return { bridge, page: loadContentScript({ bridge }) };
  }

  const preview = (page, minSilenceMs) => page.ask({
    type: 'preview', config: { strategy: 'quiet', minGapSec: 75, minSilenceMs, excludedKeys: [] },
  });

  it('is reused for the same waveform and settings, and gives the same plan', async () => {
    const { page } = editorPage();
    const first = await preview(page, 600);
    const analysesBefore = page.analyses.length;
    const second = await preview(page, 600);
    assert.ok(first.ok && first.additionsCount > 0, 'the preview should place ads');
    assert.deepEqual(second, first);
    assert.equal(page.analyses.length, analysesBefore, 'the second preview analyzed the waveform again');
  });

  it('runs again when the minimum quiet length changes', async () => {
    const { page } = editorPage();
    const short = await preview(page, 600);
    const long = await preview(page, 5000);
    assert.ok(short.additionsCount > 0);
    assert.notEqual(long.additionsCount, short.additionsCount, 'no pause here lasts five seconds');
  });

  it('runs again when the waveform changes', async () => {
    const { page, bridge } = editorPage();
    const before = await preview(page, 600);
    bridge.envelope = waveform('b', 400);
    const after = await preview(page, 600);
    assert.ok(after.additionsCount < before.additionsCount, 'the second waveform has fewer pauses');
  });
});

describe('First plan for a newly opened mid-roll editor', () => {
  // The fake bridge answers at once, so this times only content.js's own waits.
  it('starts as soon as the page settles, while later page changes wait another 180 ms', async () => {
    const bridge = { snapshot: { panelFound: true, durationMs: 600000, fps: 30, renderData: [] } };
    const page = loadContentScript({ bridge, settings: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 } });
    const editorOpen = page.doc.querySelectorAll;
    page.doc.querySelectorAll = () => [];
    page.studioMutation();
    await page.settlePlans();

    page.doc.querySelectorAll = editorOpen;
    assert.equal(await page.msUntilPlanAfterMutation(), 451);
    assert.equal(await page.msUntilPlanAfterMutation(), 450 + 180);
  });
});

describe('Saved settings reported back to the Studio bar', () => {
  // This stands in for lib/studio-ui.js and records what content.js hands it. A real browser's
  // storage timing is not covered here.
  const INTERVALS = { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 };

  async function openBar(settings) {
    const bridge = { snapshot: { panelFound: true, durationMs: 600000, fps: 30, renderData: [] } };
    const page = loadContentScript({ bridge, settings });
    await page.settlePlans();
    page.bar.plans.length = 0;
    return page;
  }

  const plannedCounts = (page) => page.bar.plans.map((plan) => plan.additions.length);

  it('one settings change in the bar builds one plan', async () => {
    const page = await openBar(INTERVALS);
    page.bar.callbacks.onSettingsChange({ intervalSec: 120 });
    await page.settlePlans();
    assert.deepEqual(page.writes, ['chrome.storage.sync.set settingsV2']);
    assert.deepEqual(plannedCounts(page), [5]);
  });

  it('a change saved elsewhere, even right after one in the bar, builds a plan for the new settings', async () => {
    const page = await openBar(INTERVALS);
    page.bar.callbacks.onSettingsChange({ intervalSec: 120 });
    await page.settlePlans();
    page.saveSync({ settingsV2: Object.assign({}, INTERVALS, { intervalSec: 300 }) });
    await page.settlePlans();
    assert.equal(page.bar.settings.intervalSec, 300);
    assert.deepEqual(plannedCounts(page), [5, 2]);
  });

  it('settings from a newer version count as equal when the browser reorders their keys', async () => {
    const page = await openBar(Object.assign({ newerB: 1, newerA: 2 }, INTERVALS));
    page.bar.callbacks.onSettingsChange({ intervalSec: 120 });
    await page.settlePlans();
    assert.deepEqual(plannedCounts(page), [5]);
  });

  it('a save that leaves out a setting at its default counts as equal', async () => {
    const page = await openBar(INTERVALS);
    page.bar.callbacks.onSettingsChange({ intervalSec: 120 });
    await page.settlePlans();
    page.saveSync({ settingsV2: Object.assign({}, INTERVALS, { intervalSec: 120 }) });
    await page.settlePlans();
    assert.deepEqual(plannedCounts(page), [5]);
  });
});

describe('Settings changes in the Studio bar', () => {
  // The bar is a stand-in and the fake bridge answers at once, so this times only content.js's own waits.
  async function openBar() {
    const bridge = { snapshot: { panelFound: true, durationMs: 600000, fps: 30, renderData: [] } };
    const page = loadContentScript({ bridge, settings: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 } });
    await page.settlePlans();
    page.bar.plans.length = 0;
    return page;
  }

  const changeInterval = (page, intervalSec) => page.bar.callbacks.onSettingsChange({ intervalSec });
  const plannedCounts = (page) => page.bar.plans.map((plan) => plan.additions.length);

  it('one click plans at once, and its own save builds no second plan', async () => {
    const page = await openBar();
    changeInterval(page, 120);
    await page.advance(1);
    assert.deepEqual(plannedCounts(page), [5]);
    await page.advance(1000);
    assert.deepEqual(page.writes, ['chrome.storage.sync.set settingsV2']);
    assert.deepEqual(plannedCounts(page), [5]);
  });

  it('a click after a pause plans at once again', async () => {
    const page = await openBar();
    changeInterval(page, 120);
    await page.advance(120);
    changeInterval(page, 300);
    await page.advance(1);
    assert.deepEqual(plannedCounts(page), [5, 2]);
  });

  for (const repeatMs of [30, 60]) {
    it(`a key held with ${repeatMs} ms repeats plans its first value and its last, not each one`, async () => {
      const page = await openBar();
      for (let i = 1; i <= 20; i++) {
        changeInterval(page, i === 20 ? 300 : 119 + i);
        if (i < 20) await page.advance(repeatMs);
      }
      assert.equal(page.bar.plans.length, 1);
      await page.advance(119);
      assert.equal(page.bar.plans.length, 1);
      await page.advance(1);
      assert.deepEqual(plannedCounts(page), [5, 2]);
    });
  }
});

describe('Guided Queue launcher on the Content list', () => {
  it('stays hidden on page load, even with a queue already in progress', () => {
    const page = loadContentScript({ storedQueue: activeQueue() });
    page.studioMutation();
    assert.equal(page.pill(), null);
  });

  it('opens from the popup message without writing to any browser storage', () => {
    const page = loadContentScript();
    assert.deepEqual(page.send({ type: 'openQueueLauncher' }), { ok: true });
    assert.ok(page.pill(), 'launcher should be on the page');
    page.studioMutation();
    assert.ok(page.pill(), 'launcher should stay open across Studio re-renders');
    assert.deepEqual(page.writes, []);
  });

  it('refuses to open off the Content list', () => {
    const page = loadContentScript({ url: 'https://studio.youtube.com/channel/UC123/analytics' });
    assert.deepEqual(page.send({ type: 'openQueueLauncher' }), { ok: false });
    assert.equal(page.pill(), null);
  });

  it('closes with the x, keeps the started queue, and stays closed', () => {
    const queue = activeQueue();
    const page = loadContentScript({ storedQueue: queue });
    page.send({ type: 'openQueueLauncher' });

    closeButton(page.pill()).click();
    assert.equal(page.pill(), null);
    page.studioMutation();
    assert.equal(page.pill(), null, 'launcher came back after closing');

    assert.deepEqual(page.writes, []);
    assert.deepEqual(page.local[QUEUE_KEY], queue);
  });

  it('stays closed when a queue read that started before the x finishes after it', () => {
    const page = loadContentScript({ deferLocalGets: true });
    page.send({ type: 'openQueueLauncher' });
    page.pendingGets.shift()();
    assert.ok(page.pill());

    page.studioMutation();
    assert.equal(page.pendingGets.length, 1, 'a queue read should be in flight');
    closeButton(page.pill()).click();
    page.pendingGets.shift()();

    assert.equal(page.pill(), null, 'the late read put the closed launcher back');
  });
});

describe('Guided Queue on a video page', () => {
  const videoUrl = (id) => 'https://studio.youtube.com/video/' + id + '/monetization/ads';
  const statuses = (page) => page.local[QUEUE_KEY].items.map((it) => it.title + '=' + it.status);

  function threeVideos(currentIndex) {
    const queue = activeQueue();
    queue.items.push({ videoId: 'vid00003', title: 'Third', durationSec: 900, status: 'pending', skipReason: '' });
    queue.items.forEach((it, i) => { it.status = i === currentIndex ? 'current' : 'pending'; });
    queue.currentIndex = currentIndex;
    return queue;
  }

  it('Next finishes the video on this page after another tab made its own video current', () => {
    const page = loadContentScript({ url: videoUrl('vid00001'), storedQueue: threeVideos(0) });
    page.local[QUEUE_KEY] = threeVideos(1); // the other tab redrew

    pillButtons(page.pill()).find((b) => b.textContent === 'Next Video').click();

    assert.deepEqual(statuses(page), ['First=done', 'Second=current', 'Third=pending']);
    assert.equal(page.location.href, videoUrl('vid00002'));
  });

  it('tells the popup about the video on this page after another tab made its own video current', async () => {
    const page = loadContentScript({ url: videoUrl('vid00001'), storedQueue: threeVideos(0) });
    page.local[QUEUE_KEY] = threeVideos(1);
    const res = await page.ask({ type: 'getQueue' });
    assert.equal(res.current.title, 'First');
    assert.equal(res.summary.currentNum, 1);
  });

  it('writes nothing on a redraw with nothing changed, and saves a video the user jumped to once', () => {
    for (const id of ['vid00001', 'notqueued']) {
      const page = loadContentScript({ url: videoUrl(id), storedQueue: threeVideos(0) });
      page.studioMutation();
      page.studioMutation();
      assert.ok(page.pill());
      assert.deepEqual(page.writes, [], id);
    }

    const page = loadContentScript({ url: videoUrl('vid00003'), storedQueue: threeVideos(0) });
    page.studioMutation();
    assert.deepEqual(page.writes, ['chrome.storage.local.set ' + QUEUE_KEY]);
    assert.deepEqual(statuses(page), ['First=pending', 'Second=pending', 'Third=current']);
  });

  it('leaves the queue alone on redraws while another tab has its own video open', () => {
    const page = loadContentScript({ url: videoUrl('vid00001'), storedQueue: threeVideos(0) });
    const otherTab = threeVideos(1);
    page.local[QUEUE_KEY] = otherTab;
    page.studioMutation();
    page.studioMutation();
    assert.deepEqual(page.writes, []);
    assert.deepEqual(page.local[QUEUE_KEY], otherTab);
    assert.match(page.pill().shadowRoot.querySelector('.q-title').textContent, /First$/);
  });

  it('saves the video again when the user comes back to it from the Content list', () => {
    const page = loadContentScript({ url: videoUrl('vid00001'), storedQueue: threeVideos(0) });
    page.location.href = CONTENT_LIST_URL;
    page.studioMutation();
    page.local[QUEUE_KEY] = threeVideos(1);
    page.location.href = videoUrl('vid00001');
    page.studioMutation();
    assert.deepEqual(statuses(page), ['First=current', 'Second=pending', 'Third=pending']);
  });

  it('does not bring back a queue that another tab ended during a redraw', () => {
    const page = loadContentScript({ url: videoUrl('vid00001'), storedQueue: threeVideos(0), deferLocalGets: true });
    page.pendingGets.shift()();
    page.local[QUEUE_KEY] = threeVideos(1);
    page.studioMutation();
    const readBeforeTheEnd = page.pendingGets.shift();
    delete page.local[QUEUE_KEY];
    readBeforeTheEnd();
    assert.equal(page.local[QUEUE_KEY], undefined);
  });
});

function renderUI() {
  const doc = createDocument();
  const studio = { dark: true };
  const sandbox = {
    document: doc,
    window: null,
    innerHeight: 900,
    MidRollStudioUI: { detectStudioDarkTheme: () => studio.dark },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  runFiles(sandbox, ['lib/queue.js', 'lib/queue-ui.js']);
  const calls = [];
  const ui = sandbox.MidRollQueueUI.createQueueUI({
    onDismiss: () => { calls.push('dismiss'); ui.hide(); },
    onClear: () => calls.push('clear'),
    onSkip: (reason) => calls.push('skip: ' + reason),
    onStartFromList: (mode) => calls.push('start ' + mode),
  });
  return { ui, calls, doc, studio, pill: () => doc.getElementById(HOST_ID) };
}

describe('Guided Queue pill buttons', () => {
  const launcherStates = {
    'ready to start': { eligibleVisibleCount: 3, hasNextPage: true },
    'with a queue in progress': { eligibleVisibleCount: 3, hasActiveQueue: true, queuedEligible: 4 },
    'collecting pages': { collecting: true, pagesCollected: 2, queuedEligible: 5 },
    'nothing eligible': { eligibleVisibleCount: 0 },
  };

  for (const [name, info] of Object.entries(launcherStates)) {
    it('launcher ' + name + ' has an enabled x that closes it', () => {
      const { ui, calls, pill } = renderUI();
      ui.renderContentListLauncher(info);
      const close = closeButton(pill());
      assert.ok(close, 'no close button');
      assert.equal(close.disabled, false);
      close.click();
      assert.deepEqual(calls, ['dismiss']);
      assert.equal(pill(), null);
    });
  }

  it('launcher with a queue in progress keeps a separate Clear button', () => {
    const { ui, calls, pill } = renderUI();
    ui.renderContentListLauncher(launcherStates['with a queue in progress']);
    pillButtons(pill()).find((b) => b.textContent === 'Clear').click();
    assert.deepEqual(calls, ['clear']);
  });
});

// The fake DOM has no focus and no held mouse press. Both need the same button to still be there,
// which is what these tests check. Focus itself needs a real browser.
describe('Guided Queue pill after a page change', () => {
  const VIDEO_URL = 'https://studio.youtube.com/video/vid00001/monetization/ads';
  const item = (id, status, title = 'Same title') => ({ videoId: id, title, durationSec: 900, status });
  const queueOf = (...items) => ({
    active: true, items, currentIndex: items.findIndex((it) => it.status === 'current'),
  });
  const buttonNamed = (pill, name) => pillButtons(pill).find((b) => b.textContent === name);
  const text = (pill, cls) => pill.shadowRoot.querySelector(cls).textContent;
  const shown = (pill) => [text(pill, '.q-title'), text(pill, '.q-sub'),
    ...pillButtons(pill).map((b) => b.textContent + (b.disabled ? ' (off)' : ''))].join(' | ');

  function assertSameButtons(pill, before) {
    const after = pillButtons(pill);
    assert.equal(after.length, before.length);
    after.forEach((b, i) => assert.ok(b === before[i], b.textContent + ' was replaced'));
  }

  it('with nothing new keeps the same buttons on a video page', () => {
    const page = loadContentScript({ url: VIDEO_URL, storedQueue: activeQueue() });
    const before = pillButtons(page.pill());
    assert.equal(before.length, 3);
    page.studioMutation();
    assertSameButtons(page.pill(), before);
  });

  it('with nothing new keeps the same buttons in the launcher', () => {
    const page = loadContentScript({ storedQueue: activeQueue() });
    page.send({ type: 'openQueueLauncher' });
    const before = pillButtons(page.pill());
    assert.equal(before.length, 5);
    page.studioMutation();
    assertSameButtons(page.pill(), before);
  });

  it('that changes only the second line keeps the buttons, and Skip gives the new reason', () => {
    const { ui, calls, pill } = renderUI();
    const queue = queueOf(item('vid00001', 'current'), item('vid00002', 'pending'));
    ui.renderActiveQueueBar(queue, { editorOpen: false });
    const before = pillButtons(pill());
    const warns = () => pill().shadowRoot.querySelector('.q-sub').classList.contains('warn');
    assert.match(text(pill(), '.q-sub'), /^Open Manage mid-rolls/);

    ui.renderActiveQueueBar(queue, { editorOpen: true });
    assert.match(text(pill(), '.q-sub'), /^Review slots/);
    assertSameButtons(pill(), before);

    ui.renderActiveQueueBar(queue, { editorOpen: true, ineligibleReason: 'Under 8 minutes' });
    assert.equal(text(pill(), '.q-sub'), 'Under 8 minutes');
    assert.equal(warns(), true);
    assertSameButtons(pill(), before);
    buttonNamed(pill(), 'Skip').click();

    ui.renderActiveQueueBar(queue, { editorOpen: true });
    assert.equal(warns(), false);
    buttonNamed(pill(), 'Skip').click();
    assert.deepEqual(calls, ['skip: Under 8 minutes', 'skip: Skipped by user']);
  });

  it('to another video replaces every button, even when the pill reads the same', () => {
    const { ui, pill } = renderUI();
    ui.renderActiveQueueBar(queueOf(item('vid00001', 'current'), item('vid00002', 'pending')));
    const before = pillButtons(pill());
    const read = shown(pill());
    ui.renderActiveQueueBar(queueOf(item('vid00002', 'current'), item('vid00001', 'pending')));
    assert.equal(shown(pill()), read);
    pillButtons(pill()).forEach((b) => assert.ok(!before.includes(b), b.textContent + ' was kept'));
  });

  const current = item('vid00001', 'current');
  const barChanges = {
    'the title': [[current], [item('vid00001', 'current', 'New title')], /New title/],
    'the position': [[current, item('vid00002', 'done')], [item('vid00002', 'done'), current], /Queue 2 of 2/],
    'the number of videos': [
      [current, item('vid00002', 'pending')],
      [current, item('vid00002', 'pending'), item('vid00003', 'pending')], /Queue 1 of 3/],
    'the last video left': [
      [current, item('vid00002', 'pending')], [current, item('vid00002', 'done')], /Finish Queue/],
  };
  for (const [name, [from, to, expected]] of Object.entries(barChanges)) {
    it('shows a change to ' + name, () => {
      const { ui, pill } = renderUI();
      ui.renderActiveQueueBar(queueOf(...from));
      assert.doesNotMatch(shown(pill()), expected);
      ui.renderActiveQueueBar(queueOf(...to));
      assert.match(shown(pill()), expected);
    });
  }

  const list = { selectedCount: 0, eligibleVisibleCount: 3, hasActiveQueue: false, queuedEligible: 0, hasNextPage: true, statusNote: '' };
  const collecting = { collecting: true, pagesCollected: 2, queuedEligible: 5 };
  const launcherChanges = [
    [list, { selectedCount: 2 }, /2 selected/],
    [list, { eligibleVisibleCount: 4 }, /4 eligible/],
    [list, { hasActiveQueue: true }, /Clear/],
    [list, { queuedEligible: 1 }, /1 ready/],
    [{ ...list, eligibleVisibleCount: 0 }, { hasNextPage: false }, /Collect all pages \(off\)/],
    [list, { statusNote: 'Added 1 eligible.' }, /Added 1 eligible\./],
    [list, { collecting: true }, /Stop/],
    [collecting, { pagesCollected: 3 }, /page 3/],
    [collecting, { queuedEligible: 6 }, /6 eligible/],
  ];
  for (const [from, change, expected] of launcherChanges) {
    it('shows a change to ' + Object.keys(change)[0] + (from.collecting ? ' while collecting' : '') + ' in the launcher', () => {
      const { ui, pill } = renderUI();
      ui.renderContentListLauncher(from);
      assert.doesNotMatch(shown(pill()), expected);
      ui.renderContentListLauncher({ ...from, ...change });
      assert.match(shown(pill()), expected);
    });
  }

  it('that ticks a row makes Start use the selected rows', () => {
    const { ui, calls, pill } = renderUI();
    ui.renderContentListLauncher(list);
    buttonNamed(pill(), 'Start Page').click();
    ui.renderContentListLauncher({ ...list, selectedCount: 1 });
    buttonNamed(pill(), 'Start Selected').click();
    assert.deepEqual(calls, ['start visible', 'start selected']);
  });

  const unchanged = {
    'video page': (ui) => ui.renderActiveQueueBar(queueOf(current), { editorOpen: true }),
    'Content list': (ui) => ui.renderContentListLauncher(list),
  };
  for (const [where, render] of Object.entries(unchanged)) {
    it('draws a pill that Studio removed again on the ' + where, () => {
      const { ui, pill } = renderUI();
      render(ui);
      const read = shown(pill());
      pill().parentNode.removeChild(pill());
      render(ui);
      assert.equal(shown(pill()), read);
    });

    it('updates the theme with nothing else new on the ' + where, () => {
      const { ui, studio, pill } = renderUI();
      const light = () => pill().shadowRoot.children.at(-1).classList.contains('light');
      render(ui);
      assert.equal(light(), false);
      studio.dark = false;
      render(ui);
      assert.equal(light(), true);
    });
  }

  it('moves the pill off the timeline with nothing else new', () => {
    const { ui, doc, pill } = renderUI();
    unchanged['video page'](ui);
    assert.equal(pill().style.top, 'auto');
    doc.querySelector = (sel) => (sel === 'ytve-timeline' ? { getBoundingClientRect: () => ({ bottom: 850 }) } : null);
    unchanged['video page'](ui);
    assert.equal(pill().style.top, '12px');
  });
});

describe('popup on the Content list', () => {
  const POPUP_IDS = [
    'status', 'offline', 'offlineTitle', 'offlineBody', 'openStudio', 'openQueue',
    'connected', 'inspect', 'notice', 'queue', 'queueCount', 'video', 'end', 'skip', 'next',
    'progress', 'runTitle', 'runCount', 'track', 'fill', 'confirmed', 'runTime', 'pause', 'stop', 'stopLabel',
    'configure', 'settings', 'quiet', 'curveInfo', 'curveHint', 'interval', 'every', 'start', 'avoid',
    'cleanup', 'spacing', 'gap', 'optionsRow', 'endLabel', 'endpoints', 'customize', 'details',
    'customQuiet', 'minGap', 'silence', 'sponsor', 'sponsorBufNote', 'from', 'to', 'clear', 'paceRow', 'pace',
    'diff', 'apply', 'endsOnly', 'logs', 'revert', 'history',
  ];

  function loadPopup({ url = CONTENT_LIST_URL, readyReason = 'Open the mid-roll ad slots editor', openOk = true } = {}) {
    const doc = createDocument();
    for (const id of POPUP_IDS) doc.body.appendChild(new FakeElement(doc, 'div', id));
    doc.getElementById('openQueue').hidden = true;
    const sent = [];
    let closed = false;
    const sandbox = {
      console: { log() {}, warn() {}, error() {} },
      setTimeout: () => 0,
      clearTimeout() {},
      document: doc,
      addEventListener() {},
      close: () => { closed = true; },
      chrome: {
        runtime: { lastError: null, onMessage: { addListener() {} } },
        tabs: {
          query: (_q, cb) => cb([{ id: 7, url }]),
          create() {},
          sendMessage: (_tabId, msg, cb) => {
            sent.push(msg.type);
            if (msg.type === 'ping') cb({ alive: true });
            else if (msg.type === 'checkReady') cb({ ready: false, reason: readyReason, runState: { state: 'idle' }, logs: [] });
            else if (msg.type === 'getQueue') cb({ queue: null, summary: null, current: null });
            else if (msg.type === 'openQueueLauncher') cb({ ok: openOk });
          },
        },
        storage: {
          sync: { get: (_k, cb) => cb({}), set: (_o, cb) => { if (cb) cb(); } },
          onChanged: { addListener() {} },
        },
      },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    runFiles(sandbox, ['lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'popup.js']);
    return { el: (id) => doc.getElementById(id), sent, isClosed: () => closed };
  }

  it('offers Open Guided Queue, which opens the launcher and closes the popup', () => {
    const popup = loadPopup();
    assert.equal(popup.el('offlineTitle').textContent, 'Guided Queue');
    assert.equal(popup.el('openQueue').hidden, false);
    popup.el('openQueue').click();
    assert.ok(popup.sent.includes('openQueueLauncher'));
    assert.equal(popup.isClosed(), true);
  });

  it('says so in the popup when the launcher cannot open', () => {
    const popup = loadPopup({ openOk: false });
    popup.el('openQueue').click();
    assert.equal(popup.isClosed(), false);
    assert.match(popup.el('offlineBody').textContent, /Could not open Guided Queue/);
  });

  it('still reports a disabled mid-roll editor opened from the Content list', () => {
    const popup = loadPopup({ readyReason: 'Mid-roll editor is disabled for this video' });
    assert.equal(popup.el('status').textContent, 'Editor disabled');
    assert.equal(popup.el('openQueue').hidden, true);
  });
});
