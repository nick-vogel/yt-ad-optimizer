(function (root) {
  'use strict';

  var Slots = root.MidRollSlots || (typeof require === 'function' ? require('./slot-model.js') : null);
  var Audio = root.MidRollAudio || (typeof require === 'function' ? require('./audio-analysis.js') : null);

  // Guided placement curves from the creator mid-roll guide:
  // Front-loaded during peak retention (first 10 to 16 min), tapering out after.
  // Each target snaps within +/-15s to the quietest interior pause.
  var CURVES = {
    aggressive: {
      label: 'Aggressive',
      sub: 'Recommended',
      snapWindowSec: 15,
      minSilenceMs: 500,
      minGapSec: 45,
      anchorsSec: [
        60, 135, 225, 315, 405, 495,
        600, 720, 840, 960,
        1200, 1500, 1800, 2100, 2400,
        3000, 3600,
      ],
      tailStepSec: 600,
    },
    medium: {
      label: 'Medium',
      sub: 'Balanced',
      snapWindowSec: 15,
      minSilenceMs: 600,
      minGapSec: 60,
      anchorsSec: [
        60, 150, 300, 450, 540, 690,
        900, 1200, 1500, 1800,
        2400, 3000, 3600,
      ],
      tailStepSec: 600,
    },
    light: {
      label: 'Light',
      sub: 'High TV %',
      snapWindowSec: 15,
      minSilenceMs: 750,
      minGapSec: 90,
      anchorsSec: [
        120, 270, 450, 600,
        900, 1200, 1500, 1800,
        2400, 3000, 3600,
      ],
      tailStepSec: 600,
    },
    every_min: {
      label: 'Every 1m',
      sub: 'Max inventory',
      snapWindowSec: 15,
      minSilenceMs: 500,
      minGapSec: 40,
      anchorsSec: null, // generated every 60s
      stepSec: 60,
    },
  };

  var PRESETS = {
    aggressive: { label: 'Aggressive', minGapSec: 75, minSilenceMs: 500, curve: 'aggressive' },
    medium: { label: 'Medium', minGapSec: 120, minSilenceMs: 600, curve: 'medium' },
    light: { label: 'Light', minGapSec: 180, minSilenceMs: 750, curve: 'light' },
    every_min: { label: 'Every 1m', minGapSec: 60, minSilenceMs: 500, curve: 'every_min' },
  };

  var DEFAULT_SETTINGS = {
    strategy: 'interval', // 'quiet' | 'interval' | 'cleanup'
    preset: 'aggressive', // 'aggressive' | 'medium' | 'light' | 'every_min' | 'custom'
    quietMinGapSec: 75,
    quietMinSilenceMs: 500,
    quietAddEndpoints: false,
    sponsorStartSec: null,
    sponsorEndSec: null,
    sponsorBufferSec: 35,
    intervalSec: 60,
    intervalStartSec: 60,
    intervalAvoidExisting: false,
    intervalAddEndpoints: false,
    cleanupFlaggedOnly: true,
    cleanupMinGapSec: 60,
    pacingMs: 50,
    migratedFromV1: false,
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function fmt(ms, showMs) {
    return Slots ? Slots.formatMs(ms, showMs) : (Math.round(ms / 1000) + 's');
  }

  function nearestSlot(sortedSlots, timeMs) {
    if (!sortedSlots || !sortedSlots.length) return null;
    var lo = 0;
    var hi = sortedSlots.length - 1;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (sortedSlots[mid].timeMs < timeMs) lo = mid + 1;
      else hi = mid;
    }
    var best = sortedSlots[lo];
    var bestDist = Math.abs(best.timeMs - timeMs);
    if (lo > 0) {
      var prev = sortedSlots[lo - 1];
      var prevDist = Math.abs(prev.timeMs - timeMs);
      if (prevDist < bestDist) {
        best = prev;
        bestDist = prevDist;
      }
    }
    return { slot: best, distMs: bestDist };
  }

  // Weighted interval scheduling DP over time-sorted candidates.
  // Finds the maximum-utility subset where consecutive chosen items are >= minGapMs apart.
  function solveWeightedIntervalScheduling(candidates, minGapMs) {
    var n = candidates.length;
    if (n === 0) return { chosen: [], rejected: [] };

    var sorted = candidates.slice().sort(function (a, b) {
      if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
      return (b.utility || 0) - (a.utility || 0);
    });

    // p[i] = largest index j < i with sorted[j].timeMs <= sorted[i].timeMs - minGapMs, or -1.
    var p = new Int32Array(n);
    for (var i = 0; i < n; i++) {
      var target = sorted[i].timeMs - minGapMs;
      var lo = 0;
      var hi = i - 1;
      var ans = -1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (sorted[mid].timeMs <= target) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      p[i] = ans;
    }

    var dp = new Float64Array(n);
    var take = new Uint8Array(n);

    for (var k = 0; k < n; k++) {
      var incl = (sorted[k].utility || 1) + (p[k] >= 0 ? dp[p[k]] : 0);
      var excl = k > 0 ? dp[k - 1] : 0;
      if (incl > excl) {
        dp[k] = incl;
        take[k] = 1;
      } else {
        dp[k] = excl;
        take[k] = 0;
      }
    }

    var chosenIdx = new Set();
    var cur = n - 1;
    while (cur >= 0) {
      if (take[cur] === 1) {
        chosenIdx.add(cur);
        cur = p[cur];
      } else {
        cur--;
      }
    }

    var chosen = [];
    var rejected = [];
    for (var m = 0; m < n; m++) {
      if (chosenIdx.has(m)) chosen.push(sorted[m]);
      else rejected.push(sorted[m]);
    }

    return { chosen: chosen, rejected: rejected };
  }

  function getStartOffsetMs(snapshot) {
    var fps = snapshot && snapshot.fps;
    if (Number.isFinite(fps) && fps >= 10 && fps <= 240) {
      return Math.ceil(1000 / fps) + 2;
    }
    return 45;
  }

  function buildEndpointCandidates(existingSlots, durationMs, minGapMs, checkSpacing, sponsorRange, startOffsetMs) {
    var startMs = Number.isFinite(startOffsetMs) && startOffsetMs > 0 ? Math.round(startOffsetMs) : 45;
    var endMarginMs = 1000;
    var rawEndpoints = [];
    if (durationMs > startMs + endMarginMs) {
      rawEndpoints.push({
        timeMs: startMs,
        label: 'Start of video (00:00:01)',
      });
    }
    if (durationMs > endMarginMs) {
      rawEndpoints.push({
        timeMs: Math.max(0, durationMs - endMarginMs),
        label: 'End of video (' + fmt(durationMs - endMarginMs, false) + ')',
      });
    }

    var add = [];
    var skipped = [];
    var exactTolMs = 500;

    for (var i = 0; i < rawEndpoints.length; i++) {
      var ep = rawEndpoints[i];
      if (ep.timeMs < 0 || ep.timeMs >= durationMs) continue;
      if (isInSponsorZone(ep.timeMs, sponsorRange)) {
        skipped.push({
          timeMs: ep.timeMs,
          reason: 'Endpoint skipped: inside sponsor exclusion zone (' + fmt(sponsorRange.startMs, false) + ' to ' + fmt(sponsorRange.endMs, false) + ')',
          category: 'sponsor_exclusion',
        });
        continue;
      }
      var near = nearestSlot(existingSlots, ep.timeMs);
      var threshold = checkSpacing ? minGapMs : exactTolMs;
      if (near && near.distMs < threshold) {
        skipped.push({
          timeMs: ep.timeMs,
          reason: 'Endpoint skipped: within ' + Math.round(near.distMs / 1000) + 's of existing ' + near.slot.type + ' slot at ' + fmt(near.slot.timeMs, false),
          category: near.slot.type === 'auto' ? 'auto_conflict' : 'existing_conflict',
        });
        continue;
      }
      // Also avoid adding the end slot too close to the start slot on very short videos.
      if (add.length > 0 && Math.abs(ep.timeMs - add[0].timeMs) < Math.max(exactTolMs, checkSpacing ? minGapMs : exactTolMs)) {
        skipped.push({
          timeMs: ep.timeMs,
          reason: 'Endpoint skipped: too close to start slot',
          category: 'spacing_conflict',
        });
        continue;
      }
      add.push({
        timeMs: ep.timeMs,
        kind: 'endpoint',
        score: 1,
        reason: ep.label,
      });
    }

    return { add: add, skipped: skipped };
  }

  function parseTimestampSec(str) {
    if (str == null) return null;
    if (typeof str === 'number') return Number.isFinite(str) && str >= 0 ? str : null;
    var trimmed = String(str).trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    var parts = trimmed.split(':').map(Number);
    if (parts.some(function (n) { return !Number.isFinite(n) || n < 0; })) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function getSponsorExclusionRangeMs(config, durationMs) {
    if (!config) return null;
    var sSec = parseTimestampSec(config.sponsorStartSec);
    var eSec = parseTimestampSec(config.sponsorEndSec);
    if (sSec === null || eSec === null || eSec <= sSec) return null;
    var bufSec = Number.isFinite(Number(config.sponsorBufferSec)) ? Math.max(0, Number(config.sponsorBufferSec)) : 35;
    return {
      rawStartMs: Math.round(sSec * 1000),
      rawEndMs: Math.round(eSec * 1000),
      startMs: Math.max(0, Math.round((sSec - bufSec) * 1000)),
      endMs: Math.min(durationMs || Infinity, Math.round((eSec + bufSec) * 1000)),
      bufferSec: bufSec,
    };
  }

  function isInSponsorZone(timeMs, sponsorRange) {
    return !!(sponsorRange && timeMs >= sponsorRange.startMs && timeMs <= sponsorRange.endMs);
  }

  // Why a new slot cannot go at timeMs: the sponsor range, or an existing slot closer than limitMs.
  function findSlotBlock(timeMs, sortedSlots, limitMs, sponsorRange) {
    if (isInSponsorZone(timeMs, sponsorRange)) {
      return {
        reason: 'Inside sponsor exclusion zone (' + fmt(sponsorRange.startMs, false) + ' to ' + fmt(sponsorRange.endMs, false) + ')',
        category: 'sponsor_exclusion',
        freeFromMs: sponsorRange.endMs + 1,
      };
    }
    var near = nearestSlot(sortedSlots, timeMs);
    if (near && near.distMs < limitMs) {
      return {
        reason: 'Too close to ' + near.slot.type + ' slot at ' + fmt(near.slot.timeMs, false) + ' (' + Math.round(near.distMs / 1000) + 's away)',
        category: near.slot.type === 'auto' ? 'auto_conflict' : 'existing_conflict',
        freeFromMs: near.slot.timeMs + limitMs,
      };
    }
    return null;
  }

  function findPlacedBlock(timeMs, placedMs, minGapMs) {
    for (var i = 0; i < placedMs.length; i++) {
      var distMs = Math.abs(placedMs[i] - timeMs);
      if (distMs < minGapMs) {
        return {
          reason: 'Too close to the new slot at ' + fmt(placedMs[i], false) + ' (' + Math.round(distMs / 1000) + 's away)',
          category: 'spacing_conflict',
        };
      }
    }
    return null;
  }

  function expandCurveAnchorsMs(curveKey, durationMs) {
    var curve = CURVES[curveKey];
    if (!curve || !(durationMs > 0)) return [];
    var anchors = [];
    if (curve.anchorsSec) {
      for (var i = 0; i < curve.anchorsSec.length; i++) {
        var ms = curve.anchorsSec[i] * 1000;
        if (ms < durationMs - 2000) anchors.push(ms);
      }
      var lastAnchorSec = curve.anchorsSec[curve.anchorsSec.length - 1];
      var stepSec = curve.tailStepSec || 600;
      for (var tSec = lastAnchorSec + stepSec; tSec * 1000 < durationMs - 2000; tSec += stepSec) {
        anchors.push(tSec * 1000);
      }
    } else if (curve.stepSec > 0) {
      for (var s = curve.stepSec; s * 1000 < durationMs - 2000; s += curve.stepSec) {
        anchors.push(s * 1000);
      }
    }
    return anchors;
  }

  // Curve-guided Quiet Breaks:
  // Generates target timestamps from the selected guide curve (Aggressive / Medium / Light / Every 1m)
  // and snaps each anchor within +/-15s to the highest-scoring interior quiet break, respecting
  // existing/auto slots and any sponsor exclusion buffer.
  function buildGuidedCurvePlan(snapshot, analysis, config) {
    var existing = snapshot.slots || [];
    var durationMs = snapshot.durationMs || 0;
    var curveKey = config.curve;
    var curve = CURVES[curveKey];
    var snapWindowMs = (curve.snapWindowSec || 15) * 1000;
    var minGapMs = Math.max(10000, (curve.minGapSec || 45) * 1000);
    var avoidExisting = config.avoidExisting !== false;
    var exactTolMs = 500;
    var sponsorRange = getSponsorExclusionRangeMs(config, durationMs);

    var skipped = [];
    var reservedEndpoints = [];
    if (config.addEndpoints) {
      var epRes = buildEndpointCandidates(existing, durationMs, minGapMs, avoidExisting, sponsorRange, getStartOffsetMs(snapshot));
      reservedEndpoints = epRes.add;
      skipped = skipped.concat(epRes.skipped);
    }

    var protectedInventory = existing.concat(reservedEndpoints.map(function (ep) {
      return { timeMs: ep.timeMs, type: 'endpoint' };
    })).sort(function (a, b) { return a.timeMs - b.timeMs; });

    var runs = (analysis && analysis.runs) || [];
    var anchors = expandCurveAnchorsMs(curveKey, durationMs);
    var additions = reservedEndpoints.slice();
    var placedMs = additions.map(function (a) { return a.timeMs; });

    for (var i = 0; i < anchors.length; i++) {
      var anchorMs = anchors[i];

      if (isInSponsorZone(anchorMs, sponsorRange)) {
        skipped.push({
          timeMs: anchorMs,
          reason: 'Inside sponsor exclusion zone (' + fmt(sponsorRange.startMs, false) + ' to ' + fmt(sponsorRange.endMs, false) + ')',
          category: 'sponsor_exclusion',
        });
        continue;
      }

      // Find the best quiet hop within [anchorMs - snapWindowMs, anchorMs + snapWindowMs] that
      // respects existing slots, already-placed curve slots, and sponsor zone. Remember the best
      // one that is ruled out, to explain a target that stays empty.
      var bestCand = null;
      var bestCombined = -Infinity;
      var bestBlocked = null;
      var bestBlockedCombined = -Infinity;
      var windowStartMs = anchorMs - snapWindowMs;
      var windowEndMs = anchorMs + snapWindowMs;
      var placedNearby = placedMs.filter(function (ms) {
        return ms > windowStartMs - minGapMs && ms < windowEndMs + minGapMs;
      });

      for (var r = 0; r < runs.length; r++) {
        if (runs[r].endMs < windowStartMs || runs[r].startMs > windowEndMs) continue;
        var hops = Audio.scoreHopsBetween(runs[r], analysis, windowStartMs, windowEndMs);
        for (var j = 0; j < hops.length; j++) {
          var cand = hops[j];
          var distFromAnchor = Math.abs(cand.timeMs - anchorMs);
          if (distFromAnchor > snapWindowMs || cand.timeMs >= durationMs || cand.score < 0.15) continue;

          // Favor quietest/safest interior pause, lightly breaking ties toward closer to anchor.
          var combined = cand.score + 0.20 * (1 - distFromAnchor / snapWindowMs);
          if (combined <= bestCombined) continue;

          var block = findSlotBlock(cand.timeMs, protectedInventory, avoidExisting ? minGapMs : exactTolMs, sponsorRange) ||
            findPlacedBlock(cand.timeMs, placedNearby, minGapMs);
          if (!block) {
            bestCombined = combined;
            bestCand = cand;
          } else if (combined > bestBlockedCombined) {
            bestBlockedCombined = combined;
            bestBlocked = block;
          }
        }
      }

      if (bestCand) {
        var deltaSec = Math.round((bestCand.timeMs - anchorMs) / 1000);
        var snapText = deltaSec === 0 ? 'on target' : ((deltaSec > 0 ? '+' : '') + deltaSec + 's from ' + fmt(anchorMs, false));
        var nearAny = nearestSlot(protectedInventory, bestCand.timeMs);
        additions.push({
          timeMs: bestCand.timeMs,
          kind: 'quiet',
          score: bestCand.score,
          depth: bestCand.depth,
          safety: bestCand.safety,
          center: bestCand.center,
          quietDurationMs: bestCand.quietDurationMs,
          edgeMarginMs: bestCand.edgeMarginMs,
          runStartMs: bestCand.runStartMs,
          runEndMs: bestCand.runEndMs,
          anchorMs: anchorMs,
          nearestExistingGapMs: nearAny ? nearAny.distMs : null,
          reason: (bestCand.quietDurationMs / 1000).toFixed(2) + 's quiet (' + snapText + ')',
        });
        placedMs.push(bestCand.timeMs);
      } else {
        // Explain why this curve anchor was skipped
        var nearEx = nearestSlot(protectedInventory, anchorMs);
        if (nearEx && nearEx.distMs < (avoidExisting ? minGapMs : exactTolMs)) {
          skipped.push({
            timeMs: anchorMs,
            reason: 'Covered by ' + nearEx.slot.type + ' slot at ' + fmt(nearEx.slot.timeMs, false),
            category: nearEx.slot.type === 'auto' ? 'auto_conflict' : 'existing_conflict',
          });
        } else if (bestBlocked) {
          skipped.push({ timeMs: anchorMs, reason: bestBlocked.reason, category: bestBlocked.category });
        } else {
          skipped.push({
            timeMs: anchorMs,
            reason: 'No quiet break within +/-' + (curve.snapWindowSec || 15) + 's of ' + fmt(anchorMs, false),
            category: 'no_silence',
          });
        }
      }
    }

    additions.sort(function (a, b) { return a.timeMs - b.timeMs; });
    skipped.sort(function (a, b) { return a.timeMs - b.timeMs; });

    return {
      ok: true,
      strategy: 'quiet',
      curve: curveKey,
      revision: snapshot.revision,
      durationMs: durationMs,
      existingCount: existing.length,
      sponsorRange: sponsorRange,
      additions: additions,
      removals: [],
      skipped: skipped,
      stats: {
        quietRunsFound: runs.length,
        anchorsTotal: anchors.length,
        proposed: additions.length,
        existing: existing.length,
        skipped: skipped.length,
      },
    };
  }

  function buildQuietPlan(snapshot, analysis, config) {
    var existing = snapshot.slots || [];
    var durationMs = snapshot.durationMs || 0;
    var minGapMs = Math.max(1000, Math.round((config.minGapSec || 75) * 1000));
    var avoidExisting = config.avoidExisting !== false;
    var exactTolMs = 500;
    var sponsorRange = getSponsorExclusionRangeMs(config, durationMs);

    if (!(durationMs > 0)) {
      return { ok: false, strategy: 'quiet', reason: 'Video duration unavailable', additions: [], removals: [], skipped: [] };
    }
    if (!analysis || !analysis.ok) {
      return {
        ok: false,
        strategy: 'quiet',
        reason: (analysis && analysis.reason) || 'Audio waveform unavailable',
        additions: [],
        removals: [],
        skipped: [],
      };
    }

    // Use guided tapered curve snapping when a guide curve is selected.
    if (config.curve && CURVES[config.curve]) {
      return buildGuidedCurvePlan(snapshot, analysis, config);
    }

    var skipped = [];
    var reservedEndpoints = [];
    if (config.addEndpoints) {
      var epRes = buildEndpointCandidates(existing, durationMs, minGapMs, avoidExisting, sponsorRange, getStartOffsetMs(snapshot));
      reservedEndpoints = epRes.add;
      skipped = skipped.concat(epRes.skipped);
    }

    // Combined inventory of all slots that interior candidates must respect.
    var protectedInventory = existing.concat(reservedEndpoints.map(function (ep) {
      return { timeMs: ep.timeMs, type: 'endpoint' };
    })).sort(function (a, b) { return a.timeMs - b.timeMs; });

    var limitMs = avoidExisting ? minGapMs : exactTolMs;
    function nextFreeMs(timeMs) {
      var block;
      while ((block = findSlotBlock(timeMs, protectedInventory, limitMs, sponsorRange))) timeMs = block.freeFromMs;
      return timeMs;
    }

    var eligibleCandidates = [];
    var runs = analysis.runs || [];

    for (var i = 0; i < runs.length; i++) {
      var run = runs[i];
      var runCands = Audio.generateCandidatesForRun(run, analysis, minGapMs, nextFreeMs);
      // Nothing fits in this run: take the spots it would have had, to explain why.
      if (!runCands.length) runCands = Audio.generateCandidatesForRun(run, analysis, minGapMs);
      var anyLegal = false;
      var firstBlock = null;

      for (var j = 0; j < runCands.length; j++) {
        var c = runCands[j];
        if (c.timeMs < 0 || c.timeMs >= durationMs) continue;
        // Reject low-confidence candidates before DP optimization.
        if (c.score < 0.15) continue;

        var block = findSlotBlock(c.timeMs, protectedInventory, limitMs, sponsorRange);
        if (block) {
          if (!firstBlock) firstBlock = block;
          continue;
        }

        var near = nearestSlot(protectedInventory, c.timeMs);
        anyLegal = true;
        eligibleCandidates.push({
          timeMs: c.timeMs,
          kind: 'quiet',
          score: c.score,
          depth: c.depth,
          safety: c.safety,
          center: c.center,
          quietDurationMs: c.quietDurationMs,
          edgeMarginMs: c.edgeMarginMs,
          runStartMs: c.runStartMs,
          runEndMs: c.runEndMs,
          nearestExistingGapMs: near ? near.distMs : null,
          utility: 1.0 + c.score,
          reason: (c.quietDurationMs / 1000).toFixed(2) + 's quiet, ' + c.edgeMarginMs + 'ms from speech edge',
        });
      }

      if (!anyLegal && firstBlock) {
        skipped.push({
          timeMs: runCands[0].timeMs,
          reason: firstBlock.reason,
          category: firstBlock.category,
        });
      }
    }

    var solved = solveWeightedIntervalScheduling(eligibleCandidates, minGapMs);
    var additions = reservedEndpoints.concat(solved.chosen).sort(function (a, b) { return a.timeMs - b.timeMs; });

    var chosenRuns = new Set(solved.chosen.map(function (c) { return c.runStartMs + ':' + c.runEndMs; }));
    var reportedRejectedRuns = new Set();
    for (var r = 0; r < solved.rejected.length; r++) {
      var rej = solved.rejected[r];
      var rk = rej.runStartMs + ':' + rej.runEndMs;
      if (chosenRuns.has(rk) || reportedRejectedRuns.has(rk)) continue;
      reportedRejectedRuns.add(rk);
      skipped.push({
        timeMs: rej.timeMs,
        reason: 'Skipped for a stronger quiet break within ' + Math.round(minGapMs / 1000) + 's',
        category: 'outscored',
      });
    }

    skipped.sort(function (a, b) { return a.timeMs - b.timeMs; });

    return {
      ok: true,
      strategy: 'quiet',
      revision: snapshot.revision,
      durationMs: durationMs,
      existingCount: existing.length,
      sponsorRange: sponsorRange,
      additions: additions,
      removals: [],
      skipped: skipped,
      stats: {
        quietRunsFound: runs.length,
        proposed: additions.length,
        existing: existing.length,
        skipped: skipped.length,
      },
    };
  }

  function buildIntervalPlan(snapshot, config) {
    var existing = snapshot.slots || [];
    var durationMs = snapshot.durationMs || 0;
    var intervalSec = Math.max(1, Number(config.intervalSec) || 60);
    var intervalMs = Math.round(intervalSec * 1000);
    var startSec = Number.isFinite(Number(config.startSec)) ? Math.max(0, Number(config.startSec)) : 60;
    var startMs = Math.round(startSec * 1000);
    var avoidExisting = !!config.avoidExisting;
    var exactTolMs = 500;
    var sponsorRange = getSponsorExclusionRangeMs(config, durationMs);

    if (!(durationMs > 0)) {
      return { ok: false, strategy: 'interval', reason: 'Video duration unavailable', additions: [], removals: [], skipped: [] };
    }

    var additions = [];
    var skipped = [];

    var startOffsetMs = getStartOffsetMs(snapshot);
    if (config.addEndpoints) {
      var epRes = buildEndpointCandidates(existing, durationMs, intervalMs, avoidExisting, sponsorRange, startOffsetMs);
      additions = additions.concat(epRes.add);
      skipped = skipped.concat(epRes.skipped);
    }

    var addedTimes = new Set(additions.map(function (a) { return a.timeMs; }));
    var endpointAdds = additions.slice().sort(function (a, b) { return a.timeMs - b.timeMs; });

    for (var t = startMs; t < durationMs; t += intervalMs) {
      var roundedMs = t === 0 ? startOffsetMs : Math.round(t);
      if (roundedMs >= durationMs) continue;
      if (addedTimes.has(roundedMs)) continue;

      if (isInSponsorZone(roundedMs, sponsorRange)) {
        skipped.push({
          timeMs: roundedMs,
          reason: 'Inside sponsor exclusion zone (' + fmt(sponsorRange.startMs, false) + ' to ' + fmt(sponsorRange.endMs, false) + ')',
          category: 'sponsor_exclusion',
        });
        continue;
      }

      var near = nearestSlot(existing, roundedMs);
      var threshold = avoidExisting ? intervalMs : exactTolMs;
      // A start slot sits a few milliseconds after zero. Count the interval from zero.
      var isNearStart = near && avoidExisting && near.slot.timeMs < exactTolMs;
      var nearThreshold = isNearStart ? Math.max(exactTolMs, threshold - near.slot.timeMs) : threshold;
      if (near && near.distMs < nearThreshold) {
        skipped.push({
          timeMs: roundedMs,
          reason: avoidExisting
            ? ('Too close to ' + near.slot.type + ' slot at ' + fmt(near.slot.timeMs, false))
            : ('Already has a ' + near.slot.type + ' slot at ' + fmt(near.slot.timeMs, false)),
          category: near.slot.type === 'auto' ? 'auto_conflict' : 'existing_conflict',
        });
        continue;
      }

      var epNear = nearestSlot(endpointAdds, roundedMs);
      var epThreshold = (epNear && epNear.slot.timeMs === startOffsetMs && avoidExisting)
        ? Math.max(exactTolMs, threshold - startOffsetMs)
        : threshold;
      if (epNear && epNear.distMs < epThreshold) continue;

      additions.push({
        timeMs: roundedMs,
        kind: 'interval',
        score: 1,
        reason: 'Scheduled every ' + intervalSec + 's',
      });
      addedTimes.add(roundedMs);
    }

    additions.sort(function (a, b) { return a.timeMs - b.timeMs; });
    skipped.sort(function (a, b) { return a.timeMs - b.timeMs; });

    return {
      ok: true,
      strategy: 'interval',
      revision: snapshot.revision,
      durationMs: durationMs,
      existingCount: existing.length,
      sponsorRange: sponsorRange,
      additions: additions,
      removals: [],
      skipped: skipped,
      stats: {
        proposed: additions.length,
        existing: existing.length,
        skipped: skipped.length,
      },
    };
  }

  function buildCleanupPlan(snapshot, config) {
    var slots = (snapshot.slots || []).slice().sort(function (a, b) { return a.timeMs - b.timeMs; });
    var flaggedOnly = !!config.flaggedOnly;
    var minGapMs = Math.max(1000, Math.round((Number(config.minGapSec) || 60) * 1000));

    if (!snapshot.complete && !flaggedOnly) {
      return {
        ok: false,
        strategy: 'cleanup',
        reason: 'Incomplete slot list; cannot safely evaluate spacing',
        additions: [],
        removals: [],
        skipped: [],
      };
    }

    var keep = [];
    var removals = [];

    if (flaggedOnly) {
      for (var i = 0; i < slots.length; i++) {
        var s = slots[i];
        if (Slots.isVerifiedWarning(s)) {
          removals.push({
            timeMs: s.timeMs,
            slot: s,
            reason: 'Verified Studio warning',
            category: 'warning',
          });
        } else {
          keep.push(s);
        }
      }
      return {
        ok: true,
        strategy: 'cleanup',
        revision: snapshot.revision,
        durationMs: snapshot.durationMs || 0,
        existingCount: slots.length,
        additions: [],
        removals: removals,
        skipped: [],
        stats: {
          found: slots.length,
          keeping: keep.length,
          removing: removals.length,
        },
      };
    }

    var protectedSlots = [];
    var candidateManuals = [];

    for (var j = 0; j < slots.length; j++) {
      var sl = slots[j];
      if (Slots.isProtectedSlot(sl) || sl.quality === 'pending') {
        protectedSlots.push(sl);
        keep.push(sl);
      } else if (Slots.isVerifiedWarning(sl)) {
        removals.push({
          timeMs: sl.timeMs,
          slot: sl,
          reason: 'Verified Studio warning',
          category: 'warning',
        });
      } else {
        candidateManuals.push(sl);
      }
    }

    protectedSlots.sort(function (a, b) { return a.timeMs - b.timeMs; });

    var dpInput = [];
    for (var k = 0; k < candidateManuals.length; k++) {
      var cm = candidateManuals[k];
      var nearProt = nearestSlot(protectedSlots, cm.timeMs);
      if (nearProt && nearProt.distMs < minGapMs) {
        var protLabel = nearProt.slot.quality === 'pending' ? 'pending' : nearProt.slot.type;
        removals.push({
          timeMs: cm.timeMs,
          slot: cm,
          reason: 'Within ' + Math.round(nearProt.distMs / 1000) + 's of protected ' + protLabel + ' slot at ' + fmt(nearProt.slot.timeMs, false),
          category: 'protected_conflict',
        });
      } else {
        var qualityBonus = cm.quality === 'good' ? 0.35 : 0.1;
        dpInput.push({
          timeMs: cm.timeMs,
          slot: cm,
          utility: 1.0 + qualityBonus,
        });
      }
    }

    var solved = solveWeightedIntervalScheduling(dpInput, minGapMs);
    for (var c = 0; c < solved.chosen.length; c++) {
      keep.push(solved.chosen[c].slot);
    }
    for (var r = 0; r < solved.rejected.length; r++) {
      var rej = solved.rejected[r];
      removals.push({
        timeMs: rej.timeMs,
        slot: rej.slot,
        reason: 'Closer than ' + Math.round(minGapMs / 1000) + 's to a kept manual slot',
        category: 'spacing_conflict',
      });
    }

    removals.sort(function (a, b) { return a.timeMs - b.timeMs; });

    return {
      ok: true,
      strategy: 'cleanup',
      revision: snapshot.revision,
      durationMs: snapshot.durationMs || 0,
      existingCount: slots.length,
      additions: [],
      removals: removals,
      skipped: [],
      stats: {
        found: slots.length,
        keeping: keep.length,
        removing: removals.length,
      },
    };
  }

  function buildPlan(snapshot, analysis, config) {
    config = config || {};
    var strategy = config.strategy || 'quiet';
    if (strategy === 'cleanup') return buildCleanupPlan(snapshot, config);
    if (strategy === 'interval') return buildIntervalPlan(snapshot, config);
    if (strategy === 'endpoints') {
      var durationMs = snapshot.durationMs || 0;
      if (!(durationMs > 0)) {
        return { ok: false, strategy: 'endpoints', reason: 'Video duration unavailable', additions: [], removals: [], skipped: [] };
      }
      var ep = buildEndpointCandidates(snapshot.slots || [], durationMs, 1000, false, null, getStartOffsetMs(snapshot));
      return {
        ok: true,
        strategy: 'endpoints',
        revision: snapshot.revision,
        durationMs: durationMs,
        existingCount: (snapshot.slots || []).length,
        additions: ep.add,
        removals: [],
        skipped: ep.skipped,
        stats: {
          proposed: ep.add.length,
          existing: (snapshot.slots || []).length,
          skipped: ep.skipped.length,
        },
      };
    }
    return buildQuietPlan(snapshot, analysis, config);
  }

  // Migrate v1.4 chrome.storage.sync flat control map into v2 settings.
  function migrateLegacySettings(v1Raw, existingV2) {
    var merged = Object.assign({}, DEFAULT_SETTINGS, existingV2 || {});
    if (!v1Raw || typeof v1Raw !== 'object' || merged.migratedFromV1) return merged;

    var insertInt = parseInt(v1Raw['insert-interval'], 10);
    if (Number.isFinite(insertInt) && insertInt >= 1) merged.intervalSec = insertInt;

    var insertStart = parseInt(v1Raw['insert-start'], 10);
    if (Number.isFinite(insertStart) && insertStart >= 0) merged.intervalStartSec = insertStart;

    var silenceGap = parseInt(v1Raw['silence-min-gap'], 10);
    if (Number.isFinite(silenceGap) && silenceGap >= 1) {
      merged.quietMinGapSec = silenceGap;
      merged.preset = detectPreset(silenceGap, merged.quietMinSilenceMs);
    }

    var silenceDurSec = parseFloat(v1Raw['silence-min-duration']);
    if (Number.isFinite(silenceDurSec) && silenceDurSec >= 0.25) {
      merged.quietMinSilenceMs = Math.round(silenceDurSec * 1000);
      merged.preset = detectPreset(merged.quietMinGapSec, merged.quietMinSilenceMs);
    }

    if (typeof v1Raw['silence-add-endpoints'] === 'boolean') {
      merged.quietAddEndpoints = v1Raw['silence-add-endpoints'];
    }

    if (typeof v1Raw['cleanup-bad-only'] === 'boolean') {
      merged.cleanupFlaggedOnly = v1Raw['cleanup-bad-only'];
    }

    var cleanInt = parseInt(v1Raw['interval'], 10);
    if (Number.isFinite(cleanInt) && cleanInt >= 1) merged.cleanupMinGapSec = cleanInt;

    // Carry over user pacing preference (default 50ms).
    var maxOldSpeed = Math.max(
      parseInt(v1Raw['insert-speed'], 10) || 0,
      parseInt(v1Raw['silence-speed'], 10) || 0,
      parseInt(v1Raw['cleanup-speed'], 10) || 0
    );
    if (maxOldSpeed >= 50) {
      merged.pacingMs = clamp(maxOldSpeed, 50, 2000);
    }

    merged.migratedFromV1 = true;
    return merged;
  }

  function detectPreset(minGapSec, minSilenceMs, currentPreset) {
    if (currentPreset && PRESETS[currentPreset]) {
      var cur = PRESETS[currentPreset];
      if (cur.minGapSec === minGapSec && cur.minSilenceMs === minSilenceMs) return currentPreset;
    }
    var keys = Object.keys(PRESETS);
    for (var i = 0; i < keys.length; i++) {
      var p = PRESETS[keys[i]];
      if (p.minGapSec === minGapSec && p.minSilenceMs === minSilenceMs) return keys[i];
    }
    return 'custom';
  }

  var api = {
    CURVES: CURVES,
    PRESETS: PRESETS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    parseTimestampSec: parseTimestampSec,
    getSponsorExclusionRangeMs: getSponsorExclusionRangeMs,
    expandCurveAnchorsMs: expandCurveAnchorsMs,
    solveWeightedIntervalScheduling: solveWeightedIntervalScheduling,
    buildPlan: buildPlan,
    migrateLegacySettings: migrateLegacySettings,
    detectPreset: detectPreset,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollPlanner = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
