'use strict';

// The real fix is for Chrome's native spin button never stopping inside YouTube Studio, which only
// a real browser shows. These tests cover the replacement: one click steps exactly once.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const StudioUI = require('../lib/studio-ui.js');
const { ROOT, createDom, parseInto, runFiles } = require('./helpers/fake-dom.js');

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
    return { ui, doc, panel, shadow, numberInputs, openCustomize, changes };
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

  // Each part alone, because content.js usually sends them together.
  const plan = () => ({ ok: true, strategy: 'interval', additions: [{ timeMs: 60000, kind: 'interval' }], removals: [], skipped: [] });
  const text = (selector) => (bar) => bar.shadow.querySelector(selector).textContent;
  for (const [name, patch, read, shown] of [
    ['plan', () => ({ plan: Object.assign(plan(), { additions: [] }) }), text('.btn-primary'), 'No slots to add'],
    ['list of slots', () => ({ snapshot: { slots: [{ timeMs: 1000, type: 'manual', quality: 'unknown' }] } }), (bar) => bar.shadow.querySelectorAll('.list-col .seg button')[2].textContent, 'Existing (1)'],
    ['error', () => ({ errorText: 'No waveform' }), text('[data-tool=inspect] .tool-text'), 'Plan issue'],
    ['run to revert', () => ({ runState: { state: 'idle', canRevert: true } }), (bar) => bar.shadow.querySelectorAll('[aria-label="Revert run"]').length, 1],
    ['setting', () => ({ settings: { intervalSec: 300 } }), (bar) => bar.numberInputs()[0].value, '300'],
    ['pin status', () => ({ overlayStatus: { aligned: false, reason: 'zoomed_or_panned' } }), text('[data-tool=legend] .tool-text'), 'Pins hidden'],
  ]) {
    it('draws a new ' + name + ', and draws nothing when the same one comes again', () => {
      const bar = mountBar({ strategy: 'interval' });
      bar.ui.updateState({ plan: plan() });
      bar.shadow.querySelector('button[data-tool=inspect]').click();
      assert.notEqual(read(bar), shown);
      bar.ui.updateState(patch());
      assert.equal(read(bar), shown);
      const add = bar.shadow.querySelector('.btn-primary');
      bar.ui.updateState(patch());
      assert.ok(bar.shadow.querySelector('.btn-primary') === add, 'the button was replaced');
    });
  }

  it('keeps a setting that changed under the user for the next bar, when updates come while there is none', () => {
    const bar = mountBar({ strategy: 'interval', intervalSec: 60 });
    const every = (shadow) => shadow.querySelector('.quick input');
    every(bar.shadow).focus();
    bar.ui.updateState({ settings: { intervalSec: 300 } });
    assert.equal(every(bar.shadow).value, '60');
    bar.ui.unmount();
    bar.ui.updateState({ settings: { intervalSec: 300 } });
    bar.ui.mount(bar.panel);
    assert.equal(every(bar.doc.querySelector('#midroll-mgr-studio-host').shadowRoot).value, '300');
  });

  it('draws the waveform again only for a new analysis', () => {
    const bar = mountBar({ strategy: 'interval' });
    const analysis = { ok: true };
    bar.ui.updateState({ plan: plan(), analysis });
    bar.shadow.querySelector('button[data-tool=inspect]').click();
    const canvas = bar.shadow.querySelector('canvas');
    bar.ui.updateState({ analysis });
    assert.ok(bar.shadow.querySelector('canvas') === canvas, 'the waveform was replaced');
    bar.ui.updateState({ analysis: { ok: true } });
    assert.ok(bar.shadow.querySelector('canvas') !== canvas, 'the old waveform stayed');
  });
});
