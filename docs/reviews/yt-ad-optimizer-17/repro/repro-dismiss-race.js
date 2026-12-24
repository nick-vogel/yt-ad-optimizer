'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const rootDir = path.resolve(__dirname, '../../../../..');

class MiniElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.className = '';
    this.title = '';
    this.type = '';
    this.disabled = false;
    this.style = { cssText: '' };
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this._textContent = '';
    this._innerHTML = '';
    this.shadowRoot = null;
    this.classList = {
      _set: new Set(),
      add: (c) => this.classList._set.add(c),
      remove: (c) => this.classList._set.delete(c),
      toggle: (c, f) => { if (f) this.classList._set.add(c); else this.classList._set.delete(c); },
      contains: (c) => this.classList._set.has(c),
    };
  }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur === doc.body) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  set textContent(v) { this._textContent = String(v); }
  get textContent() { return this._textContent; }
  set innerHTML(v) {
    this._innerHTML = String(v);
    this.children = [];
    if (v.includes('q-title')) {
      const txt = new MiniElement('div'); txt.className = 'q-text';
      const title = new MiniElement('span'); title.className = 'q-title';
      const sub = new MiniElement('span'); sub.className = 'q-sub';
      txt.appendChild(title); txt.appendChild(sub);
      this.appendChild(txt);
    }
  }
  get innerHTML() { return this._innerHTML; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  hasAttribute(k) { return this.attributes.has(k); }
  attachShadow() { this.shadowRoot = new MiniElement('shadow-root'); return this.shadowRoot; }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
  replaceChildren(...nodes) { this.children = []; for (const n of nodes) this.appendChild(n); }
  addEventListener(name, fn) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(fn);
  }
  removeEventListener() {}
  click() {
    if (this.disabled) return;
    for (const fn of (this.listeners.get('click') || [])) fn({ target: this, stopPropagation() {} });
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        if (sel.startsWith('.') && c.className.split(/\s+/).includes(sel.slice(1))) out.push(c);
        else if (sel === c.tagName.toLowerCase()) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  getBoundingClientRect() { return { width: 100, height: 40, bottom: 200 }; }
  closest() { return null; }
}

const mutationObservers = [];
const doc = {
  body: new MiniElement('body'),
  hidden: false,
  createElement: (tag) => new MiniElement(tag),
  getElementById: (id) => doc.body.children.find((c) => c.id === id) || null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
};

const timers = [];
let nextTimerId = 1;
const pendingLocalGets = [];
let messageListener = null;

const sandbox = {
  console: { log() {}, warn() {}, error() {} },
  Date, Math, Set, Map, Array, Object, Number, String, Boolean, JSON, Promise, RegExp, Error,
  encodeURIComponent, decodeURIComponent,
  setTimeout: (fn, ms) => { const id = nextTimerId++; timers.push({ id, fn, ms, cleared: false }); return id; },
  clearTimeout: (id) => { const t = timers.find((x) => x.id === id); if (t) t.cleared = true; },
  setInterval: () => nextTimerId++,
  clearInterval: () => {},
  MutationObserver: class {
    constructor(cb) { this.cb = cb; mutationObservers.push(this); }
    observe() {}
    disconnect() {}
  },
  CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
  document: doc,
  location: { href: 'https://studio.youtube.com/channel/UC123/videos/upload' },
  SEL: { panel: 'ytve-ad-breaks-editor-options-panel', row: 'ytve-ad-break-row' },
  innerHeight: 900,
  addEventListener: () => {},
  removeEventListener: () => {},
  chrome: {
    runtime: {
      id: 'test-ext',
      lastError: null,
      getManifest: () => ({ version: '2.0.0' }),
      sendMessage: (_m, cb) => { if (cb) cb(); },
      onMessage: { addListener: (fn) => { messageListener = fn; } },
    },
    storage: {
      sync: { get: (_k, cb) => cb({}), set: (_o, cb) => { if (cb) cb(); } },
      local: {
        get: (_k, cb) => { pendingLocalGets.push(() => cb({})); },
        set: (_o, cb) => { if (cb) cb(); },
        remove: (_k, cb) => { if (cb) cb(); },
      },
      onChanged: { addListener() {}, removeListener() {} },
    },
  },
  MidRollStudioUI: {
    detectStudioDarkTheme: () => true,
    createStudioUI: () => ({ mount() {}, unmount() {}, updateState() {}, resetSession() {}, focus() { return false; }, isDarkTheme: () => true, getExcludedKeys: () => new Set(), getSelectedKey: () => null }),
  },
  MidRollTimelineOverlay: { createTimelineOverlay: () => ({ update() {}, hide() {}, destroy() {} }) },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

for (const rel of ['lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox, { filename: rel });
}

// 1. Open launcher via popup message and let its initial loadGuidedQueue complete.
messageListener({ type: 'openQueueLauncher' }, {}, () => {});
assert.equal(pendingLocalGets.length, 1);
pendingLocalGets.shift()();
assert.ok(doc.getElementById('midroll-mgr-queue-host'), 'launcher should be mounted after openQueueLauncher');

// 2. Simulate a Studio DOM mutation triggering scheduleStatusBroadcast -> refreshGuidedQueueUI -> async loadGuidedQueue.
mutationObservers[0].cb([]);
timers.splice(0, timers.length).forEach((t) => { if (!t.cleared) t.fn(); });
assert.equal(pendingLocalGets.length, 1, 'refreshGuidedQueueUI should have queued an async loadGuidedQueue');

// 3. User clicks the Close Guided Queue (×) button before chrome.storage.local.get resolves.
const closeBtn = doc.getElementById('midroll-mgr-queue-host').shadowRoot
  .querySelectorAll('button')
  .find((b) => b.title === 'Close Guided Queue');
closeBtn.click();
assert.equal(doc.getElementById('midroll-mgr-queue-host'), null, 'pill should hide immediately on dismiss');

// 4. Stale loadGuidedQueue callback resolves. It must NOT re-mount the dismissed pill.
pendingLocalGets.shift()();
assert.equal(
  Boolean(doc.getElementById('midroll-mgr-queue-host')),
  false,
  'stale loadGuidedQueue callback re-mounted the dismissed launcher pill'
);
console.log('PASS: dismissed launcher stays hidden when an in-flight loadGuidedQueue resolves');
