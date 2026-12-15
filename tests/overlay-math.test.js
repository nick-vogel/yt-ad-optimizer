'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const OverlayMath = require('../lib/overlay-math.js');
const Audio = require('../lib/audio-analysis.js');

describe('overlay-math', () => {
  it('aligns at 1x zoom when live playhead matches waveform affine transform', () => {
    const geo = {
      waveform: { x: 159, y: 580, width: 825, height: 48 },
      videoDurationMs: 541333,
      playheadPositionMs: 200000,
      playheadCenterX: 159 + (200000 / 541333) * 825 + 1.2,
    };
    const m = OverlayMath.computeOverlayMapping(geo);
    assert.equal(m.aligned, true);
    assert.ok(m.driftPx <= 2);
    assert.ok(Math.abs(m.timeToLocalX(541333) - 825) < 0.01);
  });

  it('hides overlay cleanly when zoomed/panned playhead drifts beyond tolerance', () => {
    // Grounded directly in Nick's live probe zoomed reading
    const geo = {
      waveform: { x: 159, y: 609.67, width: 825, height: 48 },
      videoDurationMs: 541333,
      playheadPositionMs: 91949,
      playheadCenterX: 159 + 394.66, // expected at 1x would be ~299, drift ~254px
    };
    const m = OverlayMath.computeOverlayMapping(geo);
    assert.equal(m.aligned, false);
    assert.equal(m.reason, 'zoomed_or_panned');
    assert.ok(m.driftPx > 100);
  });

  it('clusters dense markers within 12px on multi-hour timelines', () => {
    const mapping = OverlayMath.computeOverlayMapping({
      waveform: { x: 100, y: 500, width: 800, height: 48 },
      videoDurationMs: 12 * 3600 * 1000,
    });
    assert.equal(mapping.aligned, true);

    const clusters = OverlayMath.clusterMarkers([
      { id: '1', timeMs: 60000, kind: 'proposed' },
      { id: '2', timeMs: 120000, kind: 'proposed' },
      { id: '3', timeMs: 180000, kind: 'proposed' },
      { id: '4', timeMs: 6 * 3600 * 1000, kind: 'proposed' },
    ], mapping, 12);

    assert.equal(clusters.length, 2);
    assert.equal(clusters[0].items.length, 3);
    assert.equal(clusters[1].items.length, 1);
  });

  it('slices a 4-second zoomed waveform window around a target placement', () => {
    const durationMs = 60000;
    const rms = new Float32Array(1200).fill(0.25);
    for (let i = 590; i < 610; i++) rms[i] = 0.01;
    const analysis = Audio.analyzeEnvelope({ rms, hopMs: 50, windowMs: 100, durationMs }, { minSilenceMs: 500 });
    const slice = OverlayMath.sliceWaveformWindow(analysis, 30000, 2000);
    assert.equal(slice.ok, true);
    assert.equal(slice.startMs, 28000);
    assert.equal(slice.endMs, 32000);
    assert.ok(slice.points.length >= 75 && slice.points.length <= 85);
  });

  it('prefers inner waveformCanvas rect and hides when playhead is hidden off-viewport', () => {
    const aligned = OverlayMath.computeOverlayMapping({
      waveform: { x: 159, y: 580, width: 825, height: 48 },
      waveformCanvas: { x: 183, y: 580, width: 777, height: 48 },
      videoDurationMs: 541333,
      playheadPositionMs: 0,
      playheadCenterX: 183,
    });
    assert.equal(aligned.aligned, true);
    assert.equal(aligned.originX, 183);

    const hidden = OverlayMath.computeOverlayMapping({
      waveform: { x: 159, y: 580, width: 825, height: 48 },
      videoDurationMs: 541333,
      isPlayheadHiddenLeft: true,
    });
    assert.equal(hidden.aligned, false);
    assert.equal(hidden.reason, 'zoomed_or_panned');
  });
});
