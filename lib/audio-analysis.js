(function (root) {
  'use strict';

  var DEFAULT_WINDOW_MS = 100;
  var DEFAULT_HOP_MS = 50;
  var MIN_RMS_RATIO = 1e-5; // -100 dB floor relative to reference

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // Exact sample-index RMS envelope with ~100ms window and ~50ms hop.
  // Works on signed raw samples at any sampling rate (e.g. 64/s or 105/s).
  function computeRmsEnvelope(samples, durationMs, opts) {
    opts = opts || {};
    var windowMs = opts.windowMs > 0 ? opts.windowMs : DEFAULT_WINDOW_MS;
    var hopMs = opts.hopMs > 0 ? opts.hopMs : DEFAULT_HOP_MS;

    if (!samples || !samples.length || !(durationMs > 0)) {
      return { rms: new Float32Array(0), hopMs: hopMs, windowMs: windowMs, durationMs: durationMs || 0, sampleRate: 0 };
    }

    var nSamples = samples.length;
    var sampleRate = (1000 * nSamples) / durationMs;
    var numHops = Math.max(1, Math.floor(durationMs / hopMs));
    var rms = new Float32Array(numHops);

    for (var i = 0; i < numHops; i++) {
      var centerMs = (i + 0.5) * hopMs;
      var startMs = Math.max(0, centerMs - windowMs / 2);
      var endMs = Math.min(durationMs, centerMs + windowMs / 2);
      var sIdx = Math.floor((startMs / durationMs) * nSamples);
      var eIdx = Math.ceil((endMs / durationMs) * nSamples);
      if (eIdx <= sIdx) eIdx = Math.min(nSamples, sIdx + 1);

      var sumSq = 0;
      var count = 0;
      for (var j = sIdx; j < eIdx; j++) {
        var v = samples[j];
        if (Number.isFinite(v)) {
          sumSq += v * v;
          count++;
        }
      }
      rms[i] = count > 0 ? Math.sqrt(sumSq / count) : 0;
    }

    return {
      rms: rms,
      hopMs: hopMs,
      windowMs: windowMs,
      durationMs: durationMs,
      sampleRate: sampleRate,
    };
  }

  function percentileFromSorted(sorted, p) {
    if (!sorted.length) return 0;
    var idx = clamp(Math.floor((p / 100) * (sorted.length - 1)), 0, sorted.length - 1);
    return sorted[idx];
  }

  function percentile(arr, p) {
    if (!arr || !arr.length) return 0;
    var copy = Float64Array.from(arr);
    copy.sort();
    return percentileFromSorted(copy, p);
  }

  // Fast histogram-based rolling quantile over dB values in [-100, 0] (0.5 dB bins).
  // Runs in O(N) even for 12-hour recordings (~864,000 hops at 50ms).
  var DB_MIN = -100;
  var DB_MAX = 0;
  var DB_BINS = 201; // 0.5 dB resolution

  function dbToBin(db) {
    var clamped = clamp(db, DB_MIN, DB_MAX);
    return Math.round((clamped - DB_MIN) * 2);
  }

  function binToDb(bin) {
    return DB_MIN + bin * 0.5;
  }

  function histogramQuantile(hist, total, p) {
    if (total <= 0) return DB_MIN;
    var target = Math.max(1, Math.ceil((p / 100) * total));
    var acc = 0;
    for (var b = 0; b < DB_BINS; b++) {
      acc += hist[b];
      if (acc >= target) return binToDb(b);
    }
    return DB_MAX;
  }

  // histogramQuantile() for a sliding window. Neighboring windows share nearly all their hops, so it
  // walks from the bin it found last time. q.below is the number of hops in the bins under q.bin.
  function slidingQuantile(q, hist, total, p) {
    var target = Math.max(1, Math.ceil((p / 100) * total));
    while (q.below >= target) {
      q.bin--;
      q.below -= hist[q.bin];
    }
    while (q.bin < DB_BINS - 1 && q.below + hist[q.bin] < target) {
      q.below += hist[q.bin];
      q.bin++;
    }
    return binToDb(q.bin);
  }

  function median3(a, b, c) {
    if (a > b) {
      if (b > c) return b;
      return a > c ? c : a;
    }
    if (a > c) return a;
    return b > c ? c : b;
  }

  // Adaptive relative-dB local-contrast silence detector.
  // Immune to single loud spikes, handles prolonged silences via wide-context fallback,
  // and explicitly rejects flat/all-zero unprocessed waveforms.
  function analyzeEnvelope(envelope, opts) {
    opts = opts || {};
    var minSilenceMs = opts.minSilenceMs > 0 ? opts.minSilenceMs : 750;
    var minContrastDb = opts.minContrastDb > 0 ? opts.minContrastDb : 12;
    var localWindowMs = opts.localWindowMs > 0 ? opts.localWindowMs : 30000;
    var bridgeMaxMs = opts.bridgeMaxMs >= 0 ? opts.bridgeMaxMs : 100;
    var exitHysteresisDb = opts.exitHysteresisDb >= 0 ? opts.exitHysteresisDb : 3;

    var rms = envelope && envelope.rms ? envelope.rms : [];
    var hopMs = envelope && envelope.hopMs > 0 ? envelope.hopMs : DEFAULT_HOP_MS;
    var durationMs = envelope && envelope.durationMs > 0 ? envelope.durationMs : rms.length * hopMs;
    var n = rms.length;

    if (n === 0 || !(durationMs > 0)) {
      return { ok: false, reason: 'empty_waveform', runs: [], db: new Float32Array(0), thresholds: new Float32Array(0), hopMs: hopMs, durationMs: durationMs };
    }

    // Step B: Robust reference normalization R = P95(RMS).
    // If P95 is zero (very sparse recording with >95% silence), fall back to positive values.
    var sortedRms = Float64Array.from(rms);
    sortedRms.sort();
    var p50 = percentileFromSorted(sortedRms, 50);
    var ref = percentileFromSorted(sortedRms, 95);
    var p99 = percentileFromSorted(sortedRms, 99);
    var maxRms = sortedRms[n - 1];
    var minRms = sortedRms[0];

    if (!(maxRms > 0)) {
      return { ok: false, reason: 'flat_zero_waveform', runs: [], db: new Float32Array(0), thresholds: new Float32Array(0), hopMs: hopMs, durationMs: durationMs };
    }

    if (!(ref > 0)) {
      // Sparse recording with >95% true zeros: use P95 of positive windows.
      var positives = [];
      for (var pi = 0; pi < n; pi++) {
        if (sortedRms[pi] > 0) positives.push(sortedRms[pi]);
      }
      ref = positives.length ? positives[clamp(Math.floor(0.95 * (positives.length - 1)), 0, positives.length - 1)] : maxRms;
    } else if (p50 > 0 && ref / p50 < 2 && p99 / ref >= 4) {
      // Sparse recording with >95% non-zero room tone: active speech lives above P95.
      ref = p99;
    }

    // Check for essentially constant/flat non-zero waveform (no dynamic range).
    var globalRangeDb = 20 * Math.log10(Math.max(maxRms, MIN_RMS_RATIO) / Math.max(minRms, maxRms * MIN_RMS_RATIO));
    if (globalRangeDb < 3) {
      return { ok: false, reason: 'flat_constant_waveform', runs: [], db: new Float32Array(0), thresholds: new Float32Array(0), hopMs: hopMs, durationMs: durationMs };
    }

    var rawDb = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var ratio = rms[i] / ref;
      rawDb[i] = 20 * Math.log10(ratio > MIN_RMS_RATIO ? ratio : MIN_RMS_RATIO);
    }

    // 3-window median filter to suppress isolated single-hop glitches.
    var db = new Float32Array(n);
    for (var m = 0; m < n; m++) {
      var prev = m > 0 ? rawDb[m - 1] : rawDb[m];
      var next = m + 1 < n ? rawDb[m + 1] : rawDb[m];
      db[m] = median3(prev, rawDb[m], next);
    }

    // Compute global fallback stats for prolonged quiet stretches where local contrast collapses.
    var globalHist = new Int32Array(DB_BINS);
    for (var gi = 0; gi < n; gi++) globalHist[dbToBin(db[gi])]++;
    var globalFloor = histogramQuantile(globalHist, n, 10);
    var globalActive = histogramQuantile(globalHist, n, 85);
    if (globalActive - globalFloor < 6) {
      // Check P98 vs P05 for sparse audio with very few active windows.
      globalActive = histogramQuantile(globalHist, n, 98);
      globalFloor = histogramQuantile(globalHist, n, 5);
    }
    var globalThreshold = clamp(Math.min(globalFloor + 6, globalActive - minContrastDb), -60, -18);

    // Step C: Rolling 30-second local histogram for F = P10(E), S = P80(E).
    var halfWin = Math.max(1, Math.round((localWindowMs / 2) / hopMs));
    var hist = new Int32Array(DB_BINS);
    var histCount = 0;
    var left = 0;
    var right = -1;
    var floorAt = { bin: 0, below: 0 };
    var speechAt = { bin: 0, below: 0 };

    function countHop(bin, change) {
      hist[bin] += change;
      histCount += change;
      if (bin < floorAt.bin) floorAt.below += change;
      if (bin < speechAt.bin) speechAt.below += change;
    }

    var thresholds = new Float32Array(n);
    var quietFlags = new Uint8Array(n);

    for (var idx = 0; idx < n; idx++) {
      var wantLeft = Math.max(0, idx - halfWin);
      var wantRight = Math.min(n - 1, idx + halfWin);

      while (right < wantRight) {
        right++;
        countHop(dbToBin(db[right]), 1);
      }
      while (left < wantLeft) {
        countHop(dbToBin(db[left]), -1);
        left++;
      }

      var localF = slidingQuantile(floorAt, hist, histCount, 10);
      var localS = slidingQuantile(speechAt, hist, histCount, 80);
      var localContrast = localS - localF;

      var thresh;
      if (localContrast >= minContrastDb) {
        thresh = clamp(Math.min(localF + 6, localS - minContrastDb), -60, -18);
      } else {
        // Local window collapsed: either prolonged quiet or continuous loudness.
        // Fall back to global active context so long quiet regions are preserved
        // while continuous loud speech is never marked quiet.
        thresh = globalThreshold;
      }

      thresholds[idx] = thresh;
      quietFlags[idx] = db[idx] <= thresh ? 1 : 0;
    }

    // Step D: Stabilize quiet runs (2-window entry, 3 dB hysteresis exit, <=100ms spike bridging).
    var bridgeMaxHops = Math.floor(bridgeMaxMs / hopMs);
    var stateQuiet = new Uint8Array(n);
    var inQuiet = false;
    var k = 0;
    while (k < n) {
      if (!inQuiet) {
        // Require 2 consecutive quiet windows to enter a run (or 1 if n === 1).
        if (quietFlags[k] === 1 && (k + 1 >= n || quietFlags[k + 1] === 1)) {
          inQuiet = true;
          stateQuiet[k] = 1;
        }
        k++;
      } else {
        var exitThresh = thresholds[k] + exitHysteresisDb;
        if (db[k] <= exitThresh) {
          stateQuiet[k] = 1;
          k++;
        } else {
          // Check whether this is a brief <=100ms near-threshold blip we should bridge.
          var blipEnd = k;
          while (
            blipEnd < n &&
            blipEnd - k < bridgeMaxHops &&
            db[blipEnd] > thresholds[blipEnd] + exitHysteresisDb &&
            db[blipEnd] <= thresholds[blipEnd] + exitHysteresisDb + 4
          ) {
            blipEnd++;
          }
          if (blipEnd > k && blipEnd < n && db[blipEnd] <= thresholds[blipEnd]) {
            for (var b = k; b < blipEnd; b++) stateQuiet[b] = 1;
            k = blipEnd;
          } else {
            inQuiet = false;
            k++;
          }
        }
      }
    }

    var minHops = Math.max(1, Math.ceil(minSilenceMs / hopMs));
    var runs = [];
    var runStart = -1;
    for (var r = 0; r <= n; r++) {
      var isQ = r < n && stateQuiet[r] === 1;
      if (isQ && runStart === -1) {
        runStart = r;
      } else if (!isQ && runStart !== -1) {
        var runLen = r - runStart;
        if (runLen >= minHops) {
          var startMs = Math.round(runStart * hopMs);
          var endMs = Math.min(durationMs, Math.round(r * hopMs));
          if (endMs - startMs >= minSilenceMs) {
            runs.push({
              startIdx: runStart,
              endIdx: r,
              startMs: startMs,
              endMs: endMs,
              durationMs: endMs - startMs,
            });
          }
        }
        runStart = -1;
      }
    }

    return {
      ok: true,
      reason: runs.length + ' quiet runs',
      runs: runs,
      db: db,
      thresholds: thresholds,
      hopMs: hopMs,
      durationMs: durationMs,
      globalFloorDb: globalFloor,
      globalActiveDb: globalActive,
      globalThresholdDb: globalThreshold,
    };
  }

  // Scores one hop inside a quiet run by how quiet it is, how far it is from the speech on
  // either side, and how close it is to the middle of the run.
  function scoreHop(run, analysis, idx) {
    var db = analysis.db;
    var a = run.startMs;
    var b = run.endMs;
    var len = b - a;
    var t = Math.round((idx + 0.5) * analysis.hopMs);
    var edgeMarginMs = Math.min(t - a, b - t);
    var localDb = db[idx];
    // Reject isolated zero-crossing outliers by checking immediate neighbors.
    var leftDb = idx > 0 ? db[idx - 1] : localDb;
    var rightDb = idx + 1 < db.length ? db[idx + 1] : localDb;
    var neighborhoodDb = Math.max(localDb, (leftDb + localDb + rightDb) / 3);
    var thresh = analysis.thresholds[idx];

    var depth = clamp((thresh - neighborhoodDb) / 18, 0, 1);
    var safety = clamp(edgeMarginMs / 500, 0, 1);
    var center = len > 0 ? clamp(1 - Math.abs(2 * t - a - b) / len, 0, 1) : 1;
    var score = 0.50 * depth + 0.35 * safety + 0.15 * center;

    return {
      timeMs: t,
      score: Number(score.toFixed(4)),
      depth: Number(depth.toFixed(3)),
      safety: Number(safety.toFixed(3)),
      center: Number(center.toFixed(3)),
      quietDurationMs: len,
      edgeMarginMs: Math.round(Math.max(0, edgeMarginMs)),
      runStartMs: a,
      runEndMs: b,
    };
  }

  // The part of a run that can hold a slot: a margin of min(250ms, 0.25*(b-a)) from both speech edges.
  function usableRange(run) {
    var len = run.endMs - run.startMs;
    var margin = Math.min(250, 0.25 * len);
    return { startMs: run.startMs + margin, endMs: run.endMs - margin };
  }

  // Every scored hop in the usable part of a run, from fromMs to toMs.
  function scoreHopsBetween(run, analysis, fromMs, toMs) {
    var hopMs = analysis.hopMs;
    var usable = usableRange(run);
    var lastIdx = Math.max(run.startIdx, run.endIdx - 1);
    var fromIdx = fromMs > usable.startMs ? Math.ceil(fromMs / hopMs - 0.5) : Math.floor(usable.startMs / hopMs);
    var lo = Math.max(run.startIdx, fromIdx);
    var hi = Math.min(lastIdx, Math.floor(Math.min(usable.endMs, toMs) / hopMs));
    var out = [];
    for (var i = lo; i <= hi; i++) out.push(scoreHop(run, analysis, i));
    return out;
  }

  // For normal runs returns the top local candidates. For prolonged silences (>= minGapMs)
  // returns slots minGapMs apart across the run. nextFreeMs(t), if given, is the first time
  // from t on that no existing slot or skip range rules out.
  function generateCandidatesForRun(run, analysis, minGapMs, nextFreeMs) {
    var len = run.endMs - run.startMs;
    if (len <= 0) return [];
    var usable = usableRange(run);

    // Long silence: start near the beginning of the quiet stretch (preserving opening-silence
    // behavior) and search a little ahead for the quietest hop. Each step counts from the slot
    // just chosen, so two neighbors never end up closer than minGapMs.
    if (minGapMs > 0 && len >= minGapMs) {
      var free = nextFreeMs || function (t) { return t; };
      var isFree = function (hop) { return free(hop.timeMs) === hop.timeMs; };
      var cadenceOut = [];
      var searchAheadMs = Math.min(2000, Math.floor(minGapMs * 0.1));
      var from = free(usable.startMs);
      while (from <= usable.endMs) {
        var hops = scoreHopsBetween(run, analysis, from, from + searchAheadMs).filter(isFree);
        if (hops.length) {
          var best = hops.reduce(function (x, y) { return y.score > x.score ? y : x; });
          cadenceOut.push(best);
          from = free(best.timeMs + minGapMs);
        } else {
          from = free(from + analysis.hopMs);
        }
      }
      return cadenceOut;
    }

    // Normal quiet run: evaluate all interior hops and keep top well-spaced local alternatives.
    var scored = scoreHopsBetween(run, analysis, usable.startMs, usable.endMs);
    scored.sort(function (x, y) { return y.score - x.score; });

    // Keep best candidate plus up to 2 distinct interior alternatives (>= 250ms apart)
    // so downstream weighted interval scheduling has flexibility near spacing boundaries.
    var selected = [];
    for (var j = 0; j < scored.length && selected.length < 3; j++) {
      var c = scored[j];
      var tooClose = false;
      for (var s = 0; s < selected.length; s++) {
        if (Math.abs(selected[s].timeMs - c.timeMs) < 250) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) selected.push(c);
    }

    selected.sort(function (x, y) { return x.timeMs - y.timeMs; });
    return selected;
  }

  // Quantized Uint16 base64 codec for transferring large RMS envelopes (even 12h+)
  // across MAIN <-> ISOLATED worlds as a plain string without Firefox Xray issues.
  function encodeRmsToBase64(rms) {
    if (!rms || !rms.length) return { b64: '', maxRms: 0, length: 0 };
    var maxRms = 0;
    for (var i = 0; i < rms.length; i++) {
      if (rms[i] > maxRms) maxRms = rms[i];
    }
    var bytes = new Uint8Array(rms.length * 2);
    if (maxRms > 0) {
      var scale = 65535 / maxRms;
      for (var j = 0; j < rms.length; j++) {
        var q = Math.round(clamp(rms[j] * scale, 0, 65535));
        bytes[j * 2] = q & 0xff;
        bytes[j * 2 + 1] = (q >> 8) & 0xff;
      }
    }
    var b64;
    if (typeof Buffer !== 'undefined' && typeof btoa !== 'function') {
      b64 = Buffer.from(bytes.buffer).toString('base64');
    } else {
      var chunks = [];
      var step = 0x8000;
      for (var k = 0; k < bytes.length; k += step) {
        chunks.push(String.fromCharCode.apply(null, bytes.subarray(k, Math.min(k + step, bytes.length))));
      }
      b64 = btoa(chunks.join(''));
    }
    return { b64: b64, maxRms: maxRms, length: rms.length };
  }

  function decodeRmsFromBase64(b64, maxRms, length) {
    if (!b64 || !length) return new Float32Array(0);
    var bytes;
    if (typeof atob === 'function') {
      var bin = atob(b64);
      bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      var buf = Buffer.from(b64, 'base64');
      bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    var count = Math.min(length, Math.floor(bytes.length / 2));
    var out = new Float32Array(count);
    var inv = maxRms > 0 ? (maxRms / 65535) : 0;
    for (var j = 0; j < count; j++) {
      var q = bytes[j * 2] | (bytes[j * 2 + 1] << 8);
      out[j] = q * inv;
    }
    return out;
  }

  var api = {
    DEFAULT_WINDOW_MS: DEFAULT_WINDOW_MS,
    DEFAULT_HOP_MS: DEFAULT_HOP_MS,
    computeRmsEnvelope: computeRmsEnvelope,
    analyzeEnvelope: analyzeEnvelope,
    scoreHopsBetween: scoreHopsBetween,
    generateCandidatesForRun: generateCandidatesForRun,
    encodeRmsToBase64: encodeRmsToBase64,
    decodeRmsFromBase64: decodeRmsFromBase64,
    percentile: percentile,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
