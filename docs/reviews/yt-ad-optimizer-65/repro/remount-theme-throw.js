'use strict';

// Repro 1: ensureMounted() appends an empty box and calls updateTheme() before resetting `drawn`,
// and hide() leaves `drawn` set. A transient throw in updateTheme() on remount leaves a connected
// empty box with a stale `drawn` key, so subsequent renders with the same state crash in
// setSubtitle() on the video bar and render an empty pill on the Content list launcher.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const ROOT = process.cwd();

class FakeElement {
  constructor(doc, tag) {
    this.ownerDoc = doc;
    this.tagName = String(tag).toUpperCase();
    this.id = '';
    this.className = '';
    this.title = '';
    this.type = '';
    this.disabled = false;
    this.style = { cssText: '', top: '', bottom: '' };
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
  addEventListener() {}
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
}

function makeUI() {
  const doc = {
    createElement: (tag) => new FakeElement(doc, tag),
    getElementById: (id) => doc.body.children.find((c) => c.id === id) || null,
    querySelector: () => null,
  };
  doc.body = new FakeElement(doc, 'body');
  let failTheme = false;
  const sandbox = {
    document: doc,
    window: null,
    innerHeight: 900,
    MidRollStudioUI: {
      detectStudioDarkTheme: () => {
        if (failTheme) throw new Error('transient theme failure');
        return true;
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  for (const rel of ['lib/queue.js', 'lib/queue-ui.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
  }
  return {
    ui: sandbox.MidRollQueueUI.createQueueUI({}),
    setFailTheme: (v) => { failTheme = v; },
    pill: () => doc.getElementById('midroll-mgr-queue-host'),
  };
}

// 1. Video bar: after hide() + transient updateTheme throw, next render crashes in setSubtitle().
const bar = makeUI();
const queue = {
  active: true,
  currentIndex: 0,
  items: [{ videoId: 'vid00001', title: 'First', durationSec: 900, status: 'current' }],
};
bar.ui.renderActiveQueueBar(queue, { editorOpen: false });
bar.ui.hide();
bar.setFailTheme(true);
assert.throws(() => bar.ui.renderActiveQueueBar(queue, { editorOpen: false }), /transient theme failure/);
bar.setFailTheme(false);
bar.ui.renderActiveQueueBar(queue, { editorOpen: false });
assert.equal(bar.pill().shadowRoot.querySelectorAll('button').length, 3);

// 2. Content list launcher: after Studio detach + transient updateTheme throw, next render leaves empty pill.
const launcher = makeUI();
const info = { selectedCount: 0, eligibleVisibleCount: 3, hasActiveQueue: false, queuedEligible: 0, hasNextPage: true, statusNote: '' };
launcher.ui.renderContentListLauncher(info);
launcher.pill().parentNode.removeChild(launcher.pill());
launcher.setFailTheme(true);
assert.throws(() => launcher.ui.renderContentListLauncher(info), /transient theme failure/);
launcher.setFailTheme(false);
launcher.ui.renderContentListLauncher(info);
assert.ok(launcher.pill().shadowRoot.querySelector('.q-pill'), 'launcher pill should be rendered after recovery');
