(function (root) {
  'use strict';

  var MAX_ANCHOR_DRIFT_PX = 20;
  var CLUSTER_DISTANCE_PX = 12;

  // Pure coordinate mapping and anchor verification for the timeline overlay.
  // Prefers the inner rendered waveform <canvas> rect (removing Studio's outer padding)
  // and verifies alignment against Studio's live playhead position so zoomed/panned
  // timelines cleanly hide the overlay instead of drawing drifted pins.
  function computeOverlayMapping(geo) {
    if (!geo || !(geo.videoDurationMs > 0)) {
      return { aligned: false, reason: 'missing_geometry' };
    }
    var wf = (geo.waveformCanvas && geo.waveformCanvas.width > 40 && geo.waveformCanvas.height > 8)
      ? geo.waveformCanvas
      : geo.waveform;

    if (!wf || !(wf.width > 40) || !(wf.height > 8)) {
      return { aligned: false, reason: 'collapsed_waveform' };
    }

    if (geo.isPlayheadHiddenLeft || geo.isPlayheadHiddenRight) {
      return { aligned: false, reason: 'zoomed_or_panned', waveform: wf };
    }

    var pixelsPerMs = wf.width / geo.videoDurationMs;
    var originX = wf.x;

    // Independent anchor check:
    // 1. If we have playheadCenterX inside the waveform viewport, compare against 1x affine X.
    // 2. Otherwise fall back to timeline's playheadPositionPx vs 1x expected px (accounting
    //    for Studio's ~24px left offset at t=0 observed in live Studio probes).
    var driftPx = null;
    if (Number.isFinite(geo.playheadPositionMs)) {
      var expectedRelX = geo.playheadPositionMs * pixelsPerMs;
      if (Number.isFinite(geo.playheadCenterX) && geo.playheadCenterX >= wf.x - 32 && geo.playheadCenterX <= wf.x + wf.width + 32) {
        driftPx = Math.abs(geo.playheadCenterX - (originX + expectedRelX));
      } else if (Number.isFinite(geo.playheadPositionPx) && Number.isFinite(geo.timelineWidth) && geo.timelineWidth > 40) {
        // At 1x zoom Studio's playheadPositionPx has ~24px offset at t=0.
        var expectedPx = 24 + (geo.playheadPositionMs / geo.videoDurationMs) * Math.max(1, geo.timelineWidth - 48);
        driftPx = Math.abs(geo.playheadPositionPx - expectedPx);
      }

      if (driftPx !== null && driftPx > MAX_ANCHOR_DRIFT_PX) {
        return {
          aligned: false,
          reason: 'zoomed_or_panned',
          driftPx: Number(driftPx.toFixed(2)),
          waveform: wf,
        };
      }
    }

    return {
      aligned: true,
      originX: originX,
      pixelsPerMs: pixelsPerMs,
      waveform: wf,
      videoDurationMs: geo.videoDurationMs,
      driftPx: driftPx !== null ? Number(driftPx.toFixed(2)) : null,
      timeToLocalX: function (timeMs) {
        return timeMs * pixelsPerMs;
      },
    };
  }

  // Cluster marker pins that fall within clusterPx horizontally so multi-hour
  // videos remain legible and clickable.
  function clusterMarkers(markers, mapping, clusterPx) {
    if (!markers || !markers.length || !mapping || !mapping.aligned) return [];
    var minDist = clusterPx > 0 ? clusterPx : CLUSTER_DISTANCE_PX;
    var width = mapping.waveform.width;

    var positioned = [];
    for (var i = 0; i < markers.length; i++) {
      var m = markers[i];
      var x = mapping.timeToLocalX(m.timeMs);
      if (x < -4 || x > width + 4) continue;
      positioned.push({ x: Math.max(0, Math.min(width, x)), marker: m });
    }
    positioned.sort(function (a, b) { return a.x - b.x; });

    var clusters = [];
    for (var j = 0; j < positioned.length; j++) {
      var cur = positioned[j];
      var prev = clusters.length ? clusters[clusters.length - 1] : null;
      if (prev && (cur.x - prev.anchorX) < minDist && prev.kind === cur.marker.kind) {
        prev.items.push(cur.marker);
        prev.x = (prev.x * (prev.items.length - 1) + cur.x) / prev.items.length;
      } else {
        clusters.push({
          x: cur.x,
          anchorX: cur.x,
          kind: cur.marker.kind,
          items: [cur.marker],
        });
      }
    }
    return clusters;
  }

  // Extract a 4-second zoomed waveform slice centered around targetMs
  // for the inspector canvas.
  function sliceWaveformWindow(analysis, targetMs, halfWindowMs) {
    var half = halfWindowMs > 0 ? halfWindowMs : 2000;
    var startMs = Math.max(0, Math.round(targetMs - half));
    var endMs = Math.min(analysis && analysis.durationMs ? analysis.durationMs : targetMs + half, Math.round(targetMs + half));

    if (!analysis || !analysis.db || !analysis.db.length || !(analysis.hopMs > 0)) {
      return { ok: false, startMs: startMs, endMs: endMs, points: [] };
    }

    var hopMs = analysis.hopMs;
    var db = analysis.db;
    var thresholds = analysis.thresholds;
    var sIdx = Math.max(0, Math.floor(startMs / hopMs));
    var eIdx = Math.min(db.length - 1, Math.ceil(endMs / hopMs));

    var points = [];
    for (var i = sIdx; i <= eIdx; i++) {
      points.push({
        timeMs: Math.round((i + 0.5) * hopMs),
        db: db[i],
        thresholdDb: thresholds ? thresholds[i] : -36,
      });
    }

    return {
      ok: true,
      startMs: startMs,
      endMs: endMs,
      targetMs: targetMs,
      points: points,
    };
  }

  var api = {
    MAX_ANCHOR_DRIFT_PX: MAX_ANCHOR_DRIFT_PX,
    CLUSTER_DISTANCE_PX: CLUSTER_DISTANCE_PX,
    computeOverlayMapping: computeOverlayMapping,
    clusterMarkers: clusterMarkers,
    sliceWaveformWindow: sliceWaveformWindow,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollOverlayMath = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
