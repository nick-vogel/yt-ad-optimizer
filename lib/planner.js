(function (root) {
  'use strict';

  var Slots = root.MidRollSlots || (typeof require === 'function' ? require('./slot-model.js') : null);
  var Audio = root.MidRollAudio || (typeof require === 'function' ? require('./audio-analysis.js') : null);

  var PRESETS = {
    light: { label: 'Light', minGapSec: 420, minSilenceMs: 1000 },
    balanced: { label: 'Balanced', minGapSec: 300, minSilenceMs: 750 },
    frequent: { label: 'Frequent', minGapSec: 180, minSilenceMs: 500 },
  };

  var DEFAULT_SETTINGS = {
    strategy: 'quiet', // 'quiet' | 'interval' | 'cleanup'
    preset: 'balanced', // 'light' | 'balanced' | 'frequent' | 'custom'
    quietMinGapSec: 300,
    quietMinSilenceMs: 750,
    quietAddEndpoints: false,
    intervalSec: 60,
    intervalStartSec: 60,
    intervalAvoidExisting: false,
    intervalAddEndpoints: false,
    cleanupFlaggedOnly: true,
    cleanupMinGapSec: 60,
    pacingMs: 250,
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

  function buildEndpointCandidates(existingSlots, durationMs, minGapMs, checkSpacing) {
    var endMarginMs = 1000;
    var rawEndpoints = [
      { timeMs: 0, label: 'Start of video (00:00)' },
    ];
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

  function buildQuietPlan(snapshot, analysis, config) {
    var existing = snapshot.slots || [];
    var durationMs = snapshot.durationMs || 0;
    var minGapMs = Math.max(1000, Math.round((config.minGapSec || 300) * 1000));
    var avoidExisting = config.avoidExisting !== false;
    var exactTolMs = 500;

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

    var skipped = [];
    var reservedEndpoints = [];
    if (config.addEndpoints) {
      var epRes = buildEndpointCandidates(existing, durationMs, minGapMs, avoidExisting);
      reservedEndpoints = epRes.add;
      skipped = skipped.concat(epRes.skipped);
    }

    // Combined inventory of all slots that interior candidates must respect.
    var protectedInventory = existing.concat(reservedEndpoints.map(function (ep) {
      return { timeMs: ep.timeMs, type: 'endpoint' };
    })).sort(function (a, b) { return a.timeMs - b.timeMs; });

    var eligibleCandidates = [];
    var runs = analysis.runs || [];

    for (var i = 0; i < runs.length; i++) {
      var run = runs[i];
      var runCands = Audio.generateCandidatesForRun(run, analysis, minGapMs);
      var anyLegal = false;
      var firstBlockReason = null;
      var firstBlockCat = null;

      for (var j = 0; j < runCands.length; j++) {
        var c = runCands[j];
        if (c.timeMs < 0 || c.timeMs >= durationMs) continue;
        // Reject low-confidence candidates before DP optimization.
        if (c.score < 0.15) continue;

        var near = nearestSlot(protectedInventory, c.timeMs);
        var limit = avoidExisting ? minGapMs : exactTolMs;
        if (near && near.distMs < limit) {
          if (!firstBlockReason) {
            firstBlockCat = near.slot.type === 'auto' ? 'auto_conflict' : 'existing_conflict';
            firstBlockReason = 'Too close to ' + near.slot.type + ' slot at ' + fmt(near.slot.timeMs, false) + ' (' + Math.round(near.distMs / 1000) + 's away)';
          }
          continue;
        }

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

      if (!anyLegal && firstBlockReason && runCands.length > 0) {
        skipped.push({
          timeMs: runCands[0].timeMs,
          reason: firstBlockReason,
          category: firstBlockCat,
        });
      }
    }

    var solved = solveWeightedIntervalScheduling(eligibleCandidates, minGapMs);
    var additions = reservedEndpoints.concat(solved.chosen).sort(function (a, b) { return a.timeMs - b.timeMs; });

    // Record skipped runs whose candidates lost to a better nearby candidate.
    // Collapse multiple rejected alternatives from the same quiet run into one entry.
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

    if (!(durationMs > 0)) {
      return { ok: false, strategy: 'interval', reason: 'Video duration unavailable', additions: [], removals: [], skipped: [] };
    }

    var additions = [];
    var skipped = [];

    if (config.addEndpoints) {
      var epRes = buildEndpointCandidates(existing, durationMs, intervalMs, avoidExisting);
      additions = additions.concat(epRes.add);
      skipped = skipped.concat(epRes.skipped);
    }

    var addedTimes = new Set(additions.map(function (a) { return a.timeMs; }));

    for (var t = startMs; t < durationMs; t += intervalMs) {
      var roundedMs = Math.round(t);
      if (addedTimes.has(roundedMs)) continue;

      var near = nearestSlot(existing, roundedMs);
      var threshold = avoidExisting ? intervalMs : exactTolMs;
      if (near && near.distMs < threshold) {
        skipped.push({
          timeMs: roundedMs,
          reason: avoidExisting
            ? ('Too close to ' + near.slot.type + ' slot at ' + fmt(near.slot.timeMs, false))
            : ('Already has a ' + near.slot.type + ' slot at ' + fmt(near.slot.timeMs, false)),
          category: near.slot.type === 'auto' ? 'auto_conflict' : 'existing_conflict',
        });
        continue;
      }

      // If endpoints were added, avoid colliding within exactTolMs (or intervalMs when avoidExisting).
      var epNear = nearestSlot(additions, roundedMs);
      if (epNear && epNear.distMs < threshold) continue;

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

    // Spacing cleanup:
    // 1. Protect all auto and unknown-type slots.
    // 2. Mark verified manual warnings for removal.
    // 3. Mark manual slots within minGapMs of any protected slot for removal.
    // 4. Select maximum-utility mutually spaced subset of remaining manual slots via DP.
    var protectedSlots = [];
    var candidateManuals = [];

    for (var j = 0; j < slots.length; j++) {
      var sl = slots[j];
      if (Slots.isProtectedSlot(sl)) {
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
        removals.push({
          timeMs: cm.timeMs,
          slot: cm,
          reason: 'Within ' + Math.round(nearProt.distMs / 1000) + 's of protected ' + nearProt.slot.type + ' slot at ' + fmt(nearProt.slot.timeMs, false),
          category: 'protected_conflict',
        });
      } else {
        // Prefer verified good slots over unknown/pending when resolving spacing ties.
        var qualityBonus = cm.quality === 'good' ? 0.35 : (cm.quality === 'pending' ? 0.05 : 0.1);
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
      var ep = buildEndpointCandidates(snapshot.slots || [], durationMs, 1000, false);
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

    // Retire old 50ms blind speed defaults; carry over intentionally slowed speeds (> 250ms).
    var maxOldSpeed = Math.max(
      parseInt(v1Raw['insert-speed'], 10) || 0,
      parseInt(v1Raw['silence-speed'], 10) || 0,
      parseInt(v1Raw['cleanup-speed'], 10) || 0
    );
    if (maxOldSpeed > 250) {
      merged.pacingMs = clamp(maxOldSpeed, 250, 2000);
    }

    merged.migratedFromV1 = true;
    return merged;
  }

  function detectPreset(minGapSec, minSilenceMs) {
    var keys = Object.keys(PRESETS);
    for (var i = 0; i < keys.length; i++) {
      var p = PRESETS[keys[i]];
      if (p.minGapSec === minGapSec && p.minSilenceMs === minSilenceMs) return keys[i];
    }
    return 'custom';
  }

  var api = {
    PRESETS: PRESETS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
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
