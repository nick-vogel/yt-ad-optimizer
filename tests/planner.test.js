'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Slots = require('../lib/slot-model.js');
const Audio = require('../lib/audio-analysis.js');
const Planner = require('../lib/planner.js');

function buildMockAnalysis(durationMs, pauseDefs) {
  const hopMs = 50;
  const n = Math.floor(durationMs / hopMs);
  const rms = new Float32Array(n).fill(0.28);
  for (const p of pauseDefs) {
    const s = Math.floor(p.startMs / hopMs);
    const e = Math.ceil(p.endMs / hopMs);
    for (let i = Math.max(0, s); i < Math.min(n, e); i++) {
      rms[i] = p.amp != null ? p.amp : 0.01;
    }
  }
  return Audio.analyzeEnvelope({ rms, hopMs, windowMs: 100, durationMs }, { minSilenceMs: 500 });
}

describe('planner', () => {
  it('respects existing auto and manual slots and uses DP to pick stronger pauses', () => {
    const durationMs = 600000; // 10 min
    const analysis = buildMockAnalysis(durationMs, [
      // Shallow 0.6s pause at 60s vs deep 2.0s pause at 80s (within 120s minGap -> DP should pick 80s!)
      { startMs: 60000, endMs: 60600, amp: 0.045 },
      { startMs: 80000, endMs: 82000, amp: 0.004 },
      // Pause at 242s right next to an auto slot at 240s -> must be skipped
      { startMs: 242000, endMs: 244000, amp: 0.005 },
      // Clean pause at 420s -> must be chosen
      { startMs: 420000, endMs: 422000, amp: 0.005 },
    ]);

    const snapshot = Slots.normalizeSnapshot({
      durationMs,
      renderData: [
        { placementTimeMs: 240000, type: 'auto', manualMidrollQualityDisplayType: 'unknown' },
      ],
    });

    const plan = Planner.buildPlan(snapshot, analysis, {
      strategy: 'quiet',
      minGapSec: 120,
      addEndpoints: false,
    });

    assert.equal(plan.ok, true);
    assert.equal(plan.additions.length, 2);
    // DP picked the deeper 80s pause over the shallower 60s pause
    assert.ok(plan.additions[0].timeMs >= 80250 && plan.additions[0].timeMs <= 81750);
    // And picked 420s, skipping 242s because of the auto slot at 240s
    assert.ok(plan.additions[1].timeMs >= 420250 && plan.additions[1].timeMs <= 421750);
    assert.ok(plan.skipped.some(s => s.category === 'auto_conflict'));
  });

  it('preserves Regular Intervals carpet-bombing when avoidExisting is false and skips conflicts when true', () => {
    const snapshot = Slots.normalizeSnapshot({
      durationMs: 180000,
      renderData: [
        { placementTimeMs: 60000, type: 'manual', manualMidrollQualityDisplayType: 'unknown' },
        { placementTimeMs: 92000, type: 'auto', manualMidrollQualityDisplayType: 'unknown' },
      ],
    });

    const carpet = Planner.buildPlan(snapshot, null, {
      strategy: 'interval',
      intervalSec: 30,
      startSec: 0,
      avoidExisting: false,
    });
    assert.equal(carpet.ok, true);
    assert.deepEqual(carpet.additions.map(a => a.timeMs), [45, 30000, 90000, 120000, 150000]);

    const spaced = Planner.buildPlan(snapshot, null, {
      strategy: 'interval',
      intervalSec: 30,
      startSec: 0,
      avoidExisting: true,
    });
    assert.equal(spaced.ok, true);
    assert.deepEqual(spaced.additions.map(a => a.timeMs), [45, 30000, 150000]);

    const spacedWithEndpoints = Planner.buildPlan(snapshot, null, {
      strategy: 'interval',
      intervalSec: 30,
      startSec: 0,
      addEndpoints: true,
      avoidExisting: true,
    });
    assert.equal(spacedWithEndpoints.ok, true);
    assert.deepEqual(spacedWithEndpoints.additions.map(a => a.timeMs), [45, 30000, 179000]);
  });

  it('never removes auto, unknown-type, or pending_review slots during cleanup', () => {
    const snapshot = Slots.normalizeSnapshot({
      durationMs: 600000,
      renderData: [
        { placementTimeMs: 60000, type: 'manual', manualMidrollQualityDisplayType: 'pending_review' },
        { placementTimeMs: 120000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 125000, type: 'auto', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 130000, type: 'unknown_future_type', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 145000, type: 'manual', manualMidrollQualityDisplayType: 'pending_review' },
        { placementTimeMs: 300000, type: 'manual', manualMidrollQualityDisplayType: 'pending_review' },
        { placementTimeMs: 320000, type: 'manual', manualMidrollQualityDisplayType: 'good' },
      ],
    });

    const flaggedOnly = Planner.buildPlan(snapshot, null, {
      strategy: 'cleanup',
      flaggedOnly: true,
    });
    assert.equal(flaggedOnly.ok, true);
    assert.deepEqual(flaggedOnly.removals.map(r => r.timeMs), [120000]);

    const spacing = Planner.buildPlan(snapshot, null, {
      strategy: 'cleanup',
      flaggedOnly: false,
      minGapSec: 60,
    });
    assert.equal(spacing.ok, true);
    assert.deepEqual(spacing.removals.map(r => r.timeMs), [120000, 320000]);
    assert.equal(spacing.removals[1].category, 'protected_conflict');
  });

  it('refuses spacing cleanup when DOM fallback snapshot is incomplete', () => {
    const partial = Slots.normalizeSnapshot({
      durationMs: 600000,
      domComplete: false,
      domRows: [{ tsDisplay: '01:00:00', hasDeleteBtn: true }],
    });
    const res = Planner.buildPlan(partial, null, { strategy: 'cleanup', flaggedOnly: false, minGapSec: 60 });
    assert.equal(res.ok, false);
  });

  it('migrates v1.4 settings into v2 cleanly without losing user values', () => {
    const migrated = Planner.migrateLegacySettings({
      'insert-interval': '45',
      'insert-start': '0',
      'insert-speed': '50',
      'silence-min-gap': '180',
      'silence-min-duration': '0.5',
      'silence-add-endpoints': true,
      'cleanup-bad-only': false,
      'interval': '90',
      'cleanup-speed': '400',
    });

    assert.equal(migrated.intervalSec, 45);
    assert.equal(migrated.intervalStartSec, 0);
    assert.equal(migrated.quietMinGapSec, 180);
    assert.equal(migrated.quietMinSilenceMs, 500);
    assert.equal(migrated.preset, 'custom');
    assert.equal(migrated.quietAddEndpoints, true);
    assert.equal(migrated.cleanupFlaggedOnly, false);
    assert.equal(migrated.cleanupMinGapSec, 90);
    assert.equal(migrated.pacingMs, 400);
    assert.equal(migrated.migratedFromV1, true);
  });

  it('snaps Aggressive guide curve targets within +/-15s to quiet breaks and respects sponsor buffer', () => {
    const durationMs = 15 * 60 * 1000; // 15 min
    // Guide Aggressive anchors: 60s, 135s (2:15), 225s (3:45), 315s (5:15), 405s (6:45), 495s (8:15), 600s, 720s, 840s
    const analysis = buildMockAnalysis(durationMs, [
      { startMs: 56000, endMs: 57200, amp: 0.005 },   // -3.4s from 60s anchor -> snaps here
      { startMs: 141000, endMs: 142200, amp: 0.005 }, // +6.6s from 135s anchor -> snaps here
      { startMs: 224000, endMs: 225200, amp: 0.005 }, // inside sponsor 3:30-4:15 (+35s buf = 2:55-4:50) -> skipped!
      { startMs: 316000, endMs: 317200, amp: 0.005 }, // 5:16 -> outside sponsor buffer (ends at 4:50 = 290s) -> snaps here
    ]);

    const snapshot = Slots.normalizeSnapshot({ durationMs, renderData: [] });
    const plan = Planner.buildPlan(snapshot, analysis, {
      strategy: 'quiet',
      curve: 'aggressive',
      sponsorStartSec: '3:30',
      sponsorEndSec: '4:15',
      sponsorBufferSec: 35,
      addEndpoints: false,
    });

    assert.equal(plan.ok, true);
    assert.equal(plan.additions.length, 3);
    assert.ok(plan.additions[0].timeMs >= 56100 && plan.additions[0].timeMs <= 57100);
    assert.ok(plan.additions[1].timeMs >= 141100 && plan.additions[1].timeMs <= 142100);
    assert.ok(plan.additions[2].timeMs >= 316100 && plan.additions[2].timeMs <= 317100);
    assert.ok(plan.skipped.some(s => s.category === 'sponsor_exclusion'));
  });

  it('places start endpoint 1 frame in so it survives Studio Save and dedupes existing start slots', () => {
    const emptySnap = Slots.normalizeSnapshot({ durationMs: 600000, renderData: [] });
    const ep = Planner.buildPlan(emptySnap, null, { strategy: 'endpoints' });
    assert.equal(ep.ok, true);
    assert.deepEqual(ep.additions.map(a => a.timeMs), [45, 599000]);

    const snap60 = Slots.normalizeSnapshot({ durationMs: 600000, fps: 60, renderData: [] });
    assert.deepEqual(Planner.buildPlan(snap60, null, { strategy: 'endpoints' }).additions.map(a => a.timeMs), [19, 599000]);

    const snap30 = Slots.normalizeSnapshot({ durationMs: 600000, fps: 30, renderData: [] });
    assert.deepEqual(Planner.buildPlan(snap30, null, { strategy: 'endpoints' }).additions.map(a => a.timeMs), [36, 599000]);

    const snap24 = Slots.normalizeSnapshot({ durationMs: 600000, fps: 24, renderData: [] });
    assert.deepEqual(Planner.buildPlan(snap24, null, { strategy: 'endpoints' }).additions.map(a => a.timeMs), [44, 599000]);

    const hasZero = Slots.normalizeSnapshot({
      durationMs: 600000,
      renderData: [{ placementTimeMs: 0, type: 'manual', manualMidrollQualityDisplayType: 'unknown' }],
    });
    const ep2 = Planner.buildPlan(hasZero, null, { strategy: 'endpoints' });
    assert.equal(ep2.ok, true);
    assert.deepEqual(ep2.additions.map(a => a.timeMs), [599000]);

    const hasOneFrame = Slots.normalizeSnapshot({
      durationMs: 600000,
      renderData: [{ placementTimeMs: 34, type: 'manual', manualMidrollQualityDisplayType: 'unknown' }],
    });
    const ep3 = Planner.buildPlan(hasOneFrame, null, { strategy: 'endpoints' });
    assert.equal(ep3.ok, true);
    assert.deepEqual(ep3.additions.map(a => a.timeMs), [599000]);
  });

  it('keeps interval ticks clear of end endpoint when addEndpoints is enabled', () => {
    const snap = Slots.normalizeSnapshot({ durationMs: 600800, renderData: [] });
    const carpet = Planner.buildPlan(snap, null, {
      strategy: 'interval',
      intervalSec: 60,
      startSec: 60,
      addEndpoints: true,
      avoidExisting: false,
    });
    assert.equal(carpet.ok, true);
    assert.deepEqual(carpet.additions.map(a => a.timeMs).slice(-3), [480000, 540000, 599800]);
    for (let i = 1; i < carpet.additions.length; i++) {
      assert.ok(carpet.additions[i].timeMs - carpet.additions[i - 1].timeMs >= 500);
    }

    const spaced = Planner.buildPlan(snap, null, {
      strategy: 'interval',
      intervalSec: 60,
      startSec: 60,
      addEndpoints: true,
      avoidExisting: true,
    });
    assert.equal(spaced.ok, true);
    assert.deepEqual(spaced.additions.map(a => a.timeMs).slice(-3), [420000, 480000, 599800]);
    for (let i = 1; i < spaced.additions.length; i++) {
      assert.ok(spaced.additions[i].timeMs - spaced.additions[i - 1].timeMs >= 59000);
    }
  });

  it('excludes start and end endpoints inside the sponsor exclusion zone', () => {
    const snap = Slots.normalizeSnapshot({ durationMs: 600000, renderData: [] });
    const intervalStart = Planner.buildPlan(snap, null, {
      strategy: 'interval',
      intervalSec: 60,
      startSec: 60,
      addEndpoints: true,
      sponsorStartSec: 0,
      sponsorEndSec: 30,
    });
    assert.equal(intervalStart.ok, true);
    assert.equal(intervalStart.additions[0].timeMs, 120000);
    assert.ok(intervalStart.additions.some(a => a.timeMs === 599000 && a.kind === 'endpoint'));
    assert.ok(intervalStart.skipped.some(s => s.timeMs === 45 && s.category === 'sponsor_exclusion'));

    const intervalEnd = Planner.buildPlan(snap, null, {
      strategy: 'interval',
      intervalSec: 60,
      startSec: 60,
      addEndpoints: true,
      sponsorStartSec: 570,
      sponsorEndSec: 600,
    });
    assert.equal(intervalEnd.ok, true);
    assert.ok(intervalEnd.additions.some(a => a.timeMs === 45 && a.kind === 'endpoint'));
    assert.ok(!intervalEnd.additions.some(a => a.timeMs === 599000));
    assert.ok(intervalEnd.skipped.some(s => s.timeMs === 599000 && s.category === 'sponsor_exclusion'));

    const analysis = buildMockAnalysis(600000, [{ startMs: 120000, endMs: 121500 }]);

    const quietCurve = Planner.buildPlan(snap, analysis, {
      strategy: 'quiet',
      curve: 'aggressive',
      addEndpoints: true,
      sponsorStartSec: 0,
      sponsorEndSec: 30,
    });
    assert.equal(quietCurve.ok, true);
    assert.ok(!quietCurve.additions.some(a => a.timeMs === 45));
    assert.ok(quietCurve.skipped.some(s => s.timeMs === 45 && s.category === 'sponsor_exclusion'));

    const quietDp = Planner.buildPlan(snap, analysis, {
      strategy: 'quiet',
      minGapSec: 75,
      addEndpoints: true,
      sponsorStartSec: 570,
      sponsorEndSec: 600,
    });
    assert.equal(quietDp.ok, true);
    assert.ok(!quietDp.additions.some(a => a.timeMs === 599000));
    assert.ok(quietDp.skipped.some(s => s.timeMs === 599000 && s.category === 'sponsor_exclusion'));
  });

  it('enforces sponsor exclusion in quiet DP, interval, and curve candidate snapping', () => {
    const snap = Slots.normalizeSnapshot({ durationMs: 600000, renderData: [] });

    const dpAnalysis = buildMockAnalysis(600000, [
      { startMs: 185000, endMs: 187000, amp: 0.004 },
      { startMs: 400000, endMs: 402000, amp: 0.004 },
    ]);
    const dpPlan = Planner.buildPlan(snap, dpAnalysis, {
      strategy: 'quiet',
      minGapSec: 75,
      sponsorStartSec: 200,
      sponsorEndSec: 240,
      sponsorBufferSec: 35,
    });
    assert.equal(dpPlan.ok, true);
    assert.equal(dpPlan.additions.length, 1);
    assert.ok(dpPlan.additions[0].timeMs >= 400000);
    assert.ok(dpPlan.skipped.some(s => s.timeMs >= 185000 && s.timeMs <= 187000 && s.category === 'sponsor_exclusion'));

    const intervalPlan = Planner.buildPlan(snap, null, {
      strategy: 'interval',
      intervalSec: 60,
      startSec: 60,
      sponsorStartSec: 200,
      sponsorEndSec: 240,
      sponsorBufferSec: 35,
    });
    assert.equal(intervalPlan.ok, true);
    assert.ok(!intervalPlan.additions.some(a => a.timeMs >= 165000 && a.timeMs <= 275000));
    assert.ok(intervalPlan.skipped.some(s => s.timeMs === 180000 && s.category === 'sponsor_exclusion'));
    assert.ok(intervalPlan.skipped.some(s => s.timeMs === 240000 && s.category === 'sponsor_exclusion'));

    const curveAnalysis = buildMockAnalysis(600000, [
      { startMs: 145000, endMs: 147000, amp: 0.004 },
    ]);
    const curvePlan = Planner.buildPlan(snap, curveAnalysis, {
      strategy: 'quiet',
      curve: 'aggressive',
      sponsorStartSec: 175,
      sponsorEndSec: 210,
      sponsorBufferSec: 35,
    });
    assert.equal(curvePlan.ok, true);
    assert.equal(curvePlan.additions.length, 0);
  });

  it('enforces minimum spacing between curve placements and removes manual slots near auto slots in spacing cleanup', () => {
    const snap = Slots.normalizeSnapshot({ durationMs: 300000, renderData: [] });
    const closePauses = buildMockAnalysis(300000, [
      { startMs: 73000, endMs: 75000, amp: 0.004 },
      { startMs: 105000, endMs: 107000, amp: 0.004 },
    ]);
    const everyMin = Planner.buildPlan(snap, closePauses, {
      strategy: 'quiet',
      curve: 'every_min',
    });
    assert.equal(everyMin.ok, true);
    assert.equal(everyMin.additions.length, 1);

    const cleanupSnap = Slots.normalizeSnapshot({
      durationMs: 600000,
      renderData: [
        { placementTimeMs: 100000, type: 'auto', manualMidrollQualityDisplayType: 'unknown' },
        { placementTimeMs: 130000, type: 'manual', manualMidrollQualityDisplayType: 'good' },
        { placementTimeMs: 260000, type: 'manual', manualMidrollQualityDisplayType: 'good' },
      ],
    });
    const cleanup = Planner.buildPlan(cleanupSnap, null, {
      strategy: 'cleanup',
      flaggedOnly: false,
      minGapSec: 60,
    });
    assert.equal(cleanup.ok, true);
    assert.deepEqual(cleanup.removals.map(r => [r.timeMs, r.category]), [[130000, 'protected_conflict']]);
  });

  it('skips re-migration when already migrated and clamps legacy pacing speed', () => {
    const already = Planner.migrateLegacySettings(
      { 'insert-interval': '30', 'insert-speed': '500' },
      { migratedFromV1: true, intervalSec: 120, pacingMs: 150 }
    );
    assert.equal(already.intervalSec, 120);
    assert.equal(already.pacingMs, 150);

    const clamped = Planner.migrateLegacySettings({ 'insert-speed': '9000' });
    assert.equal(clamped.pacingMs, 2000);
    assert.equal(clamped.migratedFromV1, true);
  });
});
