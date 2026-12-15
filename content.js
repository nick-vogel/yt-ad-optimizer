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

  var Slots = window.MidRollSlots;
  var Audio = window.MidRollAudio;
  var Planner = window.MidRollPlanner;
  var Executor = window.MidRollExecutor;

  var PREFIX = '[MidRollMgr]';
  var PROTOCOL_VERSION = 2;
  var VERSION = (function () {
    try { return chrome.runtime.getManifest().version; } catch (_) { return '2.0.0'; }
  })();

  var SESSION_ID = 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  var MAX_LOG_HISTORY = 120;
  var logHistory = [];

  // Clean up any resources left behind by an orphaned earlier instance.
  if (window.__midRollCleanup) {
    try { window.__midRollCleanup(); } catch (_) {}
  }

  function safeSendMessage(msg) {
    try { chrome.runtime.sendMessage(msg); } catch (_) {}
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
      // Only consider rows that actually expose a delete button (manual slots).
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

  // ─── Cached Envelope & Snapshot Helpers ──────────────────────

  var cachedEnvelope = null; // { key, rms, hopMs, windowMs, durationMs, sampleRate }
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
      // Panel found via bridge, but neither model array exposed: use scoped DOM fallback.
      return Slots.normalizeSnapshot({
        durationMs: res.data.durationMs || 0,
        domRows: readDomFallbackRows(panel),
        domComplete: true,
        shouldDisableAdBreaksEditor: !!res.data.shouldDisableAdBreaksEditor,
      });
    }

    // Bridge unavailable fallback: read DOM rows directly.
    return Slots.normalizeSnapshot({
      durationMs: 0,
      domRows: readDomFallbackRows(panel),
      domComplete: true,
    });
  }

  async function fetchEnvelope() {
    var res = await callBridge('envelope', { windowMs: Audio.DEFAULT_WINDOW_MS, hopMs: Audio.DEFAULT_HOP_MS }, 8000);
    if (!res || !res.success || !res.data || !res.data.b64) {
      return { ok: false, reason: (res && res.info) || 'Audio waveform unavailable' };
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
      await new Promise(function (r) { setTimeout(r, 40); });
      btn.click();
      return true;
    },
    waitForDomChange: waitForPanelMutation,
    isTabHidden: function () { return !!document.hidden; },
    onLog: function (text, level) { log(text, level); },
    onProgress: function (prog) {
      safeSendMessage({ type: 'progress', progress: prog });
    },
  });

  function resetEditorSession(reason) {
    if (executor.getState().state !== 'idle') {
      executor.stop();
      log('Session changed (' + reason + '); stopped active run', 'warn');
    }
    cachedEnvelope = null;
    executor.resetJournal();
    clearPendingBridgeRequests();
  }

  // ─── Readiness Detection ─────────────────────────────────────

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
    clearTimeout(readinessDebounce);
    readinessDebounce = setTimeout(function () {
      var panel = findActivePanel();
      if (panel !== activePanelRef) {
        if (activePanelRef !== null) resetEditorSession('editor remounted');
        activePanelRef = panel;
      }
      checkReadiness().then(function (state) {
        safeSendMessage({
          type: 'status',
          ready: state.ready,
          info: state.reason,
          durationSec: state.durationSec,
          runState: state.runState,
        });
      }).catch(function () {});
    }, 500);
  }

  var observer = new MutationObserver(scheduleStatusBroadcast);
  observer.observe(document.body, { childList: true, subtree: true });

  var urlTimer = setInterval(function () {
    if (location.href !== lastHref) {
      lastHref = location.href;
      resetEditorSession('navigation');
      scheduleStatusBroadcast();
    }
  }, 1000);

  function onVisibilityChange() {
    if (document.hidden && executor.getState().state === 'running') {
      executor.pause('Tab became hidden');
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  window.__midRollCleanup = function () {
    try { observer.disconnect(); } catch (_) {}
    try { clearInterval(urlTimer); } catch (_) {}
    try { document.removeEventListener('ytadopt-response-v2', onBridgeResponse); } catch (_) {}
    try { document.removeEventListener('visibilitychange', onVisibilityChange); } catch (_) {}
    clearPendingBridgeRequests();
  };

  scheduleStatusBroadcast();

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

  async function buildCurrentPlan(config) {
    var snap = await fetchSnapshot();
    if (!snap) return { ok: false, reason: 'Mid-roll editor panel not found' };
    if (snap.editorDisabled) return { ok: false, reason: 'Mid-roll editor is disabled for this video' };

    var strategy = (config && config.strategy) || 'quiet';
    var analysis = null;
    if (strategy === 'quiet') {
      var envRes = await fetchEnvelope();
      if (!envRes.ok) {
        return { ok: false, strategy: 'quiet', reason: envRes.reason };
      }
      analysis = Audio.analyzeEnvelope(envRes.envelope, {
        minSilenceMs: config.minSilenceMs || 750,
      });
      if (!analysis.ok) {
        return {
          ok: false,
          strategy: 'quiet',
          reason: analysis.reason === 'flat_zero_waveform' || analysis.reason === 'flat_constant_waveform'
            ? 'Audio waveform has no dynamic range yet; use Intervals or wait for processing.'
            : analysis.reason,
        };
      }
    }

    return Planner.buildPlan(snap, analysis, config);
  }

  async function handlePreview(config) {
    var plan = await buildCurrentPlan(config);
    if (!plan || !plan.ok) {
      return { ok: false, reason: (plan && plan.reason) || 'Unable to compute preview' };
    }
    return {
      ok: true,
      strategy: plan.strategy,
      revision: plan.revision,
      additionsCount: plan.additions.length,
      removalsCount: plan.removals.length,
      existingCount: plan.existingCount,
      skippedCount: plan.skipped.length,
      skippedDetail: summarizeSkipped(plan.skipped),
      stats: plan.stats,
    };
  }

  async function handleApply(config) {
    clearLogs();
    log('=== Starting ' + (config.strategy || 'quiet') + ' run (v' + VERSION + ') ===');
    try {
      var plan = await buildCurrentPlan(config);
      if (!plan || !plan.ok) {
        log('Aborted: ' + ((plan && plan.reason) || 'Unable to build plan'), 'error');
        log('=== Complete ===');
        return;
      }

      if (plan.strategy === 'cleanup') {
        log('Found ' + plan.stats.found + ' slots: keeping ' + plan.stats.keeping + ', removing ' + plan.stats.removing);
        safeSendMessage({
          type: 'summary',
          found: plan.stats.found,
          keeping: plan.stats.keeping,
          deleting: plan.stats.removing,
        });
        if (!plan.removals.length) {
          log('Nothing to remove; all slots pass filter.');
          log('=== Complete ===');
          return;
        }
        var delRes = await executor.runDeletions(plan.removals, { pacingMs: config.pacingMs });
        log('Removed ' + delRes.confirmed + '/' + delRes.total + ' slots.');
      } else {
        log('Planned ' + plan.additions.length + ' additions (' + plan.existingCount + ' existing, ' + plan.skipped.length + ' skipped)');
        if (!plan.additions.length) {
          log('No new slots to add with current settings.');
          log('=== Complete ===');
          return;
        }
        var insRes = await executor.runInsertions(plan, { pacingMs: config.pacingMs });
        log('Added ' + insRes.confirmed + '/' + insRes.total + ' slots. Review and click Continue/Save in Studio.');
      }
    } catch (err) {
      log('Unexpected error: ' + ((err && err.message) || String(err)), 'error');
    }
    log('=== Complete ===');
    safeSendMessage({ type: 'done', runState: executor.getState() });
  }

  async function handleRevert(config) {
    log('=== Reverting last run (v' + VERSION + ') ===');
    try {
      var revRes = await executor.revertLastRun({ pacingMs: (config && config.pacingMs) || 250 });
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
      handleApply(msg.config || {});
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
