(function (root) {
  'use strict';

  var OverlayMath = root.MidRollOverlayMath;
  var Slots = root.MidRollSlots;

  var COLORS = {
    dark: {
      proposed: '#6ED9D5',
      auto: '#c4afff',
      manual: '#c4c7cc',
      warning: '#ffc166',
      removal: '#ff918b',
      quietFill: 'rgba(110, 217, 213, 0.19)',
      sponsorFill: 'rgba(255, 193, 102, 0.13)',
      sponsorHatch: 'rgba(255, 193, 102, 0.4)',
      exclusionFill: 'rgba(187, 166, 250, 0.08)',
      exclusionHatch: 'rgba(187, 166, 250, 0.22)',
      pinBg: '#1f1f1f',
    },
    light: {
      proposed: '#006d67',
      auto: '#6639bd',
      manual: '#57534E',
      warning: '#985000',
      removal: '#b3261e',
      quietFill: 'rgba(0, 109, 103, 0.16)',
      sponsorFill: 'rgba(152, 80, 0, 0.09)',
      sponsorHatch: 'rgba(152, 80, 0, 0.32)',
      exclusionFill: 'rgba(109, 40, 217, 0.06)',
      exclusionHatch: 'rgba(109, 40, 217, 0.18)',
      pinBg: '#ffffff',
    },
  };

  // The legend and the live track use the same silhouettes in both shadow roots.
  var markerStyles = `
    .symbol { display:inline-grid; place-items:center; position:relative; box-sizing:border-box;
      width:10px; height:10px; border-radius:50%; color:var(--manual); background:currentColor;
      box-shadow:0 0 0 1.5px var(--pinBg); flex:none; }
    .symbol.proposed, .symbol.auto { transform:rotate(45deg); border-radius:2px; }
    .symbol.proposed { color:var(--proposed); border:2px solid; background:var(--pinBg); }
    .symbol.auto { color:var(--auto); }
    .symbol.warning, .symbol.removal { width:13px; height:13px; }
    .symbol.warning { color:var(--warning); }
    .symbol.removal { color:var(--removal); }
    .symbol.warning::after { content:"!"; color:var(--pinBg); font:700 11px/1 Arial,sans-serif; }
    .symbol.removal::after { content:""; width:7px; height:2px; background:var(--pinBg); }
    .symbol.excluded { opacity:.6; border:1.5px dashed; background:var(--pinBg); }
    .symbol.removal.excluded::after { background:currentColor; }
    .symbol.cluster { width:auto; min-width:17px; height:16px; padding:0 3px; background:var(--pinBg);
      font:600 10px/1 Roboto,Arial,sans-serif; border:1px solid; border-radius:10px; }
    .symbol.quiet, .symbol.protected, .symbol.sponsor { width:20px; height:15px; border-radius:2px; }
    .symbol.quiet { background:var(--quietFill); border-bottom:2px solid var(--proposed); }
    .symbol.protected { background:repeating-linear-gradient(135deg,var(--exclusionHatch) 0 1px,transparent 1px 5px),var(--exclusionFill); }
    .symbol.sponsor { background:repeating-linear-gradient(45deg,var(--sponsorHatch) 0 1px,transparent 1px 5px),var(--sponsorFill); }
  `;

  function applyPalette(el, dark) {
    var colors = dark ? COLORS.dark : COLORS.light;
    Object.keys(colors).forEach(function (key) {
      el.style.setProperty('--' + key, colors[key]);
    });
    return colors;
  }

  function createTimelineOverlay(callbacks) {
    callbacks = callbacks || {};
    var host = null;
    var shadow = null;
    var canvas = null;
    var pinLane = null;
    var rafId = null;
    var currentData = null;
    var isDark = true;
    var lastStatus = { aligned: false, reason: 'uninitialized' };

    function ensureMounted(container) {
      var targetParent = container || document.body;
      if (host && host.isConnected && host.parentNode === targetParent) return;
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = document.createElement('div');
      host.id = 'midroll-mgr-overlay-host';
      host.style.cssText =
        'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483000;display:none;';
      shadow = host.attachShadow({ mode: 'open' });

      var style = document.createElement('style');
      style.textContent = markerStyles + `
        :host { all:initial; }
        .wrap, canvas { width:100%; height:100%; pointer-events:none; display:block; }
        .pin-lane { position:absolute; top:0; left:0; width:100%; pointer-events:none; }
        .pin { display:grid; place-items:center; position:absolute; top:-13px; transform:translateX(-50%);
          width:16px; height:18px; margin:0; padding:0; border:0; background:none; cursor:pointer;
          pointer-events:auto; border-radius:5px; }
        .pin:hover, .pin:focus-visible, .pin.selected { z-index:1; }
        .pin:hover .symbol, .pin:focus-visible .symbol, .pin.selected .symbol {
          box-shadow:0 0 0 2px var(--pinBg),0 0 0 3.5px currentColor;
        }
        .pin:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
      `;

      var wrap = document.createElement('div');
      wrap.className = 'wrap';
      canvas = document.createElement('canvas');
      pinLane = document.createElement('div');
      pinLane.className = 'pin-lane';

      ['keydown', 'keypress', 'keyup'].forEach(function (eventName) {
        pinLane.addEventListener(eventName, function (event) { event.stopPropagation(); });
      });
      wrap.appendChild(canvas);
      wrap.appendChild(pinLane);
      shadow.appendChild(style);
      shadow.appendChild(wrap);
      targetParent.appendChild(host);
    }

    function emitAlignmentIfChanged(nextStatus) {
      var changed = !lastStatus ||
        lastStatus.aligned !== nextStatus.aligned ||
        lastStatus.reason !== nextStatus.reason;
      lastStatus = nextStatus;
      if (changed && callbacks.onAlignmentChange) {
        callbacks.onAlignmentChange(lastStatus);
      }
    }

    function hide(reason) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (host) host.style.display = 'none';
      emitAlignmentIfChanged({ aligned: false, reason: reason || 'hidden' });
    }

    function drawHatchedBand(ctx, x1, x2, h, fill, hatch, reverse) {
      var w = x2 - x1;
      if (w <= 0.5) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x1, 0, w, h);
      ctx.clip();
      ctx.fillStyle = fill;
      ctx.fillRect(x1, 0, w, h);
      ctx.strokeStyle = hatch;
      ctx.lineWidth = 1;
      for (var hx = x1 - h; hx < x2 + h; hx += 7) {
        ctx.beginPath();
        ctx.moveTo(hx, reverse ? 0 : h);
        ctx.lineTo(hx + h, reverse ? h : 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    function visibleFrame() {
      var anchor = document.getElementById('midroll-mgr-studio-host');
      var dialog = (anchor && anchor.closest('dialog, tp-yt-paper-dialog, [role="dialog"], ytcp-uploads-dialog')) ||
        currentData.mountContainer;
      if ((!dialog || dialog === document.body) && anchor) dialog = anchor.closest('ytve-video-editor');
      var frame = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight, radius: '0px' };
      if (dialog && dialog !== document.body) {
        var rect = dialog.getBoundingClientRect();
        frame.left = Math.max(frame.left, rect.left);
        frame.top = Math.max(frame.top, rect.top);
        frame.right = Math.min(frame.right, rect.right);
        frame.bottom = Math.min(frame.bottom, rect.bottom);
        frame.radius = getComputedStyle(dialog).borderRadius || '0px';
      }
      return frame;
    }

    function renderNow() {
      rafId = null;
      if (!currentData || !currentData.geometry || !currentData.visible) {
        hide('inactive');
        return;
      }

      var mapping = OverlayMath.computeOverlayMapping(currentData.geometry);
      if (!mapping.aligned) {
        if (lastStatus.aligned || lastStatus.reason !== mapping.reason) {
          console.log('[MidRollMgr] Overlay hidden:', mapping.reason, mapping.driftPx != null ? ('drift=' + mapping.driftPx + 'px') : '', currentData.geometry);
        }
        hide(mapping.reason);
        return;
      }

      ensureMounted(currentData.mountContainer);
      var wf = mapping.waveform;
      var frame = visibleFrame();
      var w = wf.width;
      var h = Math.min(wf.height, frame.bottom - wf.y);
      if (h <= 0 || wf.y + h <= frame.top || wf.x + w <= frame.left || wf.x >= frame.right) {
        hide('offscreen');
        return;
      }

      var palette = applyPalette(host, isDark);
      host.style.display = 'block';
      host.style.width = w + 'px';
      host.style.height = h + 'px';
      // A transformed dialog can be the containing block for fixed descendants.
      host.style.left = '0px';
      host.style.top = '0px';
      var origin = host.getBoundingClientRect();
      host.style.left = (wf.x - origin.left) + 'px';
      host.style.top = (wf.y - origin.top) + 'px';
      // Clip to the dialog itself, leaving room above the canvas for the pin heads.
      var inset = [frame.top - wf.y, wf.x + w - frame.right, wf.y + h - frame.bottom, frame.left - wf.x];
      host.style.clipPath = 'inset(' + inset.join('px ') + 'px round ' + frame.radius + ')';

      var dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));

      var ctx = canvas.getContext('2d');
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      ctx.clearRect(0, 0, w, h);

      var plan = currentData.plan;
      var analysis = currentData.analysis;
      var existingSlots = currentData.existingSlots || [];
      var excludedSet = currentData.excludedKeys || new Set();
      var selectedKey = currentData.selectedKey || null;
      var minGapMs = currentData.minGapMs || 0;

      // 1. Quiet-region shading (Quiet Breaks strategy)
      if (analysis && analysis.ok && Array.isArray(analysis.runs) && plan && plan.strategy === 'quiet') {
        for (var r = 0; r < analysis.runs.length; r++) {
          var run = analysis.runs[r];
          var rx1 = Math.max(0, mapping.timeToLocalX(run.startMs));
          var rx2 = Math.min(w, mapping.timeToLocalX(run.endMs));
          if (rx2 - rx1 < 1) continue;
          ctx.fillStyle = palette.quietFill;
          ctx.fillRect(rx1, 0, rx2 - rx1, h);
          ctx.fillStyle = palette.proposed;
          ctx.fillRect(rx1, h - 2, rx2 - rx1, 2);
        }
      }

      // 2. Protected spacing exclusion bands around YouTube automatic slots only
      // (drawing bands around 20+ manual slots floods the entire waveform and hides eligibility).
      if (minGapMs > 0 && currentData.showExclusions) {
        // Slots arrive in time order. Merge overlapping buffers to keep hatch density constant.
        var bandStart = 0;
        var bandEnd = 0;
        for (var e = 0; e < existingSlots.length; e++) {
          var es = existingSlots[e];
          if (es.type !== 'auto') continue;
          var ex1 = Math.max(0, mapping.timeToLocalX(Math.max(0, es.timeMs - minGapMs)));
          var ex2 = Math.min(w, mapping.timeToLocalX(Math.min(mapping.videoDurationMs, es.timeMs + minGapMs)));
          if (ex1 > bandEnd) {
            drawHatchedBand(ctx, bandStart, bandEnd, h, palette.exclusionFill, palette.exclusionHatch);
            bandStart = ex1;
          }
          bandEnd = Math.max(bandEnd, ex2);
        }
        drawHatchedBand(ctx, bandStart, bandEnd, h, palette.exclusionFill, palette.exclusionHatch);
      }

      // 2b. Sponsor exclusion zone (sponsor range + 35s buffer)
      if (plan && plan.sponsorRange) {
        var spX1 = Math.max(0, mapping.timeToLocalX(plan.sponsorRange.startMs));
        var spX2 = Math.min(w, mapping.timeToLocalX(plan.sponsorRange.endMs));
        drawHatchedBand(ctx, spX1, spX2, h, palette.sponsorFill, palette.sponsorHatch, true);
      }

      // 3. Draw stems and collect interactive markers
      var markers = [];

      // Existing slots
      for (var s = 0; s < existingSlots.length; s++) {
        var slot = existingSlots[s];
        var slotKey = 'existing:' + slot.timeMs + ':' + slot.type + ':' + s;
        var isWarn = Slots && Slots.isVerifiedWarning(slot);
        markers.push({
          key: slotKey,
          timeMs: slot.timeMs,
          kind: isWarn ? 'warning' : (slot.type === 'auto' ? 'auto' : 'manual'),
          label: Slots.formatMs(slot.timeMs, false) + ' (' + slot.type + (isWarn ? ', warning' : '') + ')',
          slot: slot,
        });
      }

      // Proposed additions
      if (plan && plan.ok && Array.isArray(plan.additions)) {
        for (var a = 0; a < plan.additions.length; a++) {
          var add = plan.additions[a];
          var aKey = 'add:' + add.timeMs;
          var isExcl = excludedSet.has(aKey);
          markers.push({
            key: aKey,
            timeMs: add.timeMs,
            kind: 'proposed',
            excluded: isExcl,
            label: Slots.formatMs(add.timeMs, true) + ' · ' + (add.reason || 'Proposed'),
            item: add,
          });
        }
      }

      // Proposed removals
      if (plan && plan.ok && Array.isArray(plan.removals)) {
        for (var d = 0; d < plan.removals.length; d++) {
          var rem = plan.removals[d];
          var rKey = 'rem:' + rem.timeMs;
          markers.push({
            key: rKey,
            timeMs: rem.timeMs,
            kind: 'removal',
            excluded: excludedSet.has(rKey),
            label: 'Remove ' + Slots.formatMs(rem.timeMs, false) + ' · ' + (rem.reason || ''),
            item: rem,
          });
        }
      }

      markers.forEach(function (marker) {
        var x = mapping.timeToLocalX(marker.timeMs);
        var selected = marker.key === selectedKey;
        var existing = marker.kind === 'manual' || marker.kind === 'auto';
        ctx.save();
        ctx.strokeStyle = palette[marker.kind];
        ctx.globalAlpha = marker.excluded ? 0.32 : (existing && !selected ? 0.7 : 1);
        ctx.lineWidth = selected ? 2.5 : (existing ? 1 : 2);
        if (marker.kind === 'proposed' || marker.excluded) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
        ctx.restore();
      });

      pinLane.innerHTML = '';
      var clusters = OverlayMath.clusterMarkers(markers, mapping, 16);
      clusters.forEach(function (cl) {
        var first = cl.items[0];
        var count = cl.items.length;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pin';
        btn.style.left = cl.x + 'px';
        btn.style.color = palette[cl.kind];
        var symbol = document.createElement('span');
        symbol.className = 'symbol ' + (count > 1 ? 'cluster' : cl.kind);
        if (count > 1) {
          symbol.textContent = String(count);
          symbol.style.color = palette[cl.kind];
          btn.title = count + ' ' + cl.kind + ' slots near ' + Slots.formatMs(first.timeMs, false);
        } else {
          btn.title = first.label;
        }
        if (cl.items.every(function (item) { return item.excluded; })) {
          symbol.classList.add('excluded');
          btn.title += ' (excluded)';
        }
        if (cl.items.some(function (item) { return item.key === selectedKey; })) btn.classList.add('selected');
        btn.setAttribute('aria-label', btn.title);
        btn.appendChild(symbol);
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (callbacks.onSelectMarker) callbacks.onSelectMarker(first);
        });
        pinLane.appendChild(btn);
      });

      emitAlignmentIfChanged({ aligned: true, driftPx: mapping.driftPx });
    }

    function scheduleRender() {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(renderNow);
    }

    function update(data) {
      currentData = data;
      if (data && typeof data.isDark === 'boolean') isDark = data.isDark;
      scheduleRender();
    }

    function destroy() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = null;
      shadow = null;
      canvas = null;
      pinLane = null;
    }

    return {
      update: update,
      hide: hide,
      destroy: destroy,
      getStatus: function () { return lastStatus; },
    };
  }

  var api = {
    createTimelineOverlay: createTimelineOverlay,
    markerStyles: markerStyles,
    applyPalette: applyPalette,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollTimelineOverlay = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
