(function () {
  'use strict';

  // Idempotency / orphan-aware guard:
  // If a prior instance's chrome.runtime is still valid, defer to it.
  // If it was orphaned after extension reload, cleanly replace it.
  function selfRuntimeValid() {
    try { return !!(chrome.runtime && chrome.runtime.id); } catch (_) { return false; }
  }
  if (typeof window.__midRollAlive === 'function') {
    var incumbentAlive = false;
    try { incumbentAlive = window.__midRollAlive(); } catch (_) { incumbentAlive = false; }
    if (incumbentAlive) return;
  }
  window.__midRollAlive = function () { return selfRuntimeValid(); };

  // The lib/ modules export onto globalThis. Read them from there, not window: in Firefox a
  // content script's globalThis is a separate object from the page's window, so window.MidRoll*
  // is undefined and this script would crash before it registers its message listener.
  var Slots = globalThis.MidRollSlots;
  var Audio = globalThis.MidRollAudio;
  var Planner = globalThis.MidRollPlanner;
  var Executor = globalThis.MidRollExecutor;
  var TimelineOverlay = globalThis.MidRollTimelineOverlay;
  var StudioUI = globalThis.MidRollStudioUI;
  var Queue = globalThis.MidRollQueue;
  var QueueUI = globalThis.MidRollQueueUI;

  var PREFIX = '[MidRollMgr]';
  var PROTOCOL_VERSION = 2;
  var SETTINGS_V2_KEY = 'settingsV2';
  var LEGACY_SETTINGS_KEY = 'settings';
  var VERSION = (function () {
    try { return chrome.runtime.getManifest().version; } catch (_) { return '2.0.5'; }
  })();

  var SESSION_ID = 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  var MAX_LOG_HISTORY = 120;
  var logHistory = [];

  // Clean up any resources left behind by an orphaned earlier instance.
  if (window.__midRollCleanup) {
    try { window.__midRollCleanup(); } catch (_) {}
  }
  // After an extension update this script cannot see the old one's cleanup function, and in Firefox
  // the old one no longer runs. What it left on the page is dead, so take it off.
  document.querySelectorAll('#midroll-mgr-studio-host, #midroll-mgr-overlay-host, #midroll-mgr-queue-host')
    .forEach(function (el) { el.remove(); });

  function safeSendMessage(msg) {
    if (!selfRuntimeValid()) return;
    try {
      var p = chrome.runtime.sendMessage(msg, function () { void chrome.runtime.lastError; });
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (_) {}
  }

  function ensureRuntimeAlive() {
    if (selfRuntimeValid()) return true;
    try { if (window.__midRollCleanup) window.__midRollCleanup(); } catch (_) {}
    return false;
  }

  function log(text, level) {
    level = level || 'info';
    console.log(PREFIX, text);
    var entry = { text: text, level: level };
    logHistory.push(entry);
    if (logHistory.length > MAX_LOG_HISTORY) {
      logHistory.splice(0, logHistory.length - MAX_LOG_HISTORY);
    }
    safeSendMessage({ type: 'log', text: text, level: level });
  }

  function clearLogs() {
    logHistory = [];
  }

  // ─── Settings Sync (shared with popup) ───────────────────────

  var currentSettings = Object.assign({}, Planner.DEFAULT_SETTINGS);
  var settingsSaveTimer = null;

  function syncStorage() {
    if (!ensureRuntimeAlive()) return null;
    try {
      return (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) || null;
    } catch (_) {
      return null;
    }
  }

  function persistSettingsSoon() {
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(function () {
      var store = syncStorage();
      if (!store) return;
      var payload = {};
      payload[SETTINGS_V2_KEY] = currentSettings;
      try {
        store.set(payload, function () {
          if (selfRuntimeValid()) void chrome.runtime.lastError;
        });
      } catch (_) {}
    }, 250);
  }

  function loadStoredSettings(cb) {
    var store = syncStorage();
    if (!store) { if (cb) cb(); return; }
    try {
      store.get([SETTINGS_V2_KEY, LEGACY_SETTINGS_KEY], function (items) {
        if (!selfRuntimeValid()) return;
        if (!chrome.runtime.lastError && items) {
          if (items[SETTINGS_V2_KEY]) {
            currentSettings = Object.assign({}, Planner.DEFAULT_SETTINGS, items[SETTINGS_V2_KEY]);
          } else if (items[LEGACY_SETTINGS_KEY]) {
            currentSettings = Planner.migrateLegacySettings(items[LEGACY_SETTINGS_KEY]);
            persistSettingsSoon();
          }
        }
        if (cb) cb();
      });
    } catch (_) {
      if (cb) cb();
    }
  }

  function configFromSettings(s, strategyOverride) {
    var st = strategyOverride || s.strategy || 'quiet';
    var pacing = s.pacingMs || 50;
    if (st === 'cleanup') {
      return {
        strategy: 'cleanup',
        flaggedOnly: !!s.cleanupFlaggedOnly,
        minGapSec: s.cleanupMinGapSec || 60,
        pacingMs: pacing,
      };
    }
    if (st === 'interval') {
      return {
        strategy: 'interval',
        intervalSec: s.intervalSec || 60,
        startSec: Number.isFinite(s.intervalStartSec) ? s.intervalStartSec : 60,
        avoidExisting: !!s.intervalAvoidExisting,
        addEndpoints: !!s.intervalAddEndpoints,
        sponsorStartSec: s.sponsorStartSec,
        sponsorEndSec: s.sponsorEndSec,
        sponsorBufferSec: s.sponsorBufferSec != null ? s.sponsorBufferSec : 35,
        pacingMs: pacing,
      };
    }
    if (st === 'endpoints') {
      return { strategy: 'endpoints', pacingMs: pacing };
    }
    var presetKey = s.preset && Planner.CURVES[s.preset] ? s.preset : null;
    return {
      strategy: 'quiet',
      curve: presetKey,
      minGapSec: s.quietMinGapSec || 75,
      minSilenceMs: s.quietMinSilenceMs || 500,
      addEndpoints: !!s.quietAddEndpoints,
      avoidExisting: true,
      sponsorStartSec: s.sponsorStartSec,
      sponsorEndSec: s.sponsorEndSec,
      sponsorBufferSec: s.sponsorBufferSec != null ? s.sponsorBufferSec : 35,
      pacingMs: pacing,
    };
  }

  // ─── Scoped Studio DOM Helpers ───────────────────────────────

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findActivePanel() {
    var panels = document.querySelectorAll(SEL.panel);
    if (!panels.length) return null;
    for (var i = panels.length - 1; i >= 0; i--) {
      if (isVisible(panels[i])) return panels[i];
    }
    return panels[panels.length - 1];
  }

  function isOnContentListPage() {
    return /^https:\/\/studio\.youtube\.com\/channel\/[^/]+\/videos/.test(location.href);
  }

  function localStorageArea() {
    if (!ensureRuntimeAlive()) return null;
    try {
      return (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) || null;
    } catch (_) {
      return null;
    }
  }

  function loadGuidedQueue(cb) {
    var store = localStorageArea();
    if (!store || !Queue) { cb(null); return; }
    try {
      store.get(Queue.QUEUE_STORAGE_KEY, function (items) {
        if (!selfRuntimeValid()) return;
        if (chrome.runtime.lastError || !items) { cb(null); return; }
        var q = items[Queue.QUEUE_STORAGE_KEY];
        if (q && Queue.isQueueExpired(q)) {
          try {
            store.remove(Queue.QUEUE_STORAGE_KEY, function () {
              if (selfRuntimeValid()) void chrome.runtime.lastError;
            });
          } catch (_) {}
          cb(null);
          return;
        }
        if (!q) { cb(null); return; }
        cb(q);
      });
    } catch (_) {
      cb(null);
    }
  }

  // The queue with this page's video as the current one, whatever another tab stored.
  function loadQueueForPage(cb) {
    loadGuidedQueue(function (stored) {
      cb(Queue.syncQueueToVideo(stored, Queue.extractVideoIdFromHref(location.href)), stored);
    });
  }

  function saveGuidedQueue(q, cb) {
    var store = localStorageArea();
    if (!store || !Queue) { if (cb) cb(); return; }
    try {
      if (!q || !q.active) {
        store.remove(Queue.QUEUE_STORAGE_KEY, function () {
          if (selfRuntimeValid()) void chrome.runtime.lastError;
          if (cb) cb();
        });
        return;
      }
      var payload = {};
      payload[Queue.QUEUE_STORAGE_KEY] = q;
      store.set(payload, function () {
        if (selfRuntimeValid()) void chrome.runtime.lastError;
        if (cb) cb();
      });
    } catch (_) {
      if (cb) cb();
    }
  }

  function readContentListRows() {
    if (!Queue) return { all: [], selected: [] };
    var rowEls = document.querySelectorAll('ytcp-video-row');
    var all = [];
    var selected = [];
    for (var i = 0; i < rowEls.length; i++) {
      var row = rowEls[i];
      if (!row || typeof row.querySelector !== 'function') continue;
      var link = row.querySelector('a[href*="/video/"]');
      if (!link) continue;
      var videoId = Queue.extractVideoIdFromHref(link.getAttribute('href') || link.href);
      if (!videoId) continue;

      var titleEl = row.querySelector('#video-title, a.video-title-link, [id*="title"]');
      var title = (titleEl && titleEl.textContent ? titleEl.textContent.trim() : '') || videoId;

      var durEl = row.querySelector('.label.ytcp-thumbnail, ytcp-thumbnail .label, [class*="duration"], .badge-shape-wiz__text');
      var durationSec = durEl ? Queue.parseDurationTextToSec(durEl.textContent) : null;

      var cb = row.querySelector('ytcp-checkbox-lit, [role="checkbox"], input[type="checkbox"]');
      var isChecked = !!(cb && (
        cb.checked === true ||
        (typeof cb.hasAttribute === 'function' && cb.hasAttribute('checked')) ||
        (typeof cb.getAttribute === 'function' && cb.getAttribute('aria-checked') === 'true')
      ));

      var item = { videoId: videoId, title: title, durationSec: durationSec };
      all.push(item);
      if (isChecked) selected.push(item);
    }
    return { all: all, selected: selected };
  }

  var collectingPages = false;
  var launcherGate = Queue ? Queue.createLauncherGate() : null;
  var collectStopRequested = false;
  var lastQueueStatusNote = '';
  var landedVideoId = null; // the video page this tab is on, once the queue was matched to it

  function findNextPageButton() {
    var btn = document.querySelector('ytcp-icon-button#navigate-after, #navigate-after, [aria-label*="Next page" i]');
    if (!btn) return null;
    var disabled = btn.disabled === true ||
      btn.hasAttribute('disabled') ||
      btn.getAttribute('aria-disabled') === 'true';
    return disabled ? null : btn;
  }

  function contentPageSignature(rows) {
    if (!rows || !rows.length) return '';
    return rows.slice(0, 5).map(function (r) { return r.videoId; }).join(',') + '|' + rows.length;
  }

  async function waitForNextPageRows(prevSig, timeoutMs) {
    var deadline = Date.now() + (timeoutMs || 8000);
    while (Date.now() < deadline) {
      if (collectStopRequested || !isOnContentListPage()) return null;
      await new Promise(function (r) { setTimeout(r, 250); });
      var rows = readContentListRows().all;
      var sig = contentPageSignature(rows);
      if (sig && sig !== prevSig) return rows;
    }
    return null;
  }

  async function collectAllContentPages() {
    if (collectingPages || !isOnContentListPage()) return;
    collectingPages = true;
    collectStopRequested = false;
    lastQueueStatusNote = '';

    var pagesCollected = 0;
    var queue = await new Promise(function (resolve) { loadGuidedQueue(resolve); });

    try {
      while (!collectStopRequested && isOnContentListPage()) {
        var rows = readContentListRows().all;
        var prevSig = contentPageSignature(rows);
        var appended = Queue.appendToQueue(queue, rows);
        queue = appended.queue;
        pagesCollected++;

        await new Promise(function (resolve) { saveGuidedQueue(queue, resolve); });

        var sum = Queue.getQueueSummary(queue);
        if (queueUI && launcherGate.isOpen()) {
          queueUI.renderContentListLauncher({
            collecting: true,
            pagesCollected: pagesCollected,
            queuedEligible: sum.remaining,
          });
        }

        var nextBtn = findNextPageButton();
        if (!nextBtn || collectStopRequested) break;

        // Paced click on Studio's own Next page button (~1.2s between pages).
        await new Promise(function (r) { setTimeout(r, 1200); });
        if (collectStopRequested || !isOnContentListPage()) break;

        var clickTarget = nextBtn.querySelector('button') || nextBtn;
        clickTarget.click();

        var nextRows = await waitForNextPageRows(prevSig, 8000);
        if (!nextRows) break;
      }

      var finalSum = Queue.getQueueSummary(queue);
      lastQueueStatusNote = 'Collected ' + finalSum.remaining + ' eligible videos across ' + pagesCollected +
        (pagesCollected === 1 ? ' page.' : ' pages.');
    } finally {
      collectingPages = false;
      collectStopRequested = false;
      refreshGuidedQueueUI();
    }
  }

  var queueUI = (Queue && QueueUI) ? QueueUI.createQueueUI({
    onStartFromList: function (mode) {
      var rows = readContentListRows();
      var source = mode === 'selected' ? rows.selected : rows.all;
      var q = Queue.createQueue(source);
      var first = Queue.getCurrentItem(q);
      if (!first) {
        log('No eligible 8m+ videos found to queue.', 'warn');
        return;
      }
      saveGuidedQueue(q, function () {
        location.href = Queue.monetizationAdsUrl(first.videoId);
      });
    },
    onAddPage: function (mode) {
      var rows = readContentListRows();
      var source = mode === 'selected' ? rows.selected : rows.all;
      loadGuidedQueue(function (existing) {
        var res = Queue.appendToQueue(existing, source);
        saveGuidedQueue(res.queue, function () {
          lastQueueStatusNote = 'Added ' + res.addedEligible + ' eligible' +
            (res.skippedShort ? (', skipped ' + res.skippedShort + ' <8m') : '') +
            (res.duplicates ? (', ' + res.duplicates + ' already queued') : '') + '.';
          refreshGuidedQueueUI();
        });
      });
    },
    onCollectAllPages: function () {
      collectAllContentPages();
    },
    onStopCollect: function () {
      collectStopRequested = true;
    },
    onResumeQueue: function () {
      loadGuidedQueue(function (q) {
        var cur = Queue.getCurrentItem(q);
        if (cur) location.href = Queue.monetizationAdsUrl(cur.videoId);
      });
    },
    onNext: function () {
      advanceAndNavigate('done');
    },
    onSkip: function (reason) {
      advanceAndNavigate('skipped', reason);
    },
    onClear: function () {
      collectStopRequested = true;
      lastQueueStatusNote = '';
      saveGuidedQueue(null, function () {
        refreshGuidedQueueUI();
      });
    },
    onDismiss: function () {
      collectStopRequested = true;
      lastQueueStatusNote = '';
      launcherGate.close();
      if (queueUI) queueUI.hide();
    },
  }) : null;

  function advanceAndNavigate(outcome, reason) {
    loadQueueForPage(function (q) {
      if (!q) {
        if (queueUI) queueUI.hide();
        return;
      }
      var res = Queue.advanceQueue(q, outcome, reason);
      saveGuidedQueue(res.finished ? null : res.queue, function () {
        if (res.finished || !res.nextItem) {
          if (queueUI) queueUI.hide();
          log('Guided Queue complete!', 'info');
          return;
        }
        location.href = Queue.monetizationAdsUrl(res.nextItem.videoId);
      });
    });
  }

  function refreshGuidedQueueUI() {
    if (!queueUI || !Queue) return;
    if (collectingPages) return;
    if (isOnContentListPage()) {
      landedVideoId = null;
      if (!launcherGate.isOpen()) {
        queueUI.hide();
        return;
      }
      var rows = readContentListRows();
      var eligibleVisible = rows.all.filter(function (v) {
        return v.durationSec === null || v.durationSec >= Queue.MIN_MIDROLL_DURATION_SEC;
      }).length;
      loadGuidedQueue(function (q) {
        // The read is async: the launcher may have been closed, or the page left, meanwhile.
        if (!launcherGate.isOpen() || !isOnContentListPage() || collectingPages) return;
        var sum = q ? Queue.getQueueSummary(q) : null;
        queueUI.renderContentListLauncher({
          selectedCount: rows.selected.length,
          eligibleVisibleCount: eligibleVisible,
          hasActiveQueue: !!(q && q.active),
          queuedEligible: sum ? sum.remaining : 0,
          hasNextPage: !!findNextPageButton(),
          statusNote: lastQueueStatusNote,
        });
      });
      return;
    }

    loadQueueForPage(function (q, stored) {
      var pageVideoId = Queue.extractVideoIdFromHref(location.href);
      var justLanded = pageVideoId !== landedVideoId;
      landedVideoId = pageVideoId;
      if (!q || !q.active) {
        queueUI.hide();
        return;
      }
      // Only on landing: on every redraw, two tabs would keep overwriting each other's queue.
      if (justLanded && q !== stored) saveGuidedQueue(q);

      var panel = findActivePanel();
      var ineligibleReason = null;
      if (lastSnapshot && lastSnapshot.editorDisabled) {
        ineligibleReason = 'Mid-roll editor disabled on this video';
      } else if (lastSnapshot && lastSnapshot.durationMs > 0 && lastSnapshot.durationMs < Queue.MIN_MIDROLL_DURATION_SEC * 1000) {
        ineligibleReason = 'Under 8 minutes';
      }
      queueUI.renderActiveQueueBar(q, {
        editorOpen: !!panel,
        ineligibleReason: ineligibleReason,
      });
    });
  }

  function isOnMonetizationPage() {
    return /^https:\/\/studio\.youtube\.com\/video\/[^/]+\/monetization/.test(location.href);
  }

  function readDomFallbackRows(panel) {
    if (!panel) return [];
    var rows = panel.querySelectorAll(SEL.row);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row.isConnected) continue;
      var tsInput = row.querySelector(SEL.rowTimestampInput);
      var tsValue = tsInput ? tsInput.value : '';
      var hasDeleteBtn = !!row.querySelector(SEL.rowDeleteBtn);
      var qualityContainer = row.querySelector(SEL.rowQualityContainer);
      var hasWarningAttr = row.classList.contains('is-warning') || row.hasAttribute('is-warning');
      var hasWarningIcon = !!(qualityContainer && qualityContainer.querySelector('[is-warning], .warning, iron-icon, yt-icon'));
      out.push({
        tsDisplay: tsValue,
        hasDeleteBtn: hasDeleteBtn,
        isWarning: hasWarningAttr || hasWarningIcon,
      });
    }
    return out;
  }

  function findInsertButton(panel) {
    if (!panel) return null;
    var btn = panel.querySelector(SEL.insertBtn + ' button') || panel.querySelector(SEL.insertBtn);
    if (btn) return btn;
    var buttons = panel.querySelectorAll('ytcp-button');
    for (var i = 0; i < buttons.length; i++) {
      var tid = buttons[i].getAttribute('test-id') || '';
      if (tid.indexOf('insert') !== -1 || tid.indexOf('add-ad') !== -1) {
        return buttons[i].querySelector('button') || buttons[i];
      }
    }
    return null;
  }

  function findManualRowDeleteBtn(panel, targetMs) {
    if (!panel) return null;
    var rows = panel.querySelectorAll(SEL.row);
    var bestBtn = null;
    var bestDist = Infinity;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row.isConnected) continue;
      var delBtn = row.querySelector(SEL.rowDeleteBtn);
      if (!delBtn) continue;
      var tsInput = row.querySelector(SEL.rowTimestampInput);
      if (!tsInput) continue;
      var rowMs = Slots.parseFramestampToMs(tsInput.value);
      if (!Number.isFinite(rowMs)) continue;
      var dist = Math.abs(rowMs - targetMs);
      if (dist < bestDist && dist <= 1500) {
        bestDist = dist;
        bestBtn = delBtn;
      }
    }
    return bestBtn;
  }

  function waitForPanelMutation(timeoutMs) {
    return new Promise(function (resolve) {
      var panel = findActivePanel();
      if (!panel) {
        setTimeout(resolve, timeoutMs);
        return;
      }
      var settled = false;
      var obs = null;
      var timer = null;

      function finish() {
        if (settled) return;
        settled = true;
        if (obs) { try { obs.disconnect(); } catch (_) {} }
        if (timer) clearTimeout(timer);
        resolve();
      }

      obs = new MutationObserver(finish);
      obs.observe(panel, { childList: true, subtree: true, attributes: true });
      timer = setTimeout(finish, timeoutMs);
    });
  }

  // ─── Versioned MAIN-World Bridge Client ──────────────────────

  var reqSeq = 0;
  var pendingRequests = new Map();

  function onBridgeResponse(e) {
    var msg;
    try {
      msg = typeof e.detail === 'string' ? JSON.parse(e.detail) : e.detail;
    } catch (_) {
      return;
    }
    if (!msg || msg.version !== PROTOCOL_VERSION || msg.sessionId !== SESSION_ID || !msg.requestId) return;
    var entry = pendingRequests.get(msg.requestId);
    if (!entry) return;
    pendingRequests.delete(msg.requestId);
    clearTimeout(entry.timer);
    entry.resolve(msg);
  }

  document.addEventListener('ytadopt-response-v2', onBridgeResponse);

  function callBridge(operation, payload, timeoutMs) {
    var id = SESSION_ID + '_r' + (++reqSeq);
    var limit = timeoutMs || 3500;
    return new Promise(function (resolve) {
      var timer = setTimeout(function () {
        if (!pendingRequests.has(id)) return;
        pendingRequests.delete(id);
        resolve({ success: false, info: operation + ' timed out', data: null });
      }, limit);

      pendingRequests.set(id, { resolve: resolve, timer: timer });

      var reqStr = JSON.stringify({
        version: PROTOCOL_VERSION,
        sessionId: SESSION_ID,
        requestId: id,
        operation: operation,
        payload: payload || {},
      });
      document.dispatchEvent(new CustomEvent('ytadopt-request-v2', { detail: reqStr }));
    });
  }

  function clearPendingBridgeRequests() {
    pendingRequests.forEach(function (entry) {
      clearTimeout(entry.timer);
      entry.resolve({ success: false, info: 'Session reset', data: null });
    });
    pendingRequests.clear();
  }

  // ─── Cached Envelope, Analysis & Snapshot Helpers ────────────

  var cachedEnvelope = null;
  var cachedAnalysis = null; // { envelope, minSilenceMs, result } for the latest waveform and setting
  var lastSnapshot = null;
  var lastAnalysis = null;
  var lastPlan = null;
  var activePanelRef = null;
  var lastHref = location.href;

  async function fetchSnapshot() {
    var panel = findActivePanel();
    if (!panel) return null;

    var res = await callBridge('snapshot', {}, 2500);
    if (res && res.success && res.data && res.data.panelFound) {
      if (Array.isArray(res.data.renderData) || Array.isArray(res.data.adBreaks)) {
        return Slots.normalizeSnapshot(res.data);
      }
      return Slots.normalizeSnapshot({
        durationMs: res.data.durationMs || 0,
        fps: res.data.fps,
        domRows: readDomFallbackRows(panel),
        domComplete: true,
        shouldDisableAdBreaksEditor: !!res.data.shouldDisableAdBreaksEditor,
      });
    }

    return Slots.normalizeSnapshot({
      durationMs: 0,
      domRows: readDomFallbackRows(panel),
      domComplete: true,
    });
  }

  async function fetchEnvelope() {
    var res = await callBridge('envelope', { windowMs: Audio.DEFAULT_WINDOW_MS, hopMs: Audio.DEFAULT_HOP_MS }, 8000);
    if (!res || !res.success || !res.data || !res.data.b64) {
      return {
        ok: false,
        reason: (res && res.info) || 'Audio waveform unavailable',
        unreadable: !!(res && res.data && res.data.unreadable),
      };
    }
    var d = res.data;
    if (cachedEnvelope && cachedEnvelope.key === d.key) {
      return { ok: true, envelope: cachedEnvelope };
    }
    var rms = Audio.decodeRmsFromBase64(d.b64, d.maxRms, d.length);
    cachedEnvelope = {
      key: d.key,
      rms: rms,
      hopMs: d.hopMs,
      windowMs: d.windowMs,
      durationMs: d.durationMs,
      sampleRate: d.sampleRate,
    };
    return { ok: true, envelope: cachedEnvelope };
  }

  // Studio re-renders often while the editor is open, and each settled re-render rebuilds the plan.
  function analyzeCached(envelope, minSilenceMs) {
    if (!cachedAnalysis || cachedAnalysis.envelope !== envelope || cachedAnalysis.minSilenceMs !== minSilenceMs) {
      cachedAnalysis = {
        envelope: envelope,
        minSilenceMs: minSilenceMs,
        result: Audio.analyzeEnvelope(envelope, { minSilenceMs: minSilenceMs }),
      };
    }
    return cachedAnalysis.result;
  }

  // ─── Embedded Studio UI & Live Timeline Overlay ──────────────

  var timelineOverlay = TimelineOverlay ? TimelineOverlay.createTimelineOverlay({
    onSelectMarker: function (marker) {
      if (studioUI) studioUI.selectMarkerFromOverlay(marker);
    },
    onAlignmentChange: function (status) {
      if (studioUI) studioUI.updateState({ overlayStatus: status });
    },
  }) : null;

  var lastSettingsChangeAt = -Infinity;

  var studioUI = StudioUI ? StudioUI.createStudioUI({
    onSettingsChange: function (nextSettings) {
      currentSettings = Object.assign({}, currentSettings, nextSettings);
      embeddedRefreshSeq++; // a plan still being built is for the old settings
      persistSettingsSoon();
      // A held arrow key or quick clicks wait, so they do not build a plan each. Not Date.now(), which can be
      // set back, and not a wait of 0, which scheduleEmbeddedRefresh() turns into its 250 ms default.
      var now = performance.now();
      scheduleEmbeddedRefresh(now - lastSettingsChangeAt < 120 ? 120 : 1);
      lastSettingsChangeAt = now;
    },
    onSelectionChange: function () {
      refreshOverlayOnly();
    },
    onSeek: function (ms) {
      callBridge('seek', { ms: ms }, 2500).then(function () {
        refreshOverlayOnly();
      });
    },
    onApply: function (opts) {
      var cfg = configFromSettings(currentSettings);
      cfg.excludedKeys = (opts && opts.excludedKeys) || [];
      cfg.expectedCount = opts && opts.expectedCount;
      handleApply(cfg);
    },
    onPause: function () { executor.pause('Paused by user'); },
    onResume: function () { executor.resume(); },
    onStop: function () { executor.stop(); },
    onRevert: function () { handleRevert(configFromSettings(currentSettings)); },
  }) : null;

  var embeddedRefreshSeq = 0;
  var embeddedRefreshTimer = null;
  var waveformWait = null; // { panel, seq, tried } after a plan failed without a waveform or video length

  async function refreshOverlayOnly() {
    if (!timelineOverlay) return;
    var panel = findActivePanel();
    if (!panel || !lastPlan || !lastSnapshot || lastSnapshot.editorDisabled) {
      timelineOverlay.hide('inactive');
      return;
    }
    var geoRes = await callBridge('geometry', {}, 1500);
    if (!ensureRuntimeAlive()) return;
    if (!geoRes || !geoRes.success || !geoRes.data) {
      timelineOverlay.hide('no_geometry');
      return;
    }
    var strategy = currentSettings.strategy || 'quiet';
    var activeCurve = (strategy === 'quiet' && currentSettings.preset && Planner.CURVES[currentSettings.preset])
      ? Planner.CURVES[currentSettings.preset]
      : null;
    var minGapMs = strategy === 'quiet'
      ? ((activeCurve ? activeCurve.minGapSec : (currentSettings.quietMinGapSec || 75)) * 1000)
      : (strategy === 'interval' && currentSettings.intervalAvoidExisting ? (currentSettings.intervalSec || 60) * 1000 : 0);

    var mountContainer = (panel && panel.closest('dialog, tp-yt-paper-dialog, ytcp-uploads-dialog')) || document.body;

    timelineOverlay.update({
      visible: true,
      mountContainer: mountContainer,
      isDark: studioUI ? studioUI.isDarkTheme() : true,
      geometry: geoRes.data,
      plan: lastPlan,
      analysis: lastAnalysis,
      existingSlots: lastSnapshot.slots || [],
      excludedKeys: studioUI ? studioUI.getExcludedKeys() : new Set(),
      selectedKey: studioUI ? studioUI.getSelectedKey() : null,
      minGapMs: minGapMs,
      showExclusions: strategy === 'quiet' || (strategy === 'interval' && !!currentSettings.intervalAvoidExisting),
    });
  }

  async function refreshEmbeddedSurface() {
    // After an update this can be the old script, which must not put its bar back.
    if (!ensureRuntimeAlive()) return;
    if (executor.getState().state !== 'idle') return;
    var panel = findActivePanel();
    if (!panel) {
      if (studioUI) studioUI.unmount();
      if (timelineOverlay) timelineOverlay.hide('no_panel');
      return;
    }
    if (studioUI) {
      studioUI.mount(panel);
      studioUI.updateState({
        settings: currentSettings,
        runState: executor.getState(),
      });
    }

    var seq = ++embeddedRefreshSeq;
    var cfg = configFromSettings(currentSettings);
    var built = await buildCurrentPlanDetailed(cfg);
    if (seq !== embeddedRefreshSeq || executor.getState().state !== 'idle') return;

    waveformWait = built.needsWaveform ? { panel: panel, seq: seq, tried: !!built.unreadable } : null;
    lastSnapshot = built.snapshot || null;
    lastAnalysis = built.analysis || null;
    lastPlan = built.plan || null;

    if (studioUI) {
      studioUI.updateState({
        settings: currentSettings,
        snapshot: lastSnapshot,
        analysis: lastAnalysis,
        plan: lastPlan,
        errorText: built.plan && !built.plan.ok ? built.plan.reason : null,
        runState: executor.getState(),
      });
    }
    await refreshOverlayOnly();
  }

  function scheduleEmbeddedRefresh(delayMs) {
    clearTimeout(embeddedRefreshTimer);
    embeddedRefreshTimer = setTimeout(function () {
      refreshEmbeddedSurface().catch(function () {});
    }, delayMs || 250);
  }

  // Asks the page only whether the waveform and the video length are there, so nothing is drawn while
  // one is missing. A hidden editor keeps its wait: Studio can show it again without adding or removing
  // an element, and then nothing else would start the plan.
  async function checkForWaveform() {
    var wait = waveformWait;
    function canRefresh() {
      return wait && wait === waveformWait && wait.seq === embeddedRefreshSeq && executor.getState().state === 'idle';
    }
    if (!canRefresh() || !isVisible(wait.panel) || findActivePanel() !== wait.panel) return;
    var res = await callBridge('capabilities', {}, 2500);
    if (!canRefresh()) return;
    if (!res.data || !res.data.waveformReady || !(res.data.durationMs > 0)) {
      wait.tried = false;
    } else if (wait.tried) {
      waveformWait = null; // both were there for the last try too, so another would fail the same way
    } else {
      wait.tried = true;
      scheduleEmbeddedRefresh(1);
    }
  }

  // ─── Executor Wiring ─────────────────────────────────────────

  var executor = Executor.createExecutor({
    getSnapshot: fetchSnapshot,
    seek: async function (ms) {
      var res = await callBridge('seek', { ms: ms }, 3000);
      return {
        success: !!(res && res.success),
        info: (res && res.info) || '',
        playheadMs: res && res.data && Number.isFinite(res.data.playheadMs) ? res.data.playheadMs : null,
      };
    },
    clickInsert: async function () {
      var panel = findActivePanel();
      var btn = findInsertButton(panel);
      if (!btn) return false;
      btn.click();
      return true;
    },
    clickDelete: async function (slot) {
      var panel = findActivePanel();
      var btn = findManualRowDeleteBtn(panel, slot.timeMs);
      if (!btn) return false;
      try { btn.scrollIntoView({ block: 'center' }); } catch (_) {}
      await new Promise(function (r) { setTimeout(r, 20); });
      btn.click();
      return true;
    },
    waitForDomChange: waitForPanelMutation,
    isTabHidden: function () { return !!document.hidden; },
    onLog: function (text, level) { log(text, level); },
    onProgress: function (prog) {
      if (studioUI) studioUI.updateState({ runState: prog });
      safeSendMessage({ type: 'progress', progress: prog });
    },
  });

  function resetEditorSession(reason) {
    if (executor.getState().state !== 'idle') {
      executor.stop();
      log('Session changed (' + reason + '); stopped active run', 'warn');
    }
    cachedEnvelope = null;
    cachedAnalysis = null;
    lastSnapshot = null;
    lastAnalysis = null;
    lastPlan = null;
    waveformWait = null;
    clearTimeout(embeddedRefreshTimer);
    embeddedRefreshTimer = null;
    embeddedRefreshSeq++; // a plan still being built is for the old session
    executor.resetJournal();
    clearPendingBridgeRequests();
    if (timelineOverlay) timelineOverlay.hide(reason);
    if (studioUI) {
      studioUI.resetSession();
      studioUI.unmount();
    }
  }

  // ─── Readiness Detection & Watchers ──────────────────────────

  async function checkReadiness() {
    var panel = findActivePanel();
    var onMonetization = isOnMonetizationPage();
    var runState = executor.getState();

    if (!panel) {
      return {
        ready: false,
        reason: onMonetization ? 'Options panel not found' : 'Open the mid-roll ad slots editor',
        durationSec: 0,
        runState: runState,
        logs: logHistory.slice(),
      };
    }

    var snap = await fetchSnapshot();
    var slotCount = snap ? snap.slots.length : panel.querySelectorAll(SEL.row).length;
    var durSec = snap && snap.durationMs > 0 ? snap.durationMs / 1000 : 0;

    if (snap && snap.editorDisabled) {
      return {
        ready: false,
        reason: 'Mid-roll editor is disabled for this video',
        durationSec: durSec,
        runState: runState,
        logs: logHistory.slice(),
      };
    }

    var contextStr = onMonetization ? '' : ' (upload dialog)';
    var durNote = durSec > 0 ? (', ' + Slots.formatMs(durSec * 1000, false) + ' long') : ' (duration loading...)';
    return {
      ready: true,
      reason: 'Ready (' + slotCount + ' ad slots' + durNote + ')' + contextStr,
      durationSec: durSec,
      runState: runState,
      logs: logHistory.slice(),
    };
  }

  var readinessDebounce = null;
  function scheduleStatusBroadcast() {
    if (!ensureRuntimeAlive()) return;
    clearTimeout(readinessDebounce);
    readinessDebounce = setTimeout(function () {
      if (!ensureRuntimeAlive()) return;
      var panel = findActivePanel();
      var isNewPanel = panel !== activePanelRef;
      if (isNewPanel) {
        if (activePanelRef !== null) resetEditorSession('editor remounted');
        activePanelRef = panel;
      }
      if (panel) {
        // The page has just settled, so a new editor's first plan has nothing to wait for. Not 0, which
        // scheduleEmbeddedRefresh() turns into its 250 ms default.
        if (executor.getState().state === 'idle') scheduleEmbeddedRefresh(isNewPanel ? 1 : 180);
      } else {
        if (studioUI) studioUI.unmount();
        if (timelineOverlay) timelineOverlay.hide('no_panel');
      }
      refreshGuidedQueueUI();
      checkReadiness().then(function (state) {
        if (!selfRuntimeValid()) return;
        safeSendMessage({
          type: 'status',
          ready: state.ready,
          info: state.reason,
          durationSec: state.durationSec,
          runState: state.runState,
        });
      }).catch(function () {});
    }, 450);
  }

  var observer = new MutationObserver(scheduleStatusBroadcast);
  observer.observe(document.body, { childList: true, subtree: true });

  var urlTimer = setInterval(function () {
    if (!ensureRuntimeAlive()) return;
    if (location.href !== lastHref) {
      lastHref = location.href;
      resetEditorSession('navigation');
      scheduleStatusBroadcast();
    }
    checkForWaveform();
  }, 1000);

  function onVisibilityChange() {
    if (!ensureRuntimeAlive()) return;
    if (document.hidden && executor.getState().state === 'running') {
      executor.pause('Tab became hidden');
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  var geoTickTimer = null;
  function onViewportShift(ev) {
    if (!ensureRuntimeAlive()) return;
    // Ignore interactions inside our own embedded UI so typing/clicking inputs never triggers overlay redraws.
    if (ev && ev.target && ev.target.id === 'midroll-mgr-studio-host') return;
    clearTimeout(geoTickTimer);
    geoTickTimer = setTimeout(function () {
      if (!ensureRuntimeAlive()) return;
      refreshOverlayOnly().catch(function () {});
    }, 75);
  }
  window.addEventListener('resize', onViewportShift);
  window.addEventListener('scroll', onViewportShift, true);
  // Catch Studio timeline zoom button clicks, zoom slider drags/inputs, and horizontal wheel pans.
  document.addEventListener('click', onViewportShift, true);
  document.addEventListener('wheel', onViewportShift, { passive: true, capture: true });
  document.addEventListener('pointerup', onViewportShift, true);
  document.addEventListener('input', onViewportShift, true);
  document.addEventListener('change', onViewportShift, true);

  function sameSettings(a, b) {
    return Object.keys(Object.assign({}, a, b)).every(function (key) { return a[key] === b[key]; });
  }

  function onStorageChanged(changes, area) {
    if (area !== 'sync' || !changes[SETTINGS_V2_KEY]) return;
    var next = changes[SETTINGS_V2_KEY].newValue;
    if (!next || typeof next !== 'object') return;
    var merged = Object.assign({}, Planner.DEFAULT_SETTINGS, next);
    if (sameSettings(merged, currentSettings)) return;
    currentSettings = merged;
    embeddedRefreshSeq++;
    if (studioUI) studioUI.updateState({ settings: currentSettings });
    if (executor.getState().state === 'idle') scheduleEmbeddedRefresh(150);
  }
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  window.__midRollCleanup = function () {
    try { observer.disconnect(); } catch (_) {}
    try { clearInterval(urlTimer); } catch (_) {}
    try { document.removeEventListener('ytadopt-response-v2', onBridgeResponse); } catch (_) {}
    try { document.removeEventListener('visibilitychange', onVisibilityChange); } catch (_) {}
    try { window.removeEventListener('resize', onViewportShift); } catch (_) {}
    try { window.removeEventListener('scroll', onViewportShift, true); } catch (_) {}
    try { document.removeEventListener('click', onViewportShift, true); } catch (_) {}
    try { document.removeEventListener('wheel', onViewportShift, true); } catch (_) {}
    try { document.removeEventListener('pointerup', onViewportShift, true); } catch (_) {}
    try { document.removeEventListener('input', onViewportShift, true); } catch (_) {}
    try { document.removeEventListener('change', onViewportShift, true); } catch (_) {}
    try {
      if (chrome.storage && chrome.storage.onChanged) chrome.storage.onChanged.removeListener(onStorageChanged);
    } catch (_) {}
    if (studioUI) studioUI.unmount();
    if (timelineOverlay) timelineOverlay.destroy();
    if (queueUI) queueUI.hide();
    clearPendingBridgeRequests();
  };

  loadStoredSettings(function () {
    scheduleStatusBroadcast();
  });

  // ─── Planning & Execution Entry Points ───────────────────────

  function summarizeSkipped(skipped) {
    var autoConflicts = 0;
    var existingConflicts = 0;
    var outscored = 0;
    for (var i = 0; i < skipped.length; i++) {
      if (skipped[i].category === 'auto_conflict') autoConflicts++;
      else if (skipped[i].category === 'existing_conflict') existingConflicts++;
      else if (skipped[i].category === 'outscored') outscored++;
    }
    var parts = [];
    if (autoConflicts > 0) parts.push(autoConflicts + ' auto');
    if (existingConflicts > 0) parts.push(existingConflicts + ' existing');
    if (outscored > 0) parts.push(outscored + ' weaker');
    return parts.join(', ');
  }

  async function buildCurrentPlanDetailed(config) {
    var snap = await fetchSnapshot();
    if (!snap) return { snapshot: null, analysis: null, plan: { ok: false, reason: 'Mid-roll editor panel not found' } };
    if (snap.editorDisabled) return { snapshot: snap, analysis: null, plan: { ok: false, reason: 'Mid-roll editor is disabled for this video' } };

    var strategy = (config && config.strategy) || 'quiet';
    var analysis = null;
    if (strategy === 'quiet') {
      var envRes = await fetchEnvelope();
      // The length can arrive after the snapshot was read, while the envelope waits for it.
      if (!envRes.ok || !(snap.durationMs > 0)) {
        return {
          snapshot: snap,
          analysis: null,
          needsWaveform: true,
          unreadable: !!envRes.unreadable,
          plan: { ok: false, strategy: strategy, reason: envRes.reason || 'Video duration unavailable' },
        };
      }
      analysis = analyzeCached(envRes.envelope, config.minSilenceMs || 500);
      if (!analysis.ok) {
        return {
          snapshot: snap,
          analysis: analysis,
          plan: {
            ok: false,
            strategy: strategy,
            reason: analysis.reason === 'flat_zero_waveform' || analysis.reason === 'flat_constant_waveform'
              ? 'Audio waveform has no dynamic range yet; use Intervals or wait for processing.'
              : analysis.reason,
          },
        };
      }
    }

    var plan = Planner.buildPlan(snap, analysis, config);
    return { snapshot: snap, analysis: analysis, plan: plan };
  }

  function normOpt(v, fallback) {
    return v != null ? v : fallback;
  }

  function samePlanConfig(a, b) {
    if (!a || !b || a.strategy !== b.strategy) return false;
    if (a.strategy === 'cleanup') {
      return !!a.flaggedOnly === !!b.flaggedOnly && a.minGapSec === b.minGapSec;
    }
    if (a.strategy === 'interval') {
      return a.intervalSec === b.intervalSec &&
        a.startSec === b.startSec &&
        !!a.avoidExisting === !!b.avoidExisting &&
        !!a.addEndpoints === !!b.addEndpoints &&
        normOpt(a.sponsorStartSec, null) === normOpt(b.sponsorStartSec, null) &&
        normOpt(a.sponsorEndSec, null) === normOpt(b.sponsorEndSec, null) &&
        normOpt(a.sponsorBufferSec, 35) === normOpt(b.sponsorBufferSec, 35);
    }
    if (a.strategy === 'quiet') {
      return (a.curve || null) === (b.curve || null) &&
        a.minGapSec === b.minGapSec &&
        a.minSilenceMs === b.minSilenceMs &&
        !!a.addEndpoints === !!b.addEndpoints &&
        normOpt(a.sponsorStartSec, null) === normOpt(b.sponsorStartSec, null) &&
        normOpt(a.sponsorEndSec, null) === normOpt(b.sponsorEndSec, null) &&
        normOpt(a.sponsorBufferSec, 35) === normOpt(b.sponsorBufferSec, 35);
    }
    return false;
  }

  function activeExcludedKeysForConfig(config) {
    if (!studioUI || !config || config.strategy === 'endpoints') return [];
    var currentCfg = configFromSettings(currentSettings, currentSettings.strategy);
    if (!samePlanConfig(config, currentCfg)) return [];
    return Array.from(studioUI.getExcludedKeys());
  }

  async function handlePreview(config) {
    var built = await buildCurrentPlanDetailed(config);
    var plan = built.plan;
    if (!plan || !plan.ok) {
      return { ok: false, reason: (plan && plan.reason) || 'Unable to compute preview' };
    }
    var excl = new Set(Array.isArray(config && config.excludedKeys) ? config.excludedKeys : activeExcludedKeysForConfig(config));
    var additionsCount = plan.additions.filter(function (a) { return !excl.has('add:' + a.timeMs); }).length;
    var removalsCount = plan.removals.filter(function (r) { return !excl.has('rem:' + r.timeMs); }).length;
    var stats = plan.stats ? Object.assign({}, plan.stats) : plan.stats;
    if (plan.strategy === 'cleanup' && stats) {
      stats.keeping = stats.found - removalsCount;
      stats.removing = removalsCount;
    }
    return {
      ok: true,
      strategy: plan.strategy,
      revision: plan.revision,
      additionsCount: additionsCount,
      removalsCount: removalsCount,
      existingCount: plan.existingCount,
      skippedCount: plan.skipped.length,
      skippedDetail: summarizeSkipped(plan.skipped),
      stats: stats,
    };
  }

  // True when the bar's button showed another count than the plan has now, for example because the
  // slots in Studio changed since. The refresh after the run then shows the new count.
  function countChanged(config, count) {
    if (!Number.isFinite(config.expectedCount) || config.expectedCount === count) return false;
    log('Nothing was changed: the plan now has ' + count + ', not ' + config.expectedCount + '. Check the new count and try again.', 'warn');
    return true;
  }

  async function applyPlan(config) {
    var built = await buildCurrentPlanDetailed(config);
    var plan = built.plan;
    if (!plan || !plan.ok) {
      log('Aborted: ' + ((plan && plan.reason) || 'Unable to build plan'), 'error');
      return;
    }

    var excl = new Set(Array.isArray(config.excludedKeys) ? config.excludedKeys : []);

    if (plan.strategy === 'cleanup') {
      var filteredRemovals = plan.removals.filter(function (r) { return !excl.has('rem:' + r.timeMs); });
      if (countChanged(config, filteredRemovals.length)) return;
      log('Found ' + plan.stats.found + ' slots: keeping ' + (plan.stats.found - filteredRemovals.length) + ', removing ' + filteredRemovals.length);
      safeSendMessage({
        type: 'summary',
        found: plan.stats.found,
        keeping: plan.stats.found - filteredRemovals.length,
        deleting: filteredRemovals.length,
      });
      if (!filteredRemovals.length) {
        log('Nothing to remove; all slots pass filter.');
        return;
      }
      var delRes = await executor.runDeletions(filteredRemovals, { pacingMs: config.pacingMs });
      log('Removed ' + delRes.confirmed + '/' + delRes.total + ' slots.');
    } else {
      var filteredAdditions = plan.additions.filter(function (a) { return !excl.has('add:' + a.timeMs); });
      if (countChanged(config, filteredAdditions.length)) return;
      log('Planned ' + filteredAdditions.length + ' additions (' + plan.existingCount + ' existing, ' + plan.skipped.length + ' skipped)');
      if (!filteredAdditions.length) {
        log('No new slots to add with current settings.');
        return;
      }
      var filteredPlan = Object.assign({}, plan, { additions: filteredAdditions });
      var insRes = await executor.runInsertions(filteredPlan, { pacingMs: config.pacingMs });
      log('Added ' + insRes.confirmed + '/' + insRes.total + ' slots. Review and click Continue/Save in Studio.');
    }
  }

  async function handleApply(config) {
    clearLogs();
    log('=== Starting ' + (config.strategy || 'quiet') + ' run (v' + VERSION + ') ===');
    try {
      await applyPlan(config);
    } catch (err) {
      log('Unexpected error: ' + ((err && err.message) || String(err)), 'error');
    }
    log('=== Complete ===');
    // Sent after every run, one with nothing to do included: the popup's end notice waits for it.
    safeSendMessage({ type: 'done', runState: executor.getState() });
    scheduleEmbeddedRefresh(200);
  }

  async function handleRevert(config) {
    log('=== Reverting last run (v' + VERSION + ') ===');
    try {
      var revRes = await executor.revertLastRun({ pacingMs: (config && config.pacingMs) || 50 });
      if (!revRes.ok) {
        log('Revert skipped: ' + revRes.reason, 'warn');
      } else {
        log('Reverted ' + revRes.confirmed + '/' + revRes.total + ' slots.');
      }
    } catch (err) {
      log('Revert error: ' + ((err && err.message) || String(err)), 'error');
    }
    log('=== Complete ===');
    safeSendMessage({ type: 'done', runState: executor.getState() });
    scheduleEmbeddedRefresh(200);
  }

  // ─── Message Listener ────────────────────────────────────────

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || !msg.type) return;

    if (msg.type === 'ping') {
      sendResponse({ alive: true, version: VERSION });
      return;
    }
    if (msg.type === 'checkReady') {
      checkReadiness()
        .then(function (res) { sendResponse(res); })
        .catch(function () { sendResponse({ ready: false, reason: 'Status check failed' }); });
      return true;
    }
    if (msg.type === 'focusEmbedded') {
      var ok = studioUI ? studioUI.focus() : false;
      sendResponse({ ok: ok });
      return;
    }
    if (msg.type === 'getQueue') {
      loadQueueForPage(function (q) {
        sendResponse({ queue: q, summary: q ? Queue.getQueueSummary(q) : null, current: q ? Queue.getCurrentItem(q) : null });
      });
      return true;
    }
    if (msg.type === 'nextQueue') {
      advanceAndNavigate('done');
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'skipQueue') {
      advanceAndNavigate('skipped', msg.reason || 'Skipped from popup');
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'openQueueLauncher') {
      if (!queueUI || !isOnContentListPage()) {
        sendResponse({ ok: false });
        return;
      }
      launcherGate.open();
      refreshGuidedQueueUI();
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'clearQueue') {
      saveGuidedQueue(null, function () {
        if (queueUI) queueUI.hide();
        sendResponse({ ok: true });
      });
      return true;
    }
    if (msg.type === 'preview') {
      handlePreview(msg.config)
        .then(function (res) { sendResponse(res); })
        .catch(function (err) { sendResponse({ ok: false, reason: (err && err.message) || 'Preview failed' }); });
      return true;
    }
    if (msg.type === 'apply') {
      if (executor.getState().state !== 'idle') {
        sendResponse({ started: false, reason: 'A run is already in progress' });
        return;
      }
      sendResponse({ started: true });
      var applyCfg = Object.assign({}, msg.config || {});
      if (!Array.isArray(applyCfg.excludedKeys)) {
        applyCfg.excludedKeys = activeExcludedKeysForConfig(applyCfg);
      }
      handleApply(applyCfg);
      return true;
    }
    if (msg.type === 'pause') {
      sendResponse({ ok: executor.pause('Paused by user'), runState: executor.getState() });
      return;
    }
    if (msg.type === 'resume') {
      sendResponse({ ok: executor.resume(), runState: executor.getState() });
      return;
    }
    if (msg.type === 'stop') {
      sendResponse({ ok: executor.stop(), runState: executor.getState() });
      return;
    }
    if (msg.type === 'revert') {
      if (executor.getState().state !== 'idle') {
        sendResponse({ started: false, reason: 'Stop or finish the current run first' });
        return;
      }
      if (!executor.getState().canRevert) {
        sendResponse({ started: false, reason: 'Nothing to revert from this session' });
        return;
      }
      sendResponse({ started: true });
      handleRevert(msg.config || {});
      return true;
    }
  });
})();
