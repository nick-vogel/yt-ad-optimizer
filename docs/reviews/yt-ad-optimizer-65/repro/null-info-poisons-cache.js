'use strict';

// Repro 2: alreadyDrawn() commits `drawn = next` before renderContentListLauncher() reads `info`.
// Passing null/undefined throws on the first call after poisoning `drawn`, so a second call
// silently returns without throwing and leaves an empty host mounted in document.body.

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
    this.style = { cssText: '', top: '', bottom: '' };
    this.children = [];
    this.parentNode = null;
    this.shadowRoot = null;
    const classes = new Set();
    this.classList = { toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); } };
  }
  get isConnected() {
    for (let cur = this; cur; cur = cur.parentNode) if (cur === this.ownerDoc.body) return true;
    return false;
  }
  setAttribute() {}
  attachShadow() { this.shadowRoot = new FakeElement(this.ownerDoc, '#shadow-root'); return this.shadowRoot; }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  addEventListener() {}
}

const doc = {
  createElement: (tag) => new FakeElement(doc, tag),
  getElementById: () => null,
  querySelector: () => null,
};
doc.body = new FakeElement(doc, 'body');
const sandbox = {
  document: doc,
  window: null,
  innerHeight: 900,
  MidRollStudioUI: { detectStudioDarkTheme: () => true },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
for (const rel of ['lib/queue.js', 'lib/queue-ui.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
}

const ui = sandbox.MidRollQueueUI.createQueueUI({});
assert.throws(() => ui.renderContentListLauncher(null), { name: 'TypeError' });
assert.throws(() => ui.renderContentListLauncher(null), { name: 'TypeError' }, 'second call should still fail rather than silently returning with an empty host');
