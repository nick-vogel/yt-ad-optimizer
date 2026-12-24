'use strict';

// Adversarial repro for Break 3 (pre-existing, untouched):
// Simulates popup.js tryReinjectThenPing injecting content.js before document.body exists
// (throwing at content.js:934 observer.observe(document.body, ...)), followed by the browser's
// document_idle manifest injection once document.body is ready.
// Because content.js:15 sets window.__midRollAlive before initialization completes, the retry
// returns early at line 13 and never registers chrome.runtime.onMessage.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '../../../..');
const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'manifest.json'), 'utf8'));
const MANIFEST_FILES = manifest.content_scripts[0].js;

const onMessageListeners = [];
let body = null;

const doc = {
  get body() { return body; },
  hidden: false,
  visibilityState: 'visible',
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
};

const pageWindow = {
  document: doc,
  location: { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' },
  innerWidth: 1280,
  innerHeight: 900,
  devicePixelRatio: 1,
  addEventListener() {},
  removeEventListener() {},
  setTimeout: () => 1,
  clearTimeout() {},
  setInterval: () => 1,
  clearInterval() {},
  console: { log() {}, warn() {}, error() {} },
  MutationObserver: class {
    observe(target) {
      if (!target) {
        throw new TypeError("Failed to execute 'observe' on 'MutationObserver': parameter 1 is not of type 'Node'.");
      }
    }
    disconnect() {}
  },
  CustomEvent: class {},
};
pageWindow.window = pageWindow;

const sandbox = Object.create(pageWindow);
sandbox.window = pageWindow;
sandbox.chrome = {
  runtime: {
    id: 'ext-1',
    lastError: null,
    getManifest: () => ({ version: '2.0.2' }),
    sendMessage() {},
    onMessage: { addListener: (fn) => onMessageListeners.push(fn) },
  },
  storage: {
    local: { get(_k, cb) { cb({}); } },
    sync: { get(_k, cb) { cb({}); } },
    onChanged: { addListener() {}, removeListener() {} },
  },
};

const ctx = vm.createContext(sandbox);
function injectAll() {
  for (const rel of MANIFEST_FILES) {
    vm.runInContext(fs.readFileSync(path.join(REPO, rel), 'utf8'), ctx, { filename: rel });
  }
}

let firstError = null;
try {
  injectAll();
} catch (err) {
  firstError = err.message;
}
assert.ok(firstError, 'Expected early injection with document.body === null to fail');

// Document finishes parsing; manifest document_idle injection runs.
body = { tagName: 'BODY' };
injectAll();

let pingResponse = null;
if (onMessageListeners.length > 0) {
  onMessageListeners[onMessageListeners.length - 1]({ type: 'ping' }, {}, (res) => {
    pingResponse = res;
  });
}

console.log({
  firstError,
  aliveGuardAfterCrash: typeof pageWindow.__midRollAlive === 'function' ? pageWindow.__midRollAlive() : null,
  listenersRegisteredAfterRetry: onMessageListeners.length,
  pingResponse,
});

assert.ok(onMessageListeners.length >= 1, 'Expected retry injection to register chrome.runtime.onMessage listener');
assert.equal(pingResponse && pingResponse.alive, true, 'Expected content.js to answer ping after recovery');
