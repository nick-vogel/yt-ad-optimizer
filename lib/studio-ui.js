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
          if (alpha > 0.1) {
            var lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
            return lum < 0.5;
          }
        }
        el = el.parentElement;
      }
    }
    return false;
  }

  function createStudioUI(callbacks) {
    callbacks = callbacks || {};

    var host = null;
    var shadow = null;
    var mountedAnchor = null;
    var isDark = true;
    var inspectorOpen = false;
    var customizeOpen = false;
    var legendOpen = false;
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
      return [
        ':host { all: initial; display: block; width: 100%; position: relative; z-index: 50; font-family: Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; }',
        '.mrm-root { position: relative; --bg: #212121; --bg-elev: #2a2a2a; --bg-inset: #181818; --border: #383838; --fg: #f1f1f1; --muted: #aaaaaa;',
        '  --teal: #6ED9D5; --teal-bg: rgba(110, 217, 213, 0.14); --lavender: #BBA6FA; --amber: #EDB85C; --red: #F28B82; --cta-bg: #f1f1f1; --cta-fg: #0f0f0f;',
        '  background: var(--bg); color: var(--fg); border-top: 1px solid var(--border); border-bottom: 1px solid var(--border);',
        '  font-size: 12px; line-height: 1.3; box-sizing: border-box; }',
        '.mrm-root.light { --bg: #f9f9f9; --bg-elev: #ffffff; --bg-inset: #f0f0f0; --border: #dddddd; --fg: #0f0f0f; --muted: #606060;',
        '  --teal: #0F766E; --teal-bg: rgba(15, 118, 110, 0.10); --lavender: #6D28D9; --amber: #B45309; --red: #B91C1C; --cta-bg: #0f0f0f; --cta-fg: #ffffff; }',
        '* { box-sizing: border-box; }',
        '.bar { display: flex; align-items: center; flex-wrap: nowrap; gap: 6px; padding: 4px 12px; min-height: 36px; overflow-x: auto; scrollbar-width: none; }',
        '.bar::-webkit-scrollbar { display: none; }',
        '.brand { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; font-size: 11.5px; color: var(--fg); white-space: nowrap; }',
        '.brand-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--teal); flex-shrink: 0; }',
        '.seg { display: inline-flex; background: var(--bg-inset); border: 1px solid var(--border); border-radius: 6px; padding: 2px; gap: 1px; flex-shrink: 0; }',
        '.seg button { border: none; background: transparent; color: var(--muted); font: 600 11px/1 inherit; padding: 4px 7px; border-radius: 4px; cursor: pointer; white-space: nowrap; }',
        '.seg button.active { background: var(--bg-elev); color: var(--fg); }',
        '.seg button:hover:not(.active) { color: var(--fg); }',
        '.inline-group { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }',
        '.inline-label { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); font-size: 11px; white-space: nowrap; }',
        'input[type="number"], input[type="text"] { width: 52px; padding: 3px 5px; background: var(--bg-inset); border: 1px solid var(--border); border-radius: 4px; color: var(--fg); font: 600 11px/1 ui-monospace, Menlo, monospace; }',
        'input[type="checkbox"] { accent-color: var(--teal); cursor: pointer; }',
        '.spacer { flex: 1 1 auto; min-width: 4px; }',
        '.pill { display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 999px; background: var(--bg-inset); border: 1px solid var(--border); font-size: 11px; color: var(--muted); cursor: pointer; font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; }',
        '.pill:hover { border-color: var(--teal); color: var(--fg); }',
        '.pill .accent { color: var(--teal); font-weight: 600; }',
        '.pill.warn { border-color: var(--amber); color: var(--amber); }',
        '.zoom-note { font-size: 10px; color: var(--amber); padding: 2px 6px; border: 1px solid var(--amber); border-radius: 4px; white-space: nowrap; flex-shrink: 0; }',
        '.btn { border: 1px solid var(--border); background: var(--bg-elev); color: var(--fg); font: 600 11px/1 inherit; padding: 5px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; flex-shrink: 0; }',
        '.btn:hover:not(:disabled) { border-color: var(--muted); }',
        '.btn:disabled { opacity: 0.45; cursor: not-allowed; }',
        '.btn-primary { background: var(--cta-bg); color: var(--cta-fg); border-color: transparent; padding: 6px 10px; }',
        '.btn-primary:hover:not(:disabled) { opacity: 0.9; }',
        '.btn-danger { border-color: var(--red); color: var(--red); background: transparent; }',
        '.progress-wrap { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; }',
        '.prog-title { font-weight: 600; font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }',
        '.prog-sub { font-size: 11px; color: var(--muted); white-space: nowrap; }',
        '.popover-stack { position: absolute; left: 0; right: 0; bottom: 100%; z-index: 60; display: flex; flex-direction: column; box-shadow: 0 -8px 24px rgba(0,0,0,0.22); }',
        '.drawer { border-top: 1px solid var(--border); background: var(--bg-elev); padding: 10px 14px; }',
        '.customize-grid { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; }',
        '.inspector-grid { display: grid; grid-template-columns: minmax(260px, 1fr) minmax(280px, 1.15fr); gap: 12px; }',
        '@media (max-width: 720px) { .inspector-grid { grid-template-columns: 1fr; } }',
        '.list-col { display: flex; flex-direction: column; gap: 6px; }',
        '.list-rows { max-height: 185px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; padding-right: 2px; }',
        '.row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; border-radius: 5px; background: var(--bg-elev); border: 1px solid var(--border); cursor: pointer; }',
        '.row:hover { border-color: var(--muted); }',
        '.row.selected { border-color: var(--teal); background: var(--teal-bg); }',
        '.row.excluded { opacity: 0.5; }',
        '.row-left { display: flex; align-items: center; gap: 7px; min-width: 0; }',
        '.ts { font: 600 11px/1 ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }',
        '.tag { font-size: 10px; font-weight: 600; padding: 1px 5px; border-radius: 3px; border: 1px solid var(--border); }',
        '.tag-quiet, .tag-interval, .tag-endpoint { color: var(--teal); border-color: var(--teal); }',
        '.tag-auto { color: var(--lavender); border-color: var(--lavender); }',
        '.tag-warn { color: var(--amber); border-color: var(--amber); }',
        '.tag-rem { color: var(--red); border-color: var(--red); }',
        '.row-reason { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.detail-col { display: flex; flex-direction: column; gap: 8px; background: var(--bg-elev); border: 1px solid var(--border); border-radius: 6px; padding: 10px; }',
        '.detail-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
        '.wave-box { position: relative; height: 86px; background: var(--bg-inset); border: 1px solid var(--border); border-radius: 5px; overflow: hidden; }',
        '.wave-box canvas { width: 100%; height: 100%; display: block; }',
        '.detail-meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 11px; color: var(--muted); }',
        '.detail-actions { display: flex; gap: 6px; margin-top: 2px; }',
        '.empty { font-size: 11px; color: var(--muted); padding: 12px 6px; }',
        '.legend { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; padding: 5px 14px; border-top: 1px solid var(--border); background: var(--bg-inset); font-size: 10.5px; color: var(--muted); }',
        '.leg-item { display: inline-flex; align-items: center; gap: 5px; }',
        '.leg-dia { width: 8px; height: 8px; transform: rotate(45deg); border: 1.5px solid var(--teal); background: var(--bg-elev); display: inline-block; }',
        '.leg-dia-auto { width: 8px; height: 8px; transform: rotate(45deg); background: var(--lavender); display: inline-block; }',
        '.leg-cir { width: 8px; height: 8px; border-radius: 50%; background: #A6A6A6; display: inline-block; }',
        '.leg-cir-warn { width: 8px; height: 8px; border-radius: 50%; background: var(--amber); display: inline-block; }',
        '.leg-cir-rem { width: 8px; height: 8px; border-radius: 50%; background: var(--red); display: inline-block; }',
        '.leg-swatch-quiet { width: 12px; height: 9px; border-radius: 2px; background: var(--teal-bg); border: 1px solid var(--teal); display: inline-block; }',
        '.leg-swatch-excl { width: 12px; height: 9px; border-radius: 2px; border: 1px solid var(--lavender); background: repeating-linear-gradient(-45deg, transparent, transparent 2px, rgba(187,166,250,0.35) 2px, rgba(187,166,250,0.35) 4px); display: inline-block; }',
        '.leg-swatch-spon { width: 12px; height: 9px; border-radius: 2px; border: 1px solid var(--amber); background: repeating-linear-gradient(-45deg, transparent, transparent 2px, rgba(237,184,92,0.35) 2px, rgba(237,184,92,0.35) 4px); display: inline-block; }',
      ].join('\n');
    }

    function stopKeyBubble(el) {
      el.addEventListener('keydown', function (e) { e.stopPropagation(); });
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
      if (host && host.isConnected && mountedAnchor === target.before) {
        return true;
      }
      unmount();

      isDark = detectStudioDarkTheme(panel);
      host = document.createElement('div');
      host.id = 'midroll-mgr-studio-host';
      shadow = host.attachShadow({ mode: 'open' });

      var style = document.createElement('style');
      style.textContent = cssText();

      var rootEl = document.createElement('div');
      rootEl.className = 'mrm-root' + (isDark ? '' : ' light');
      rootEl.innerHTML = [
        '<div class="popover-stack">',
        '  <div class="drawer" id="inspector-drawer" style="display:none"></div>',
        '  <div class="drawer" id="customize-drawer" style="display:none"></div>',
        '  <div class="legend" id="legend-bar" style="display:none"></div>',
        '</div>',
        '<div class="bar" id="main-bar"></div>',
      ].join('');

      shadow.appendChild(style);
      shadow.appendChild(rootEl);
      stopKeyBubble(rootEl);

      target.parent.insertBefore(host, target.before);
      mountedAnchor = target.before;

      els.root = rootEl;
      els.bar = rootEl.querySelector('#main-bar');
      els.customize = rootEl.querySelector('#customize-drawer');
      els.inspector = rootEl.querySelector('#inspector-drawer');
      els.legend = rootEl.querySelector('#legend-bar');

      render();
      return true;
    }

    function unmount() {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = null;
      shadow = null;
      mountedAnchor = null;
      els = {};
    }

    function focus() {
      if (!host || !host.isConnected) return false;
      try { host.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
      inspectorOpen = true;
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

    function notifySettingsChanged() {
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

    function renderBar() {
      var bar = els.bar;
      if (!bar) return;
      var s = state.settings;
      var rs = state.runState || { state: 'idle' };
      var busy = rs.state !== 'idle';

      bar.innerHTML = '';

      var brand = document.createElement('span');
      brand.className = 'brand';
      brand.innerHTML = '<span class="brand-dot"></span>Mid-Roll Manager';
      bar.appendChild(brand);

      if (busy) {
        var pw = document.createElement('div');
        pw.className = 'progress-wrap';
        var verb = rs.mode === 'delete' ? 'Removing' : rs.mode === 'revert' ? 'Reverting' : 'Adding';
        var ts = Number.isFinite(rs.currentTimeMs) ? (' · ' + Slots.formatMs(rs.currentTimeMs, true)) : '';
        var paused = rs.state === 'paused';
        pw.innerHTML =
          '<span class="prog-title">' + (paused ? 'Paused: ' : (verb + ' ')) +
          Math.min(rs.done + (paused ? 0 : 1), rs.total || 0) + ' of ' + (rs.total || 0) + ts + '</span>' +
          '<span class="prog-sub">' + (paused && rs.pauseReason ? rs.pauseReason : (rs.confirmed + ' confirmed')) + '</span>';

        var sp = document.createElement('span');
        sp.className = 'spacer';
        pw.appendChild(sp);

        var pBtn = document.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'btn';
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
        sBtn.textContent = rs.state === 'stopping' ? 'Stopping...' : 'Stop';
        sBtn.disabled = rs.state === 'stopping';
        sBtn.addEventListener('click', function () {
          if (callbacks.onStop) callbacks.onStop();
        });
        pw.appendChild(sBtn);

        bar.appendChild(pw);
        return;
      }

      // Strategy segmented control
      var stratSeg = document.createElement('div');
      stratSeg.className = 'seg';
      [
        ['quiet', 'Quiet Breaks'],
        ['interval', 'Intervals'],
        ['cleanup', 'Cleanup'],
      ].forEach(function (pair) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = pair[1];
        if (s.strategy === pair[0]) b.className = 'active';
        b.addEventListener('click', function () {
          state.settings.strategy = pair[0];
          state.excludedKeys.clear();
          selectedKey = null;
          notifySettingsChanged();
          render();
        });
        stratSeg.appendChild(b);
      });
      bar.appendChild(stratSeg);

      // Strategy-specific inline quick controls
      var quick = document.createElement('div');
      quick.className = 'inline-group';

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
        quick.appendChild(pSeg);
      } else if (s.strategy === 'interval') {
        var everyLbl = document.createElement('label');
        everyLbl.className = 'inline-label';
        everyLbl.textContent = 'Every';
        var everyIn = document.createElement('input');
        everyIn.type = 'number';
        everyIn.min = '15';
        everyIn.max = '1800';
        everyIn.step = '15';
        everyIn.value = String(s.intervalSec);
        everyIn.addEventListener('change', function () {
          var v = parseInt(everyIn.value, 10);
          if (Number.isFinite(v) && v >= 1) {
            state.settings.intervalSec = v;
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        everyLbl.appendChild(everyIn);
        everyLbl.appendChild(document.createTextNode('s'));
        quick.appendChild(everyLbl);

        var startLbl = document.createElement('label');
        startLbl.className = 'inline-label';
        startLbl.textContent = 'Start';
        var startIn = document.createElement('input');
        startIn.type = 'number';
        startIn.min = '0';
        startIn.max = '86400';
        startIn.step = '15';
        startIn.value = String(s.intervalStartSec);
        startIn.addEventListener('change', function () {
          var v = parseInt(startIn.value, 10);
          if (Number.isFinite(v) && v >= 0) {
            state.settings.intervalStartSec = v;
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        startLbl.appendChild(startIn);
        startLbl.appendChild(document.createTextNode('s'));
        quick.appendChild(startLbl);

        var avoidLbl = document.createElement('label');
        avoidLbl.className = 'inline-label';
        var avoidCb = document.createElement('input');
        avoidCb.type = 'checkbox';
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
        var flagLbl = document.createElement('label');
        flagLbl.className = 'inline-label';
        var flagCb = document.createElement('input');
        flagCb.type = 'checkbox';
        flagCb.checked = !!s.cleanupFlaggedOnly;
        flagCb.addEventListener('change', function () {
          state.settings.cleanupFlaggedOnly = flagCb.checked;
          state.excludedKeys.clear();
          notifySettingsChanged();
          render();
        });
        flagLbl.appendChild(flagCb);
        flagLbl.appendChild(document.createTextNode('Flagged only'));
        quick.appendChild(flagLbl);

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
            var v = parseInt(cGapIn.value, 10);
            if (Number.isFinite(v) && v >= 1) {
              state.settings.cleanupMinGapSec = v;
              state.excludedKeys.clear();
              notifySettingsChanged();
            }
          });
          cGapLbl.appendChild(cGapIn);
          cGapLbl.appendChild(document.createTextNode('s'));
          quick.appendChild(cGapLbl);
        }
      }

      bar.appendChild(quick);

      var custBtn = document.createElement('button');
      custBtn.type = 'button';
      custBtn.className = 'btn';
      custBtn.textContent = customizeOpen ? 'Options ▾' : 'Options';
      custBtn.addEventListener('click', function () {
        customizeOpen = !customizeOpen;
        render();
      });
      bar.appendChild(custBtn);

      var legBtn = document.createElement('button');
      legBtn.type = 'button';
      legBtn.className = 'btn';
      legBtn.title = 'Show timeline icon and shading legend';
      legBtn.textContent = legendOpen ? 'Legend ▾' : '?';
      legBtn.addEventListener('click', function () {
        legendOpen = !legendOpen;
        render();
      });
      bar.appendChild(legBtn);

      var spacer = document.createElement('span');
      spacer.className = 'spacer';
      bar.appendChild(spacer);

      if (state.overlayStatus && !state.overlayStatus.aligned && state.overlayStatus.reason === 'zoomed_or_panned') {
        var zNote = document.createElement('span');
        zNote.className = 'zoom-note';
        zNote.textContent = 'Timeline pins hidden while zoomed';
        bar.appendChild(zNote);
      }

      // Live summary pill (toggles Inspector)
      var pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'pill';
      var plan = state.plan;
      if (state.errorText || (plan && !plan.ok)) {
        pill.classList.add('warn');
        pill.textContent = state.errorText || (plan && plan.reason) || 'Unavailable';
      } else if (!plan) {
        pill.textContent = 'Analyzing...';
      } else if (plan.strategy === 'cleanup') {
        var remCount = activeRemovals().length;
        pill.innerHTML = '<span class="accent">' + remCount + ' to remove</span> · ' + plan.existingCount + ' total · ' + (inspectorOpen ? 'Hide' : 'Inspect');
      } else {
        var addCount = activeAdditions().length;
        pill.innerHTML = '<span class="accent">' + addCount + ' proposed</span> · ' + plan.existingCount + ' existing' +
          (plan.skipped.length ? (' · ' + plan.skipped.length + ' skipped') : '') +
          ' · ' + (inspectorOpen ? 'Hide' : 'Inspect');
      }
      pill.addEventListener('click', function () {
        inspectorOpen = !inspectorOpen;
        render();
      });
      bar.appendChild(pill);

      // Revert button when journal has confirmed changes
      if (rs.canRevert) {
        var revBtn = document.createElement('button');
        revBtn.type = 'button';
        revBtn.className = 'btn';
        revBtn.textContent = 'Revert run';
        revBtn.addEventListener('click', function () {
          if (callbacks.onRevert) callbacks.onRevert();
        });
        bar.appendChild(revBtn);
      }

      // Primary consequence CTA
      var cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'btn btn-primary';
      if (!plan || !plan.ok) {
        cta.textContent = 'Apply';
        cta.disabled = true;
      } else if (plan.strategy === 'cleanup') {
        var rCnt = activeRemovals().length;
        cta.textContent = rCnt > 0 ? ('Remove ' + rCnt + (rCnt === 1 ? ' slot' : ' slots')) : 'Nothing to remove';
        cta.disabled = rCnt === 0;
      } else {
        var aCnt = activeAdditions().length;
        cta.textContent = aCnt > 0 ? ('Add ' + aCnt + (aCnt === 1 ? ' slot' : ' slots')) : 'No slots to add';
        cta.disabled = aCnt === 0;
      }
      cta.addEventListener('click', function () {
        if (callbacks.onApply) {
          callbacks.onApply({
            excludedKeys: Array.from(state.excludedKeys),
          });
        }
      });
      bar.appendChild(cta);
    }

    function renderCustomize() {
      var drawer = els.customize;
      if (!drawer) return;
      if (!customizeOpen || (state.runState && state.runState.state !== 'idle')) {
        drawer.style.display = 'none';
        return;
      }
      drawer.style.display = 'block';
      drawer.innerHTML = '';

      var s = state.settings;
      var grid = document.createElement('div');
      grid.className = 'customize-grid';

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
          var v = parseInt(qGapIn.value, 10);
          if (Number.isFinite(v) && v >= 1) {
            state.settings.quietMinGapSec = v;
            state.settings.preset = 'custom';
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        qGapLbl.appendChild(qGapIn);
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
          var v = parseFloat(qDurIn.value);
          if (Number.isFinite(v) && v >= 0.25) {
            state.settings.quietMinSilenceMs = Math.round(v * 1000);
            state.excludedKeys.clear();
            notifySettingsChanged();
          }
        });
        qDurLbl.appendChild(qDurIn);
        grid.appendChild(qDurLbl);
      }

      if (s.strategy === 'quiet' || s.strategy === 'interval') {
        var spStartLbl = document.createElement('label');
        spStartLbl.className = 'inline-label';
        spStartLbl.textContent = 'Sponsor skip';
        var spStartIn = document.createElement('input');
        spStartIn.type = 'text';
        spStartIn.placeholder = 'mm:ss';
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
        spEndIn.value = s.sponsorEndSec != null ? Slots.formatMs(s.sponsorEndSec * 1000, false) : '';
        spEndIn.addEventListener('change', function () {
          state.settings.sponsorEndSec = Planner.parseTimestampSec(spEndIn.value);
          state.excludedKeys.clear();
          notifySettingsChanged();
        });
        spStartLbl.appendChild(spEndIn);
        spStartLbl.appendChild(document.createTextNode('(+35s buf)'));
        grid.appendChild(spStartLbl);

        var epLbl = document.createElement('label');
        epLbl.className = 'inline-label';
        var epCb = document.createElement('input');
        epCb.type = 'checkbox';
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
        var v = parseInt(paceIn.value, 10);
        if (Number.isFinite(v) && v >= 50) {
          state.settings.pacingMs = Math.min(2000, v);
          notifySettingsChanged();
        }
      });
      paceLbl.appendChild(paceIn);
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
        ctx.fillText('Waveform data not loaded for this strategy.', 10, h / 2 + 4);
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

    function renderInspector() {
      var drawer = els.inspector;
      if (!drawer) return;
      if (!inspectorOpen) {
        drawer.style.display = 'none';
        return;
      }
      drawer.style.display = 'block';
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

      // Left column: filter tabs + change list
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
        if (inspectorFilter === pair[0]) b.className = 'active';
        b.addEventListener('click', function () {
          inspectorFilter = pair[0];
          render();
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
        empty.textContent = 'No items in this view.';
        rowsWrap.appendChild(empty);
      } else {
        activeList.forEach(function (item) {
          var row = document.createElement('div');
          var isExcl = state.excludedKeys.has(item.key);
          row.className = 'row' + (item.key === selectedKey ? ' selected' : '') + (isExcl ? ' excluded' : '');

          var rLeft = document.createElement('div');
          rLeft.className = 'row-left';

          if (inspectorFilter === 'proposed') {
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !isExcl;
            cb.title = isExcl ? 'Include this slot' : 'Exclude this slot';
            cb.addEventListener('click', function (ev) { ev.stopPropagation(); });
            cb.addEventListener('change', function () {
              if (cb.checked) state.excludedKeys.delete(item.key);
              else state.excludedKeys.add(item.key);
              notifyExclusionsChanged();
              render();
            });
            rLeft.appendChild(cb);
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
          reason.textContent = item.reason || '';
          rLeft.appendChild(reason);

          row.appendChild(rLeft);
          row.addEventListener('click', function () {
            selectedKey = item.key;
            notifyExclusionsChanged();
            render();
          });
          rowsWrap.appendChild(row);
        });
      }
      left.appendChild(rowsWrap);
      grid.appendChild(left);

      // Right column: 4-second zoomed waveform inspector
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
        seekBtn.textContent = 'Seek playhead here';
        seekBtn.addEventListener('click', function () {
          if (callbacks.onSeek) callbacks.onSeek(selectedItem.timeMs);
        });
        actions.appendChild(seekBtn);

        if (inspectorFilter === 'proposed') {
          var exclBtn = document.createElement('button');
          exclBtn.type = 'button';
          exclBtn.className = 'btn';
          var excludedNow = state.excludedKeys.has(selectedItem.key);
          exclBtn.textContent = excludedNow ? 'Include in run' : 'Exclude from run';
          exclBtn.addEventListener('click', function () {
            if (excludedNow) state.excludedKeys.delete(selectedItem.key);
            else state.excludedKeys.add(selectedItem.key);
            notifyExclusionsChanged();
            render();
          });
          actions.appendChild(exclBtn);
        }

        right.appendChild(actions);

        // Draw on next frame so bounding rect is laid out.
        requestAnimationFrame(function () { drawFourSecondCanvas(wCanvas, selectedItem); });
      }

      grid.appendChild(right);
      drawer.appendChild(grid);
    }

    function renderLegend() {
      var bar = els.legend;
      if (!bar) return;
      if (!legendOpen && !inspectorOpen) {
        bar.style.display = 'none';
        return;
      }
      bar.style.display = 'flex';
      var s = state.settings;
      var plan = state.plan;
      var items = [];

      if (s.strategy === 'cleanup') {
        items.push('<span class="leg-item"><span class="leg-cir-rem"></span>Proposed removal</span>');
        items.push('<span class="leg-item"><span class="leg-cir-warn"></span>Verified warning</span>');
      } else {
        items.push('<span class="leg-item"><span class="leg-dia"></span>Proposed slot</span>');
      }
      items.push('<span class="leg-item"><span class="leg-dia-auto"></span>YouTube auto</span>');
      items.push('<span class="leg-item"><span class="leg-cir"></span>Existing manual</span>');

      if (s.strategy === 'quiet') {
        items.push('<span class="leg-item"><span class="leg-swatch-quiet"></span>Quiet break</span>');
      }
      if (s.strategy === 'quiet' || (s.strategy === 'interval' && s.intervalAvoidExisting)) {
        items.push('<span class="leg-item"><span class="leg-swatch-excl"></span>Protected spacing</span>');
      }
      if (plan && plan.sponsorRange) {
        items.push('<span class="leg-item"><span class="leg-swatch-spon"></span>Sponsor buffer</span>');
      }
      bar.innerHTML = items.join('');
    }

    function render() {
      if (!host || !host.isConnected) return;
      renderBar();
      renderCustomize();
      renderInspector();
      renderLegend();
    }

    function updateState(patch) {
      if (!patch) return;
      if (patch.settings) state.settings = Object.assign({}, state.settings, patch.settings);
      if ('plan' in patch) state.plan = patch.plan;
      if ('analysis' in patch) state.analysis = patch.analysis;
      if ('snapshot' in patch) state.snapshot = patch.snapshot;
      if ('runState' in patch) state.runState = patch.runState;
      if ('overlayStatus' in patch) state.overlayStatus = patch.overlayStatus;
      if ('errorText' in patch) state.errorText = patch.errorText;
      render();
    }

    function selectMarkerFromOverlay(marker) {
      if (!marker) return;
      inspectorOpen = true;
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
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollStudioUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
