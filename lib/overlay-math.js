(function (root) {
  'use strict';

  var MAX_ANCHOR_DRIFT_PX = 3;
  var CLUSTER_DISTANCE_PX = 12;

  // Pure coordinate mapping and anchor verification for the timeline overlay.
  // Uses measured viewport rects (waveform rect + actual playhead line center X)
  // so Studio track-header offsets and CSS padding are never guessed.
  function computeOverlayMapping(geo) {
    if (!geo || !geo.waveform || !(geo.videoDurationMs > 0)) {
      return { aligned: false, reason: 'missing_geometry' };
    }
    var wf = geo.waveform;
    if (!(wf.width > 40) || !(wf.height > 8)) {
      return { aligned: false, reason: 'collapsed_waveform' };
    }

    var pixelsPerMs = wf.width / geo.videoDurationMs;
    var originX = wf.x;

    // Independent anchor verification against the live playhead element rect.
    var driftPx = null;
    if (Number.isFinite(geo.playheadCenterX) && Number.isFinite(geo.playheadPositionMs)) {
      var expectedX = originX + geo.playheadPositionMs * pixelsPerMs;
      driftPx = Math.abs(geo.playheadCenterX - expectedX);
      if (driftPx > MAX_ANCHOR_DRIFT_PX) {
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
