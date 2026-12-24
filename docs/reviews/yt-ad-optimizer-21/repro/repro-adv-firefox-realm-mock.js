'use strict';

// Adversarial repro for Break 2:
// Captures the real Firefox-realm sandbox created by loadContentScript({ firefoxRealm: true }) in
// tests/queue-launcher.test.js and checks two Firefox content-script invariants:
//   1. window.window === window and window.window.MidRollPlanner === undefined (no leak back to globalThis).
//   2. globalThis inherits from window, so selectors.js (`window.SEL = ...`) is readable as bare `SEL`.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.resolve(__dirname, '../../../..');
const testSrc = fs.readFileSync(path.join(REPO, 'tests/queue-launcher.test.js'), 'utf8');
const selectorsSrc = fs.readFileSync(path.join(REPO, 'selectors.js'), 'utf8');

// Intercept vm.runInNewContext / vm.runInContext while running tests/queue-launcher.test.js's
// loadContentScript({ firefoxRealm: true }) helper by evaluating the file's helper directly.
const captured = [];
const origRunInNewContext = vm.runInNewContext;
const origRunInContext = vm.runInContext;

vm.runInNewContext = function (code, sandbox, opts) {
  if (opts && opts.filename === 'content.js' && sandbox && sandbox.window !== sandbox) {
    captured.push(sandbox);
  }
  return origRunInNewContext.call(this, code, sandbox, opts);
};
vm.runInContext = function (code, ctx, opts) {
  if (opts && opts.filename === 'content.js' && ctx && ctx.window !== ctx) {
    captured.push(ctx);
  }
  return origRunInContext.call(this, code, ctx, opts);
};

// Stub node:test so only the Firefox realm describe block runs synchronously here.
const Module = require('node:module');
const origLoad = Module._load;
const testsToRun = [];
Module._load = function (request, parent, isMain) {
  if (request === 'node:test') {
    return {
      describe(name, fn) {
        if (name.includes('Firefox')) fn();
      },
      it(name, fn) {
        testsToRun.push({ name, fn });
      },
    };
  }
  return origLoad.call(this, request, parent, isMain);
};

try {
  require(path.join(REPO, 'tests/queue-launcher.test.js'));
  for (const t of testsToRun) t.fn();
} finally {
  Module._load = origLoad;
  vm.runInNewContext = origRunInNewContext;
  vm.runInContext = origRunInContext;
}

assert.ok(captured.length >= 1, 'Expected Firefox realm test to run content.js with window !== globalThis');
const fxSandbox = captured[0];
const win = fxSandbox.window;

const winWinEqWin = win.window === win;
const winWinHasPlanner = Boolean(win.window && win.window.MidRollPlanner);

// Test whether selectors.js (`window.SEL = ...`) is visible as bare `SEL` when SEL is not pre-stubbed.
delete fxSandbox.SEL;
delete win.SEL;
vm.runInNewContext(selectorsSrc, fxSandbox, { filename: 'selectors.js' });
const bareSelType = vm.runInNewContext('typeof SEL', fxSandbox);

console.log({
  winWinEqWin,
  winWinHasPlanner,
  winSelType: typeof win.SEL,
  bareSelType,
});

assert.equal(winWinEqWin, true, 'Expected window.window === window in firefoxRealm');
assert.equal(winWinHasPlanner, false, 'Expected window.window.MidRollPlanner to be undefined in firefoxRealm');
assert.equal(bareSelType, 'object', 'Expected bare SEL from selectors.js (`window.SEL = ...`) to resolve via globalThis prototype inheritance');
