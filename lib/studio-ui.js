(function (root) {
  'use strict';

  var Slots = root.MidRollSlots;
  var Planner = root.MidRollPlanner;
  var OverlayMath = root.MidRollOverlayMath;

  function detectStudioDarkTheme(anchorEl) {
    var darkAttr = document.documentElement.getAttribute('dark');
    if (darkAttr !== null && darkAttr !== 'false') return true;
    // Walk up from the Studio editor container to find the first non-transparent background
    // (document.body is often rgba(0, 0, 0, 0) in light-mode Studio, which falsely reads as black).
    var candidates = [anchorEl, document.querySelector('ytve-video-editor'), document.querySelector('ytcp-app'), document.body, document.documentElement];
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      while (el && el.nodeType === 1) {
        var bg = getComputedStyle(el).backgroundColor || '';
        var m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
        if (m) {
          var alpha = m[4] !== undefined ? Number(m[4]) : 1;
          if (alpha >= 0.95) {
            var lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
            return lum < 0.5;
          }
        }
        el = el.parentElement;
      }
    }
    return false;
  }

  // One step from raw toward dir (+1 or -1), snapped to the step grid and clamped to [min, max].
  // An empty or unreadable value steps from min.
  function nextStepValue(raw, dir, min, max, step) {
    var st = step > 0 ? step : 1;
    var lo = Number.isFinite(min) ? min : 0;
    var cur = Number(raw);
    if (String(raw).trim() === '' || !Number.isFinite(cur)) cur = lo;
    var n = Math.round((cur - lo) / st);
    var onGrid = Math.abs(lo + n * st - cur) < 1e-9;
    var idx = onGrid ? n + dir : (dir > 0 ? Math.ceil((cur - lo) / st) : Math.floor((cur - lo) / st));
    var next = lo + idx * st;
    if (next < lo) next = lo;
    if (Number.isFinite(max) && next > max) next = max;
    return Number(next.toFixed(6));
  }

  // Wraps a number input with our own up/down buttons. Chrome's built-in spin button stops
  // stepping only when its mouseup reaches it, and YouTube Studio swallows that mouseup, so one
  // click on the native arrow kept stepping forever. These buttons step once per click.
  function numberField(doc, input) {
    var wrap = doc.createElement('span');
    wrap.className = 'num';
    var steps = doc.createElement('span');
    steps.className = 'steps';
    [[1, 'Increase', 'M2 6.5 5 3.5 8 6.5'], [-1, 'Decrease', 'M2 3.5 5 6.5 8 3.5']].forEach(function (cfg) {
      var btn = doc.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.setAttribute('aria-label', cfg[1]);
      btn.innerHTML = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + cfg[2] + '"/></svg>';
      btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      btn.addEventListener('click', function () {
        var next = String(nextStepValue(input.value, cfg[0], parseFloat(input.min), parseFloat(input.max), parseFloat(input.step)));
        if (typeof input.focus === 'function') input.focus();
        if (next === input.value) return;
        input.value = next;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      steps.appendChild(btn);
    });
    wrap.appendChild(input);
    wrap.appendChild(steps);
    return wrap;
  }

  function createStudioUI(callbacks) {
    callbacks = callbacks || {};

    var host = null;
    var shadow = null;
    var mountedAnchor = null;
    var isDark = true;
    var openTool = null;
    var resizeObserver = null;
    var compact = false;
    var panelWidth = 0;
    // What is on screen no longer matches the state, the theme or the size.
    var needsDraw = false;
    var barStale = false;
    var customizeStale = false;
    var panelEl = null;
    var inspectorFilter = 'proposed'; // 'proposed' | 'skipped' | 'existing'
    var selectedKey = null;

    var state = {
      settings: Object.assign({}, Planner.DEFAULT_SETTINGS),
      plan: null,
      analysis: null,
      snapshot: null,
      excludedKeys: new Set(),
      runState: { state: 'idle', canRevert: false },
      overlayStatus: { aligned: true },
      errorText: null,
    };

    var els = {};

    function cssText() {
      return `
        :host { all:initial; display:block; width:100%; min-width:0; flex:none; }
        * { box-sizing:border-box; }
        .mrm-root {
          --bg:#282828; --bg-inset:#1f1f1f; --hover:#3d3d3d; --border:#484848;
          --fg:#f1f1f1; --muted:#b8b8b8; --teal:#6ed9d5; --teal-bg:#204543;
          --lavender:#c4afff; --amber:#ffc166; --red:#ff918b; --cta-fg:#0f0f0f;
          color-scheme:dark; color:var(--fg); background:var(--bg);
          font:13px/1.4 Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
          font-variant-numeric:tabular-nums; position:relative; height:44px;
          border-block:1px solid var(--border);
        }
        .mrm-root.light {
          --bg:#fff; --bg-inset:#f5f5f5; --hover:#ededed; --border:#dedede;
          --fg:#0f0f0f; --muted:#606060; --teal:#006d67; --teal-bg:#dcf4f1;
          --lavender:#6639bd; --amber:#985000; --red:#b3261e; --cta-fg:#fff;
          color-scheme:light;
        }
        [hidden] { display:none !important; }
        button, input, select { color:inherit; font:inherit; font-variant-numeric:tabular-nums; margin:0; }
        button, select { font-weight:500; border:none; background:transparent; cursor:pointer; }
        button { white-space:nowrap; border-radius:18px; height:32px; padding:0 11px;
          display:inline-flex; align-items:center; justify-content:center; gap:6px; }
        button:hover:enabled, .strategy:hover { background:var(--hover); }
        button:disabled { opacity:.48; cursor:default; }
        :focus-visible { outline:2px solid var(--teal); outline-offset:1px; }
        svg { flex:none; }
        .bar, .progress-wrap, .quick, .inline-label, .strategy, .brand { display:flex; align-items:center; }
        .bar { height:100%; gap:6px; padding:0 12px; white-space:nowrap; }
        .strategy, .brand { gap:7px; padding:0 8px; height:32px; border-radius:6px; position:relative; }
        .wave-icon { color:var(--teal); }
        .strategy select { appearance:none; padding:0 24px 0 33px; height:100%; position:relative; }
        .strategy { padding:0; }
        .strategy option { background:var(--bg); color:var(--fg); }
        .strategy svg { position:absolute; pointer-events:none; left:7px; }
        .strategy svg:last-child { left:auto; right:5px; }
        .quick { gap:10px; padding-left:12px; border-left:1px solid var(--border); }
        .seg { display:flex; align-items:center; border-radius:8px; padding:2px; background:var(--bg-inset); }
        .seg button { padding:0 10px; font-size:12px; height:28px; border-radius:6px; color:var(--muted); flex:1; }
        .seg .active, button[aria-expanded=true], .seg .active:hover:enabled {
          background:var(--teal-bg); color:var(--teal);
        }
        .inline-label { gap:5px; font-size:12px; }
        input:not([type=checkbox]) { width:64px; background:var(--bg); border:1px solid var(--border);
          padding:0 6px; height:30px; border-radius:5px; }
        input[type=checkbox] { accent-color:var(--teal); width:15px; height:15px; flex:none; cursor:pointer; }
        .spacer { flex:auto; }
        .bar .btn { padding:0 9px; }
        .bar .btn-primary, .btn-primary:hover:enabled { background:var(--fg); color:var(--cta-fg); padding:0 15px; }
        .btn-primary:hover:enabled { opacity:.86; }
        .btn-danger { color:var(--red); }
        .warn { color:var(--amber); }
        .legend-pair { display:inline-flex; align-items:center; gap:4px; padding-inline:2px; }
        .progress-wrap { flex:1; gap:12px; min-width:0; }
        .prog-title, .brand { font-weight:500; }
        .prog-sub { font-size:12px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; }
        progress { flex:1; accent-color:var(--teal); height:6px; min-width:0; }
        .dock { position:absolute; z-index:10; bottom:100%; left:0; width:min(100%, var(--panel-width));
          height:var(--panel-height); background:var(--bg); border:1px solid var(--border);
          display:flex; flex-direction:column; }
        .dock-head { display:flex; align-items:center; justify-content:space-between; padding:4px 8px 4px 14px;
          font-weight:500; font-size:14px; border-bottom:1px solid var(--border); }
        .dock-head button { width:32px; font-size:20px; }
        .drawer { padding:12px 14px; overflow:auto; overscroll-behavior:contain; flex:1; }
        .customize-grid { display:grid; gap:14px; }
        .customize-grid .inline-label { font-size:13px; gap:8px; }
        .customize-grid input:not([type=checkbox]) { width:82px; }
        .customize-grid .num { margin-left:auto; }
        input[type=number] { appearance:textfield; padding-right:20px; }
        input[type=number]::-webkit-inner-spin-button, input[type=number]::-webkit-outer-spin-button { -webkit-appearance:none; margin:0; }
        .num { position:relative; display:inline-flex; }
        .num .steps { position:absolute; top:1px; right:1px; bottom:1px; width:16px; display:flex; flex-direction:column; }
        .num .steps button { flex:1; height:auto; min-height:0; padding:0; border-radius:0; color:var(--muted); }
        .num .steps button:first-child { border-top-right-radius:4px; }
        .num .steps button:last-child { border-bottom-right-radius:4px; }
        .num .steps button:hover:enabled { color:var(--fg); }
        .customize-grid .sponsor { display:grid; gap:6px; padding-block:12px; border-block:1px solid var(--border); }
        .sponsor .sponsor-clear { width:28px; min-width:28px; height:28px; padding:0; font-size:16px; line-height:1; border-radius:6px; color:var(--muted); background:transparent; }
        .sponsor .sponsor-clear:hover:not(:disabled) { background:var(--hover); color:var(--fg); }
        .sponsor small, .legend small { font-size:12px; color:var(--muted); }
        .legend { display:grid; grid-template-columns:1fr 1fr; gap:12px 6px; }
        .legend-entry.band { grid-column:1 / -1; }
        .legend-entry:not(.band) + .band { border-top:1px solid var(--border); padding-top:12px; }
        .legend-entry { display:grid; grid-template-columns:24px 1fr; align-items:center; gap:9px; }
        .legend-entry > span:first-child { justify-self:center; }
        .legend-entry small { display:block; }
        .inspector-grid, .list-col { display:flex; flex-direction:column; gap:8px; height:100%; }
        .list-col { flex:1; min-height:110px; }
        .list-col .seg { flex-wrap:wrap; }
        .list-col .seg button { padding:0 5px; }
        .list-rows { overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; flex:1; }
        .row, .row-left { display:flex; align-items:center; gap:8px; min-width:0; }
        .row { padding:0 6px; border-radius:5px; }
        .row:hover { background:var(--hover); }
        .row.selected { background:var(--teal-bg); }
        .row-left { flex:1; justify-content:start; padding:0; border-radius:4px; }
        .row-left:hover:enabled { background:transparent; }
        .row-left:focus-visible { outline-offset:-2px; }
        .row.excluded .ts { text-decoration:line-through; color:var(--muted); }
        .ts { font:500 12px/1.2 ui-monospace, Menlo, monospace; }
        .tag { font-size:11px; font-weight:500; text-transform:capitalize; }
        .tag-quiet, .tag-interval, .tag-endpoint { color:var(--teal); }
        .tag-auto { color:var(--lavender); }
        .tag-warn { color:var(--amber); }
        .tag-rem { color:var(--red); }
        .row-reason { font-size:12px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .detail-col { display:grid; gap:7px; border-top:1px solid var(--border); padding-top:10px; }
        .detail-head { display:flex; align-items:center; justify-content:space-between; gap:6px; }
        .wave-box { height:78px; background:var(--bg-inset); border-radius:5px; overflow:hidden; }
        .wave-box canvas { width:100%; height:100%; display:block; }
        .detail-meta, .empty { font-size:12px; color:var(--muted); }
        .detail-actions { display:flex; flex-wrap:wrap; gap:6px; }
        .detail-actions button { font-size:12px; padding:0 10px; background:var(--bg-inset); }
        .detail-actions button:first-child { color:var(--teal); background:var(--teal-bg); }
        .empty { padding:8px 4px; }
        .compact .quick { border:0; padding:0; flex-wrap:wrap; }
        .compact .quick .seg { flex-wrap:wrap; }
        .bar.dense { padding:0 8px; gap:3px; }
        .bar.dense .btn { padding:0 7px; }
        .bar.dense .btn-primary { padding:0 12px; }
        .bar.dense .seg button { padding:0 7px; }
        .bar.dense .quick { gap:7px; padding-left:8px; }
        .mrm-root:not(.tight) .bar.dense:not(.icons) [data-tool] svg { display:none; }
        .tight .bar .tool-text, .bar.icons .tool-text { display:none; }
        .tight .bar { padding:0 5px; gap:2px; }
        .tight .bar .btn { padding:0 8px; }
        .tight .seg button { padding:0 7px; }
        .tight .brand { display:none; }
      ` + root.MidRollTimelineOverlay.markerStyles;
    }

    var waveIcon = '<svg class="wave-icon" aria-hidden="true" width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 9v2m4-6v10m4-13v16m4-12v8m4-6v4"/></svg>';

    function stopKeyBubble(el) {
      el.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Escape' && openTool && e.target.tagName !== 'SELECT') {
          e.preventDefault();
          closeDock();
        }
      });
      el.addEventListener('keypress', function (e) { e.stopPropagation(); });
      el.addEventListener('keyup', function (e) { e.stopPropagation(); });
    }

    function findMountTarget(panel) {
      var editorRoot = panel ? panel.closest('ytve-video-editor, ytcp-uploads-dialog, tp-yt-paper-dialog') : null;
      var timeline = (editorRoot && editorRoot.querySelector('ytve-timeline')) || document.querySelector('ytve-timeline');
      if (timeline && timeline.parentElement) {
        return { parent: timeline.parentElement, before: timeline };
      }
      if (panel && panel.parentElement) {
        return { parent: panel.parentElement, before: panel };
      }
      return null;
    }

    function mount(panel) {
      var target = findMountTarget(panel);
      if (!target) return false;
      if (host && host.isConnected && mountedAnchor === target.before && panelEl === panel) {
        var wasDark = isDark;
        isDark = detectStudioDarkTheme(panel);
        if (isDark !== wasDark) needsDraw = true;
        els.root.classList.toggle('light', !isDark);
        root.MidRollTimelineOverlay.applyPalette(els.root, isDark);
        return true;
      }
      unmount();

      panelEl = panel;
      isDark = detectStudioDarkTheme(panel);
      host = document.createElement('div');
      host.id = 'midroll-mgr-studio-host';
      shadow = host.attachShadow({ mode: 'open' });

      var style = document.createElement('style');
      style.textContent = cssText();

      var rootEl = document.createElement('div');
      rootEl.className = 'mrm-root' + (isDark ? '' : ' light');
      rootEl.innerHTML = [
        '<div class="bar" id="main-bar"></div>',
        '<section class="dock" id="tool-panel" aria-labelledby="tool-heading" hidden>',
          '<div class="dock-head"><span id="tool-heading"></span><button type="button" aria-label="Close panel">×</button></div>',
          '<div class="drawer" id="customize-drawer" hidden></div>',
          '<div class="drawer" id="inspector-drawer" hidden></div>',
          '<div class="drawer" id="legend-drawer" hidden></div>',
        '</section>',
      ].join('');

      shadow.appendChild(style);
      shadow.appendChild(rootEl);
      stopKeyBubble(rootEl);

      target.parent.insertBefore(host, target.before);
      mountedAnchor = target.before;

      els.root = rootEl;
      root.MidRollTimelineOverlay.applyPalette(rootEl, isDark);
      els.bar = rootEl.querySelector('#main-bar');
      els.customize = rootEl.querySelector('#customize-drawer');
      els.inspector = rootEl.querySelector('#inspector-drawer');

      els.dock = rootEl.querySelector('.dock');
      els.heading = rootEl.querySelector('#tool-heading');
      els.legend = rootEl.querySelector('#legend-drawer');
      els.dock.querySelector('button').addEventListener('click', closeDock);
      renderLegend();
      measurePanel();
      resizeObserver = new ResizeObserver(function () {
        if (measurePanel()) render();
        else fitBar();
      });
      resizeObserver.observe(host);
      if (panel) resizeObserver.observe(panel);
      render();
      return true;
    }

    // Match Studio's options column without resizing it or the timeline.
    function measurePanel() {
      if (!host) return false;
      var strip = host.getBoundingClientRect();
      var panel = panelEl && panelEl.getBoundingClientRect();
      var top = panel && panel.top < strip.top ? Math.max(0, panel.top) : Math.max(0, strip.top - 390);
      var width = Math.max(330, Math.min(480, panel && panel.width || 360));
      els.root.style.setProperty('--panel-width', width + 'px');
      els.root.style.setProperty('--panel-height', Math.max(0, strip.top - top + 1) + 'px');
      var nextCompact = strip.width < 780;
      var redraw = nextCompact !== compact || (openTool === 'inspect' && width !== panelWidth);
      panelWidth = width;
      compact = nextCompact;
      els.root.classList.toggle('compact', compact);
      els.root.classList.toggle('tight', strip.width < 920);
      return redraw;
    }

    function fitBar() {
      var bar = els.bar;
      if (!bar) return;
      bar.classList.remove('dense', 'icons');
      if (bar.scrollWidth > bar.clientWidth) bar.classList.add('dense');
      if (bar.scrollWidth > bar.clientWidth) bar.classList.add('icons');
    }

    function closeDock() {
      var tool = openTool;
      openTool = null;
      render();
      var trigger = els.bar.querySelector('[data-tool="' + tool + '"]');
      if (trigger) trigger.focus({ preventScroll: true });
    }

    function unmount() {
      if (resizeObserver) resizeObserver.disconnect();
      resizeObserver = null;
      panelEl = null;
      openTool = null;
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = null;
      shadow = null;
      mountedAnchor = null;
      els = {};
    }

    function resetSession() {
      state.excludedKeys.clear();
      state.plan = null;
      state.snapshot = null;
      state.analysis = null;
      state.errorText = null;
      selectedKey = null;
      inspectorFilter = 'proposed';
    }

    function focus() {
      if (!host || !host.isConnected) return false;
      try { host.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
      openTool = 'inspect';
      render();
      return true;
    }

    function activeAdditions() {
      if (!state.plan || !state.plan.ok || !Array.isArray(state.plan.additions)) return [];
      return state.plan.additions.filter(function (a) {
        return !state.excludedKeys.has('add:' + a.timeMs);
      });
    }

    function activeRemovals() {
      if (!state.plan || !state.plan.ok || !Array.isArray(state.plan.removals)) return [];
      return state.plan.removals.filter(function (r) {
        return !state.excludedKeys.has('rem:' + r.timeMs);
      });
    }

    // The settings no longer match the plan on screen. Take the plan away, so Add stays disabled
    // until the next plan arrives with its own count.
    function dropPlan() {
      state.plan = null;
      state.errorText = null;
      if (els.bar) updateApplyButton(els.bar.querySelector('.btn-primary'));
    }

    function markInputRegionStale(input) {
      if (els.bar && els.bar.contains(input)) barStale = true;
      else if (els.customize && els.customize.contains(input)) customizeStale = true;
    }

    function notifySettingsChanged() {
      needsDraw = true;
      dropPlan();
      sendSettings();
    }

    function sendSettings() {
      if (callbacks.onSettingsChange) callbacks.onSettingsChange(Object.assign({}, state.settings));
    }

    function notifyExclusionsChanged() {
      if (callbacks.onSelectionChange) {
        callbacks.onSelectionChange({
          excludedKeys: state.excludedKeys,
          selectedKey: selectedKey,
        });
      }
    }

    function updateProgress(pw, rs) {
      var verb = rs.mode === 'delete' ? 'Removing' : rs.mode === 'revert' ? 'Reverting' : 'Adding';
      var ts = Number.isFinite(rs.currentTimeMs) ? (' · ' + Slots.formatMs(rs.currentTimeMs, true)) : '';
      var paused = rs.state === 'paused';
      pw.querySelector('.prog-title').textContent = (paused ? 'Paused · ' : '') + verb + ' ' +
        Math.min(rs.done + (paused ? 0 : 1), rs.total || 0) + ' of ' + (rs.total || 0) + ts;
      pw.querySelector('progress').max = rs.total || 1;
      pw.querySelector('progress').value = rs.done || 0;
      var sub = pw.querySelector('.prog-sub');
      sub.title = sub.textContent = paused && rs.pauseReason ? rs.pauseReason : (rs.confirmed + ' confirmed');
    }

    function renderBar() {
      var bar = els.bar;
      if (!bar) return;
      var s = state.settings;
      var rs = state.runState || { state: 'idle' };
      var busy = rs.state !== 'idle';

      // Keep the controls mounted between progress ticks so a click can finish.
      var progress = bar.querySelector('.progress-wrap');
      if (busy && progress && progress.dataset.state === rs.state) {
        updateProgress(progress, rs);
        return;
      }
      bar.innerHTML = '';

      if (busy) {
        var brand = document.createElement('span');
        brand.className = 'brand';
        brand.innerHTML = waveIcon + 'Mid-Roll Manager';
        bar.appendChild(brand);
        var pw = document.createElement('div');
        pw.className = 'progress-wrap';
        var paused = rs.state === 'paused';
        pw.dataset.state = rs.state;
        pw.innerHTML = '<span class="prog-title"></span><progress aria-label="Run progress"></progress><span class="prog-sub"></span>';
        updateProgress(pw, rs);

        var pBtn = document.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'btn';
        pBtn.dataset.focusKey = 'pause';
        pBtn.textContent = paused ? 'Resume' : 'Pause';
        pBtn.disabled = rs.state === 'stopping';
        pBtn.addEventListener('click', function () {
          if (paused && callbacks.onResume) callbacks.onResume();
          else if (!paused && callbacks.onPause) callbacks.onPause();
        });
        pw.appendChild(pBtn);

        var sBtn = document.createElement('button');
        sBtn.type = 'button';
        sBtn.className = 'btn btn-danger';
        sBtn.dataset.focusKey = 'stop';
        sBtn.textContent = rs.state === 'stopping' ? 'Stopping...' : 'Stop';
        sBtn.disabled = rs.state === 'stopping';
        sBtn.addEventListener('click', function () {
          if (callbacks.onStop) callbacks.onStop();
        });
        pw.appendChild(sBtn);

        bar.appendChild(pw);
        return;
      }

      var strategy = document.createElement('label');
      strategy.className = 'strategy';
      strategy.title = 'Mid-Roll Manager strategy';
      strategy.innerHTML = waveIcon +
        '<select aria-label="Mid-Roll Manager strategy"><option value="quiet">Quiet Breaks</option>' +
        '<option value="interval">Intervals</option><option value="cleanup">Cleanup</option></select>' +
        '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
      var select = strategy.querySelector('select');
      select.value = s.strategy;
      select.dataset.focusKey = 'strategy';
      select.addEventListener('change', function () {
        state.settings.strategy = select.value;
        state.excludedKeys.clear();
        selectedKey = null;
        inspectorFilter = 'proposed';
        notifySettingsChanged();
        render();
      });
      bar.appendChild(strategy);
      if (!compact) bar.appendChild(createQuickControls(s));

      var spacer = document.createElement('span');
      spacer.className = 'spacer';
      bar.appendChild(spacer);

      var plan = state.plan;
      var error = state.errorText || (plan && !plan.ok && plan.reason);
      var zoomed = state.overlayStatus && state.overlayStatus.reason === 'zoomed_or_panned';
      function toolButton(tool, label, icon, title) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.dataset.tool = tool;
        b.dataset.focusKey = 'tool:' + tool;
        b.setAttribute('aria-controls', 'tool-panel');
        b.setAttribute('aria-expanded', String(openTool === tool));
        b.setAttribute('aria-label', label);
        b.title = title || label;
        b.innerHTML = icon + '<span class="tool-text"></span>';
        b.lastChild.textContent = label;
        b.addEventListener('click', function () {
          openTool = openTool === tool ? null : tool;
          render();
          var target = openTool ? els.dock.querySelector('button') : els.bar.querySelector('[data-tool="' + tool + '"]');
          if (target) target.focus({ preventScroll: true });
        });
        bar.appendChild(b);
        return b;
      }

      toolButton('customize', 'Customize',
        '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 5h3m4 0h7M1 11h7m4 0h3"/><circle cx="6" cy="5" r="2"/><circle cx="10" cy="11" r="2"/></svg>');
      var legend = toolButton('legend', zoomed ? 'Pins hidden' : 'Legend',
        '<span aria-hidden="true" class="legend-pair"><i class="symbol proposed"></i><i class="symbol auto"></i></span>',
        zoomed ? 'Zoom out to show timeline pins' : 'Timeline legend');
      if (zoomed) legend.classList.add('warn');
      var inspect = toolButton('inspect', error ? 'Plan issue' : (!plan ? 'Analyzing...' : 'Inspect'),
        '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="6.5" cy="6.5" r="5"/><path d="M10 10l5 5"/></svg>',
        error || (plan && plan.ok ? plan.existingCount + ' existing · ' + (plan.skipped || []).length + ' skipped' : 'Inspect placements'));
      if (error) inspect.classList.add('warn');

      // Revert button when journal has confirmed changes
      if (rs.canRevert) {
        var revBtn = document.createElement('button');
        revBtn.type = 'button';
        revBtn.className = 'btn';
        revBtn.dataset.focusKey = 'revert';
        revBtn.title = 'Revert run';
        revBtn.setAttribute('aria-label', 'Revert run');
        revBtn.innerHTML = '<svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M7 3 2 8l5 5M2 8h8q6 0 6 7"/></svg>';
        revBtn.addEventListener('click', function () {
          if (callbacks.onRevert) callbacks.onRevert();
        });
        bar.appendChild(revBtn);
      }

      // Primary consequence CTA
      var cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'btn btn-primary';
      cta.dataset.focusKey = 'apply';
      updateApplyButton(cta);
      cta.addEventListener('click', function () {
        if (callbacks.onApply) {
          callbacks.onApply({
            excludedKeys: Array.from(state.excludedKeys),
            expectedCount: (state.plan.strategy === 'cleanup' ? activeRemovals() : activeAdditions()).length,
          });
        }
      });
      bar.appendChild(cta);
    }

    function updateApplyButton(cta) {
      if (!cta) return;
      var plan = state.plan;
      if (!plan || !plan.ok || plan.strategy !== state.settings.strategy) {
        cta.textContent = 'Apply';
        cta.disabled = true;
      } else if (plan.strategy === 'cleanup') {
        var rCnt = activeRemovals().length;
        cta.textContent = rCnt > 0 ? ('Remove ' + rCnt + (rCnt === 1 ? ' slot' : ' slots')) : 'No removals';
        cta.disabled = rCnt === 0;
      } else {
        var aCnt = activeAdditions().length;
        cta.textContent = aCnt > 0 ? ('Add ' + aCnt + (aCnt === 1 ? ' slot' : ' slots')) : 'No slots to add';
        cta.disabled = aCnt === 0;
      }
    }

    function createQuickControls(s) {
      var quick = document.createElement('div');
      quick.className = 'quick';
      if (s.strategy === 'quiet') {
        var pSeg = document.createElement('div');
        pSeg.className = 'seg';
        var curPreset = s.preset || Planner.detectPreset(s.quietMinGapSec, s.quietMinSilenceMs);
        [
          ['aggressive', 'Aggressive'],
          ['medium', 'Medium'],
          ['light', 'Light'],
          ['every_min', 'Every 1m'],
        ].forEach(function (pair) {
          var pb = document.createElement('button');
          pb.type = 'button';
          pb.textContent = pair[1];
          pb.dataset.focusKey = 'preset:' + pair[0];
          pb.setAttribute('aria-pressed', String(curPreset === pair[0]));
          if (curPreset === pair[0]) pb.className = 'active';
          pb.addEventListener('click', function () {
            var p = Planner.PRESETS[pair[0]];
            state.settings.preset = pair[0];
            state.settings.quietMinGapSec = p.minGapSec;
            state.settings.quietMinSilenceMs = p.minSilenceMs;
            state.excludedKeys.clear();
            notifySettingsChanged();
            render();
          });
          pSeg.appendChild(pb);
        });
        if (curPreset === 'custom') {
          var custom = document.createElement('button');
          custom.type = 'button';
          custom.className = 'active';
          custom.dataset.focusKey = 'preset:custom';
          custom.textContent = s.quietMinGapSec + 's';
          custom.title = 'Custom minimum gap';
          custom.addEventListener('click', function () { openTool = 'customize'; render(); });
          pSeg.appendChild(custom);
        }
        quick.appendChild(pSeg);
      } else if (s.strategy === 'interval') {
        var everyLbl = document.createElement('label');
        everyLbl.className = 'inline-label';
        everyLbl.textContent = 'Every';
        var everyIn = document.createElement('input');
        everyIn.type = 'number';
        everyIn.min = '1';
        everyIn.max = '1800';
        everyIn.step = '1';
        everyIn.value = String(s.intervalSec);
        everyIn.addEventListener('change', function () {
          markInputRegionStale(everyIn);
          var v = parseInt(everyIn.value, 10);
          if (Number.isFinite(v) && v >= 1) {
            state.settings.intervalSec = v;
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        everyLbl.appendChild(numberField(document, everyIn));
        everyLbl.appendChild(document.createTextNode('s'));
        quick.appendChild(everyLbl);

        var startLbl = document.createElement('label');
        startLbl.className = 'inline-label';
        startLbl.textContent = 'Start';
        var startIn = document.createElement('input');
        startIn.type = 'number';
        startIn.min = '0';
        startIn.max = '86400';
        startIn.step = '1';
        startIn.value = String(s.intervalStartSec);
        startIn.addEventListener('change', function () {
          markInputRegionStale(startIn);
          var v = parseInt(startIn.value, 10);
          if (Number.isFinite(v) && v >= 0) {
            state.settings.intervalStartSec = v;
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        startLbl.appendChild(numberField(document, startIn));
        startLbl.appendChild(document.createTextNode('s'));
        quick.appendChild(startLbl);

        var avoidLbl = document.createElement('label');
        avoidLbl.className = 'inline-label';
        var avoidCb = document.createElement('input');
        avoidCb.type = 'checkbox';
        avoidCb.dataset.focusKey = 'avoid';
        avoidCb.checked = !!s.intervalAvoidExisting;
        avoidCb.addEventListener('change', function () {
          state.settings.intervalAvoidExisting = avoidCb.checked;
          state.excludedKeys.clear();
          notifySettingsChanged();
        });
        avoidLbl.appendChild(avoidCb);
        avoidLbl.appendChild(document.createTextNode('Avoid existing'));
        quick.appendChild(avoidLbl);
      } else {
        var cSeg = document.createElement('div');
        cSeg.className = 'seg';
        [
          [true, 'Remove flagged'],
          [false, 'Spacing'],
        ].forEach(function (pair) {
          var cb = document.createElement('button');
          cb.type = 'button';
          cb.textContent = pair[1];
          cb.dataset.focusKey = 'cleanup:' + pair[0];
          cb.setAttribute('aria-pressed', String(!!s.cleanupFlaggedOnly === pair[0]));
          if (!!s.cleanupFlaggedOnly === pair[0]) cb.className = 'active';
          cb.addEventListener('click', function () {
            state.settings.cleanupFlaggedOnly = pair[0];
            state.excludedKeys.clear();
            notifySettingsChanged();
            render();
          });
          cSeg.appendChild(cb);
        });
        quick.appendChild(cSeg);

        if (!s.cleanupFlaggedOnly) {
          var cGapLbl = document.createElement('label');
          cGapLbl.className = 'inline-label';
          cGapLbl.textContent = 'Min gap';
          var cGapIn = document.createElement('input');
          cGapIn.type = 'number';
          cGapIn.min = '5';
          cGapIn.max = '600';
          cGapIn.step = '5';
          cGapIn.value = String(s.cleanupMinGapSec);
          cGapIn.addEventListener('change', function () {
            markInputRegionStale(cGapIn);
            var v = parseInt(cGapIn.value, 10);
            if (Number.isFinite(v) && v >= 1) {
              state.settings.cleanupMinGapSec = v;
              state.excludedKeys.clear();
              notifySettingsChanged();
            }
          });
          cGapLbl.appendChild(numberField(document, cGapIn));
          cGapLbl.appendChild(document.createTextNode('s'));
          quick.appendChild(cGapLbl);
        }
      }

      return quick;
    }

    function renderCustomize() {
      var drawer = els.customize;
      drawer.innerHTML = '';
      var s = state.settings;
      var grid = document.createElement('div');
      grid.className = 'customize-grid';
      if (compact) grid.appendChild(createQuickControls(s));

      if (s.strategy === 'quiet') {
        var qGapLbl = document.createElement('label');
        qGapLbl.className = 'inline-label';
        qGapLbl.textContent = 'Min gap (s)';
        var qGapIn = document.createElement('input');
        qGapIn.type = 'number';
        qGapIn.min = '5';
        qGapIn.max = '3600';
        qGapIn.step = '5';
        qGapIn.value = String(s.quietMinGapSec);
        qGapIn.addEventListener('change', function () {
          markInputRegionStale(qGapIn);
          var v = parseInt(qGapIn.value, 10);
          if (Number.isFinite(v) && v >= 1) {
            state.settings.quietMinGapSec = v;
            state.settings.preset = 'custom';
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        qGapLbl.appendChild(numberField(document, qGapIn));
        grid.appendChild(qGapLbl);

        var qDurLbl = document.createElement('label');
        qDurLbl.className = 'inline-label';
        qDurLbl.textContent = 'Min quiet (s)';
        var qDurIn = document.createElement('input');
        qDurIn.type = 'number';
        qDurIn.min = '0.25';
        qDurIn.max = '10';
        qDurIn.step = '0.25';
        qDurIn.value = String(s.quietMinSilenceMs / 1000);
        qDurIn.addEventListener('change', function () {
          markInputRegionStale(qDurIn);
          var v = parseFloat(qDurIn.value);
          if (Number.isFinite(v) && v >= 0.25) {
            state.settings.quietMinSilenceMs = Math.round(v * 1000);
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        qDurLbl.appendChild(numberField(document, qDurIn));
        grid.appendChild(qDurLbl);
      }

      if (s.strategy === 'quiet' || s.strategy === 'interval') {
        var sponsor = document.createElement('div');
        sponsor.className = 'sponsor';
        sponsor.innerHTML = '<span>Sponsor skip</span>';
        var spStartLbl = document.createElement('div');
        spStartLbl.className = 'inline-label';
        var spStartIn = document.createElement('input');
        spStartIn.type = 'text';
        spStartIn.placeholder = 'mm:ss';
        spStartIn.setAttribute('aria-label', 'Sponsor start (mm:ss)');
        spStartIn.value = s.sponsorStartSec != null ? Slots.formatMs(s.sponsorStartSec * 1000, false) : '';
        spStartIn.addEventListener('change', function () {
          state.settings.sponsorStartSec = Planner.parseTimestampSec(spStartIn.value);
          state.excludedKeys.clear();
          notifySettingsChanged();
        });
        spStartLbl.appendChild(spStartIn);
        spStartLbl.appendChild(document.createTextNode('to'));
        var spEndIn = document.createElement('input');
        spEndIn.type = 'text';
        spEndIn.placeholder = 'mm:ss';
        spEndIn.setAttribute('aria-label', 'Sponsor end (mm:ss)');
        spEndIn.value = s.sponsorEndSec != null ? Slots.formatMs(s.sponsorEndSec * 1000, false) : '';
        spEndIn.addEventListener('change', function () {
          state.settings.sponsorEndSec = Planner.parseTimestampSec(spEndIn.value);
          state.excludedKeys.clear();
          notifySettingsChanged();
        });
        spStartLbl.appendChild(spEndIn);

        var spClearBtn = document.createElement('button');
        spClearBtn.type = 'button';
        spClearBtn.className = 'sponsor-clear';
        spClearBtn.dataset.focusKey = 'sponsor-clear';
        spClearBtn.textContent = '×';
        spClearBtn.title = 'Clear sponsor skip';
        spClearBtn.setAttribute('aria-label', 'Clear sponsor skip');
        function syncClearVisible() {
          var hasVal = !!(spStartIn.value.trim() || spEndIn.value.trim() || s.sponsorStartSec != null || s.sponsorEndSec != null);
          spClearBtn.hidden = !hasVal;
        }
        syncClearVisible();
        spStartIn.addEventListener('input', syncClearVisible);
        spEndIn.addEventListener('input', syncClearVisible);
        spClearBtn.addEventListener('click', function () {
          spStartIn.value = '';
          spEndIn.value = '';
          state.settings.sponsorStartSec = null;
          state.settings.sponsorEndSec = null;
          state.excludedKeys.clear();
          syncClearVisible();
          notifySettingsChanged();
          render();
        });
        spStartLbl.appendChild(spClearBtn);

        sponsor.appendChild(spStartLbl);
        var note = document.createElement('small');
        note.textContent = 'Includes a ' + (s.sponsorBufferSec != null ? s.sponsorBufferSec : 35) + 's buffer on both sides.';
        sponsor.appendChild(note);
        grid.appendChild(sponsor);

        var epLbl = document.createElement('label');
        epLbl.className = 'inline-label';
        var epCb = document.createElement('input');
        epCb.type = 'checkbox';
        epCb.dataset.focusKey = 'endpoints';
        epCb.checked = s.strategy === 'quiet' ? !!s.quietAddEndpoints : !!s.intervalAddEndpoints;
        epCb.addEventListener('change', function () {
          if (s.strategy === 'quiet') state.settings.quietAddEndpoints = epCb.checked;
          else state.settings.intervalAddEndpoints = epCb.checked;
          state.excludedKeys.clear();
          notifySettingsChanged();
        });
        epLbl.appendChild(epCb);
        epLbl.appendChild(document.createTextNode('Add start and end slots'));
        grid.appendChild(epLbl);
      }

      var paceLbl = document.createElement('label');
      paceLbl.className = 'inline-label';
      paceLbl.textContent = 'Pacing (ms)';
      var paceIn = document.createElement('input');
      paceIn.type = 'number';
      paceIn.min = '50';
      paceIn.max = '2000';
      paceIn.step = '50';
      paceIn.value = String(s.pacingMs);
      paceIn.addEventListener('change', function () {
        markInputRegionStale(paceIn);
        var v = parseInt(paceIn.value, 10);
        if (Number.isFinite(v) && v >= 50) {
          state.settings.pacingMs = Math.min(2000, v);
          sendSettings(); // pacing does not change the plan
        }
      });
      paceLbl.appendChild(numberField(document, paceIn));
      grid.appendChild(paceLbl);

      drawer.appendChild(grid);
    }

    function drawFourSecondCanvas(canvasEl, item) {
      if (!canvasEl || !item) return;
      var rect = canvasEl.getBoundingClientRect();
      var w = Math.max(240, Math.round(rect.width || 300));
      var h = Math.max(70, Math.round(rect.height || 86));
      var dpr = window.devicePixelRatio || 1;
      canvasEl.width = Math.round(w * dpr);
      canvasEl.height = Math.round(h * dpr);

      var ctx = canvasEl.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      var slice = OverlayMath.sliceWaveformWindow(state.analysis, item.timeMs, 2000);
      if (!slice.ok || !slice.points.length) {
        ctx.fillStyle = isDark ? '#888' : '#666';
        ctx.font = '11px -apple-system, sans-serif';
        ctx.fillText('Audio preview is available in Quiet Breaks.', 10, h / 2 + 4);
        return;
      }

      var spanMs = Math.max(1, slice.endMs - slice.startMs);
      var toX = function (ms) { return ((ms - slice.startMs) / spanMs) * w; };
      var dbToY = function (dbVal) {
        // Map [-65 dB, 0 dB] cleanly to [h - 14, 10]
        var norm = (Math.max(-65, Math.min(0, dbVal)) + 65) / 65;
        return (h - 14) - norm * (h - 24);
      };

      // Highlight the quiet run span if available
      if (Number.isFinite(item.runStartMs) && Number.isFinite(item.runEndMs)) {
        var qx1 = Math.max(0, toX(item.runStartMs));
        var qx2 = Math.min(w, toX(item.runEndMs));
        ctx.fillStyle = isDark ? 'rgba(110, 217, 213, 0.16)' : 'rgba(15, 118, 110, 0.12)';
        ctx.fillRect(qx1, 0, Math.max(2, qx2 - qx1), h - 14);
      }

      // Draw audio envelope bars
      var barW = Math.max(2, (w / slice.points.length) - 1);
      for (var i = 0; i < slice.points.length; i++) {
        var pt = slice.points[i];
        var x = toX(pt.timeMs);
        var y = dbToY(pt.db);
        var quiet = pt.db <= pt.thresholdDb;
        ctx.fillStyle = quiet
          ? (isDark ? 'rgba(110, 217, 213, 0.7)' : 'rgba(15, 118, 110, 0.65)')
          : (isDark ? 'rgba(180, 180, 190, 0.55)' : 'rgba(90, 90, 100, 0.45)');
        ctx.fillRect(x - barW / 2, y, barW, (h - 14) - y);
      }

      // Draw adaptive threshold line
      ctx.save();
      ctx.strokeStyle = isDark ? '#EDB85C' : '#B45309';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (var j = 0; j < slice.points.length; j++) {
        var tx = toX(slice.points[j].timeMs);
        var ty = dbToY(slice.points[j].thresholdDb);
        if (j === 0) ctx.moveTo(tx, ty);
        else ctx.lineTo(tx, ty);
      }
      ctx.stroke();
      ctx.restore();

      // Draw selected break vertical stem
      var selX = toX(item.timeMs);
      ctx.strokeStyle = isDark ? '#6ED9D5' : '#0F766E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(selX, 2);
      ctx.lineTo(selX, h - 14);
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = isDark ? '#999' : '#666';
      ctx.font = '10px ui-monospace, Menlo, monospace';
      ctx.fillText(Slots.formatMs(slice.startMs, false), 4, h - 3);
      var endLbl = Slots.formatMs(slice.endMs, false);
      ctx.fillText(endLbl, w - ctx.measureText(endLbl).width - 4, h - 3);
    }

    function renderLegend() {
      var list = document.createElement('div');
      list.className = 'legend';
      [
        ['proposed', 'Proposed', 'A new slot with a dashed stem.'],
        ['auto', 'YouTube auto', 'Placed by YouTube.'],
        ['manual', 'Manual', 'An existing manual slot.'],
        ['warning', 'Flagged', 'Studio flagged this slot.'],
        ['removal', 'Remove', 'Scheduled for removal in Cleanup.'],
        ['proposed excluded', 'Excluded', 'Left out of this run.'],
        ['cluster', 'Grouped slots', 'The number shows how many are close together.'],
        ['quiet', 'Quiet audio', 'A pause detected by Quiet Breaks.'],
        ['protected', 'Protected spacing', 'Buffer around an automatic slot.'],
        ['sponsor', 'Sponsor skip', 'Sponsor range and its time buffer.'],
      ].forEach(function (entry) {
        var row = document.createElement('div');
        var band = ['quiet', 'protected', 'sponsor'].includes(entry[0]);
        row.className = 'legend-entry' + (band ? ' band' : '');
        row.title = entry[2];
        row.innerHTML = '<span aria-hidden="true" class="symbol ' + entry[0] + '">' +
          (entry[0] === 'cluster' ? '3' : '') + '</span><span>' + entry[1] +
          (band ? '<small>' + entry[2] + '</small>' : '') + '</span>';
        list.appendChild(row);
      });
      els.legend.appendChild(list);
    }

    function renderInspector() {
      var drawer = els.inspector;
      var oldRows = drawer.querySelector('.list-rows');
      var scrollTop = oldRows ? oldRows.scrollTop : 0;
      var oldKey = drawer.dataset.selected;
      drawer.innerHTML = '';

      var plan = state.plan;
      var existing = (state.snapshot && state.snapshot.slots) || [];
      var proposed = [];
      if (plan && plan.ok) {
        if (plan.strategy === 'cleanup') {
          proposed = (plan.removals || []).map(function (r) {
            return Object.assign({ key: 'rem:' + r.timeMs, kind: 'removal' }, r);
          });
        } else {
          proposed = (plan.additions || []).map(function (a) {
            return Object.assign({ key: 'add:' + a.timeMs }, a);
          });
        }
      }
      var skipped = (plan && plan.ok && plan.skipped) ? plan.skipped.map(function (sk, idx) {
        return Object.assign({ key: 'skip:' + sk.timeMs + ':' + idx, kind: 'skipped' }, sk);
      }) : [];
      var existingList = existing.map(function (sl, idx) {
        return {
          key: 'existing:' + sl.timeMs + ':' + sl.type + ':' + idx,
          timeMs: sl.timeMs,
          kind: Slots.isVerifiedWarning(sl) ? 'warning' : sl.type,
          reason: sl.type + (sl.quality && sl.quality !== 'unknown' ? (' · ' + sl.quality) : ''),
        };
      });

      var grid = document.createElement('div');
      grid.className = 'inspector-grid';

      // Filter tabs and placement list
      var left = document.createElement('div');
      left.className = 'list-col';

      var fSeg = document.createElement('div');
      fSeg.className = 'seg';
      [
        ['proposed', (plan && plan.strategy === 'cleanup' ? 'Removals' : 'Proposed') + ' (' + proposed.length + ')'],
        ['skipped', 'Skipped (' + skipped.length + ')'],
        ['existing', 'Existing (' + existingList.length + ')'],
      ].forEach(function (pair) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = pair[1];
        b.dataset.focusKey = 'filter:' + pair[0];
        b.setAttribute('aria-pressed', String(inspectorFilter === pair[0]));
        if (inspectorFilter === pair[0]) b.className = 'active';
        b.addEventListener('click', function () {
          inspectorFilter = pair[0];
          render();
          notifyExclusionsChanged();
        });
        fSeg.appendChild(b);
      });
      left.appendChild(fSeg);

      var rowsWrap = document.createElement('div');
      rowsWrap.className = 'list-rows';
      var activeList = inspectorFilter === 'skipped' ? skipped : (inspectorFilter === 'existing' ? existingList : proposed);

      var selectedItem = null;
      if (activeList.length) {
        for (var k = 0; k < activeList.length; k++) {
          if (activeList[k].key === selectedKey) { selectedItem = activeList[k]; break; }
        }
        if (!selectedItem) {
          selectedItem = activeList[0];
          selectedKey = selectedItem.key;
        }
      }

      if (!activeList.length) {
        var empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = state.errorText || (plan && !plan.ok && plan.reason) || (plan ? 'No items in this view.' : 'Analyzing...');
        rowsWrap.appendChild(empty);
      } else {
        activeList.forEach(function (item) {
          var row = document.createElement('div');
          var isExcl = state.excludedKeys.has(item.key);
          row.className = 'row' + (item.key === selectedKey ? ' selected' : '') + (isExcl ? ' excluded' : '');

          var rLeft = document.createElement('button');
          rLeft.type = 'button';
          rLeft.setAttribute('aria-pressed', String(item.key === selectedKey));
          rLeft.className = 'row-left';
          rLeft.dataset.focusKey = 'row:' + item.key;

          if (inspectorFilter === 'proposed') {
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !isExcl;
            cb.dataset.focusKey = 'include:' + item.key;
            cb.setAttribute('aria-label', 'Include slot at ' + Slots.formatMs(item.timeMs, true));
            cb.title = isExcl ? 'Include this slot' : 'Exclude this slot';
            cb.addEventListener('click', function (ev) { ev.stopPropagation(); });
            cb.addEventListener('change', function () {
              if (cb.checked) state.excludedKeys.delete(item.key);
              else state.excludedKeys.add(item.key);
              row.classList.toggle('excluded', !cb.checked);
              cb.title = cb.checked ? 'Exclude this slot' : 'Include this slot';
              if (item.key === selectedKey) {
                exclBtn.textContent = cb.checked ? 'Exclude from run' : 'Include in run';
              }
              notifyExclusionsChanged();
              render();
            });
            row.appendChild(cb);
          }

          var tsSpan = document.createElement('span');
          tsSpan.className = 'ts';
          tsSpan.textContent = Slots.formatMs(item.timeMs, item.kind === 'quiet');
          rLeft.appendChild(tsSpan);

          var tag = document.createElement('span');
          var tagKind = item.kind === 'removal' ? 'rem' : (item.kind === 'warning' ? 'warn' : item.kind);
          tag.className = 'tag tag-' + tagKind;
          tag.textContent = item.kind;
          rLeft.appendChild(tag);

          var reason = document.createElement('span');
          reason.className = 'row-reason';
          reason.title = reason.textContent = item.reason || '';
          rLeft.appendChild(reason);

          row.appendChild(rLeft);
          rLeft.addEventListener('click', function () {
            selectedKey = item.key;
            notifyExclusionsChanged();
            render();
          });
          rowsWrap.appendChild(row);
        });
      }
      left.appendChild(rowsWrap);
      grid.appendChild(left);

      // Detail view below the list
      var right = document.createElement('div');
      right.className = 'detail-col';

      if (!selectedItem) {
        right.innerHTML = '<div class="empty">Select any placement to inspect its 4-second audio neighborhood.</div>';
      } else {
        var head = document.createElement('div');
        head.className = 'detail-head';
        head.innerHTML =
          '<span class="ts">' + Slots.formatMs(selectedItem.timeMs, true) + '</span>' +
          '<span class="row-reason">4-second waveform inspector</span>';
        right.appendChild(head);

        var wBox = document.createElement('div');
        wBox.className = 'wave-box';
        var wCanvas = document.createElement('canvas');
        wBox.appendChild(wCanvas);
        right.appendChild(wBox);

        var meta = document.createElement('div');
        meta.className = 'detail-meta';
        var facts = [];
        if (selectedItem.quietDurationMs) facts.push((selectedItem.quietDurationMs / 1000).toFixed(2) + 's quiet');
        if (Number.isFinite(selectedItem.edgeMarginMs)) facts.push(selectedItem.edgeMarginMs + 'ms from speech edge');
        if (Number.isFinite(selectedItem.nearestExistingGapMs)) {
          facts.push(Math.round(selectedItem.nearestExistingGapMs / 1000) + 's from nearest slot');
        }
        if (!facts.length && selectedItem.reason) facts.push(selectedItem.reason);
        meta.textContent = facts.join(' · ');
        right.appendChild(meta);

        var actions = document.createElement('div');
        actions.className = 'detail-actions';

        var seekBtn = document.createElement('button');
        seekBtn.type = 'button';
        seekBtn.className = 'btn';
        seekBtn.dataset.focusKey = 'seek';
        seekBtn.textContent = 'Seek playhead here';
        seekBtn.addEventListener('click', function () {
          if (callbacks.onSeek) callbacks.onSeek(selectedItem.timeMs);
        });
        actions.appendChild(seekBtn);

        if (inspectorFilter === 'proposed') {
          var exclBtn = document.createElement('button');
          exclBtn.type = 'button';
          exclBtn.className = 'btn';
          exclBtn.dataset.focusKey = 'exclude';
          var excludedNow = state.excludedKeys.has(selectedItem.key);
          exclBtn.textContent = excludedNow ? 'Include in run' : 'Exclude from run';
          exclBtn.addEventListener('click', function () {
            if (state.excludedKeys.has(selectedItem.key)) state.excludedKeys.delete(selectedItem.key);
            else state.excludedKeys.add(selectedItem.key);
            notifyExclusionsChanged();
            render();
          });
          actions.appendChild(exclBtn);
        }

        right.appendChild(actions);

        // Draw on next frame so bounding rect is laid out.
        requestAnimationFrame(function () { if (wCanvas.isConnected) drawFourSecondCanvas(wCanvas, selectedItem); });
      }

      grid.appendChild(right);
      drawer.appendChild(grid);
      drawer.dataset.selected = selectedKey || '';
      var selectedRow = rowsWrap.querySelector('.selected');
      if (selectedRow && selectedKey !== oldKey) {
        rowsWrap.scrollTop = selectedRow.getBoundingClientRect().top - rowsWrap.getBoundingClientRect().top -
          (rowsWrap.clientHeight - selectedRow.offsetHeight) / 2;
      } else {
        rowsWrap.scrollTop = scrollTop;
      }
    }

    // A box the user is typing in must not be rebuilt under them. A checkbox can be: it has no
    // half-typed value, and render() puts focus back on its replacement.
    function isTypingIn(containerEl) {
      if (!shadow || !containerEl) return false;
      var active = shadow.activeElement;
      return !!(active && ((active.tagName === 'INPUT' && active.type !== 'checkbox') || active.tagName === 'TEXTAREA') &&
        containerEl.contains(active));
    }

    // Drawing replaces the controls, and the browser drops focus from a removed one. Focus moves to
    // the control with the same key. When that is gone, it stays in the open panel, so Escape works.
    function keepFocus(fn) {
      var focused = shadow.activeElement;
      var wasInDock = !!focused && els.dock.contains(focused);
      fn();
      if (!focused || focused.isConnected) return;
      var target = Array.from(els.root.querySelectorAll('[data-focus-key]')).find(function (el) {
        return el.dataset.focusKey === focused.dataset.focusKey && !el.disabled && !el.hidden;
      });
      if (!target && wasInDock && openTool) {
        target = (openTool === 'inspect' && els.inspector.querySelector('.selected .row-left')) || els.dock.querySelector('button');
      }
      if (target) target.focus({ preventScroll: true });
    }

    function render() {
      needsDraw = true;
      if (!host || !host.isConnected) return;
      keepFocus(draw);
    }

    function draw() {
      measurePanel();
      needsDraw = false;
      var busy = state.runState && state.runState.state !== 'idle';
      if (busy) {
        if (isTypingIn(els.dock)) customizeStale = true;
        else openTool = null;
      }
      if (isTypingIn(els.bar)) {
        barStale = true;
        if (!busy) updateApplyButton(els.bar.querySelector('.btn-primary'));
      } else {
        barStale = false;
        renderBar();
      }

      fitBar();
      els.dock.hidden = !openTool;
      if (!openTool) {
        customizeStale = false;
        return;
      }
      els.heading.textContent = {
        customize: 'Customize',
        inspect: 'Inspect slots',
        legend: state.overlayStatus.reason === 'zoomed_or_panned' ? 'Zoom out to show pins' : 'Timeline legend',
      }[openTool];
      els.customize.hidden = openTool !== 'customize';
      els.inspector.hidden = openTool !== 'inspect';
      els.legend.hidden = openTool !== 'legend';
      if (!els.customize.hidden) {
        customizeStale = isTypingIn(els.customize);
        if (!customizeStale) renderCustomize();
      } else if (!busy) {
        customizeStale = false;
      }
      if (!els.inspector.hidden && !isTypingIn(els.inspector)) renderInspector();
    }

    var PLAN_SETTING_KEYS = [
      'strategy', 'preset', 'quietMinGapSec', 'quietMinSilenceMs', 'quietAddEndpoints',
      'sponsorStartSec', 'sponsorEndSec', 'sponsorBufferSec',
      'intervalSec', 'intervalStartSec', 'intervalAvoidExisting', 'intervalAddEndpoints',
      'cleanupFlaggedOnly', 'cleanupMinGapSec',
    ];

    function planSettingsChanged(prev, next) {
      for (var i = 0; i < PLAN_SETTING_KEYS.length; i++) {
        var k = PLAN_SETTING_KEYS[i];
        if (prev[k] !== next[k]) return true;
      }
      return false;
    }

    function sameValue(a, b) {
      return a === b || JSON.stringify(a) === JSON.stringify(b);
    }

    // content.js sends everything again after each change on Studio's page. Drawing replaces the
    // buttons, and a click held down on a replaced button is lost, so only a difference draws.
    function updateState(patch) {
      if (!patch) return;
      if (patch.settings) {
        var nextSettings = Object.assign({}, state.settings, patch.settings);
        if (planSettingsChanged(state.settings, nextSettings)) {
          state.excludedKeys.clear();
          selectedKey = null;
          dropPlan();
        }
        if (!sameValue(state.settings, nextSettings)) {
          state.settings = nextSettings;
          needsDraw = true;
        }
      }
      ['plan', 'snapshot', 'runState', 'errorText'].forEach(function (key) {
        if (!(key in patch) || sameValue(state[key], patch[key])) return;
        state[key] = patch[key];
        needsDraw = true;
      });
      // Not by value: it holds a whole waveform, and content.js reuses the object while it is current.
      if ('analysis' in patch && state.analysis !== patch.analysis) {
        state.analysis = patch.analysis;
        needsDraw = true;
      }
      if ('overlayStatus' in patch) {
        var prev = state.overlayStatus || {};
        var next = patch.overlayStatus || {};
        if (prev.aligned !== next.aligned || prev.reason !== next.reason) {
          state.overlayStatus = next;
          needsDraw = true;
        }
      }
      // The bar can move without a resize, which the ResizeObserver does not report.
      if (!needsDraw && host && host.isConnected) {
        if (measurePanel()) needsDraw = true;
        fitBar();
      }
      if (needsDraw) render();
      else if (host && host.isConnected) drawStaleRegions();
    }

    function drawStaleRegions() {
      if (barStale && !isTypingIn(els.bar)) {
        keepFocus(function () {
          barStale = false;
          renderBar();
          fitBar();
        });
      }
      if (customizeStale && !isTypingIn(els.dock)) {
        keepFocus(function () {
          customizeStale = false;
          if (state.runState && state.runState.state !== 'idle') {
            openTool = null;
            els.dock.hidden = true;
          } else if (!els.customize.hidden) {
            renderCustomize();
          }
        });
      }
    }

    function selectMarkerFromOverlay(marker) {
      if (!marker) return;
      openTool = 'inspect';
      if (marker.kind === 'proposed' || marker.kind === 'removal') {
        inspectorFilter = 'proposed';
      } else {
        inspectorFilter = 'existing';
      }
      selectedKey = marker.key;
      notifyExclusionsChanged();
      render();
    }

    return {
      mount: mount,
      unmount: unmount,
      resetSession: resetSession,
      focus: focus,
      updateState: updateState,
      selectMarkerFromOverlay: selectMarkerFromOverlay,
      getExcludedKeys: function () { return state.excludedKeys; },
      getSelectedKey: function () { return selectedKey; },
      isDarkTheme: function () { return isDark; },
    };
  }

  var api = {
    createStudioUI: createStudioUI,
    nextStepValue: nextStepValue,
    numberField: numberField,
    detectStudioDarkTheme: detectStudioDarkTheme,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollStudioUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
