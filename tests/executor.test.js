'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Slots = require('../lib/slot-model.js');
const Executor = require('../lib/executor.js');

// Every step of a run reads the slot list, and no run in this file reads it 100 times.
// An executor that loops forever would keep the test process alive after its test timeout,
// so the fake stops it here and the test fails at once.
const MAX_SNAPSHOT_READS = 1000;

function createFakeStudio(initialSlots, durationMs = 600000) {
  let slots = initialSlots.map(s => Object.assign({}, s));
  let playheadMs = 0;
  let now = 1000;
  let hidden = false;
  let insertClicks = 0;
  let deleteClicks = 0;
  let failNextInsertConfirm = false;
  let snapshotReads = 0;

  const deps = {
    sleep: async (ms) => { now += ms; },
    now: () => now,
    isTabHidden: () => hidden,
    getSnapshot: async () => {
      if (++snapshotReads > MAX_SNAPSHOT_READS) {
        throw new Error('executor is looping: read the slot list more than ' + MAX_SNAPSHOT_READS + ' times');
      }
      return Slots.normalizeSnapshot({
        durationMs,
        renderData: slots.map(s => ({
          placementTimeMs: s.timeMs,
          type: s.type,
          manualMidrollQualityDisplayType: s.quality || 'unknown',
        })),
      });
    },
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

  it('never blindly retries a click when confirmation times out', { timeout: 5000 }, async () => {
    const studio = createFakeStudio([]);
    studio.setFailNextInsertConfirm(true);
    let pauseCount = 0;

    const exec = Executor.createExecutor({
      ...studio.deps,
      onProgress: (p) => {
        if (p.state === 'paused') {
          pauseCount++;
          setImmediate(() => exec.resume());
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
    assert.equal(res.skipped, 2);
    assert.equal(studio.getInsertClicks(), 2);
    assert.ok(pauseCount >= 1);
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

  it('pauses before clicking insert when tab hides during seek or pacing', async () => {
    const studio = createFakeStudio([]);
    let pausedReason = null;
    let clicksWhilePaused = null;
    let hideOnce = true;

    const exec = Executor.createExecutor({
      ...studio.deps,
      seek: async (ms) => {
        const out = await studio.deps.seek(ms);
        if (hideOnce) {
          hideOnce = false;
          studio.setHidden(true);
        }
        return out;
      },
      onProgress: (p) => {
        if (p.state === 'paused') {
          pausedReason = p.pauseReason;
          clicksWhilePaused = studio.getInsertClicks();
          studio.setHidden(false);
          setImmediate(() => exec.resume());
        }
      },
    });
    const snap = await studio.deps.getSnapshot();

    const res = await exec.runInsertions(
      { revision: snap.revision, additions: [{ timeMs: 60000 }] },
      { pacingMs: 100 }
    );

    assert.match(pausedReason, /before insert/i);
    assert.equal(clicksWhilePaused, 0);
    assert.equal(res.confirmed, 1);
  });

  it('refuses to delete auto or unknown slots and verifies single manual deletion', { timeout: 5000 }, async () => {
    let slots = [
      { timeMs: 60000, type: 'auto', quality: 'unknown' },
      { timeMs: 120000, type: 'unknown', quality: 'unknown' },
      { timeMs: 180000, type: 'manual', quality: 'warning' },
    ];
    let now = 1000;
    let deleteClicks = 0;
    let dropOnDelete = true;

    const exec = Executor.createExecutor({
      sleep: async (ms) => { now += ms; },
      now: () => now,
      isTabHidden: () => false,
      getSnapshot: async () => Slots.normalizeSnapshot({
        durationMs: 600000,
        renderData: slots.map(s => ({
          placementTimeMs: s.timeMs,
          type: s.type,
          manualMidrollQualityDisplayType: s.quality,
        })),
      }),
      seek: async (ms) => ({ success: true, playheadMs: ms }),
      clickInsert: async () => true,
      clickDelete: async (slot) => {
        deleteClicks++;
        if (dropOnDelete) {
          const idx = slots.findIndex(s => Math.abs(s.timeMs - slot.timeMs) <= 100);
          if (idx !== -1) slots.splice(idx, 1);
        }
        return true;
      },
      waitForDomChange: async (ms) => { now += ms; },
      onProgress: (p) => {
        if (p.state === 'paused') exec.stop();
      },
    });

    const protRes = await exec.runDeletions(
      [{ timeMs: 60000 }, { timeMs: 120000 }],
      { pacingMs: 50, confirmTimeoutMs: 200 }
    );
    assert.equal(protRes.confirmed, 0);
    assert.equal(protRes.skipped, 2);
    assert.equal(deleteClicks, 0);
    assert.equal(slots.length, 3);

    dropOnDelete = false;
    const unconfirmedRes = await exec.runDeletions(
      [{ timeMs: 180000 }],
      { pacingMs: 50, confirmTimeoutMs: 200 }
    );
    assert.equal(deleteClicks, 1);
    assert.equal(unconfirmedRes.confirmed, 0);
    assert.equal(unconfirmedRes.skipped, 1);
    assert.equal(slots.length, 3);
  });
});
