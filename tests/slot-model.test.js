'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Slots = require('../lib/slot-model.js');

describe('slot-model', () => {
  it('normalizes adBreaksRenderData with exact ms, manual/auto types, and pending_review', () => {
    const snap = Slots.normalizeSnapshot({
      durationMs: 541333,
      autoMidrollEnabled: true,
      shouldDisableAdBreaksEditor: false,
      renderData: [
        { placementTimeMs: 286033, type: 'auto', manualMidrollQualityDisplayType: 'unknown' },
        { placementTimeMs: 91949, type: 'manual', manualMidrollQualityDisplayType: 'pending_review' },
        { placementTimeMs: 0, type: 'manual', manualMidrollQualityDisplayType: 'unknown' },
        { placementTimeMs: 120000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
      ],
    });

    assert.equal(snap.source, 'renderData');
    assert.equal(snap.durationMs, 541333);
    assert.equal(snap.slots.length, 4);
    assert.deepEqual(snap.slots.map(s => s.timeMs), [0, 91949, 120000, 286033]);
    assert.equal(snap.slots[1].quality, 'pending');
    assert.equal(Slots.isVerifiedWarning(snap.slots[1]), false);
    assert.equal(Slots.isVerifiedWarning(snap.slots[2]), true);
    assert.equal(snap.slots[3].type, 'auto');
    assert.equal(Slots.isProtectedSlot(snap.slots[3]), true);
  });

  it('falls back to adBreaks and then locale-independent DOM rows', () => {
    const fromAdBreaks = Slots.normalizeSnapshot({
      durationMs: 600000,
      adBreaks: [
        { placementTimeMs: 60000, type: 'manual' },
        { placementTimeMs: 180000, type: 'auto' },
      ],
    });
    assert.equal(fromAdBreaks.source, 'adBreaks');
    assert.equal(fromAdBreaks.slots[0].type, 'manual');
    assert.equal(fromAdBreaks.slots[1].type, 'auto');

    // Non-English DOM fallback: type derived from delete button presence, not English text
    const fromDom = Slots.normalizeSnapshot({
      durationMs: 600000,
      domRows: [
        { tsDisplay: '01:00:00', hasDeleteBtn: true, isWarning: false },
        { tsDisplay: '03:00:00', hasDeleteBtn: false, isWarning: false },
        { tsDisplay: '05:00:00', type: 'weird_future_type', isWarning: true },
      ],
    });
    assert.equal(fromDom.source, 'dom');
    assert.equal(fromDom.slots[0].type, 'manual');
    assert.equal(fromDom.slots[1].type, 'auto');
    assert.equal(fromDom.slots[2].type, 'unknown');
    assert.equal(Slots.isProtectedSlot(fromDom.slots[2]), true);
    assert.equal(Slots.isVerifiedWarning(fromDom.slots[2]), false);
  });

  it('parses 12h+ framestamps and formats ms cleanly', () => {
    const ms = Slots.parseFramestampToMs('12:34:56:15', 30);
    assert.equal(ms, (12 * 3600 + 34 * 60 + 56) * 1000 + 500);
    assert.equal(Slots.formatMs(ms, true), '12:34:56.500');
    assert.equal(Slots.formatMs(91949, true), '01:31.949');
  });

  it('verifies single insert and single delete with multiset duplicate safety', () => {
    const before = [
      { timeMs: 60000, type: 'auto', quality: 'unknown' },
      { timeMs: 120000, type: 'manual', quality: 'unknown' },
    ];
    // Inserting a manual slot at the same timestamp as an auto slot still registers as 1 manual addition
    const afterInsert = [
      ...before,
      { timeMs: 60120, type: 'manual', quality: 'pending' },
    ];
    const okIns = Slots.verifySingleInsert(before, afterInsert, 60000, 1500);
    assert.equal(okIns.ok, true);
    assert.equal(okIns.slot.timeMs, 60120);

    // Rejects unexpected double addition
    const doubleAdd = [
      ...afterInsert,
      { timeMs: 60200, type: 'manual', quality: 'pending' },
    ];
    const badIns = Slots.verifySingleInsert(before, doubleAdd, 60000, 1500);
    assert.equal(badIns.ok, false);
    assert.equal(badIns.reason, 'multiple_additions');

    // Verifies single manual deletion
    const afterDel = [{ timeMs: 60000, type: 'auto', quality: 'unknown' }];
    const okDel = Slots.verifySingleDelete(before, afterDel, 120000, 100);
    assert.equal(okDel.ok, true);
    assert.equal(okDel.slot.timeMs, 120000);

    const exactSameTsInsert = [
      ...before,
      { timeMs: 60000, type: 'manual', quality: 'pending' },
    ];
    const okSameTs = Slots.verifySingleInsert(before, exactSameTsInsert, 60000, 1500);
    assert.equal(okSameTs.ok, true);
    assert.equal(okSameTs.slot.timeMs, 60000);

    const dupManualBefore = [
      { timeMs: 120000, type: 'manual', quality: 'unknown' },
    ];
    const dupManualAfter = [
      { timeMs: 120000, type: 'manual', quality: 'unknown' },
      { timeMs: 120000, type: 'manual', quality: 'pending' },
    ];
    const okDupManual = Slots.verifySingleInsert(dupManualBefore, dupManualAfter, 120000, 1500);
    assert.equal(okDupManual.ok, true);

    const autoAdded = [
      ...before,
      { timeMs: 180000, type: 'auto', quality: 'unknown' },
    ];
    const badAutoAdd = Slots.verifySingleInsert(before, autoAdded, 180000, 1500);
    assert.equal(badAutoAdd.ok, false);
    assert.equal(badAutoAdd.reason, 'non_manual_addition');

    const addedAndRemoved = [
      { timeMs: 60000, type: 'auto', quality: 'unknown' },
      { timeMs: 180000, type: 'manual', quality: 'pending' },
    ];
    const badRemOnAdd = Slots.verifySingleInsert(before, addedAndRemoved, 180000, 1500);
    assert.equal(badRemOnAdd.ok, false);
    assert.equal(badRemOnAdd.reason, 'unexpected_removal');

    const autoRemoved = [{ timeMs: 120000, type: 'manual', quality: 'unknown' }];
    const badAutoDel = Slots.verifySingleDelete(before, autoRemoved, 60000, 100);
    assert.equal(badAutoDel.ok, false);
    assert.equal(badAutoDel.reason, 'non_manual_removal');

    const twoBefore = [
      { timeMs: 120000, type: 'manual', quality: 'unknown' },
      { timeMs: 120000, type: 'manual', quality: 'unknown' },
    ];
    const oneAfter = [{ timeMs: 120000, type: 'manual', quality: 'unknown' }];
    const okDupDel = Slots.verifySingleDelete(twoBefore, oneAfter, 120000, 100);
    assert.equal(okDupDel.ok, true);
    assert.equal(okDupDel.slot.timeMs, 120000);

    const noChangeDup = Slots.verifySingleInsert(twoBefore, twoBefore.slice(), 120000, 1500);
    assert.equal(noChangeDup.ok, false);
    assert.equal(noChangeDup.reason, 'no_change');
  });
});
