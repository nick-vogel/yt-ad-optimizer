(function (root) {
  'use strict';

  var MIN_MIDROLL_DURATION_SEC = 480; // YouTube requires 8+ minutes for mid-roll ads
  var QUEUE_TTL_MS = 24 * 60 * 60 * 1000;
  var QUEUE_STORAGE_KEY = 'guidedQueueV2';

  function extractVideoIdFromHref(href) {
    if (!href || typeof href !== 'string') return null;
    var m = href.match(/\/video\/([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : null;
  }

  function parseDurationTextToSec(str) {
    if (!str || typeof str !== 'string') return null;
    var trimmed = str.trim();
    if (!/^\d{1,2}(:\d{2}){1,2}$/.test(trimmed)) return null;
    var parts = trimmed.split(':').map(Number);
    if (parts.some(function (n) { return !Number.isFinite(n) || n < 0; })) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }

  function monetizationAdsUrl(videoId) {
    return 'https://studio.youtube.com/video/' + encodeURIComponent(videoId) + '/monetization/ads';
  }

  function isQueueExpired(queue, nowMs) {
    if (!queue || !queue.active || !Array.isArray(queue.items) || !queue.items.length) return true;
    var now = Number.isFinite(nowMs) ? nowMs : Date.now();
    return queue.createdAt > 0 && (now - queue.createdAt) > QUEUE_TTL_MS;
  }

  function findNextPendingIndex(items, startIdx) {
    for (var i = Math.max(0, startIdx || 0); i < items.length; i++) {
      if (items[i].status === 'pending' || items[i].status === 'current') return i;
    }
    return -1;
  }

  function createQueue(rawVideos, nowMs) {
    var seen = new Set();
    var items = [];
    for (var i = 0; i < (rawVideos || []).length; i++) {
      var v = rawVideos[i];
      if (!v || !v.videoId || seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      var dur = Number.isFinite(v.durationSec) ? v.durationSec : null;
      var tooShort = dur !== null && dur > 0 && dur < MIN_MIDROLL_DURATION_SEC;
      items.push({
        videoId: String(v.videoId),
        title: (v.title || v.videoId).trim(),
        durationSec: dur,
        status: tooShort ? 'skipped' : 'pending',
        skipReason: tooShort ? 'Under 8 minutes' : '',
      });
    }

    var firstIdx = findNextPendingIndex(items, 0);
    if (firstIdx >= 0) items[firstIdx].status = 'current';

    return {
      active: firstIdx >= 0,
      createdAt: Number.isFinite(nowMs) ? nowMs : Date.now(),
      items: items,
      currentIndex: firstIdx,
    };
  }

  function getCurrentItem(queue) {
    if (!queue || !queue.active || queue.currentIndex < 0 || queue.currentIndex >= queue.items.length) {
      return null;
    }
    return queue.items[queue.currentIndex];
  }

  // Makes the video on the page the current one. Returns the same object when nothing changes, so
  // the caller can tell whether there is anything to save.
  function syncQueueToVideo(queue, videoId) {
    if (!queue || !queue.active || !videoId) return queue;
    var idx = queue.items.findIndex(function (it) { return it.videoId === videoId; });
    if (idx === -1 || (queue.currentIndex === idx && queue.items[idx].status !== 'pending')) return queue;
    var copy = Object.assign({}, queue, {
      items: queue.items.map(function (it) { return Object.assign({}, it); }),
      currentIndex: idx,
    });
    var previous = copy.items[queue.currentIndex];
    if (previous && previous.status === 'current') previous.status = 'pending';
    if (copy.items[idx].status === 'pending') copy.items[idx].status = 'current';
    return copy;
  }

  function advanceQueue(queue, outcome, skipReason) {
    if (!queue || !queue.active) {
      return { queue: queue, nextItem: null, finished: true };
    }
    var copy = Object.assign({}, queue, {
      items: queue.items.map(function (it) { return Object.assign({}, it); }),
    });

    if (copy.currentIndex >= 0 && copy.currentIndex < copy.items.length) {
      var cur = copy.items[copy.currentIndex];
      cur.status = outcome === 'skipped' ? 'skipped' : 'done';
      if (outcome === 'skipped' && skipReason) cur.skipReason = skipReason;
    }

    var nextIdx = findNextPendingIndex(copy.items, copy.currentIndex + 1);
    if (nextIdx === -1) {
      // Wrap check for any earlier pending items if user jumped out of order
      nextIdx = findNextPendingIndex(copy.items, 0);
    }

    if (nextIdx === -1) {
      copy.active = false;
      copy.currentIndex = -1;
      return { queue: copy, nextItem: null, finished: true };
    }

    copy.items[nextIdx].status = 'current';
    copy.currentIndex = nextIdx;
    return { queue: copy, nextItem: copy.items[nextIdx], finished: false };
  }

  function getQueueSummary(queue) {
    if (!queue || !Array.isArray(queue.items)) {
      return { active: false, total: 0, eligible: 0, done: 0, skipped: 0, remaining: 0, currentNum: 0 };
    }
    var done = 0;
    var skipped = 0;
    var pending = 0;
    var currentNum = 0;
    var eligible = 0;
    for (var i = 0; i < queue.items.length; i++) {
      var st = queue.items[i].status;
      // The current video can be one that is already done, when the user goes back to it.
      if (i === queue.currentIndex) currentNum = done + 1;
      if (st === 'done') { done++; eligible++; }
      else if (st === 'current' || st === 'pending') { pending++; eligible++; }
      else if (st === 'skipped') { skipped++; }
    }
    return {
      active: !!queue.active,
      total: queue.items.length,
      eligible: eligible,
      done: done,
      skipped: skipped,
      remaining: pending,
      currentNum: currentNum,
    };
  }

  function appendToQueue(existingQueue, rawVideos, nowMs) {
    if (!existingQueue || !Array.isArray(existingQueue.items) || !existingQueue.items.length) {
      var fresh = createQueue(rawVideos, nowMs);
      var freshSummary = getQueueSummary(fresh);
      return {
        queue: fresh,
        addedEligible: freshSummary.eligible,
        skippedShort: freshSummary.skipped,
        duplicates: 0,
      };
    }

    var copy = Object.assign({}, existingQueue, {
      createdAt: Number.isFinite(nowMs) ? nowMs : Date.now(),
      items: existingQueue.items.map(function (it) { return Object.assign({}, it); }),
    });

    var seen = new Set(copy.items.map(function (it) { return it.videoId; }));
    var addedEligible = 0;
    var skippedShort = 0;
    var duplicates = 0;

    for (var i = 0; i < (rawVideos || []).length; i++) {
      var v = rawVideos[i];
      if (!v || !v.videoId) continue;
      var id = String(v.videoId);
      if (seen.has(id)) {
        duplicates++;
        continue;
      }
      seen.add(id);
      var dur = Number.isFinite(v.durationSec) ? v.durationSec : null;
      var tooShort = dur !== null && dur > 0 && dur < MIN_MIDROLL_DURATION_SEC;
      copy.items.push({
        videoId: id,
        title: (v.title || id).trim(),
        durationSec: dur,
        status: tooShort ? 'skipped' : 'pending',
        skipReason: tooShort ? 'Under 8 minutes' : '',
      });
      if (tooShort) skippedShort++;
      else addedEligible++;
    }

    if (!copy.active || copy.currentIndex < 0) {
      var firstIdx = findNextPendingIndex(copy.items, 0);
      if (firstIdx >= 0) {
        copy.items[firstIdx].status = 'current';
        copy.currentIndex = firstIdx;
        copy.active = true;
      }
    }

    return {
      queue: copy,
      addedEligible: addedEligible,
      skippedShort: skippedShort,
      duplicates: duplicates,
    };
  }

  // The Content list launcher stays closed until the user opens it from the popup.
  // Held in memory only, never in any storage, so every page load and every
  // extension update starts with it closed.
  function createLauncherGate() {
    var opened = false;
    return {
      isOpen: function () { return opened; },
      open: function () { opened = true; },
      close: function () { opened = false; },
    };
  }

  var api = {
    MIN_MIDROLL_DURATION_SEC: MIN_MIDROLL_DURATION_SEC,
    QUEUE_TTL_MS: QUEUE_TTL_MS,
    QUEUE_STORAGE_KEY: QUEUE_STORAGE_KEY,
    extractVideoIdFromHref: extractVideoIdFromHref,
    parseDurationTextToSec: parseDurationTextToSec,
    monetizationAdsUrl: monetizationAdsUrl,
    isQueueExpired: isQueueExpired,
    createQueue: createQueue,
    appendToQueue: appendToQueue,
    getCurrentItem: getCurrentItem,
    syncQueueToVideo: syncQueueToVideo,
    advanceQueue: advanceQueue,
    getQueueSummary: getQueueSummary,
    createLauncherGate: createLauncherGate,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollQueue = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
