(function () {
  'use strict';

  // Versioned idempotency guard: if an older bridge was loaded, replace its
  // v2 listener cleanly without stacking duplicates.
  if (window.__ytAdoptBridgeV2Listener) {
    try { document.removeEventListener('ytadopt-request-v2', window.__ytAdoptBridgeV2Listener); } catch (_) {}
  }
  window.__ytAdoptBridgeLoaded = true;

  var PROTOCOL_VERSION = 2;
  var DEFAULT_WINDOW_MS = 100;
  var DEFAULT_HOP_MS = 50;
  // Yields every ~2,000 s of audio. A yield costs a timer wait of 4 ms or more, and a part has to stay
  // under 50 ms on a slow computer: this size did with the CPU slowed 20x in Chromium (#47).
  var CHUNK_HOPS = 40000;

  var envelopeCache = null; // { key, b64, maxRms, length, hopMs, windowMs, durationMs, sampleRate }

  function isVisibleElement(el) {
    if (!el || !el.isConnected) return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  // Prefer the visible/topmost panel (handles upload dialog stacked over an existing page).
  function findActivePanel() {
    var panels = document.querySelectorAll('ytve-ad-breaks-editor-options-panel');
    if (!panels.length) return null;
    for (var i = panels.length - 1; i >= 0; i--) {
      if (isVisibleElement(panels[i])) return panels[i];
    }
    return panels[panels.length - 1];
  }

  function findEditorRoot(panel) {
    if (!panel) return document;
    var root = panel.closest('ytve-video-editor, ytcp-uploads-dialog, tp-yt-paper-dialog');
    return root || document;
  }

  function queryInEditor(root, selector) {
    var el = root && root !== document ? root.querySelector(selector) : null;
    if (el) return el;
    var all = document.querySelectorAll(selector);
    if (!all.length) return null;
    for (var i = all.length - 1; i >= 0; i--) {
      if (isVisibleElement(all[i])) return all[i];
    }
    return all[all.length - 1];
  }

  function getScopedDurationMs(panel) {
    var root = findEditorRoot(panel);
    var timeline = queryInEditor(root, 'ytve-timeline');
    if (timeline && Number.isFinite(timeline.videoDurationMs) && timeline.videoDurationMs > 0) {
      return Math.round(timeline.videoDurationMs);
    }
    var waveform = queryInEditor(root, 'ytve-audio-waveform');
    if (waveform && Number.isFinite(waveform.audioDurationMs) && waveform.audioDurationMs > 0) {
      return Math.round(waveform.audioDurationMs);
    }
    var fi = queryInEditor(root, 'ytve-framestamp-input');
    if (fi && (fi.durationMs || fi.maxMs)) {
      return Math.round(fi.durationMs || fi.maxMs);
    }
    var markers = queryInEditor(root, 'ytve-timeline-markers');
    if (markers) {
      var m = markers.durationMs || markers.maxMs || markers.endMs || 0;
      if (m > 0) return Math.round(m);
    }
    var video = queryInEditor(root, 'video');
    if (video && isFinite(video.duration) && video.duration > 0) {
      return Math.round(video.duration * 1000);
    }
    return 0;
  }

  function getScopedFps(panel) {
    var root = findEditorRoot(panel);
    var els = [
      queryInEditor(root, 'ytve-framestamp-input'),
      queryInEditor(root, 'ytve-timeline'),
      queryInEditor(root, 'ytve-timeline-markers'),
    ];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el) continue;
      var raw = el.fps || el.framesPerSecond || el.frameRate;
      if (Number.isFinite(raw) && raw >= 10 && raw <= 240) {
        return raw;
      }
    }
    return null;
  }

  function readSnapshot(panel) {
    if (!panel) {
      return { panelFound: false, durationMs: 0, fps: null, renderData: null, adBreaks: null };
    }
    var durationMs = getScopedDurationMs(panel);
    var fps = getScopedFps(panel);
    var renderData = null;
    if (Array.isArray(panel.adBreaksRenderData)) {
      renderData = [];
      for (var i = 0; i < panel.adBreaksRenderData.length; i++) {
        var r = panel.adBreaksRenderData[i];
        if (!r || !Number.isFinite(r.placementTimeMs)) continue;
        renderData.push({
          placementTimeMs: Math.round(r.placementTimeMs),
          type: typeof r.type === 'string' ? r.type : '',
          manualMidrollQualityDisplayType: typeof r.manualMidrollQualityDisplayType === 'string'
            ? r.manualMidrollQualityDisplayType
            : '',
        });
      }
    }

    var adBreaks = null;
    if (Array.isArray(panel.adBreaks)) {
      adBreaks = [];
      for (var j = 0; j < panel.adBreaks.length; j++) {
        var ab = panel.adBreaks[j];
        if (!ab || !Number.isFinite(ab.placementTimeMs)) continue;
        adBreaks.push({
          placementTimeMs: Math.round(ab.placementTimeMs),
          type: typeof ab.type === 'string' ? ab.type : '',
        });
      }
    }

    return {
      panelFound: true,
      durationMs: durationMs,
      fps: fps,
      renderData: renderData,
      adBreaks: adBreaks,
      autoMidrollEnabled: typeof panel.autoMidrollEnabled === 'boolean' ? panel.autoMidrollEnabled : null,
      shouldDisableAdBreaksEditor: !!panel.shouldDisableAdBreaksEditor,
    };
  }

  function readCapabilities(panel) {
    var root = findEditorRoot(panel);
    var wf = queryInEditor(root, 'ytve-audio-waveform');
    var wfData = wf && wf.audioWaveformData;
    var markers = queryInEditor(root, 'ytve-timeline-markers');
    return {
      panelFound: !!panel,
      durationMs: getScopedDurationMs(panel),
      editorDisabled: !!(panel && panel.shouldDisableAdBreaksEditor),
      autoMidrollEnabled: panel && typeof panel.autoMidrollEnabled === 'boolean' ? panel.autoMidrollEnabled : null,
      hasRenderData: !!(panel && Array.isArray(panel.adBreaksRenderData)),
      hasSeekApi: !!(markers && typeof markers.setPlayheadMs === 'function'),
      waveformReady: !!(wfData && wfData.length > 0),
      sampleCount: wfData ? wfData.length : 0,
    };
  }

  function readGeometry(panel) {
    var root = findEditorRoot(panel);
    var timeline = queryInEditor(root, 'ytve-timeline');
    var waveform = queryInEditor(root, 'ytve-audio-waveform');
    var wfCanvas = null;
    if (waveform) {
      wfCanvas = waveform.querySelector('canvas') ||
        (waveform.shadowRoot && waveform.shadowRoot.querySelector('canvas')) ||
        null;
    }
    var filmstrip = queryInEditor(root, 'ytve-thumbnails, ytve-filmstrip, ytve-video-thumbnails, .thumbnails-container');
    var markers = queryInEditor(root, 'ytve-timeline-markers');
    var playheadEl = (markers && markers.playhead && markers.playhead.getBoundingClientRect ? markers.playhead : null) ||
      queryInEditor(root, 'ytve-playhead#playhead') ||
      queryInEditor(root, 'ytve-playhead');

    // Detect Studio zoom accurately even at t = 0 before scrolling:
    // 1. Studio's zoom-out (-) button is disabled at 1x zoom and enables the instant you zoom in.
    // 2. Check the slider sitting right next to zoom-out/zoom-in controls.
    // 3. Check if any track container inside ytve-timeline became horizontally scrollable.
    var isZoomed = null;
    var zoomOutBtn = queryInEditor(
      root,
      '[id*="zoom-out" i], [test-id*="zoom-out" i], [aria-label*="zoom out" i], ytcp-icon-button[icon*="zoom_out"]'
    );
    if (zoomOutBtn) {
      var zoomOutDisabled = zoomOutBtn.disabled === true ||
        zoomOutBtn.hasAttribute('disabled') ||
        zoomOutBtn.getAttribute('aria-disabled') === 'true';
      isZoomed = !zoomOutDisabled;

      // Double-check the slider directly adjacent to the zoom-out button if present.
      if (!isZoomed && zoomOutBtn.parentElement) {
        var adjSlider = zoomOutBtn.parentElement.querySelector('tp-yt-paper-slider, paper-slider, input[type="range"]');
        if (adjSlider && adjSlider.min !== undefined && adjSlider.min !== null && adjSlider.min !== '') {
          var av = Number(adjSlider.value);
          var am = Number(adjSlider.min);
          if (Number.isFinite(av) && Number.isFinite(am) && av > am) isZoomed = true;
        }
      }
    } else {
      var zoomSlider = queryInEditor(root, 'ytve-zoom-slider tp-yt-paper-slider, ytve-zoom-slider paper-slider, [id*="zoom"] tp-yt-paper-slider, [aria-label*="zoom" i]');
      if (zoomSlider && zoomSlider.min !== undefined && zoomSlider.min !== null && zoomSlider.min !== '') {
        var zVal = Number(zoomSlider.value);
        var zMin = Number(zoomSlider.min);
        if (Number.isFinite(zVal) && Number.isFinite(zMin)) {
          isZoomed = zVal > zMin;
        }
      }
    }

    // Fallback/confirmation: if any scrollable container inside ytve-timeline overflows horizontally, we are zoomed.
    if (!isZoomed && timeline) {
      var scrollables = timeline.querySelectorAll('[id*="scroll"], [class*="scroll"], #container, #timeline-container');
      for (var si = 0; si < scrollables.length; si++) {
        var sc = scrollables[si];
        if (sc.clientWidth > 100 && sc.scrollWidth > sc.clientWidth + 12) {
          isZoomed = true;
          break;
        }
      }
      if (!isZoomed && waveform && waveform.parentElement &&
          waveform.parentElement.clientWidth > 100 &&
          waveform.parentElement.scrollWidth > waveform.parentElement.clientWidth + 12) {
        isZoomed = true;
      }
    }

    function rectOf(el) {
      if (!el) return null;
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }
    var playheadRect = rectOf(playheadEl);
    // Only trust playheadRect when it is the narrow playhead handle/line (not a full-width track wrapper).
    var playheadCenterX = (playheadRect && playheadRect.width > 0 && playheadRect.width <= 32)
      ? (playheadRect.x + playheadRect.width / 2)
      : null;

    return {
      timeline: rectOf(timeline),
      waveform: rectOf(waveform),
      waveformCanvas: rectOf(wfCanvas),
      filmstrip: rectOf(filmstrip),
      playheadCenterX: playheadCenterX,
      isZoomed: isZoomed,
      isPlayheadHiddenLeft: !!(timeline && timeline.isPlayheadHiddenLeft),
      isPlayheadHiddenRight: !!(timeline && timeline.isPlayheadHiddenRight),
      timelineWidth: timeline && Number.isFinite(timeline.timelineWidth) ? timeline.timelineWidth : null,
      videoDurationMs: timeline && Number.isFinite(timeline.videoDurationMs) ? timeline.videoDurationMs : getScopedDurationMs(panel),
      playheadPositionMs: timeline && Number.isFinite(timeline.playheadPositionMs) ? timeline.playheadPositionMs : null,
      playheadPositionPx: timeline && Number.isFinite(timeline.playheadPositionPx) ? timeline.playheadPositionPx : null,
      headerHeight: timeline && Number.isFinite(timeline.headerHeight) ? timeline.headerHeight : null,
      waveformWidthPx: waveform && Number.isFinite(waveform.widthPx) ? waveform.widthPx : null,
    };
  }

  function encodeRmsBase64(rms) {
    var maxRms = 0;
    for (var i = 0; i < rms.length; i++) {
      if (rms[i] > maxRms) maxRms = rms[i];
    }
    var bytes = new Uint8Array(rms.length * 2);
    if (maxRms > 0) {
      var scale = 65535 / maxRms;
      for (var j = 0; j < rms.length; j++) {
        var q = Math.round(rms[j] * scale);
        if (q < 0) q = 0;
        else if (q > 65535) q = 65535;
        bytes[j * 2] = q & 0xff;
        bytes[j * 2 + 1] = (q >> 8) & 0xff;
      }
    }
    var chunks = [];
    var step = 0x8000;
    for (var k = 0; k < bytes.length; k += step) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(k, Math.min(k + step, bytes.length))));
    }
    return { b64: btoa(chunks.join('')), maxRms: maxRms, length: rms.length };
  }

  function waveformKey(data, durationMs, windowMs, hopMs) {
    var n = data.length;
    var mid = n >> 1;
    return [
      n,
      durationMs,
      windowMs,
      hopMs,
      data[0],
      data[Math.min(1, n - 1)],
      data[mid],
      data[n - 1],
    ].join(':');
  }

  function computeEnvelopeChunked(data, durationMs, windowMs, hopMs, onDone) {
    var key;
    try {
      key = waveformKey(data, durationMs, windowMs, hopMs);
    } catch (err) {
      onDone(err);
      return;
    }
    if (envelopeCache && envelopeCache.key === key) {
      onDone(null, envelopeCache);
      return;
    }

    var nSamples = data.length;
    var sampleRate = (1000 * nSamples) / durationMs;
    var numHops = Math.max(1, Math.floor(durationMs / hopMs));
    var rms = new Float32Array(numHops);
    var cursor = 0;

    function processChunk() {
      try {
        var end = Math.min(numHops, cursor + CHUNK_HOPS);
        for (var i = cursor; i < end; i++) {
          var centerMs = (i + 0.5) * hopMs;
          var startMs = Math.max(0, centerMs - windowMs / 2);
          var endMs = Math.min(durationMs, centerMs + windowMs / 2);
          var sIdx = Math.floor((startMs / durationMs) * nSamples);
          var eIdx = Math.ceil((endMs / durationMs) * nSamples);
          if (eIdx <= sIdx) eIdx = Math.min(nSamples, sIdx + 1);

          var sumSq = 0;
          var count = 0;
          for (var j = sIdx; j < eIdx; j++) {
            var v = data[j];
            if (Number.isFinite(v)) {
              sumSq += v * v;
              count++;
            }
          }
          rms[i] = count > 0 ? Math.sqrt(sumSq / count) : 0;
        }
        cursor = end;
        if (cursor < numHops) {
          setTimeout(processChunk, 0);
          return;
        }
        var encoded = encodeRmsBase64(rms);
        envelopeCache = {
          key: key,
          b64: encoded.b64,
          maxRms: encoded.maxRms,
          length: encoded.length,
          hopMs: hopMs,
          windowMs: windowMs,
          durationMs: durationMs,
          sampleRate: sampleRate,
        };
        onDone(null, envelopeCache);
      } catch (err) {
        onDone(err);
      }
    }

    processChunk();
  }

  function handleEnvelope(payload, done) {
    var windowMs = payload && payload.windowMs > 0 ? payload.windowMs : DEFAULT_WINDOW_MS;
    var hopMs = payload && payload.hopMs > 0 ? payload.hopMs : DEFAULT_HOP_MS;
    var attempts = 0;
    var MAX_ATTEMPTS = 36;
    var MAX_WAIT_MS = 3500;
    var RETRY_MS = 100;
    var startedAt = Date.now();

    function attempt() {
      var panel = findActivePanel();
      var root = findEditorRoot(panel);
      var wf = queryInEditor(root, 'ytve-audio-waveform');
      var data = wf && wf.audioWaveformData;
      var durationMs = getScopedDurationMs(panel);

      if (!data || !data.length || !(durationMs > 0)) {
        if (++attempts < MAX_ATTEMPTS && (Date.now() - startedAt) < MAX_WAIT_MS) {
          setTimeout(attempt, RETRY_MS);
          return;
        }
        if (!(durationMs > 0)) {
          done(false, 'Could not determine video duration');
        } else {
          done(false, 'Audio waveform still loading. Wait a few seconds after opening the editor, then try again.');
        }
        return;
      }

      computeEnvelopeChunked(data, durationMs, windowMs, hopMs, function (err, env) {
        if (err) {
          done(false, (err && err.message) || 'Envelope computation failed', { unreadable: true });
          return;
        }
        done(true, 'ok', env);
      });
    }

    attempt();
  }

  function handleSeek(payload, done) {
    var ms = payload && Number.isFinite(payload.ms) ? Math.max(0, Math.round(payload.ms)) : NaN;
    if (!Number.isFinite(ms)) {
      done(false, 'Invalid seek timestamp');
      return;
    }
    var panel = findActivePanel();
    var root = findEditorRoot(panel);
    var markers = queryInEditor(root, 'ytve-timeline-markers');
    if (!markers || typeof markers.setPlayheadMs !== 'function') {
      done(false, 'setPlayheadMs not found');
      return;
    }
    markers.setPlayheadMs(ms);
    var actual = null;
    try {
      if (Number.isFinite(markers.playheadPositionMs)) actual = Math.round(markers.playheadPositionMs);
    } catch (_) {}
    done(true, 'setPlayheadMs', { playheadMs: actual });
  }

  function sendResponse(req, success, info, data) {
    var payload = JSON.stringify({
      version: PROTOCOL_VERSION,
      sessionId: req.sessionId,
      requestId: req.requestId,
      operation: req.operation,
      success: !!success,
      info: info || '',
      data: data === undefined ? null : data,
    });
    document.dispatchEvent(new CustomEvent('ytadopt-response-v2', { detail: payload }));
  }

  function onRequest(e) {
    var req;
    try {
      req = typeof e.detail === 'string' ? JSON.parse(e.detail) : e.detail;
    } catch (_) {
      return;
    }
    if (!req || req.version !== PROTOCOL_VERSION || !req.requestId || !req.operation) return;

    var responded = false;
    function done(success, info, data) {
      if (responded) return;
      responded = true;
      try { sendResponse(req, success, info, data); } catch (_) {}
    }

    try {
      var panel = findActivePanel();
      if (req.operation === 'capabilities') {
        done(true, 'ok', readCapabilities(panel));
      } else if (req.operation === 'snapshot') {
        done(true, 'ok', readSnapshot(panel));
      } else if (req.operation === 'geometry') {
        done(true, 'ok', readGeometry(panel));
      } else if (req.operation === 'envelope') {
        handleEnvelope(req.payload, done);
      } else if (req.operation === 'seek') {
        handleSeek(req.payload, done);
      } else {
        done(false, 'Unknown operation: ' + req.operation);
      }
    } catch (err) {
      done(false, (err && err.message) || 'Bridge error');
    }
  }

  window.__ytAdoptBridgeV2Listener = onRequest;
  document.addEventListener('ytadopt-request-v2', onRequest);
})();
