'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Slots = require('../lib/slot-model.js');
const Audio = require('../lib/audio-analysis.js');
const Healer = require('../lib/healer.js');

function buildMockAnalysis(durationMs, pauses) {
  const hopMs = 50;
  const n = Math.floor(durationMs / hopMs);
  const rms = new Float32Array(n).fill(0.28);
  for (const p of pauses) {
    const s = Math.floor(p.startMs / hopMs);
    const e = Math.ceil(p.endMs / hopMs);
    for (let i = Math.max(0, s); i < Math.min(n, e); i++) rms[i] = p.amp != null ? p.amp : 0.008;
  }
  return Audio.analyzeEnvelope({ rms, hopMs, windowMs: 100, durationMs }, { minSilenceMs: 500 });
}

describe('healer', () => {
  it('plans Tier 1 (+/-5s) and Tier 2 (+/-15s) nudges for verified flagged manual slots only', () => {
    const durationMs = 600000;
    const analysis = buildMockAnalysis(durationMs, [
      { startMs: 62500, endMs: 63600 },   // +3s from flagged 60s -> Tier 1
      { startMs: 189000, endMs: 190200 }, // +9.6s from flagged 180s -> Tier 2
    ]);

    const snapshot = Slots.normalizeSnapshot({
      durationMs,
      renderData: [
        { placementTimeMs: 60000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 180000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
        // Never touched: pending_review, auto, unknown quality, or unhealable (no quiet break within 15s)
        { placementTimeMs: 240000, type: 'manual', manualMidrollQualityDisplayType: 'pending_review' },
        { placementTimeMs: 300000, type: 'auto', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 420000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
      ],
    });

    const plan = Healer.planHealFlaggedSlots(snapshot, analysis, { minGapSec: 30 });
    assert.equal(plan.ok, true);
    assert.equal(plan.stats.flagged, 3);
    assert.equal(plan.moves.length, 2);
    assert.equal(plan.unhealable.length, 1);

    assert.equal(plan.moves[0].fromMs, 60000);
    assert.equal(plan.moves[0].tier, 1);
    assert.ok(plan.moves[0].toMs >= 62600 && plan.moves[0].toMs <= 63500);

    assert.equal(plan.moves[1].fromMs, 180000);
    assert.equal(plan.moves[1].tier, 2);
    assert.ok(plan.moves[1].toMs >= 189100 && plan.moves[1].toMs <= 190100);

    assert.equal(plan.unhealable[0].fromMs, 420000);
  });

  it('respects maxMoves cap, existing slot spacing, and sponsor exclusion buffer', () => {
    const durationMs = 600000;
    const analysis = buildMockAnalysis(durationMs, [
      { startMs: 63000, endMs: 64200 },   // inside sponsor 1:00-1:30 (+35s buf) -> blocked!
      { startMs: 183000, endMs: 184200 }, // clean
      { startMs: 303000, endMs: 304200 }, // clean, but capped by maxMoves=1
    ]);

    const snapshot = Slots.normalizeSnapshot({
      durationMs,
      renderData: [
        { placementTimeMs: 60000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 180000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 300000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
      ],
    });

    const plan = Healer.planHealFlaggedSlots(snapshot, analysis, {
      minGapSec: 30,
      maxMoves: 1,
      sponsorStartSec: 60,
      sponsorEndSec: 90,
      sponsorBufferSec: 35,
    });

    assert.equal(plan.ok, true);
    assert.equal(plan.moves.length, 1);
    assert.equal(plan.moves[0].fromMs, 180000);
    assert.equal(plan.unhealable.length, 2);
  });

  it('heals densely packed 15s flagged slots without being blocked by 60s cleanup spacing', () => {
    const durationMs = 180000;
    const analysis = buildMockAnalysis(durationMs, [
      { startMs: 17200, endMs: 18200 },
      { startMs: 32400, endMs: 33400 },
      { startMs: 47200, endMs: 48200 },
    ]);

    const snapshot = Slots.normalizeSnapshot({
      durationMs,
      renderData: [
        { placementTimeMs: 15000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 30000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
        { placementTimeMs: 45000, type: 'manual', manualMidrollQualityDisplayType: 'warning' },
      ],
    });

    const plan = Healer.planHealFlaggedSlots(snapshot, analysis, {});
    assert.equal(plan.ok, true);
    assert.equal(plan.moves.length, 3);
    assert.equal(plan.unhealable.length, 0);
  });
});
