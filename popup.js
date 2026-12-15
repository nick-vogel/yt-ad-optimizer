(function () {
  'use strict';

  var Planner = window.MidRollPlanner;
  var Slots = window.MidRollSlots;

  var statusDot = document.getElementById('status-dot');
  var statusText = document.getElementById('status-text');
  var focusStudioBtn = document.getElementById('focus-studio-btn');
  var previewEl = document.getElementById('preview');
  var progressBar = document.getElementById('progress-bar');
  var progressTitle = document.getElementById('progress-title');
  var progressSub = document.getElementById('progress-sub');
  var pauseBtn = document.getElementById('pause-btn');
  var stopBtn = document.getElementById('stop-btn');
  var revertBtn = document.getElementById('revert-btn');
  var summaryEl = document.getElementById('summary');
  var logArea = document.getElementById('log-area');

  var quietApplyBtn = document.getElementById('quiet-apply-btn');
  var intervalApplyBtn = document.getElementById('interval-apply-btn');
  var endpointsBtn = document.getElementById('endpoints-btn');
  var cleanupApplyBtn = document.getElementById('cleanup-apply-btn');
  var healApplyBtn = document.getElementById('heal-apply-btn');
  var queueCard = document.getElementById('queue-card');
  var queueTitle = document.getElementById('queue-title');
  var queueSub = document.getElementById('queue-sub');
  var queueNextBtn = document.getElementById('queue-next-btn');
  var queueSkipBtn = document.getElementById('queue-skip-btn');
  var queueClearBtn = document.getElementById('queue-clear-btn');

  var quietMinGapInput = document.getElementById('quiet-min-gap');
  var quietMinDurationInput = document.getElementById('quiet-min-duration');
  var quietAddEndpointsCb = document.getElementById('quiet-add-endpoints');

  var intervalSecInput = document.getElementById('interval-sec');
  var intervalStartInput = document.getElementById('interval-start');
  var intervalAvoidExistingCb = document.getElementById('interval-avoid-existing');
  var intervalAddEndpointsCb = document.getElementById('interval-add-endpoints');

  var cleanupFlaggedOnlyCb = document.getElementById('cleanup-flagged-only');
  var cleanupIntervalGroup = document.getElementById('cleanup-interval-group');
  var cleanupMinGapInput = document.getElementById('cleanup-min-gap');

  var pacingMsInput = document.getElementById('pacing-ms');
  var pacingReadout = document.getElementById('pacing-readout');

  var isReady = false;
  var activeTabId = null;
  var runState = { state: 'idle', canRevert: false };
  var settings = Object.assign({}, Planner.DEFAULT_SETTINGS);

  var SETTINGS_V2_KEY = 'settingsV2';
  var LEGACY_SETTINGS_KEY = 'settings';
  var SAVE_DEBOUNCE_MS = 300;
  var saveTimer = null;

  // ─── Tabs & Presets ──────────────────────────────────────────

  var tabs = document.querySelectorAll('.tab');
  var presetBtns = document.querySelectorAll('.preset-btn');

  function activateTab(tabName) {
    settings.strategy = tabName;
    tabs.forEach(function (t) {
      t.classList.toggle('active', t.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-content').forEach(function (c) {
      c.classList.toggle('active', c.id === 'tab-' + tabName);
    });
    document.querySelectorAll('.quiet-only-opt').forEach(function (el) {
      el.style.display = tabName === 'quiet' ? 'block' : 'none';
    });
    scheduleSave();
    requestPreview();
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      activateTab(tab.dataset.tab);
    });
  });

  function syncPresetHighlight() {
    var activePreset = settings.preset && Planner.PRESETS[settings.preset]
      ? settings.preset
      : Planner.detectPreset(settings.quietMinGapSec, settings.quietMinSilenceMs);
    presetBtns.forEach(function (b) {
      b.classList.toggle('active', b.dataset.preset === activePreset);
    });
  }

  presetBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var p = Planner.PRESETS[btn.dataset.preset];
      if (!p) return;
      settings.preset = btn.dataset.preset;
      settings.quietMinGapSec = p.minGapSec;
      settings.quietMinSilenceMs = p.minSilenceMs;
      quietMinGapInput.value = String(p.minGapSec);
      quietMinDurationInput.value = String(p.minSilenceMs / 1000);
      syncPresetHighlight();
      scheduleSave();
      requestPreview();
    });
  });

  function updatePacingReadout() {
    var ms = parseInt(pacingMsInput.value, 10);
    pacingReadout.textContent = isNaN(ms) ? '' : '= ' + (ms / 1000) + ' s';
  }

  function syncCleanupVisibility() {
    cleanupIntervalGroup.style.display = cleanupFlaggedOnlyCb.checked ? 'none' : 'block';
  }

  // ─── Settings Persistence (with v1.4 migration) ──────────────

  function syncStorage() {
    return (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) || null;
  }

  function readControlsIntoSettings() {
    var qGap = parseInt(quietMinGapInput.value, 10);
    if (Number.isFinite(qGap) && qGap >= 1) {
      if (qGap !== settings.quietMinGapSec) settings.preset = 'custom';
      settings.quietMinGapSec = qGap;
    }

    var qDurSec = parseFloat(quietMinDurationInput.value);
    if (Number.isFinite(qDurSec) && qDurSec >= 0.25) {
      settings.quietMinSilenceMs = Math.max(250, Math.round(qDurSec * 1000));
    }
    settings.quietAddEndpoints = !!quietAddEndpointsCb.checked;

    var iSec = parseInt(intervalSecInput.value, 10);
    if (Number.isFinite(iSec) && iSec >= 1) settings.intervalSec = iSec;

    var iStart = parseInt(intervalStartInput.value, 10);
    if (Number.isFinite(iStart) && iStart >= 0) settings.intervalStartSec = iStart;

    settings.intervalAvoidExisting = !!intervalAvoidExistingCb.checked;
    settings.intervalAddEndpoints = !!intervalAddEndpointsCb.checked;

    settings.cleanupFlaggedOnly = !!cleanupFlaggedOnlyCb.checked;
    var cGap = parseInt(cleanupMinGapInput.value, 10);
    if (Number.isFinite(cGap) && cGap >= 1) settings.cleanupMinGapSec = cGap;

    var pMs = parseInt(pacingMsInput.value, 10);
    if (Number.isFinite(pMs) && pMs >= 50) settings.pacingMs = Math.min(2000, pMs);

    syncPresetHighlight();
    updatePacingReadout();
    syncCleanupVisibility();
  }

  function applySettingsToControls() {
    quietMinGapInput.value = String(settings.quietMinGapSec);
    quietMinDurationInput.value = String(settings.quietMinSilenceMs / 1000);
    quietAddEndpointsCb.checked = !!settings.quietAddEndpoints;

    intervalSecInput.value = String(settings.intervalSec);
    intervalStartInput.value = String(settings.intervalStartSec);
    intervalAvoidExistingCb.checked = !!settings.intervalAvoidExisting;
    intervalAddEndpointsCb.checked = !!settings.intervalAddEndpoints;

    cleanupFlaggedOnlyCb.checked = !!settings.cleanupFlaggedOnly;
    cleanupMinGapInput.value = String(settings.cleanupMinGapSec);

    pacingMsInput.value = String(settings.pacingMs);

    syncPresetHighlight();
    updatePacingReadout();
    syncCleanupVisibility();
    activateTab(settings.strategy || 'quiet');
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    var store = syncStorage();
    if (!store) return;
    var payload = {};
    payload[SETTINGS_V2_KEY] = settings;
    store.set(payload, function () { void chrome.runtime.lastError; });
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DEBOUNCE_MS);
  }

  function flushPendingSave() {
    if (saveTimer !== null) saveNow();
  }

  function loadSettings(done) {
    var store = syncStorage();
    if (!store) {
      applySettingsToControls();
      return done();
    }
    store.get([SETTINGS_V2_KEY, LEGACY_SETTINGS_KEY], function (items) {
      if (!chrome.runtime.lastError && items) {
        if (items[SETTINGS_V2_KEY]) {
          settings = Object.assign({}, Planner.DEFAULT_SETTINGS, items[SETTINGS_V2_KEY]);
        } else if (items[LEGACY_SETTINGS_KEY]) {
          settings = Planner.migrateLegacySettings(items[LEGACY_SETTINGS_KEY]);
          saveNow();
        }
      }
      applySettingsToControls();
      done();
    });
  }

  [
    quietMinGapInput, quietMinDurationInput, quietAddEndpointsCb,
    intervalSecInput, intervalStartInput, intervalAvoidExistingCb, intervalAddEndpointsCb,
    cleanupFlaggedOnlyCb, cleanupMinGapInput, pacingMsInput,
  ].forEach(function (el) {
    if (!el) return;
    var onChange = function () {
      readControlsIntoSettings();
      scheduleSave();
      schedulePreview();
    };
    el.addEventListener('input', onChange);
    el.addEventListener('change', onChange);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushPendingSave();
  });
  window.addEventListener('pagehide', flushPendingSave);

  // ─── Config & Live Preview ───────────────────────────────────

  function buildConfig(strategyOverride) {
    readControlsIntoSettings();
    var strategy = strategyOverride || settings.strategy || 'quiet';
    if (strategy === 'heal') {
      return {
        strategy: 'heal',
        minGapSec: settings.cleanupMinGapSec || 30,
        minSilenceMs: settings.quietMinSilenceMs || 500,
        pacingMs: settings.pacingMs,
      };
    }
    if (strategy === 'cleanup') {
      return {
        strategy: 'cleanup',
        flaggedOnly: settings.cleanupFlaggedOnly,
        minGapSec: settings.cleanupMinGapSec,
        pacingMs: settings.pacingMs,
      };
    }
    if (strategy === 'interval') {
      return {
        strategy: 'interval',
        intervalSec: settings.intervalSec,
        startSec: settings.intervalStartSec,
        avoidExisting: settings.intervalAvoidExisting,
        addEndpoints: settings.intervalAddEndpoints,
        pacingMs: settings.pacingMs,
      };
    }
    if (strategy === 'endpoints') {
      return {
        strategy: 'endpoints',
        pacingMs: settings.pacingMs,
      };
    }
    var presetKey = settings.preset && Planner.CURVES[settings.preset] ? settings.preset : null;
    return {
      strategy: 'quiet',
      curve: presetKey,
      minGapSec: settings.quietMinGapSec,
      minSilenceMs: settings.quietMinSilenceMs,
      addEndpoints: settings.quietAddEndpoints,
      avoidExisting: true,
      sponsorStartSec: settings.sponsorStartSec,
      sponsorEndSec: settings.sponsorEndSec,
      sponsorBufferSec: settings.sponsorBufferSec != null ? settings.sponsorBufferSec : 35,
      pacingMs: settings.pacingMs,
    };
  }

  var previewToken = 0;
  var previewDebounce = null;

  function setPreview(text, isWarn) {
    previewEl.textContent = text || '';
    previewEl.classList.toggle('warn', !!isWarn);
    previewEl.style.display = text ? 'block' : 'none';
  }

  function updateActionLabels(res) {
    if (!res || !res.ok) {
      quietApplyBtn.textContent = 'Add Quiet Breaks';
      intervalApplyBtn.textContent = 'Insert Ad Slots';
      cleanupApplyBtn.textContent = 'Run Cleanup';
      return;
    }
    if (res.strategy === 'quiet') {
      quietApplyBtn.textContent = res.additionsCount > 0
        ? ('Add ' + res.additionsCount + (res.additionsCount === 1 ? ' Quiet Break' : ' Quiet Breaks'))
        : 'No Quiet Breaks to Add';
    } else if (res.strategy === 'interval') {
      intervalApplyBtn.textContent = res.additionsCount > 0
        ? ('Add ' + res.additionsCount + (res.additionsCount === 1 ? ' Slot' : ' Slots'))
        : 'No Slots to Add';
    } else if (res.strategy === 'cleanup') {
      cleanupApplyBtn.textContent = res.removalsCount > 0
        ? ('Remove ' + res.removalsCount + (res.removalsCount === 1 ? ' Slot' : ' Slots'))
        : 'Nothing to Remove';
    }
  }

  function requestPreview() {
    var busy = runState && runState.state !== 'idle';
    if (!isReady || !activeTabId || busy) {
      setPreview('');
      return;
    }
    var config = buildConfig();
    if (config.strategy === 'quiet') setPreview('Analyzing audio waveform...');
    var token = ++previewToken;

    chrome.tabs.sendMessage(activeTabId, { type: 'preview', config: config }, function (res) {
      if (token !== previewToken) return;
      if (chrome.runtime.lastError || !res) {
        setPreview('');
        return;
      }
      updateActionLabels(res);
      if (!res.ok) {
        setPreview(res.reason || 'Preview unavailable', true);
        return;
      }
      if (res.strategy === 'cleanup') {
        setPreview(
          res.removalsCount + ' to remove · ' + res.stats.keeping + ' kept · ' + res.existingCount + ' total'
        );
      } else {
        var line = res.additionsCount + ' proposed · ' + res.existingCount + ' existing';
        if (res.skippedCount > 0) {
          line += ' · ' + res.skippedCount + ' skipped';
          if (res.skippedDetail) line += ' (' + res.skippedDetail + ')';
        }
        setPreview(line);
      }
    });
  }

  function schedulePreview() {
    clearTimeout(previewDebounce);
    previewDebounce = setTimeout(requestPreview, 280);
  }

  // ─── Status, Progress & Logging ──────────────────────────────

  function syncRunControls(rs) {
    runState = rs || { state: 'idle', canRevert: false };
    var busy = runState.state !== 'idle';
    var paused = runState.state === 'paused';

    quietApplyBtn.disabled = !isReady || busy;
    intervalApplyBtn.disabled = !isReady || busy;
    endpointsBtn.disabled = !isReady || busy;
    cleanupApplyBtn.disabled = !isReady || busy;
    if (healApplyBtn) healApplyBtn.disabled = !isReady || busy;

    revertBtn.style.display = (!busy && runState.canRevert) ? 'block' : 'none';
    revertBtn.disabled = !isReady || busy;
    if (focusStudioBtn) focusStudioBtn.style.display = isReady ? 'block' : 'none';

    if (busy) {
      setPreview('');
      progressBar.style.display = 'block';
      var verb = runState.mode === 'delete' ? 'Removing' : runState.mode === 'revert' ? 'Reverting' : 'Adding';
      var tsNote = Number.isFinite(runState.currentTimeMs) ? (' · ' + Slots.formatMs(runState.currentTimeMs, true)) : '';
      progressTitle.textContent = (paused ? 'Paused: ' : (verb + ' ')) +
        Math.min(runState.done + (paused ? 0 : 1), runState.total || 0) + ' of ' + (runState.total || 0) + tsNote;
      progressSub.textContent = paused && runState.pauseReason
        ? runState.pauseReason
        : (runState.confirmed + ' confirmed' + (runState.skipped ? (' · ' + runState.skipped + ' skipped') : ''));
      pauseBtn.textContent = paused ? 'Resume' : 'Pause';
      pauseBtn.disabled = runState.state === 'stopping';
      stopBtn.disabled = runState.state === 'stopping';
      stopBtn.textContent = runState.state === 'stopping' ? 'Stopping...' : 'Stop';
    } else {
      progressBar.style.display = 'none';
      schedulePreview();
    }
  }

  function setStatus(ready, text, rs) {
    isReady = !!ready;
    statusDot.className = isReady ? 'ready' : 'not-ready';
    statusText.textContent = text || (isReady ? 'Ready' : 'Not ready');
    syncRunControls(rs || runState);
  }

  function appendLog(text, level) {
    var entry = document.createElement('div');
    entry.className = 'log-entry ' + (level || 'info');
    entry.textContent = text;
    logArea.appendChild(entry);
    logArea.scrollTop = logArea.scrollHeight;
  }

  function clearLog() {
    logArea.innerHTML = '';
    summaryEl.style.display = 'none';
    summaryEl.textContent = '';
  }

  function restoreLogs(entries) {
    if (!Array.isArray(entries) || !entries.length) return;
    logArea.innerHTML = '';
    for (var i = 0; i < entries.length; i++) {
      appendLog(entries[i].text, entries[i].level);
    }
  }

  // ─── Tab Connection & Re-injection ───────────────────────────

  var PING_ATTEMPTS = 3;
  var PING_GAP_MS = 300;
  var POST_INJECT_WAIT_MS = 400;
  var NOT_READY_MSG = "Open a video's monetization editor to use this extension.";
  var injectedOnce = false;

  function queryActiveTab(callback) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (tabs && tabs[0]) {
        activeTabId = tabs[0].id;
        callback(tabs[0]);
      } else {
        setStatus(false, 'No active tab');
      }
    });
  }

  function pingOnce(tabId, cb) {
    chrome.tabs.sendMessage(tabId, { type: 'ping' }, function (response) {
      cb(!chrome.runtime.lastError && response && response.alive);
    });
  }

  function pingWithRetries(tabId, attemptsLeft, cb) {
    pingOnce(tabId, function (ok) {
      if (ok) return cb(true);
      if (attemptsLeft <= 1) return cb(false);
      setTimeout(function () { pingWithRetries(tabId, attemptsLeft - 1, cb); }, PING_GAP_MS);
    });
  }

  function refreshQueueCard(tabId) {
    if (!queueCard || !tabId) return;
    chrome.tabs.sendMessage(tabId, { type: 'getQueue' }, function (res) {
      if (chrome.runtime.lastError || !res || !res.summary || !res.summary.active || !res.current) {
        queueCard.style.display = 'none';
        return;
      }
      queueCard.style.display = 'block';
      queueTitle.textContent = 'Guided Queue ' + res.summary.currentNum + ' of ' + res.summary.eligible;
      queueSub.textContent = res.current.title + ' (click Continue & Save first)';
      queueNextBtn.textContent = res.summary.remaining > 1 ? 'Next Video' : 'Finish';
    });
  }

  function onPingSucceeded(tabId) {
    chrome.tabs.sendMessage(tabId, { type: 'checkReady' }, function (res) {
      if (chrome.runtime.lastError || !res) {
        setStatus(false, 'Communication error');
        return;
      }
      if (res.logs) restoreLogs(res.logs);
      setStatus(res.ready, res.reason, res.runState);
      refreshQueueCard(tabId);
    });
  }

  function tryReinjectThenPing(tab) {
    var isStudio = tab.url && tab.url.indexOf('https://studio.youtube.com/') === 0;
    if (injectedOnce || !isStudio || !chrome.scripting || !chrome.scripting.executeScript) {
      setStatus(false, NOT_READY_MSG);
      return;
    }
    injectedOnce = true;

    var isolated = chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: [
        'selectors.js',
        'lib/slot-model.js',
        'lib/audio-analysis.js',
        'lib/planner.js',
        'lib/healer.js',
        'lib/executor.js',
        'lib/overlay-math.js',
        'lib/timeline-overlay.js',
        'lib/studio-ui.js',
        'lib/queue.js',
        'lib/queue-ui.js',
        'content.js',
      ],
    });
    var main = chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['page-bridge.js'],
      world: 'MAIN',
    }).catch(function () {});

    isolated.then(function () { return main; }).then(function () {
      setTimeout(function () {
        pingWithRetries(tab.id, PING_ATTEMPTS, function (ok) {
          if (ok) onPingSucceeded(tab.id);
          else setStatus(false, NOT_READY_MSG);
        });
      }, POST_INJECT_WAIT_MS);
    }).catch(function () {
      setStatus(false, NOT_READY_MSG);
    });
  }

  function pingContentScript() {
    queryActiveTab(function (tab) {
      pingWithRetries(tab.id, PING_ATTEMPTS, function (ok) {
        if (ok) onPingSucceeded(tab.id);
        else tryReinjectThenPing(tab);
      });
    });
  }

  chrome.runtime.onMessage.addListener(function (msg) {
    if (!msg) return;
    if (msg.type === 'status') {
      setStatus(msg.ready, msg.info, msg.runState);
    } else if (msg.type === 'log') {
      appendLog(msg.text, msg.level);
    } else if (msg.type === 'summary') {
      summaryEl.textContent = 'Found ' + msg.found + ' | Keeping ' + msg.keeping + ' | Removing ' + msg.deleting;
      summaryEl.style.display = 'block';
    } else if (msg.type === 'progress') {
      syncRunControls(msg.progress);
    } else if (msg.type === 'done') {
      syncRunControls(msg.runState || { state: 'idle', canRevert: false });
    }
  });

  // ─── Action Handlers ─────────────────────────────────────────

  function startApply(strategyOverride) {
    if (!isReady || !activeTabId) return;
    clearLog();
    var config = buildConfig(strategyOverride);
    chrome.tabs.sendMessage(activeTabId, { type: 'apply', config: config }, function (response) {
      if (chrome.runtime.lastError || !response || !response.started) {
        var errMsg = response ? response.reason : (chrome.runtime.lastError ? chrome.runtime.lastError.message : 'no response');
        appendLog('Failed to start: ' + errMsg, 'error');
        syncRunControls({ state: 'idle', canRevert: runState.canRevert });
      }
    });
  }

  quietApplyBtn.addEventListener('click', function () { startApply('quiet'); });
  intervalApplyBtn.addEventListener('click', function () { startApply('interval'); });
  endpointsBtn.addEventListener('click', function () { startApply('endpoints'); });
  cleanupApplyBtn.addEventListener('click', function () { startApply('cleanup'); });
  if (healApplyBtn) healApplyBtn.addEventListener('click', function () { startApply('heal'); });

  if (queueNextBtn) {
    queueNextBtn.addEventListener('click', function () {
      if (!activeTabId) return;
      chrome.tabs.sendMessage(activeTabId, { type: 'nextQueue' }, function () {
        void chrome.runtime.lastError;
        window.close();
      });
    });
  }
  if (queueSkipBtn) {
    queueSkipBtn.addEventListener('click', function () {
      if (!activeTabId) return;
      chrome.tabs.sendMessage(activeTabId, { type: 'skipQueue' }, function () {
        void chrome.runtime.lastError;
        window.close();
      });
    });
  }
  if (queueClearBtn) {
    queueClearBtn.addEventListener('click', function () {
      if (!activeTabId) return;
      chrome.tabs.sendMessage(activeTabId, { type: 'clearQueue' }, function () {
        void chrome.runtime.lastError;
        queueCard.style.display = 'none';
      });
    });
  }

  pauseBtn.addEventListener('click', function () {
    if (!activeTabId) return;
    var action = runState.state === 'paused' ? 'resume' : 'pause';
    chrome.tabs.sendMessage(activeTabId, { type: action }, function (res) {
      void chrome.runtime.lastError;
      if (res && res.runState) syncRunControls(res.runState);
    });
  });

  stopBtn.addEventListener('click', function () {
    if (!activeTabId) return;
    stopBtn.disabled = true;
    stopBtn.textContent = 'Stopping...';
    chrome.tabs.sendMessage(activeTabId, { type: 'stop' }, function (res) {
      void chrome.runtime.lastError;
      if (res && res.runState) syncRunControls(res.runState);
    });
  });

  revertBtn.addEventListener('click', function () {
    if (!isReady || !activeTabId) return;
    var config = buildConfig();
    chrome.tabs.sendMessage(activeTabId, { type: 'revert', config: config }, function (res) {
      if (chrome.runtime.lastError || !res || !res.started) {
        var errMsg = res ? res.reason : (chrome.runtime.lastError ? chrome.runtime.lastError.message : 'no response');
        appendLog('Could not revert: ' + errMsg, 'warn');
      }
    });
  });

  if (focusStudioBtn) {
    focusStudioBtn.addEventListener('click', function () {
      if (!activeTabId) return;
      chrome.tabs.sendMessage(activeTabId, { type: 'focusEmbedded' }, function () {
        void chrome.runtime.lastError;
        window.close();
      });
    });
  }

  document.getElementById('done-btn').addEventListener('click', function () {
    flushPendingSave();
    window.close();
  });

  loadSettings(pingContentScript);
})();
