'use strict';

// The real fix is for Chrome's native spin button never stopping inside YouTube Studio, which only
// a real browser shows. These tests cover the replacement: one click steps exactly once.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const StudioUI = require('../lib/studio-ui.js');

class FakeEl extends EventTarget {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = {};
    this.className = '';
    this.innerHTML = '';
  }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  focus() {}
}

const fakeDoc = { createElement: (tag) => new FakeEl(tag) };

function numberInput(value, min, max, step) {
  const input = new FakeEl('input');
  Object.assign(input, { type: 'number', value: String(value), min: String(min), max: String(max), step: String(step) });
  return input;
}

function stepButtons(wrap) {
  const steps = wrap.children.find((c) => c.className === 'steps');
  const [up, down] = steps.children;
  return { up, down };
}

describe('studio-ui number stepper', () => {
  it('steps by 1 from the interval start value and clamps at the bounds', () => {
    assert.equal(StudioUI.nextStepValue('60', 1, 0, 86400, 1), 61);
    assert.equal(StudioUI.nextStepValue('60', -1, 0, 86400, 1), 59);
    assert.equal(StudioUI.nextStepValue('0', -1, 0, 86400, 1), 0);
    assert.equal(StudioUI.nextStepValue('1800', 1, 1, 1800, 1), 1800);
    assert.equal(StudioUI.nextStepValue('', 1, 1, 1800, 1), 2);
  });

  it('snaps an off-grid value to the next grid point in the step direction', () => {
    assert.equal(StudioUI.nextStepValue('0.6', 1, 0.25, 10, 0.25), 0.75);
    assert.equal(StudioUI.nextStepValue('0.6', -1, 0.25, 10, 0.25), 0.5);
    assert.equal(StudioUI.nextStepValue('0.5', 1, 0.25, 10, 0.25), 0.75);
  });

  it('one click on the up button changes the value once and fires one change event', () => {
    const input = numberInput(60, 0, 86400, 1);
    let changes = 0;
    input.addEventListener('change', () => { changes++; });
    const wrap = StudioUI.numberField(fakeDoc, input);
    assert.equal(wrap.children[0], input);
    const { up, down } = stepButtons(wrap);

    up.dispatchEvent(new Event('click'));
    assert.equal(input.value, '61');
    assert.equal(changes, 1);

    down.dispatchEvent(new Event('click'));
    down.dispatchEvent(new Event('click'));
    assert.equal(input.value, '59');
    assert.equal(changes, 3);
  });

  it('fires no change when the value is already at the bound', () => {
    const input = numberInput(1, 1, 1800, 1);
    let changes = 0;
    input.addEventListener('change', () => { changes++; });
    const { down } = stepButtons(StudioUI.numberField(fakeDoc, input));
    down.dispatchEvent(new Event('click'));
    assert.equal(input.value, '1');
    assert.equal(changes, 0);
  });
});

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const VOID_TAGS = new Set(['input', 'br', 'img', 'meta', 'link', 'hr', 'source']);
const REFLECTED = ['id', 'type', 'min', 'max', 'step', 'title', 'placeholder', 'name', 'role'];

class TextNode {
  constructor(text) { this.nodeType = 3; this.textContent = String(text); this.parentNode = null; }
}

