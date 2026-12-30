'use strict';

// A small DOM for running the real popup.js, content.js and lib/ files in a Node vm sandbox.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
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
    // A browser drops focus from an element that leaves the page.
    for (let cur = this; cur; cur = cur.parentNode) {
      if (cur.isShadowRoot && cur.activeElement && child.contains && child.contains(cur.activeElement)) cur.activeElement = null;
    }
    child.parentNode = null;
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...nodes) { this._clear(); nodes.forEach((n) => this.appendChild(n)); }
  contains(node) {
    for (let cur = node; cur; cur = cur.parentNode) if (cur === this) return true;
    return false;
  }
  closest(sel) {
    const test = compileSelector(sel);
    for (let cur = this; cur && cur.nodeType === 1 && !cur.isShadowRoot; cur = cur.parentNode) if (test(cur)) return cur;
    return null;
  }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
  focus() {
    if (this.disabled || !this.isConnected) return;
    for (let cur = this.parentNode; cur; cur = cur.parentNode) {
      if (cur.isShadowRoot) { cur.activeElement = this; return; }
    }
    this.ownerDocument.activeElement = this;
  }
  blur() {}
  scrollIntoView() {}
  getContext() { return CANVAS; }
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

// A canvas context that accepts every call and draws nothing.
const CANVAS = new Proxy({}, {
  get: (target, key) => (key in target ? target[key] : key === 'measureText' ? () => ({ width: 10 }) : () => {}),
});

// Selector lists, descendants, tags, ids, classes, and [attr], [attr=value] and [attr*=value].
function compileSelector(sel) {
  const list = sel.match(/(?:\[[^\]]*\]|[^,[])+/g).map((one) => one.trim().match(/(?:\[[^\]]*\]|[^\s[])+/g).map(compileSimple));
  return (el) => list.some((parts) => {
    if (!parts[parts.length - 1](el)) return false;
    let at = parts.length - 2;
    for (let cur = el.parentNode; cur && at >= 0; cur = cur.parentNode) if (cur.tagName && parts[at](cur)) at--;
    return at < 0;
  });
}

function compileSimple(sel) {
  const plain = sel.replace(/\[[^\]]*\]/g, '');
  const tag = (plain.match(/^[a-zA-Z][\w-]*/) || [''])[0].toUpperCase();
  const ids = [...plain.matchAll(/#([\w-]+)/g)].map((m) => m[1]);
  const classes = [...plain.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  const attrs = [...sel.matchAll(/\[([\w-]+)(?:(\*?=)["']?([^"'\]]*)["']?( i)?)?\]/g)];
  return (el) => (!tag || el.tagName === tag) &&
    ids.every((id) => el.id === id) &&
    classes.every((c) => el.classList.contains(c)) &&
    attrs.every(([, k, op, v]) => el.hasAttribute(k) && (!op || (op === '=' ? el.getAttribute(k) === v : el.getAttribute(k).includes(v))));
}

// Presses a key where the focus is and lets it travel up like a browser does. Returns true when it
// reached the page outside the extension's own shadow root.
function pressKey(doc, shadow, key) {
  let stopped = false;
  const target = shadow.activeElement || doc.body;
  for (let cur = target; cur; cur = cur.parentNode || cur.host) {
    const ev = new Event('keydown', { cancelable: true });
    Object.defineProperties(ev, { key: { value: key }, target: { value: target }, stopPropagation: { value: () => { stopped = true; } } });
    cur.dispatchEvent(ev);
    if (stopped) return false;
  }
  return true;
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

module.exports = { ROOT, createDom, parseInto, pressKey, runFiles };
