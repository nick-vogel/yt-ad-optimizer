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