class DomEl extends EventTarget {
  constructor(doc, tag) {
    super();
    this.nodeType = 1;
    this.ownerDocument = doc;
    this.tagName = String(tag).toUpperCase();
    this.attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = { cssText: '', setProperty() {}, removeProperty() {} };
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.value = '';
    this.tabIndex = 0;
    this.scrollTop = 0;
    this.scrollWidth = 0;
    this.clientWidth = 0;
    this.isShadowRoot = false;
    this.shadowRoot = null;
    this.activeElement = null;
    const el = this;
    this.classList = {
      add: (...cs) => el._setClasses(el._classes().concat(cs)),
      remove: (...cs) => el._setClasses(el._classes().filter((c) => !cs.includes(c))),
      toggle: (c, on) => {
        const has = el._classes().includes(c);
        const want = on === undefined ? !has : !!on;
        if (want && !has) el.classList.add(c);
        if (!want && has) el.classList.remove(c);
        return want;
      },
      contains: (c) => el._classes().includes(c),
    };
  }
  _classes() { return (this.attrs.get('class') || '').split(/\s+/).filter(Boolean); }
  _setClasses(list) { this.attrs.set('class', Array.from(new Set(list)).join(' ')); }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', String(v)); }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 && !this.parentNode.isShadowRoot ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get isConnected() {
    for (let cur = this; cur; cur = cur.parentNode || cur.host) if (cur === this.ownerDocument.body) return true;
    return false;
  }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this._clear(); if (String(v)) this.appendChild(new TextNode(v)); }
  set innerHTML(html) { this._clear(); parseInto(this, String(html)); }
  get innerHTML() { return ''; }
  setAttribute(k, v) {
    v = String(v);
    this.attrs.set(k, v);
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_m, c) => c.toUpperCase())] = v;
    if (k === 'value') this.value = v;
    if (k === 'checked') this.checked = true;
    if (k === 'hidden') this.hidden = true;
    if (k === 'disabled') this.disabled = true;
  }
  getAttribute(k) {
    if (k.startsWith('data-')) {
      const v = this.dataset[k.slice(5).replace(/-([a-z])/g, (_m, c) => c.toUpperCase())];
      if (v !== undefined) return String(v);
    }
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  hasAttribute(k) { return this.getAttribute(k) !== null; }
  removeAttribute(k) { this.attrs.delete(k); }
  attachShadow() {
    const s = new DomEl(this.ownerDocument, '#shadow-root');
    s.isShadowRoot = true;
    s.host = this;
    this.shadowRoot = s;
    return s;
  }
  _clear() { this.childNodes.slice().forEach((c) => this.removeChild(c)); }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const i = before ? this.childNodes.indexOf(before) : -1;
    if (i >= 0) this.childNodes.splice(i, 0, child); else this.childNodes.push(child);
    child.parentNode = this;
    return child;
  }
  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...nodes) { this._clear(); nodes.forEach((n) => this.appendChild(n)); }
  contains(node) {
    for (let cur = node; cur; cur = cur.parentNode) if (cur === this) return true;
    return false;
  }
  closest() { return null; }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
  focus() {
    for (let cur = this.parentNode; cur; cur = cur.parentNode) {
      if (cur.isShadowRoot) { cur.activeElement = this; return; }
    }
    this.ownerDocument.activeElement = this;
  }
  blur() {}
  scrollIntoView() {}
  getBoundingClientRect() { return { top: 500, left: 0, right: 1200, bottom: 548, width: 1200, height: 48 }; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const test = compileSelector(sel);
    const out = [];
    const walk = (node) => node.children.forEach((c) => { if (test(c)) out.push(c); walk(c); });
    walk(this);
    return out;
  }
}
REFLECTED.forEach((k) => Object.defineProperty(DomEl.prototype, k, {
  get() { return this.attrs.get(k) || ''; },
  set(v) { this.attrs.set(k, String(v)); },
}));

