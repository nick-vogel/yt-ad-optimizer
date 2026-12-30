'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const { createDom, runFiles } = require(path.join(ROOT, 'tests/helpers/fake-dom.js'));

test('Studio bar switches to progress controls when a run starts while a bar number box holds activeElement', () => {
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

  const ui = sandbox.MidRollStudioUI.createStudioUI({});
  ui.mount(panel);
  ui.updateState({
    settings: Object.assign({}, sandbox.MidRollPlanner.DEFAULT_SETTINGS, { strategy: 'interval', intervalSec: 60 }),
    plan: {
      ok: true, strategy: 'interval', revision: 'r1', durationMs: 600000, existingCount: 0,
      additions: [{ timeMs: 60000, kind: 'interval', score: 1, reason: 'Every 60s' }],
      removals: [], skipped: [],
    },
    snapshot: { slots: [], durationMs: 600000 },
  });

  const shadow = doc.getElementById('midroll-mgr-studio-host').shadowRoot;
  const everyIn = shadow.querySelectorAll('input[type="number"]')[0];
  everyIn.focus();

  // Popup starts a run while everyIn still holds shadow.activeElement.
  ui.updateState({
    runState: { state: 'running', mode: 'insert', done: 0, total: 1, confirmed: 0, skipped: 0, currentTimeMs: 60000, canRevert: false },
  });

  assert.ok(shadow.querySelector('.progress-wrap'), 'Studio bar should show progress and Pause/Stop while a run is active');
});
