(function () {
  'use strict';

  var Planner = window.MidRollPlanner;
  var Slots = window.MidRollSlots;

  function $(id) {
    return document.getElementById(id);
  }

  function all(selector) {
    return Array.prototype.slice.call(document.querySelectorAll(selector));
  }

  function show(id, visible) {
    var el = $(id);
    if (el) el.hidden = !visible;
  }

  function setText(id, value) {
    var el = $(id);
    if (el) el.textContent = value;
  }

  function press(key, value) {
    all('button[data-' + key + ']').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.dataset[key] === value ? 'true' : 'false');
    });
  }

  function pluralize(n, noun) {
    return n + ' ' + noun + (n === 1 ? '' : 's');
  }

  var CURVE_DESCRIPTIONS = {
    aggressive: 'Recommended',
    medium: 'Balanced',
    light: 'High TV share',
    every_min: 'Every minute',
  };

  var SETTINGS_V2_KEY = 'settingsV2';
  var LEGACY_SETTINGS_KEY = 'settings';
  var SAVE_DEBOUNCE_MS = 250;
  var PING_ATTEMPTS = 3;
  var PING_GAP_MS = 300;

  var isReady = false;
  var isOnStudioTab = false;
  var isOnContentList = false;
  var statusReason = '';
  var activeTabId = null;
  var videoDurationSec = 0;
  var runState = { state: 'idle', canRevert: false };
  var queueState = null;
  var settings = Object.assign({}, Planner.DEFAULT_SETTINGS);
  var logEntries = [];
  var lastPreview = null;
  var injectedOnce = false;
  var saveTimer = null;
  var noticeTimer = null;
  var previewToken = 0;
  var previewDebounce = null;

  // ─── Disclosures & Notices ───────────────────────────────────

  function setDisclosure(buttonId, targetId, open) {
    $(buttonId).setAttribute('aria-expanded', open ? 'true' : 'false');
    show(targetId, open);
  }

  function setLogsOpen(open) {
    setDisclosure('logs', 'history', open);
    if (open && !$('details').hidden) {
      setDisclosure('customize', 'details', false);
    }
  }

  function showNotice(text) {
    clearTimeout(noticeTimer);
    setText('notice', text || '');
    show('notice', !!text);
    if (text) {
      noticeTimer = setTimeout(function () {
        show('notice', false);
      }, 3200);
    }
  }

  // ─── Logs List ───────────────────────────────────────────────

  function renderHistory() {
    var list = $('history');
    list.textContent = '';

    if (!logEntries.length) {
      var empty = document.createElement('li');
      empty.textContent = 'No activity yet.';
      list.appendChild(empty);
      return;
    }

    var recent = logEntries.slice(-24).reverse();
    for (var i = 0; i < recent.length; i++) {
      var entry = recent[i];
      var li = document.createElement('li');
      if (entry.level === 'warn' || entry.level === 'error') {
        li.className = entry.level;
      }

      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('aria-hidden', 'true');
      var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', entry.level === 'warn' || entry.level === 'error' ? '#icon-warn' : '#icon-check');
      svg.appendChild(use);

      li.appendChild(svg);
      li.appendChild(document.createTextNode(entry.text));
      list.appendChild(li);
    }
    list.scrollTop = 0;
  }

  function appendLog(text, level) {
    if (!text) return;
    logEntries.push({ text: text, level: level || 'info' });
    if (logEntries.length > 120) {
      logEntries.splice(0, logEntries.length - 120);
    }
    renderHistory();
  }

  function restoreLogs(entries) {
    if (!Array.isArray(entries)) return;
    logEntries = entries.slice(-120);
    renderHistory();
  }

  // ─── Validation & Settings Sync ──────────────────────────────

  function syncStorage() {
    return (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) || null;
  }

  function activeCurveKey() {
    if (settings.preset && Planner.CURVES[settings.preset]) return settings.preset;
    return 'custom';
  }

  function validateControls() {
    var strategy = settings.strategy || 'quiet';
    var isQuiet = strategy === 'quiet';
    var isCleanup = strategy === 'cleanup';
    var isSpacing = isCleanup && !settings.cleanupFlaggedOnly;

    var fromEl = $('from');
    var toEl = $('to');
    var fromRaw = fromEl.value.trim();
    var toRaw = toEl.value.trim();
    var hasSponsor = !!(fromRaw || toRaw);
    show('clear', hasSponsor);

    var sponsorStart = hasSponsor ? Planner.parseTimestampSec(fromRaw) : null;
    var sponsorEnd = hasSponsor ? Planner.parseTimestampSec(toRaw) : null;
    var sponsorInvalid = hasSponsor && (
      sponsorStart === null ||
      sponsorEnd === null ||
      sponsorEnd <= sponsorStart ||
      (videoDurationSec > 0 && sponsorEnd > videoDurationSec)
    );

    fromEl.setAttribute('aria-invalid', !isCleanup && sponsorInvalid ? 'true' : 'false');
    toEl.setAttribute('aria-invalid', !isCleanup && sponsorInvalid ? 'true' : 'false');

    $('customize').title = hasSponsor && !isCleanup && !sponsorInvalid
      ? ('Sponsor skip · ' + fromRaw + ' to ' + toRaw)
      : 'Customize settings';

    var activeIds = ['pace'];
    if (isQuiet) activeIds.push('minGap', 'silence');
    else if (isSpacing) activeIds.push('gap');
    else if (!isCleanup) activeIds.push('every', 'start');

    ['pace', 'minGap', 'silence', 'gap', 'every', 'start'].forEach(function (id) {
      $(id).setAttribute('aria-invalid', 'false');
    });

    var labels = {
      pace: 'placement pacing',
      minGap: 'min gap',
      silence: 'min quiet duration',
      gap: 'min gap',
      every: 'interval',
      start: 'start time',
    };

    var badId = null;
    for (var i = 0; i < activeIds.length; i++) {
      var id = activeIds[i];
      var input = $(id);
      var raw = input.value.trim();
      var num = Number(raw);
      var min = Number(input.min);
      var max = Number(input.max);
      var needsInt = id !== 'silence';
      var invalid = raw === '' || !Number.isFinite(num) || num < min || num > max || (needsInt && !Number.isInteger(num));
      if (invalid) {
        input.setAttribute('aria-invalid', 'true');
        if (!badId) badId = id;
      }
    }

    if (badId) {
      return { ok: false, error: 'Check the value for ' + labels[badId] + '.' };
    }

    if (!isCleanup && sponsorInvalid) {
      var cap = videoDurationSec > 0
        ? ('Use mm:ss in order, up to ' + Slots.formatMs(videoDurationSec * 1000, false) + '.')
        : 'Enter both sponsor start and end as mm:ss in order.';
      return { ok: false, error: cap };
    }

    return {
      ok: true,
      hasSponsor: hasSponsor,
      sponsorStart: sponsorStart,
      sponsorEnd: sponsorEnd,
    };
  }

  // The same reading of the box as validateControls: 1e2 is 100, and 60.5 is not a whole number.
  function readWholeNumber(id) {
    var raw = $(id).value.trim();
    var n = Number(raw);
    return raw !== '' && Number.isInteger(n) ? n : NaN;
  }

  function readControlsIntoSettings(changedId) {
    var qGap = readWholeNumber('minGap');
    if (Number.isFinite(qGap) && qGap >= 5 && qGap <= 3600) {
      if (changedId === 'minGap') settings.preset = 'custom';
      settings.quietMinGapSec = qGap;
    }

    var qDurSec = parseFloat($('silence').value);
    if (Number.isFinite(qDurSec) && qDurSec >= 0.25 && qDurSec <= 10) {
      settings.quietMinSilenceMs = Math.max(250, Math.round(qDurSec * 1000));
    }

    var epChecked = !!$('endpoints').checked;
    if (settings.strategy === 'quiet') settings.quietAddEndpoints = epChecked;
    else if (settings.strategy === 'interval') settings.intervalAddEndpoints = epChecked;

    var iSec = readWholeNumber('every');
    if (Number.isFinite(iSec) && iSec >= 1 && iSec <= 1800) settings.intervalSec = iSec;

    var iStart = readWholeNumber('start');
    if (Number.isFinite(iStart) && iStart >= 0 && iStart <= 86400) settings.intervalStartSec = iStart;

    settings.intervalAvoidExisting = !!$('avoid').checked;

    var cGap = readWholeNumber('gap');
    if (Number.isFinite(cGap) && cGap >= 5 && cGap <= 600) settings.cleanupMinGapSec = cGap;

    var pMs = readWholeNumber('pace');
    if (Number.isFinite(pMs) && pMs >= 50 && pMs <= 2000) settings.pacingMs = pMs;

    var fromRaw = $('from').value.trim();
    var toRaw = $('to').value.trim();
    if (!fromRaw && !toRaw) {
      settings.sponsorStartSec = null;
      settings.sponsorEndSec = null;
    } else {
      var sSec = Planner.parseTimestampSec(fromRaw);
      var eSec = Planner.parseTimestampSec(toRaw);
      if (sSec !== null && eSec !== null && eSec > sSec) {
        settings.sponsorStartSec = sSec;
        settings.sponsorEndSec = eSec;
      }
    }
  }

  function applySettingsToControls(preserveFocused) {
    var focused = preserveFocused ? document.activeElement : null;

    function setVal(id, next) {
      var el = $(id);
      if (el && el !== focused) el.value = next;
    }

    setVal('minGap', String(settings.quietMinGapSec));
    setVal('silence', String(settings.quietMinSilenceMs / 1000));
    setVal('every', String(settings.intervalSec));
    setVal('start', String(settings.intervalStartSec));
    setVal('gap', String(settings.cleanupMinGapSec));
    setVal('pace', String(settings.pacingMs));

    $('avoid').checked = !!settings.intervalAvoidExisting;

    var spStartText = settings.sponsorStartSec != null ? Slots.formatMs(settings.sponsorStartSec * 1000, false) : '';
    var spEndText = settings.sponsorEndSec != null ? Slots.formatMs(settings.sponsorEndSec * 1000, false) : '';
    setVal('from', spStartText);
    setVal('to', spEndText);

    var bufSec = settings.sponsorBufferSec != null ? settings.sponsorBufferSec : 35;
    setText('sponsorBufNote', bufSec + 's buffer on both sides');

    syncStrategyUI();
  }

  function syncStrategyUI() {
    var strategy = settings.strategy || 'quiet';
    var curve = activeCurveKey();
    var method = settings.cleanupFlaggedOnly ? 'flagged' : 'spacing';

    press('tab', strategy);
    press('curve', curve);
    press('method', method);

    show('quiet', strategy === 'quiet');
    show('interval', strategy === 'interval');
    show('cleanup', strategy === 'cleanup');
    show('endLabel', strategy !== 'cleanup');
    show('endsOnly', strategy === 'interval');
    show('spacing', method === 'spacing');
    show('sponsor', strategy !== 'cleanup');
    show('customQuiet', strategy === 'quiet');

    $('endpoints').checked = strategy === 'quiet' ? !!settings.quietAddEndpoints : !!settings.intervalAddEndpoints;
    $('quiet').classList.toggle('custom', curve === 'custom');

    var gapDisplay = $('minGap').value.trim() || String(settings.quietMinGapSec);
    setText('curveInfo', curve === 'custom' ? ('Custom · ' + gapDisplay + 's') : (CURVE_DESCRIPTIONS[curve] || ''));
    setText(
      'curveHint',
      curve === 'custom'
        ? ('Using a custom gap of ' + gapDisplay + 's. Select a guide curve to reset.')
        : 'Finds pauses within 15s of each target and avoids existing slots.'
    );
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
      applySettingsToControls(false);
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
      applySettingsToControls(false);
      done();
    });
  }

  // ─── Config & Live Preview ───────────────────────────────────

  function buildConfig(strategyOverride) {
    var strategy = strategyOverride || settings.strategy || 'quiet';
    var pacing = settings.pacingMs || 50;
    if (strategy === 'cleanup') {
      return {
        strategy: 'cleanup',
        flaggedOnly: !!settings.cleanupFlaggedOnly,
        minGapSec: settings.cleanupMinGapSec,
        pacingMs: pacing,
      };
    }
    if (strategy === 'interval') {
      return {
        strategy: 'interval',
        intervalSec: settings.intervalSec,
        startSec: settings.intervalStartSec,
        avoidExisting: !!settings.intervalAvoidExisting,
        addEndpoints: !!settings.intervalAddEndpoints,
        sponsorStartSec: settings.sponsorStartSec,
        sponsorEndSec: settings.sponsorEndSec,
        sponsorBufferSec: settings.sponsorBufferSec != null ? settings.sponsorBufferSec : 35,
        pacingMs: pacing,
      };
    }
    if (strategy === 'endpoints') {
      return {
        strategy: 'endpoints',
        pacingMs: pacing,
      };
    }
    var presetKey = settings.preset && Planner.CURVES[settings.preset] ? settings.preset : null;
    return {
      strategy: 'quiet',
      curve: presetKey,
      minGapSec: settings.quietMinGapSec,
      minSilenceMs: settings.quietMinSilenceMs,
      addEndpoints: !!settings.quietAddEndpoints,
      avoidExisting: true,
      sponsorStartSec: settings.sponsorStartSec,
      sponsorEndSec: settings.sponsorEndSec,
      sponsorBufferSec: settings.sponsorBufferSec != null ? settings.sponsorBufferSec : 35,
      pacingMs: pacing,
    };
  }

  function renderDiffError(message) {
    previewToken++; // a preview still on its way must not replace the error
    var diff = $('diff');
    diff.className = 'error';
    diff.title = '';
    diff.textContent = message;
    setText('apply', 'Check settings');
    $('apply').disabled = true;
    $('endsOnly').disabled = true;
  }

  function renderDiffPending(message) {
    var diff = $('diff');
    diff.className = 'pending';
    diff.title = '';
    diff.textContent = message;
    $('apply').disabled = true;
  }

  function renderDiffResult(res) {
    var diff = $('diff');
    diff.textContent = '';

    if (!res || !res.ok) {
      diff.className = 'error';
      diff.title = '';
      diff.textContent = (res && res.reason) || 'Preview unavailable';
      var fallbackLabel = settings.strategy === 'cleanup'
        ? 'Nothing to Remove'
        : (settings.strategy === 'quiet' ? 'Add Quiet Breaks' : 'Insert Ad Slots');
      setText('apply', fallbackLabel);
      $('apply').disabled = true;
      $('endsOnly').disabled = !isReady;
      return;
    }

    var isCleanup = res.strategy === 'cleanup';
    diff.className = isCleanup ? 'remove' : '';

    function appendSep() {
      var sep = document.createElement('span');
      sep.className = 'sep';
      sep.textContent = '·';
      diff.appendChild(sep);
    }

    function appendSpan(text) {
      var span = document.createElement('span');
      span.textContent = text;
      diff.appendChild(span);
    }

    var strong = document.createElement('strong');
    if (isCleanup) {
      strong.textContent = res.removalsCount + ' to remove';
      diff.appendChild(strong);
      appendSep();
      appendSpan((res.stats ? res.stats.keeping : Math.max(0, res.existingCount - res.removalsCount)) + ' kept');
      appendSep();
      appendSpan(res.existingCount + ' total');
      diff.title = '';

      var cleanNoun = settings.cleanupFlaggedOnly ? 'Flagged Slot' : 'Slot';
      setText('apply', res.removalsCount > 0 ? ('Remove ' + pluralize(res.removalsCount, cleanNoun)) : 'Nothing to Remove');
      $('apply').disabled = !(res.removalsCount > 0);
    } else {
      strong.textContent = res.additionsCount + ' proposed';
      diff.appendChild(strong);
      appendSep();
      appendSpan(res.existingCount + ' existing');
      appendSep();
      appendSpan(res.skippedCount + ' skipped');
      diff.title = res.skippedDetail ? ('Skipped: ' + res.skippedDetail) : '';

      var addNoun = res.strategy === 'quiet' ? 'Quiet Break' : 'Slot';
      setText('apply', res.additionsCount > 0 ? ('Add ' + pluralize(res.additionsCount, addNoun)) : 'No Slots to Add');
      $('apply').disabled = !(res.additionsCount > 0);
    }

    $('endsOnly').disabled = !isReady;
  }

  function requestPreview() {
    var busy = runState && runState.state !== 'idle';
    var check = validateControls();
    if (!check.ok) {
      lastPreview = null;
      renderDiffError(check.error);
      return;
    }

    if (!isReady || !activeTabId || busy) {
      $('apply').disabled = true;
      $('endsOnly').disabled = true;
      return;
    }

    var config = buildConfig();
    if (config.strategy === 'quiet' && (!lastPreview || lastPreview.strategy !== 'quiet')) {
      renderDiffPending('Analyzing audio waveform...');
    }

    var token = ++previewToken;
    chrome.tabs.sendMessage(activeTabId, { type: 'preview', config: config }, function (res) {
      if (token !== previewToken) return;
      if (chrome.runtime.lastError || !res) {
        lastPreview = null;
        renderDiffResult({ ok: false, reason: 'Could not reach YouTube Studio editor.' });
        return;
      }
      lastPreview = res;
      renderDiffResult(res);
    });
  }

  function schedulePreview(delayMs) {
    clearTimeout(previewDebounce);
    var check = validateControls();
    if (!check.ok) {
      lastPreview = null;
      renderDiffError(check.error);
      return;
    }
    previewDebounce = setTimeout(requestPreview, delayMs != null ? delayMs : 220);
  }

  // ─── Status, Queue & Progress Rendering ──────────────────────

  function renderPauseButton(paused, stopping) {
    var btn = $('pause');
    btn.disabled = stopping;
    var label = paused ? 'Resume' : 'Pause';
    // A press on the icon gives no click if the icon is replaced before the release.
    if (btn.textContent === label) return;
    btn.textContent = '';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', paused ? '#icon-play' : '#icon-pause');
    svg.appendChild(use);
    btn.appendChild(svg);
    btn.appendChild(document.createTextNode(label));
  }

  function renderRunView() {
    var paused = runState.state === 'paused';
    var stopping = runState.state === 'stopping';
    var done = runState.done || 0;
    var total = runState.total || 0;

    $('progress').classList.toggle('paused', paused);

    var verb = runState.mode === 'delete'
      ? 'Removing Slots'
      : (runState.mode === 'revert' ? 'Reverting Changes' : 'Adding Slots');
    var prefix = stopping ? 'Stopping · ' : (paused ? 'Paused · ' : '');
    setText('runTitle', prefix + verb);
    setText('runCount', done + ' of ' + total);

    var track = $('track');
    track.setAttribute('aria-valuemax', String(total));
    track.setAttribute('aria-valuenow', String(done));
    var pct = total > 0 ? Math.min(100, (done / total) * 100) : 0;
    $('fill').style.width = pct + '%';

    var confirmedText = paused && runState.pauseReason
      ? runState.pauseReason
      : ((runState.confirmed || 0) + ' confirmed' + (runState.skipped ? (' · ' + runState.skipped + ' skipped') : ''));
    setText('confirmed', confirmedText);
    setText('runTime', Number.isFinite(runState.currentTimeMs) ? Slots.formatMs(runState.currentTimeMs, false) : '');

    renderPauseButton(paused, stopping);
    $('stop').disabled = stopping;
    setText('stopLabel', stopping ? 'Stopping...' : 'Stop');
  }

  function renderQueueCard() {
    var hasQueue = !!(queueState && queueState.summary && queueState.summary.active && queueState.current);
    var busy = runState && runState.state !== 'idle';
    show('queue', hasQueue && !busy);
    if (!hasQueue) return;

    setText('queueCount', queueState.summary.currentNum + ' of ' + queueState.summary.eligible);
    setText('video', queueState.current.title || queueState.current.videoId || '');
    setText('next', queueState.summary.remaining > 1 ? 'Next Video' : 'Finish Queue');
  }

  function renderOfflineView() {
    var disabled = statusReason && statusReason.toLowerCase().indexOf('disabled') !== -1;
    var statusEl = $('status');
    statusEl.classList.add('off');
    statusEl.title = statusReason || '';
    show('openQueue', false);

    if (!isOnStudioTab) {
      statusEl.textContent = 'Not on Studio';
      setText('offlineTitle', 'Open a video in YouTube Studio');
      var body = $('offlineBody');
      body.textContent = '';
      body.appendChild(document.createTextNode('Under Monetization, select '));
      var strong = document.createElement('strong');
      strong.textContent = 'Manage mid-rolls';
      body.appendChild(strong);
      body.appendChild(document.createTextNode('. Then open this popup again to review ad slots.'));
      show('openStudio', true);
    } else if (disabled) {
      statusEl.textContent = 'Editor disabled';
      setText('offlineTitle', 'Mid-roll editor unavailable');
      setText('offlineBody', statusReason);
      show('openStudio', false);
    } else if (isOnContentList) {
      statusEl.textContent = 'Content list';
      setText('offlineTitle', 'Guided Queue');
      setText('offlineBody', 'Queue your videos that are 8 minutes or longer, then add mid-rolls to each one in turn.');
      show('openStudio', false);
      show('openQueue', true);
    } else {
      statusEl.textContent = 'Editor closed';
      setText('offlineTitle', 'Open Manage mid-rolls');
      var body2 = $('offlineBody');
      body2.textContent = '';
      body2.appendChild(document.createTextNode('Under Monetization, select '));
      var strong2 = document.createElement('strong');
      strong2.textContent = 'Manage mid-rolls';
      body2.appendChild(strong2);
      body2.appendChild(document.createTextNode('. Then open this popup again to review ad slots.'));
      show('openStudio', false);
    }
  }

  function render() {
    if (!isReady) {
      show('connected', false);
      show('offline', true);
      renderOfflineView();
      return;
    }

    var statusEl = $('status');
    statusEl.classList.remove('off');
    statusEl.textContent = 'Editor open';
    statusEl.title = statusReason || '';

    show('offline', false);
    show('connected', true);

    var busy = runState && runState.state !== 'idle';
    show('progress', busy);
    show('configure', !busy);
    show('revert', !busy && !!runState.canRevert);
    renderQueueCard();

    if (busy) {
      if (!$('details').hidden) setDisclosure('customize', 'details', false);
      renderRunView();
    } else {
      syncStrategyUI();
      schedulePreview(80);
    }
  }

  function updateRunState(nextState, fromDoneEvent) {
    runState = nextState || { state: 'idle', canRevert: false };

    if (fromDoneEvent && runState.state === 'idle') {
      var summaryEntry = null;
      for (var i = logEntries.length - 1; i >= 0; i--) {
        var t = logEntries[i].text;
        if (t && t.indexOf('===') !== 0) {
          summaryEntry = t;
          break;
        }
      }
      if (summaryEntry) showNotice(summaryEntry);
    }

    render();
  }

  function setStatus(ready, reason, rs, durSec) {
    isReady = !!ready;
    statusReason = reason || '';
    if (typeof durSec === 'number' && durSec > 0) {
      videoDurationSec = durSec;
    }
    if (rs) runState = rs;
    render();
  }

  // ─── Tab Connection & Re-injection ───────────────────────────

  function queryActiveTab(callback) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (tabs && tabs[0]) {
        activeTabId = tabs[0].id;
        isOnStudioTab = !!(tabs[0].url && tabs[0].url.indexOf('https://studio.youtube.com/') === 0);
        isOnContentList = /^https:\/\/studio\.youtube\.com\/channel\/[^/]+\/videos/.test(tabs[0].url || '');
        callback(tabs[0]);
      } else {
        isOnStudioTab = false;
        isOnContentList = false;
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
      setTimeout(function () {
        pingWithRetries(tabId, attemptsLeft - 1, cb);
      }, PING_GAP_MS);
    });
  }

  function refreshQueueCard(tabId) {
    if (!tabId) return;
    chrome.tabs.sendMessage(tabId, { type: 'getQueue' }, function (res) {
      if (chrome.runtime.lastError || !res) {
        queueState = null;
      } else {
        queueState = res;
      }
      renderQueueCard();
    });
  }

  function onPingSucceeded(tabId) {
    chrome.tabs.sendMessage(tabId, { type: 'checkReady' }, function (res) {
      if (chrome.runtime.lastError || !res) {
        setStatus(false, 'Communication error');
        return;
      }
      if (res.logs) restoreLogs(res.logs);
      setStatus(res.ready, res.reason, res.runState, res.durationSec);
      refreshQueueCard(tabId);
    });
  }

  function tryReinjectThenPing(tab) {
    if (injectedOnce || !isOnStudioTab || !chrome.scripting || !chrome.scripting.executeScript) {
      setStatus(false, '');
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
      pingWithRetries(tab.id, PING_ATTEMPTS, function (ok) {
        if (ok) onPingSucceeded(tab.id);
        else setStatus(false, '');
      });
    }).catch(function () {
      setStatus(false, '');
    });
  }

  function pingContentScript() {
    queryActiveTab(function (tab) {
      if (!isOnStudioTab) {
        setStatus(false, '');
        return;
      }
      // Once Chrome reports 'complete', the manifest's scripts are in or will never come, so a second check cannot help (#59).
      var attempts = tab.status === 'complete' ? 1 : PING_ATTEMPTS;
      pingWithRetries(tab.id, attempts, function (ok) {
        if (ok) onPingSucceeded(tab.id);
        else tryReinjectThenPing(tab);
      });
    });
  }

  // ─── Event Wiring ────────────────────────────────────────────

  all('[data-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      settings.strategy = btn.dataset.tab;
      syncStrategyUI();
      scheduleSave();
      requestPreview();
    });
  });

  all('[data-curve]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var curveKey = btn.dataset.curve;
      var preset = Planner.PRESETS[curveKey];
      if (!preset) return;
      settings.preset = curveKey;
      settings.quietMinGapSec = preset.minGapSec;
      settings.quietMinSilenceMs = preset.minSilenceMs;
      $('minGap').value = String(preset.minGapSec);
      $('silence').value = String(preset.minSilenceMs / 1000);
      syncStrategyUI();
      scheduleSave();
      requestPreview();
    });
  });

  all('[data-method]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      settings.cleanupFlaggedOnly = btn.dataset.method === 'flagged';
      syncStrategyUI();
      scheduleSave();
      requestPreview();
    });
  });

  all('input').forEach(function (input) {
    var onEdit = function () {
      readControlsIntoSettings(input.id);
      syncStrategyUI();
      var check = validateControls();
      if (check.ok) {
        scheduleSave();
        schedulePreview(220);
      } else {
        lastPreview = null;
        renderDiffError(check.error);
      }
    };
    input.addEventListener('input', onEdit);
    input.addEventListener('change', onEdit);
  });

  $('clear').addEventListener('click', function () {
    $('from').value = '';
    $('to').value = '';
    settings.sponsorStartSec = null;
    settings.sponsorEndSec = null;
    saveNow();
    requestPreview();
    $('from').focus();
  });

  $('customize').addEventListener('click', function () {
    var open = $('details').hidden;
    if (open) setLogsOpen(false);
    setDisclosure('customize', 'details', open);
  });

  $('logs').addEventListener('click', function () {
    setLogsOpen($('history').hidden);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('details').hidden) {
      e.preventDefault();
      setDisclosure('customize', 'details', false);
      $('customize').focus();
    } else if (!$('history').hidden) {
      e.preventDefault();
      setLogsOpen(false);
      $('logs').focus();
    }
  });

  $('openStudio').addEventListener('click', function () {
    chrome.tabs.create({ url: 'https://studio.youtube.com' }, function () {
      void chrome.runtime.lastError;
      window.close();
    });
  });

  $('openQueue').addEventListener('click', function () {
    if (!activeTabId) return;
    chrome.tabs.sendMessage(activeTabId, { type: 'openQueueLauncher' }, function (res) {
      if (chrome.runtime.lastError || !res || !res.ok) {
        setText('offlineBody', 'Could not open Guided Queue. Reload YouTube Studio and try again.');
        return;
      }
      window.close();
    });
  });

  $('inspect').addEventListener('click', function () {
    if (!activeTabId) return;
    chrome.tabs.sendMessage(activeTabId, { type: 'focusEmbedded' }, function () {
      void chrome.runtime.lastError;
      window.close();
    });
  });

  function startApply(strategyOverride) {
    if (!isReady || !activeTabId) return;
    var check = validateControls();
    if (!check.ok) {
      renderDiffError(check.error);
      return;
    }
    flushPendingSave();
    showNotice('');
    setDisclosure('customize', 'details', false);

    var config = buildConfig(strategyOverride);
    chrome.tabs.sendMessage(activeTabId, { type: 'apply', config: config }, function (res) {
      if (chrome.runtime.lastError || !res || !res.started) {
        var errMsg = res ? res.reason : (chrome.runtime.lastError ? chrome.runtime.lastError.message : 'no response');
        appendLog('Failed to start: ' + errMsg, 'error');
        showNotice('Failed to start: ' + errMsg);
        updateRunState({ state: 'idle', canRevert: runState.canRevert }, false);
      } else {
        setLogsOpen(true);
      }
    });
  }

  $('apply').addEventListener('click', function () {
    startApply(settings.strategy);
  });

  $('endsOnly').addEventListener('click', function () {
    startApply('endpoints');
  });

  $('pause').addEventListener('click', function () {
    if (!activeTabId) return;
    var action = runState.state === 'paused' ? 'resume' : 'pause';
    chrome.tabs.sendMessage(activeTabId, { type: action }, function (res) {
      void chrome.runtime.lastError;
      if (res && res.runState) updateRunState(res.runState, false);
    });
  });

  $('stop').addEventListener('click', function () {
    if (!activeTabId) return;
    $('stop').disabled = true;
    setText('stopLabel', 'Stopping...');
    chrome.tabs.sendMessage(activeTabId, { type: 'stop' }, function (res) {
      void chrome.runtime.lastError;
      if (res && res.runState) updateRunState(res.runState, false);
    });
  });

  $('revert').addEventListener('click', function () {
    if (!isReady || !activeTabId) return;
    flushPendingSave();
    var config = buildConfig();
    chrome.tabs.sendMessage(activeTabId, { type: 'revert', config: config }, function (res) {
      if (chrome.runtime.lastError || !res || !res.started) {
        var errMsg = res ? res.reason : (chrome.runtime.lastError ? chrome.runtime.lastError.message : 'no response');
        appendLog('Could not revert: ' + errMsg, 'warn');
        showNotice('Could not revert: ' + errMsg);
      } else {
        setLogsOpen(true);
      }
    });
  });

  $('next').addEventListener('click', function () {
    if (!activeTabId) return;
    chrome.tabs.sendMessage(activeTabId, { type: 'nextQueue' }, function () {
      void chrome.runtime.lastError;
      window.close();
    });
  });

  $('skip').addEventListener('click', function () {
    if (!activeTabId) return;
    chrome.tabs.sendMessage(activeTabId, { type: 'skipQueue' }, function () {
      void chrome.runtime.lastError;
      window.close();
    });
  });

  $('end').addEventListener('click', function () {
    if (!activeTabId) return;
    chrome.tabs.sendMessage(activeTabId, { type: 'clearQueue' }, function () {
      void chrome.runtime.lastError;
      queueState = null;
      renderQueueCard();
      showNotice('Guided Queue ended.');
    });
  });

  // ─── Runtime Messages & Storage Sync ─────────────────────────

  chrome.runtime.onMessage.addListener(function (msg, sender) {
    if (!msg) return;
    // Every open Studio tab sends these. Follow only the one this popup was opened on.
    if (sender.tab && sender.tab.id !== activeTabId) return;
    if (msg.type === 'status') {
      setStatus(msg.ready, msg.info, msg.runState, msg.durationSec);
    } else if (msg.type === 'log') {
      appendLog(msg.text, msg.level);
    } else if (msg.type === 'progress') {
      updateRunState(msg.progress, false);
    } else if (msg.type === 'done') {
      updateRunState(msg.runState || { state: 'idle', canRevert: false }, true);
    }
  });

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'sync' || !changes[SETTINGS_V2_KEY]) return;
      var next = changes[SETTINGS_V2_KEY].newValue;
      if (!next || typeof next !== 'object') return;
      var merged = Object.assign({}, Planner.DEFAULT_SETTINGS, next);
      if (JSON.stringify(merged) === JSON.stringify(settings)) return;
      settings = merged;
      applySettingsToControls(true);
      schedulePreview(150);
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushPendingSave();
  });
  window.addEventListener('pagehide', flushPendingSave);

  renderHistory();
  loadSettings(pingContentScript);
})();
