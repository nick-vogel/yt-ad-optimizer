'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const rootDir = path.resolve(__dirname, '../../../../..');

const byId = new Map();
class El {
  constructor(id, tag = 'div') {
    this.id = id;
    this.tagName = tag.toUpperCase();
    this.hidden = false;
    this.disabled = false;
    this.title = '';
    this.value = '';
    this.checked = false;
    this.dataset = {};
    this._textContent = '';
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = {};
    this.classList = {
      _s: new Set(),
      add: (c) => this.classList._s.add(c),
      remove: (c) => this.classList._s.delete(c),
      toggle: (c, f) => { if (f) this.classList._s.add(c); else this.classList._s.delete(c); },
    };
  }
  set textContent(v) { this._textContent = String(v); this.children = []; }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._textContent; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) || null; }
  addEventListener(n, fn) { if (!this.listeners.has(n)) this.listeners.set(n, []); this.listeners.get(n).push(fn); }
  focus() {}
}

const ids = [
  'status', 'offline', 'offlineTitle', 'offlineBody', 'openStudio', 'openQueue',
  'connected', 'inspect', 'notice', 'queue', 'queueCount', 'video', 'end', 'skip', 'next',
  'progress', 'runTitle', 'runCount', 'track', 'fill', 'confirmed', 'runTime', 'pause', 'stop', 'stopLabel',
  'configure', 'settings', 'quiet', 'curveInfo', 'curveHint', 'interval', 'every', 'start', 'avoid',
  'cleanup', 'spacing', 'gap', 'optionsRow', 'endLabel', 'endpoints', 'customize', 'details',
  'customQuiet', 'minGap', 'silence', 'sponsor', 'sponsorBufNote', 'from', 'to', 'clear', 'paceRow', 'pace',
  'diff', 'apply', 'endsOnly', 'logs', 'revert', 'history',
];
for (const id of ids) byId.set(id, new El(id));
byId.get('openQueue').hidden = true;
byId.get('offline').hidden = true;
byId.get('connected').hidden = true;

const doc = {
  visibilityState: 'visible',
  getElementById: (id) => byId.get(id) || null,
  querySelectorAll: () => [],
  createElement: (tag) => new El('', tag),
  createTextNode: (txt) => ({ textContent: String(txt) }),
  addEventListener: () => {},
};

const sandbox = {
  console: { log() {}, warn() {}, error() {} },
  Date, Math, Set, Map, Array, Object, Number, String, Boolean, JSON, Promise, RegExp, Error,
  parseInt, parseFloat, isNaN, isFinite,
  setTimeout: () => 1,
  clearTimeout: () => {},
  document: doc,
  close: () => {},
  addEventListener: () => {},
  chrome: {
    runtime: { lastError: null, onMessage: { addListener() {} } },
    tabs: {
      query: (_q, cb) => cb([{ id: 42, url: 'https://studio.youtube.com/channel/UC123/videos/upload' }]),
      sendMessage: (_tabId, msg, cb) => {
        if (msg.type === 'ping') cb({ alive: true, version: '2.0.0' });
        else if (msg.type === 'checkReady') cb({ ready: false, reason: 'Mid-roll editor is disabled for this video', durationSec: 300, runState: { state: 'idle' }, logs: [] });
        else if (msg.type === 'getQueue') cb({ queue: null, summary: null, current: null });
      },
      create: () => {},
    },
    storage: {
      sync: { get: (_k, cb) => cb({}), set: (_o, cb) => { if (cb) cb(); } },
      onChanged: { addListener() {} },
    },
  },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

for (const rel of ['lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'popup.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox, { filename: rel });
}

assert.equal(byId.get('status').textContent, 'Editor disabled');
assert.equal(byId.get('offlineTitle').textContent, 'Mid-roll editor unavailable');
assert.equal(byId.get('openQueue').hidden, true);
console.log('PASS: disabled upload-dialog editor on Content list shows Editor disabled');
