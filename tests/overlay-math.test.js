'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const OverlayMath = require('../lib/overlay-math.js');
const Audio = require('../lib/audio-analysis.js');

describe('overlay-math', () => {
  it('aligns at 1x zoom with Studio 24px left track inset at t=0', () => {
    // Matches the exact screenshot geometry: waveform.x=159, playhead at 159+24=183 at 0:00:00
    const geo = {
      waveform: { x: 159, y: 580, width: 825, height: 48 },
      videoDurationMs: 541333,
      playheadPositionMs: 0,
      playheadCenterX: 183,
      isZoomed: false,
    };
    const m = OverlayMath.computeOverlayMapping(geo);
    assert.equal(m.aligned, true);
    assert.equal(m.originX, 183);
    assert.equal(m.driftPx, 0);
  });

  it('hides overlay cleanly when zoom slider is above min or zoomed playhead drifts', () => {
    const bySlider = OverlayMath.computeOverlayMapping({
      waveform: { x: 159, y: 609.67, width: 825, height: 48 },
      videoDurationMs: 541333,
      isZoomed: true,
    });
    assert.equal(bySlider.aligned, false);
    assert.equal(bySlider.reason, 'zoomed_or_panned');

    // Fallback when zoom slider is absent: zoomed playhead drifts >20px
    const byDrift = OverlayMath.computeOverlayMapping({
      waveform: { x: 159, y: 609.67, width: 825, height: 48 },
      videoDurationMs: 541333,
      playheadPositionMs: 91949,
      playheadCenterX: 159 + 394.66,
      isZoomed: null,
    });
    assert.equal(byDrift.aligned, false);
    assert.equal(byDrift.reason, 'zoomed_or_panned');
    assert.ok(byDrift.driftPx > 100);
  });

  it('clusters dense markers within 12px on multi-hour timelines', () => {
    const mapping = OverlayMath.computeOverlayMapping({
      waveform: { x: 100, y: 500, width: 840, height: 48 },
      videoDurationMs: 12 * 3600 * 1000,
      isZoomed: false,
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

  it('locks to filmstrip bounds when available and hides when playhead is off-viewport', () => {
    const aligned = OverlayMath.computeOverlayMapping({
      waveform: { x: 159, y: 580, width: 825, height: 48 },
      filmstrip: { x: 183, y: 530, width: 785, height: 40 },
      videoDurationMs: 541333,
      playheadPositionMs: 0,
      playheadCenterX: 183,
      isZoomed: false,
    });
    assert.equal(aligned.aligned, true);
    assert.equal(aligned.originX, 183);
    assert.equal(aligned.waveform.width, 785);

    const hidden = OverlayMath.computeOverlayMapping({
      waveform: { x: 159, y: 580, width: 825, height: 48 },
      videoDurationMs: 541333,
      isPlayheadHiddenLeft: true,
    });
    assert.equal(hidden.aligned, false);
    assert.equal(hidden.reason, 'zoomed_or_panned');
  });
});
