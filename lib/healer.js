(function (root) {
  'use strict';

  var Slots = root.MidRollSlots || (typeof require === 'function' ? require('./slot-model.js') : null);
  var Audio = root.MidRollAudio || (typeof require === 'function' ? require('./audio-analysis.js') : null);
  var Planner = root.MidRollPlanner || (typeof require === 'function' ? require('./planner.js') : null);

  var DEFAULT_TIER1_MS = 5000;
  var DEFAULT_TIER2_MS = 15000;
  var DEFAULT_MIN_SHIFT_MS = 250;
  var DEFAULT_COLLISION_GAP_MS = 5000;
  var DEFAULT_MAX_MOVES = 15;

  function fmt(ms, showMs) {
    return Slots ? Slots.formatMs(ms, showMs) : (Math.round(ms / 1000) + 's');
  }

  // Plan conservative, opt-in nudges for already-flagged manual slots.
  // Never touches automatic slots, unknown slot types, pending_review slots,
  // or unknown quality slots. Searches nearby quiet breaks (+/-5s first, then +/-15s),
  // avoiding collisions with non-flagged slots, other planned heal destinations,
  // and any sponsor exclusion buffer.
  function planHealFlaggedSlots(snapshot, analysis, config) {
    config = config || {};
    var slots = (snapshot && snapshot.slots) || [];
    var durationMs = (snapshot && snapshot.durationMs) || 0;
    // Collision guard against clean/auto slots and other heal targets (default 5s),
    // intentionally decoupled from cleanup's 60s spacing filter so densely placed videos
    // (e.g. 15s/30s intervals) can still heal flagged slots into nearby pauses.
    var collisionGapMs = Number.isFinite(Number(config.healCollisionSec))
      ? Math.max(1000, Math.round(Number(config.healCollisionSec) * 1000))
      : DEFAULT_COLLISION_GAP_MS;
    var tier1Ms = config.tier1Ms > 0 ? config.tier1Ms : DEFAULT_TIER1_MS;
    var tier2Ms = config.tier2Ms > 0 ? config.tier2Ms : DEFAULT_TIER2_MS;
    var minShiftMs = config.minShiftMs > 0 ? config.minShiftMs : DEFAULT_MIN_SHIFT_MS;
    var maxMoves = config.maxMoves > 0 ? config.maxMoves : DEFAULT_MAX_MOVES;
    var sponsorRange = Planner ? Planner.getSponsorExclusionRangeMs(config, durationMs) : null;

    if (!(durationMs > 0)) {
      return { ok: false, reason: 'Video duration unavailable', moves: [], unhealable: [] };
    }
    if (!analysis || !analysis.ok) {
      return { ok: false, reason: (analysis && analysis.reason) || 'Audio waveform unavailable', moves: [], unhealable: [] };
    }

    var flagged = [];
    var fixedSlots = [];
    for (var i = 0; i < slots.length; i++) {
      if (Slots.isVerifiedWarning(slots[i])) flagged.push(slots[i]);
      else fixedSlots.push(slots[i]);
    }

    if (!flagged.length) {
      return {
        ok: true,
        revision: snapshot.revision,
        moves: [],
        unhealable: [],
        stats: { flagged: 0, healable: 0, unhealable: 0 },
      };
    }

    // Collect scored quiet interior candidates across all detected quiet runs.
    var quietCandidates = [];
    var runs = analysis.runs || [];
    for (var r = 0; r < runs.length; r++) {
      var cands = Audio.generateCandidatesForRun(runs[r], analysis, collisionGapMs);
      for (var c = 0; c < cands.length; c++) {
        if (cands[c].score >= 0.1) quietCandidates.push(cands[c]);
      }
    }

    var moves = [];
    var unhealable = [];
    var claimedTargetMs = [];

    function findReplacement(flaggedSlot, maxRadiusMs) {
      var best = null;
      var bestUtility = -Infinity;

      for (var j = 0; j < quietCandidates.length; j++) {
        var cand = quietCandidates[j];
        var shift = Math.abs(cand.timeMs - flaggedSlot.timeMs);
        if (shift < minShiftMs || shift > maxRadiusMs) continue;
        if (cand.timeMs < 0 || cand.timeMs >= durationMs) continue;
        if (sponsorRange && cand.timeMs >= sponsorRange.startMs && cand.timeMs <= sponsorRange.endMs) continue;

        // Avoid colliding with any non-flagged (clean manual, auto, pending, unknown) slot.
        var conflict = false;
        for (var s = 0; s < fixedSlots.length; s++) {
          if (Math.abs(fixedSlots[s].timeMs - cand.timeMs) < collisionGapMs) {
            conflict = true;
            break;
          }
        }
        if (conflict) continue;

        // Avoid colliding with already-planned heal destinations.
        for (var m = 0; m < claimedTargetMs.length; m++) {
          if (Math.abs(claimedTargetMs[m] - cand.timeMs) < collisionGapMs) {
            conflict = true;
            break;
          }
        }
        if (conflict) continue;

        var proximity = 1 - (shift / maxRadiusMs);
        var utility = cand.score + 0.25 * proximity;
        if (utility > bestUtility) {
          bestUtility = utility;
          best = cand;
        }
      }
      return best;
    }

    for (var f = 0; f < flagged.length; f++) {
      var slot = flagged[f];
      if (moves.length >= maxMoves) {
        unhealable.push({
          fromMs: slot.timeMs,
          slot: slot,
          reason: 'Deferred: reached max ' + maxMoves + ' moves per run',
        });
        continue;
      }

      var replacement = findReplacement(slot, tier1Ms);
      var tierUsed = 1;
      if (!replacement) {
        replacement = findReplacement(slot, tier2Ms);
        tierUsed = 2;
      }

      if (replacement) {
        var deltaMs = replacement.timeMs - slot.timeMs;
        var sign = deltaMs >= 0 ? '+' : '';
        claimedTargetMs.push(replacement.timeMs);
        moves.push({
          fromMs: slot.timeMs,
          toMs: replacement.timeMs,
          deltaMs: deltaMs,
          tier: tierUsed,
          score: replacement.score,
          quietDurationMs: replacement.quietDurationMs,
          edgeMarginMs: replacement.edgeMarginMs,
          slot: slot,
          reason: 'Nudge ' + sign + (deltaMs / 1000).toFixed(1) + 's to ' + fmt(replacement.timeMs, true) + ' (' + (replacement.quietDurationMs / 1000).toFixed(2) + 's quiet)',
        });
      } else {
        unhealable.push({
          fromMs: slot.timeMs,
          slot: slot,
          reason: 'No clean quiet break within +/-' + Math.round(tier2Ms / 1000) + 's',
        });
      }
    }

    return {
      ok: true,
      revision: snapshot.revision,
      moves: moves,
      unhealable: unhealable,
      stats: {
        flagged: flagged.length,
        healable: moves.length,
        unhealable: unhealable.length,
      },
    };
  }

  var api = {
    DEFAULT_TIER1_MS: DEFAULT_TIER1_MS,
    DEFAULT_TIER2_MS: DEFAULT_TIER2_MS,
    DEFAULT_MAX_MOVES: DEFAULT_MAX_MOVES,
    planHealFlaggedSlots: planHealFlaggedSlots,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollHealer = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
