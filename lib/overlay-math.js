(function (root) {
  'use strict';

  var MAX_ANCHOR_DRIFT_PX = 20;
  var CLUSTER_DISTANCE_PX = 12;
  var STUDIO_DEFAULT_INSET_PX = 24;

  // Pure coordinate mapping and anchor verification for the timeline overlay.
  // Accounts for Studio's 24px horizontal track inset (observed at t=0 where
  // playheadPositionPx === 24) and checks Studio's zoom slider + playhead anchor
  // so 1x zoom stays aligned while zoomed/panned timelines cleanly hide the overlay.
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

    if (geo.isZoomed === true || geo.isPlayheadHiddenLeft || geo.isPlayheadHiddenRight) {
      return { aligned: false, reason: 'zoomed_or_panned', waveform: wf };
    }

    // Determine exact horizontal content box [originX, originX + spanWidth] inside waveform.
    var originX;
    var spanWidth;

    if (geo.filmstrip && geo.filmstrip.width > 40 && geo.filmstrip.x >= wf.x - 4 && geo.filmstrip.x + geo.filmstrip.width <= wf.x + wf.width + 4) {
      originX = geo.filmstrip.x;
      spanWidth = geo.filmstrip.width;
    } else {
      var leftInset = STUDIO_DEFAULT_INSET_PX;
      if (geo.playheadPositionMs === 0 && Number.isFinite(geo.playheadCenterX)) {
        var measured = geo.playheadCenterX - wf.x;
        if (measured >= 0 && measured <= 48) leftInset = measured;
      }
      var rightInset = Math.min(leftInset, 16);
      originX = wf.x + leftInset;
      spanWidth = Math.max(40, wf.width - leftInset - rightInset);
    }

    var pixelsPerMs = spanWidth / geo.videoDurationMs;

    // Independent anchor check when zoom slider state is unavailable (or as secondary guard).
    var driftPx = null;
    if (Number.isFinite(geo.playheadPositionMs)) {
      var expectedX = originX + geo.playheadPositionMs * pixelsPerMs;
      if (Number.isFinite(geo.playheadCenterX) && geo.playheadCenterX >= wf.x - 16 && geo.playheadCenterX <= wf.x + wf.width + 16) {
        driftPx = Math.abs(geo.playheadCenterX - expectedX);
      } else if (Number.isFinite(geo.playheadPositionPx) && Number.isFinite(geo.timelineWidth) && geo.timelineWidth > 48) {
        var expectedPx = STUDIO_DEFAULT_INSET_PX + (geo.playheadPositionMs / geo.videoDurationMs) * (geo.timelineWidth - STUDIO_DEFAULT_INSET_PX - 16);
        driftPx = Math.abs(geo.playheadPositionPx - expectedPx);
      }

      if (geo.isZoomed !== false && driftPx !== null && driftPx > MAX_ANCHOR_DRIFT_PX) {
        return {
          aligned: false,
          reason: 'zoomed_or_panned',
          driftPx: Number(driftPx.toFixed(2)),
          waveform: wf,
        };
      }
    }

    // Return aligned box positioned right over the active [0, durationMs] span.
    var alignedRect = {
      x: originX,
      y: wf.y,
      width: spanWidth,
      height: wf.height,
    };

    return {
      aligned: true,
      originX: originX,
      pixelsPerMs: pixelsPerMs,
      waveform: alignedRect,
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
