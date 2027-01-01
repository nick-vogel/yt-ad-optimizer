'use strict';

// Proves Break 3 in pre-pr-review-3.md (LOW, manufactured input):
// When patch.settings contains NaN for a field whose current value is null, planSettingsChanged()
// drops the plan and disables Add, while sameValue() treats JSON.stringify(NaN) === JSON.stringify(null)
// as equal and skips needsDraw, leaving the open Inspector showing stale rows.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDom, runFiles } = require('../../../../tests/helpers/fake-dom.js');

describe('Break 3: sameValue() diverges from planSettingsChanged() on NaN vs null', () => {
  it('clears the Inspector list when planSettingsChanged() drops the plan', () => {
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
    runFiles(sandbox, ['lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/overlay-math.js', 'lib/studio-ui.js']);

    const wrap = doc.createElement('div');
    const panel = doc.createElement('div');
    wrap.appendChild(panel);
    wrap.appendChild(doc.createElement('ytve-timeline'));
    doc.body.appendChild(wrap);

    const ui = sandbox.MidRollStudioUI.createStudioUI({});
    ui.mount(panel);
    const settings = Object.assign({}, sandbox.MidRollPlanner.DEFAULT_SETTINGS, { strategy: 'interval', intervalSec: 60 });
    const plan = { ok: true, strategy: 'interval', additions: [{ timeMs: 60000, kind: 'interval' }, { timeMs: 120000, kind: 'interval' }], removals: [], skipped: [] };
    ui.updateState({ settings, runState: { state: 'idle' }, plan });

    const shadow = doc.body.querySelector('#midroll-mgr-studio-host').shadowRoot;
    shadow.querySelector('button[data-tool=inspect]').click();
    assert.equal(shadow.querySelectorAll('.row-left').length, 2);

    ui.updateState({ settings: { sponsorStartSec: NaN } });
    assert.equal(shadow.querySelector('.btn-primary').disabled, true);
    assert.equal(shadow.querySelectorAll('.row-left').length, 0, 'Inspector kept stale rows after dropPlan() cleared state.plan');
  });
});
