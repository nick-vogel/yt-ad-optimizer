(function (root) {
  'use strict';

  // Exact type normalization grounded in live Studio probe:
  // ytve-ad-breaks-editor-options-panel.adBreaksRenderData uses 'manual' and 'auto'.
  function normalizeSlotType(raw) {
    if (typeof raw !== 'string') return 'unknown';
    var v = raw.trim().toLowerCase();
    if (v === 'manual') return 'manual';
    if (v === 'auto' || v === 'automatic') return 'auto';
    return 'unknown';
  }

  // Quality state normalization grounded in live Studio probe:
  // 'unknown' and 'pending_review' are strictly unresolved (never warnings).
  // Only explicit warning/interruptive/unlikely indicators map to 'warning'.
  function normalizeSlotQuality(raw) {
    if (typeof raw !== 'string') return 'unknown';
    var v = raw.trim().toLowerCase();
    if (!v || v === 'unknown' || v === 'unspecified') return 'unknown';
    if (v === 'pending_review' || v === 'pending' || v === 'reviewing' || v.indexOf('review') !== -1 || v.indexOf('pending') !== -1) {
      return 'pending';
    }
    if (
      v === 'good' ||
      v === 'ok' ||
      v === 'valid' ||
      v === 'suitable' ||
      v === 'likely' ||
      v === 'non_interruptive' ||
      v === 'non-interruptive'
    ) {
      return 'good';
    }
    if (
      v === 'warning' ||
      v === 'warn' ||
      v === 'bad' ||
      v === 'poor' ||
      v === 'interruptive' ||
      v === 'unlikely' ||
      v === 'unsuitable' ||
      v.indexOf('warn') !== -1 ||
      v.indexOf('interrupt') !== -1 ||
      v.indexOf('unlikely') !== -1
    ) {
      return 'warning';
    }
    return 'unknown';
  }

  function parseFramestampToMs(str, fps) {
    if (!str || typeof str !== 'string') return NaN;
    var parts = str.trim().split(':').map(Number);
    if (parts.some(function (n) { return !Number.isFinite(n) || n < 0; })) return NaN;
    var rate = fps && fps > 0 ? fps : 30;
    if (parts.length === 4) {
      return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / rate) * 1000);
    }
    if (parts.length === 3) {
      return Math.round((parts[0] * 60 + parts[1] + parts[2] / rate) * 1000);
    }
    if (parts.length === 2) {
      return Math.round((parts[0] * 60 + parts[1]) * 1000);
    }
    return NaN;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function pad3(n) {
    if (n < 10) return '00' + n;
    if (n < 100) return '0' + n;
    return '' + n;
  }

  function formatMs(ms, includeMs) {
    if (ms == null || !Number.isFinite(ms) || ms < 0) return '??:??';
    var totalSec = Math.floor(ms / 1000);
    var remMs = Math.round(ms % 1000);
    if (remMs === 1000) {
      totalSec += 1;
      remMs = 0;
    }
    var h = Math.floor(totalSec / 3600);
    var m = Math.floor((totalSec % 3600) / 60);
    var s = totalSec % 60;
    var base = h > 0 ? (h + ':' + pad2(m) + ':' + pad2(s)) : (pad2(m) + ':' + pad2(s));
    return includeMs ? (base + '.' + pad3(remMs)) : base;
  }

  function sortSlots(slots) {
    return slots.slice().sort(function (a, b) {
      if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
      if (a.type !== b.type) return a.type < b.type ? -1 : 1;
      return a.quality < b.quality ? -1 : a.quality > b.quality ? 1 : 0;
    });
  }

  // Normalize snapshot payloads coming from MAIN-world bridge (adBreaksRenderData / adBreaks)
  // or DOM fallback rows into one canonical, sorted slot inventory.
  function normalizeSnapshot(raw) {
    var src = raw || {};
    var durationMs = Number.isFinite(src.durationMs) && src.durationMs > 0 ? Math.round(src.durationMs) : 0;
    var fps = Number.isFinite(src.fps) && src.fps >= 10 && src.fps <= 240 ? src.fps : null;
    var slots = [];
    var source = 'empty';
    var complete = true;

    if (Array.isArray(src.renderData) && src.renderData.length > 0) {
      source = 'renderData';
      for (var i = 0; i < src.renderData.length; i++) {
        var r = src.renderData[i];
        if (!r || !Number.isFinite(r.placementTimeMs)) continue;
        var q = normalizeSlotQuality(r.manualMidrollQualityDisplayType);
        slots.push({
          timeMs: Math.max(0, Math.round(r.placementTimeMs)),
          type: normalizeSlotType(r.type),
          quality: q,
          rawQuality: typeof r.manualMidrollQualityDisplayType === 'string' ? r.manualMidrollQualityDisplayType : '',
          source: 'renderData',
        });
      }
    } else if (Array.isArray(src.adBreaks) && src.adBreaks.length > 0) {
      source = 'adBreaks';
      for (var j = 0; j < src.adBreaks.length; j++) {
        var ab = src.adBreaks[j];
        if (!ab || !Number.isFinite(ab.placementTimeMs)) continue;
        slots.push({
          timeMs: Math.max(0, Math.round(ab.placementTimeMs)),
          type: normalizeSlotType(ab.type),
          quality: 'unknown',
          rawQuality: '',
          source: 'adBreaks',
        });
      }
    } else if (Array.isArray(src.renderData) || Array.isArray(src.adBreaks)) {
      source = Array.isArray(src.renderData) ? 'renderData' : 'adBreaks';
    } else if (Array.isArray(src.domRows)) {
      source = 'dom';
      complete = src.domComplete !== false;
      for (var k = 0; k < src.domRows.length; k++) {
        var row = src.domRows[k];
        if (!row) continue;
        var timeMs = Number.isFinite(row.timeMs) ? Math.round(row.timeMs) : parseFramestampToMs(row.tsDisplay, fps);
        if (!Number.isFinite(timeMs)) continue;
        // Locale-independent DOM fallback:
        // Only treat a row as 'manual' if it has an explicit delete button or verified type.
        // Never rely solely on English text; unknown stays protected.
        var rowType = normalizeSlotType(row.type);
        if (rowType === 'unknown') {
          if (row.hasDeleteBtn === true) rowType = 'manual';
          else if (row.hasDeleteBtn === false) rowType = 'auto';
        }
        var rowQuality = 'unknown';
        if (row.isWarning === true) rowQuality = 'warning';
        else if (row.quality) rowQuality = normalizeSlotQuality(row.quality);
        slots.push({
          timeMs: Math.max(0, timeMs),
          type: rowType,
          quality: rowQuality,
          rawQuality: row.rawQuality || '',
          tsDisplay: row.tsDisplay || '',
          source: 'dom',
        });
      }
    }

    var sorted = sortSlots(slots);
    var revision = computeRevision(sorted, durationMs);

    return {
      slots: sorted,
      durationMs: durationMs,
      fps: fps,
      source: source,
      complete: complete,
      autoMidrollEnabled: src.autoMidrollEnabled !== undefined ? !!src.autoMidrollEnabled : null,
      editorDisabled: !!src.shouldDisableAdBreaksEditor,
      revision: revision,
    };
  }

  function computeRevision(sortedSlots, durationMs) {
    var parts = [String(durationMs || 0)];
    for (var i = 0; i < sortedSlots.length; i++) {
      var s = sortedSlots[i];
      parts.push(s.timeMs + ':' + s.type + ':' + s.quality);
    }
    return parts.join('|');
  }

  // Exact multiset diff between two snapshots.
  // Matches identical (timeMs, type) entries first, returning added and removed entries.
  function diffSnapshots(beforeSlots, afterSlots) {
    var bCounts = new Map();
    var i, s, key;
    for (i = 0; i < beforeSlots.length; i++) {
      s = beforeSlots[i];
      key = s.timeMs + '|' + s.type;
      bCounts.set(key, (bCounts.get(key) || 0) + 1);
    }

    var added = [];
    for (i = 0; i < afterSlots.length; i++) {
      s = afterSlots[i];
      key = s.timeMs + '|' + s.type;
      var cnt = bCounts.get(key) || 0;
      if (cnt > 0) {
        bCounts.set(key, cnt - 1);
      } else {
        added.push(s);
      }
    }

    var aCounts = new Map();
    for (i = 0; i < afterSlots.length; i++) {
      s = afterSlots[i];
      key = s.timeMs + '|' + s.type;
      aCounts.set(key, (aCounts.get(key) || 0) + 1);
    }

    var removed = [];
    for (i = 0; i < beforeSlots.length; i++) {
      s = beforeSlots[i];
      key = s.timeMs + '|' + s.type;
      var ac = aCounts.get(key) || 0;
      if (ac > 0) {
        aCounts.set(key, ac - 1);
      } else {
        removed.push(s);
      }
    }

    return { added: added, removed: removed };
  }

  // Confirm that an insert mutation produced exactly one expected manual slot
  // near targetMs (allowing Studio frame snapping within toleranceMs).
  function verifySingleInsert(beforeSlots, afterSlots, targetMs, toleranceMs) {
    var tol = Number.isFinite(toleranceMs) && toleranceMs >= 0 ? toleranceMs : 1500;
    var diff = diffSnapshots(beforeSlots, afterSlots);
    if (diff.removed.length > 0) {
      return { ok: false, reason: 'unexpected_removal', diff: diff };
    }
    if (diff.added.length === 0) {
      return { ok: false, reason: 'no_change', diff: diff };
    }
    if (diff.added.length > 1) {
      return { ok: false, reason: 'multiple_additions', diff: diff };
    }
    var slot = diff.added[0];
    if (slot.type !== 'manual') {
      return { ok: false, reason: 'non_manual_addition', diff: diff };
    }
    if (Math.abs(slot.timeMs - targetMs) > tol) {
      return { ok: false, reason: 'timestamp_mismatch', slot: slot, diff: diff };
    }
    return { ok: true, slot: slot, diff: diff };
  }

  // Confirm that a delete mutation removed exactly one expected manual slot
  // at targetMs (within toleranceMs).
  function verifySingleDelete(beforeSlots, afterSlots, targetMs, toleranceMs) {
    var tol = Number.isFinite(toleranceMs) && toleranceMs >= 0 ? toleranceMs : 100;
    var diff = diffSnapshots(beforeSlots, afterSlots);
    if (diff.added.length > 0) {
      return { ok: false, reason: 'unexpected_addition', diff: diff };
    }
    if (diff.removed.length === 0) {
      return { ok: false, reason: 'no_change', diff: diff };
    }
    if (diff.removed.length > 1) {
      return { ok: false, reason: 'multiple_removals', diff: diff };
    }
    var slot = diff.removed[0];
    if (slot.type !== 'manual') {
      return { ok: false, reason: 'non_manual_removal', diff: diff };
    }
    if (Math.abs(slot.timeMs - targetMs) > tol) {
      return { ok: false, reason: 'timestamp_mismatch', slot: slot, diff: diff };
    }
    return { ok: true, slot: slot, diff: diff };
  }

  function isProtectedSlot(slot) {
    if (!slot) return true;
    return slot.type !== 'manual';
  }

  function isVerifiedWarning(slot) {
    return !!(slot && slot.type === 'manual' && slot.quality === 'warning');
  }

  var api = {
    normalizeSlotType: normalizeSlotType,
    normalizeSlotQuality: normalizeSlotQuality,
    parseFramestampToMs: parseFramestampToMs,
    formatMs: formatMs,
    normalizeSnapshot: normalizeSnapshot,
    diffSnapshots: diffSnapshots,
    verifySingleInsert: verifySingleInsert,
    verifySingleDelete: verifySingleDelete,
    isProtectedSlot: isProtectedSlot,
    isVerifiedWarning: isVerifiedWarning,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollSlots = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
