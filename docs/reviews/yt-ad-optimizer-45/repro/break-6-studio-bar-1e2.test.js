'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const { createDom, runFiles } = require(path.join(ROOT, 'tests/helpers/fake-dom.js'));

test('Studio bar number input reads 1e2 as 100 rather than 1', () => {
  const doc = createDom();
  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  const timeline = doc.createElement('ytve-timeline');
  editor.appendChild(panel);
  editor.appendChild(timeline);
  doc.body.appendChild(editor);

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    Event,
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(40,40,40)' }),
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  runFiles(sandbox, [
    'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js',
    'lib/overlay-math.js', 'lib/timeline-overlay.js', 'lib/studio-ui.js',
  ]);

  let saved = null;
  const ui = sandbox.MidRollStudioUI.createStudioUI({
    onSettingsChange: (next) => { saved = next; },
  });
  ui.mount(panel);
  ui.updateState({
    settings: Object.assign({}, sandbox.MidRollPlanner.DEFAULT_SETTINGS, { strategy: 'interval', intervalSec: 60 }),
  });

  const shadow = doc.getElementById('midroll-mgr-studio-host').shadowRoot;
  const everyIn = shadow.querySelectorAll('input[type="number"]')[0];
  everyIn.value = '1e2';
  everyIn.dispatchEvent(new Event('change'));

  assert.equal(saved && saved.intervalSec, 100, '1e2 should save as 100, matching popup.js');
});