function compileSelector(sel) {
  const tag = (sel.match(/^[a-zA-Z][\w-]*/) || [''])[0].toUpperCase();
  const ids = [...sel.matchAll(/#([\w-]+)/g)].map((m) => m[1]);
  const classes = [...sel.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  const attrs = [...sel.matchAll(/\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g)].map((m) => [m[1], m[2]]);
  return (el) => (!tag || el.tagName === tag) &&
    ids.every((id) => el.id === id) &&
    classes.every((c) => el.classList.contains(c)) &&
    attrs.every(([k, v]) => (v === undefined ? el.hasAttribute(k) : el.getAttribute(k) === v));
}

function parseInto(parent, html) {
  const doc = parent.ownerDocument;
  const stack = [parent];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      const i = stack.map((n) => n.tagName).lastIndexOf(m[1].toUpperCase());
      if (i > 0) stack.length = i;
    } else if (m[2]) {
      const el = doc.createElement(m[2].toLowerCase());
      for (const a of (m[3] || '').matchAll(/([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
        el.setAttribute(a[1], a[2] ?? a[3] ?? a[4] ?? '');
      }
      top.appendChild(el);
      if (!m[4] && !VOID_TAGS.has(m[2].toLowerCase())) stack.push(el);
    } else if (m[5] && m[5].trim()) {
      top.appendChild(new TextNode(m[5]));
    }
  }
}

function createDom() {
  const doc = {
    activeElement: null,
    createElement: (tag) => new DomEl(doc, tag),
    createElementNS: (_ns, tag) => new DomEl(doc, tag),
    createTextNode: (text) => new TextNode(text),
    getElementById: (id) => doc.body.querySelector('#' + id),
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = new DomEl(doc, 'html');
  doc.documentElement.setAttribute('dark', '');
  doc.body = new DomEl(doc, 'body');
  return doc;
}

function runFiles(sandbox, files) {
  for (const rel of files) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
  }
}

describe('popup interval inputs', () => {
  function loadPopup() {
    const doc = createDom();
    const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
    parseInto(doc.body, html.slice(html.indexOf('<body'), html.indexOf('<script')));
    const timers = [];
    const saves = [];
    const sandbox = {
      console: { log() {}, warn() {}, error() {} },
      setTimeout: (fn) => { timers.push(fn); return timers.length; },
      clearTimeout: (id) => { if (id) timers[id - 1] = null; },
      document: doc,
      addEventListener() {},
      Event,
      chrome: {
        runtime: { lastError: null, onMessage: { addListener() {} } },
        tabs: {
          query: (_q, cb) => cb([{ id: 7, url: 'https://studio.youtube.com/video/abc/edit' }]),
          create() {},
          sendMessage() {},
        },
        storage: {
          sync: {
            get: (_k, cb) => cb({ settingsV2: { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 } }),
            set: (obj, cb) => { saves.push(JSON.parse(JSON.stringify(obj.settingsV2))); if (cb) cb(); },
          },
          onChanged: { addListener() {} },
        },
      },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    runFiles(sandbox, ['lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'popup.js']);
    const flush = () => { for (let i = 0; i < 20; i++) { const due = timers.splice(0).filter(Boolean); if (!due.length) return; due.forEach((fn) => fn()); } };
    flush();
    saves.length = 0;
    const el = (id) => doc.getElementById(id);
    const edit = (id, value) => {
      el(id).value = value;
      el(id).dispatchEvent(new Event('change'));
      flush();
    };
    return { el, edit, saves };
  }

  it('saves an Every of 5s and 1s, and rejects 0s', () => {
    const popup = loadPopup();

    popup.edit('every', '5');
    assert.equal(popup.el('every').getAttribute('aria-invalid'), 'false');
    assert.equal(popup.saves.at(-1).intervalSec, 5);

    popup.edit('every', '1');
    assert.equal(popup.el('every').getAttribute('aria-invalid'), 'false');
    assert.equal(popup.saves.at(-1).intervalSec, 1);

    const before = popup.saves.length;
    popup.edit('every', '0');
    assert.equal(popup.el('every').getAttribute('aria-invalid'), 'true');
    assert.equal(popup.saves.length, before);
  });

  it('steps Every and Start by 1s in the popup markup', () => {
    const popup = loadPopup();
    assert.equal(popup.el('every').step, '1');
    assert.equal(popup.el('start').step, '1');
  });

  it('accepts a Start that is not a multiple of 15', () => {
    const popup = loadPopup();
    popup.edit('start', '7');
    assert.equal(popup.el('start').getAttribute('aria-invalid'), 'false');
    assert.equal(popup.saves.at(-1).intervalStartSec, 7);
  });
});

describe('Studio bar number boxes', () => {
  function mountBar(settingsPatch) {
    const doc = createDom();
    const sandbox = {
      console: { log() {}, warn() {}, error() {} },
      document: doc,
      Event,
      getComputedStyle: () => ({ backgroundColor: 'rgb(0, 0, 0)' }),
      ResizeObserver: class { observe() {} disconnect() {} },
      requestAnimationFrame: () => 0,
      MidRollTimelineOverlay: { markerStyles: '', applyPalette() {} },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    runFiles(sandbox, ['lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/studio-ui.js']);

    const wrap = doc.createElement('div');
    const panel = doc.createElement('div');
    wrap.appendChild(panel);
    wrap.appendChild(doc.createElement('ytve-timeline'));
    doc.body.appendChild(wrap);

    const changes = [];
    const ui = sandbox.MidRollStudioUI.createStudioUI({ onSettingsChange: (s) => changes.push(s) });
    assert.equal(ui.mount(panel), true);
    const settings = Object.assign({}, sandbox.MidRollPlanner.DEFAULT_SETTINGS, settingsPatch);
    ui.updateState({ settings, runState: { state: 'idle' }, plan: null });
    const shadow = doc.body.querySelector('#midroll-mgr-studio-host').shadowRoot;
    const numberInputs = () => shadow.querySelectorAll('input[type=number]');
    const openCustomize = () => shadow.querySelector('button[data-tool=customize]').click();
    return { shadow, numberInputs, openCustomize, changes };
  }

  function assertStepButtons(input) {
    const wrap = input.parentNode;
    assert.ok(wrap.classList.contains('num'), 'number box is not wrapped in our step buttons');
    const buttons = wrap.querySelector('.steps').querySelectorAll('button');
    assert.deepEqual(buttons.map((b) => b.getAttribute('aria-label')), ['Increase', 'Decrease']);
  }

  it('Intervals: Every allows 1s, both boxes step by 1, and both have step buttons', () => {
    const bar = mountBar({ strategy: 'interval', intervalSec: 2, intervalStartSec: 60 });
    const [every, start] = bar.numberInputs();
    assert.equal(bar.numberInputs().length, 2);
    assert.equal(every.min, '1');
    assert.equal(every.step, '1');
    assert.equal(start.step, '1');
    [every, start].forEach(assertStepButtons);

    every.parentNode.querySelector('.steps').querySelectorAll('button')[1].click();
    assert.equal(every.value, '1');
    assert.equal(bar.changes.length, 1);
    assert.equal(bar.changes[0].intervalSec, 1);
  });

  it('Quiet Breaks: Min gap, Min quiet and Pacing in Customize have step buttons', () => {
    const bar = mountBar({ strategy: 'quiet' });
    bar.openCustomize();
    const inputs = bar.numberInputs();
    assert.equal(inputs.length, 3);
    inputs.forEach(assertStepButtons);
  });

  it('Cleanup: Min gap and Pacing have step buttons', () => {
    const bar = mountBar({ strategy: 'cleanup', cleanupFlaggedOnly: false });
    bar.openCustomize();
    const inputs = bar.numberInputs();
    assert.equal(inputs.length, 2);
    inputs.forEach(assertStepButtons);
  });
});
