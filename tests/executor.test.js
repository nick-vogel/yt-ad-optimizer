'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Slots = require('../lib/slot-model.js');
const Executor = require('../lib/executor.js');

function createFakeStudio(initialSlots, durationMs = 600000) {
  let slots = initialSlots.map(s => Object.assign({}, s));
  let playheadMs = 0;
  let now = 1000;
  let hidden = false;
  let insertClicks = 0;
  let deleteClicks = 0;
  let failNextInsertConfirm = false;

  const deps = {
    sleep: async (ms) => { now += ms; },
    now: () => now,
    isTabHidden: () => hidden,
    getSnapshot: async () => Slots.normalizeSnapshot({
      durationMs,
      renderData: slots.map(s => ({
        placementTimeMs: s.timeMs,
        type: s.type,
        manualMidrollQualityDisplayType: s.quality || 'unknown',
      })),
    }),
    seek: async (ms) => {
      playheadMs = ms;
      return { success: true, playheadMs: ms };
    },
    clickInsert: async () => {
      insertClicks++;
      if (!failNextInsertConfirm) {
        slots.push({ timeMs: playheadMs, type: 'manual', quality: 'pending_review' });
      }
      return true;
    },
    clickDelete: async (slot) => {
      deleteClicks++;
      const idx = slots.findIndex(s => s.type === 'manual' && Math.abs(s.timeMs - slot.timeMs) <= 100);
      if (idx === -1) return false;
      slots.splice(idx, 1);
      return true;
    },
    waitForDomChange: async (ms) => { now += ms; },
  };

  return {
    deps,
    getSlots: () => slots.slice(),
    getNow: () => now,
    getInsertClicks: () => insertClicks,
    getDeleteClicks: () => deleteClicks,
    setHidden: (v) => { hidden = v; },
    setFailNextInsertConfirm: (v) => { failNextInsertConfirm = v; },
    mutateExternally: (slot) => { slots.push(slot); },
  };
}

describe('executor', () => {
  it('executes confirmed inserts one at a time, enforces pacing floor, and supports Revert', async () => {
    const studio = createFakeStudio([]);
    const exec = Executor.createExecutor(studio.deps);
    const snap = await studio.deps.getSnapshot();

    const t0 = studio.getNow();
    const res = await exec.runInsertions(
      {
        revision: snap.revision,
        additions: [{ timeMs: 60000 }, { timeMs: 120000 }, { timeMs: 180000 }],
      },
      { pacingMs: 300 }
    );

    assert.equal(res.ok, true);
    assert.equal(res.confirmed, 3);
    assert.equal(studio.getInsertClicks(), 3);
    assert.deepEqual(studio.getSlots().map(s => s.timeMs), [60000, 120000, 180000]);
    // 2 inter-click intervals of 300ms each
    assert.ok(studio.getNow() - t0 >= 600);
    assert.equal(exec.getState().canRevert, true);

    const rev = await exec.revertLastRun({ pacingMs: 100 });
    assert.equal(rev.ok, true);
    assert.equal(rev.confirmed, 3);
    assert.equal(studio.getSlots().length, 0);
    assert.equal(exec.getState().canRevert, false);
  });

  it('never blindly retries a click when confirmation times out', async () => {
    const studio = createFakeStudio([]);
    studio.setFailNextInsertConfirm(true);
    let sawPaused = false;

    const exec = Executor.createExecutor({
      ...studio.deps,
      onProgress: (p) => {
        if (p.state === 'paused') {
          sawPaused = true;
          exec.stop();
        }
      },
    });
    const snap = await studio.deps.getSnapshot();

    const res = await exec.runInsertions(
      {
        revision: snap.revision,
        additions: [{ timeMs: 60000 }, { timeMs: 120000 }],
      },
      { pacingMs: 100, confirmTimeoutMs: 400 }
    );

    assert.equal(res.confirmed, 0);
    assert.equal(studio.getInsertClicks(), 1);
    assert.equal(sawPaused, true);
  });

  it('pauses on unexpected external inventory drift and resumes cleanly', async () => {
    const studio = createFakeStudio([]);
    let pausedCount = 0;

    const exec = Executor.createExecutor({
      ...studio.deps,
      onProgress: (p) => {
        if (p.state === 'paused') {
          pausedCount++;
          setImmediate(() => exec.resume());
        }
      },
    });
    const snap = await studio.deps.getSnapshot();

    // Simulate user manually adding a slot before Apply starts
    studio.mutateExternally({ timeMs: 15000, type: 'manual', quality: 'pending_review' });

    const res = await exec.runInsertions(
      {
        revision: snap.revision,
        additions: [{ timeMs: 60000 }],
      },
      { pacingMs: 100 }
    );

    assert.equal(pausedCount, 1);
    assert.equal(res.confirmed, 1);
    assert.equal(studio.getSlots().length, 2);
  });

  it('pauses immediately when the tab becomes hidden', async () => {
    const studio = createFakeStudio([]);
    studio.setHidden(true);
    let pausedReason = null;

    const exec = Executor.createExecutor({
      ...studio.deps,
      onProgress: (p) => {
        if (p.state === 'paused') {
          pausedReason = p.pauseReason;
          studio.setHidden(false);
          setImmediate(() => exec.resume());
        }
      },
    });
    const snap = await studio.deps.getSnapshot();

    const res = await exec.runInsertions(
      {
        revision: snap.revision,
        additions: [{ timeMs: 60000 }],
      },
      { pacingMs: 100 }
    );

    assert.match(pausedReason, /hidden/i);
    assert.equal(res.confirmed, 1);
  });

  it('heals by inserting replacement FIRST and preserves original if replacement fails', async () => {
    // 1. Happy path: inserts replacement at 63000, then deletes flagged 60000
    const studioOk = createFakeStudio([{ timeMs: 60000, type: 'manual', quality: 'warning' }]);
    const execOk = Executor.createExecutor(studioOk.deps);
    const healOk = await execOk.runHealMoves([{ fromMs: 60000, toMs: 63000 }], { pacingMs: 50 });
    assert.equal(healOk.ok, true);
    assert.equal(healOk.confirmed, 1);
    assert.deepEqual(studioOk.getSlots().map(s => s.timeMs), [63000]);

    // 2. Failure path: replacement insert fails to confirm -> original 60000 is NEVER deleted!
    const studioFail = createFakeStudio([{ timeMs: 60000, type: 'manual', quality: 'warning' }]);
    studioFail.setFailNextInsertConfirm(true);
    const execFail = Executor.createExecutor(studioFail.deps);
    const healFail = await execFail.runHealMoves([{ fromMs: 60000, toMs: 63000 }], { pacingMs: 50, confirmTimeoutMs: 120 });
    assert.equal(healFail.confirmed, 0);
    assert.equal(studioFail.getDeleteClicks(), 0);
    assert.deepEqual(studioFail.getSlots().map(s => s.timeMs), [60000]);
  });
});
