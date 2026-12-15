(function (root) {
  'use strict';

  var OverlayMath = root.MidRollOverlayMath;
  var Slots = root.MidRollSlots;

  var COLORS = {
    dark: {
      proposed: '#6ED9D5',
      excluded: 'rgba(110, 217, 213, 0.35)',
      auto: '#BBA6FA',
      manual: '#A6A6A6',
      warning: '#EDB85C',
      removal: '#F28B82',
      quietFill: 'rgba(110, 217, 213, 0.13)',
      exclusionFill: 'rgba(187, 166, 250, 0.08)',
      exclusionHatch: 'rgba(187, 166, 250, 0.22)',
      pinBg: '#1f1f1f',
    },
    light: {
      proposed: '#0F766E',
      excluded: 'rgba(15, 118, 110, 0.35)',
      auto: '#6D28D9',
      manual: '#57534E',
      warning: '#B45309',
      removal: '#B91C1C',
      quietFill: 'rgba(15, 118, 110, 0.12)',
      exclusionFill: 'rgba(109, 40, 217, 0.06)',
      exclusionHatch: 'rgba(109, 40, 217, 0.18)',
      pinBg: '#ffffff',
    },
  };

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
      style.textContent = [
        ':host { all: initial; }',
        '.wrap { position: relative; width: 100%; height: 100%; pointer-events: none; overflow: visible; }',
        'canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; display: block; }',
        '.pin-lane { position: absolute; left: 0; top: -11px; width: 100%; height: 22px; pointer-events: none; }',
        '.pin { position: absolute; top: 1px; transform: translateX(-50%); pointer-events: auto; cursor: pointer;',
        '  border: 1.5px solid currentColor; background: var(--pin-bg, #1f1f1f); color: #6ED9D5;',
        '  width: 11px; height: 11px; padding: 0; display: flex; align-items: center; justify-content: center;',
        '  transition: transform 0.1s ease, box-shadow 0.1s ease; font: 700 9px/1 -apple-system, sans-serif; }',
        '.pin:hover, .pin:focus-visible { transform: translateX(-50%) scale(1.25); outline: none; box-shadow: 0 0 0 2px rgba(110,217,213,0.45); }',
        '.pin.selected { transform: translateX(-50%) scale(1.3); box-shadow: 0 0 0 2px currentColor; }',
        '.pin.shape-diamond { transform: translateX(-50%) rotate(45deg); width: 9px; height: 9px; top: 2px; border-radius: 1px; }',
        '.pin.shape-diamond:hover, .pin.shape-diamond.selected { transform: translateX(-50%) rotate(45deg) scale(1.28); }',
        '.pin.shape-circle { border-radius: 50%; width: 9px; height: 9px; top: 2px; }',
        '.pin.shape-cluster { width: auto; min-width: 16px; height: 15px; padding: 0 4px; border-radius: 999px; top: -1px; font-size: 9px; }',
        '.pin.solid { background: currentColor; }',
        '.pin.excluded { opacity: 0.4; border-style: dashed; }',
      ].join('\n');

      var wrap = document.createElement('div');
      wrap.className = 'wrap';
      canvas = document.createElement('canvas');
      pinLane = document.createElement('div');
      pinLane.className = 'pin-lane';

      wrap.appendChild(canvas);
      wrap.appendChild(pinLane);
      shadow.appendChild(style);
      shadow.appendChild(wrap);
      targetParent.appendChild(host);
    }

    function hide(reason) {
      lastStatus = { aligned: false, reason: reason || 'hidden' };
      if (host) host.style.display = 'none';
      if (callbacks.onAlignmentChange) callbacks.onAlignmentChange(lastStatus);
    }

    function drawHatchedBand(ctx, x1, x2, h, fill, hatch) {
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
        ctx.moveTo(hx, h);
        ctx.lineTo(hx + h, 0);
        ctx.stroke();
      }
      ctx.restore();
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
      // Hide if waveform is scrolled off-screen.
      if (wf.y + wf.height < 0 || wf.y > window.innerHeight || wf.x + wf.width < 0 || wf.x > window.innerWidth) {
        hide('offscreen');
        return;
      }

      var palette = isDark ? COLORS.dark : COLORS.light;
      // Clip height to the active dialog/viewport bottom so pins and shading
      // never bleed past the bottom edge of Studio's modal frame.
      var clipBottom = window.innerHeight;
      if (currentData.mountContainer && currentData.mountContainer !== document.body) {
        var cRect = currentData.mountContainer.getBoundingClientRect();
        if (cRect.height > 0) clipBottom = Math.min(clipBottom, cRect.bottom - 2);
      }
      var visibleH = Math.max(0, Math.min(wf.height, clipBottom - wf.y));
      if (visibleH < 6) {
        hide('clipped');
        return;
      }

      host.style.display = 'block';
      host.style.left = Math.round(wf.x) + 'px';
      host.style.top = Math.round(wf.y) + 'px';
      host.style.width = Math.round(wf.width) + 'px';
      host.style.height = Math.round(visibleH) + 'px';
      host.style.setProperty('--pin-bg', palette.pinBg);

      var w = Math.max(1, Math.round(wf.width));
      var h = Math.max(1, Math.round(visibleH));
      var dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);

      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      var plan = currentData.plan;
      var analysis = currentData.analysis;
      var existingSlots = currentData.existingSlots || [];
      var excludedSet = currentData.excludedKeys || new Set();
      var selectedKey = currentData.selectedKey || null;
      var minGapMs = currentData.minGapMs || 0;

      // 1. Quiet-region shading (Quiet Breaks strategy)
      if (analysis && analysis.ok && Array.isArray(analysis.runs) && plan && plan.strategy === 'quiet') {
        ctx.fillStyle = palette.quietFill;
        for (var r = 0; r < analysis.runs.length; r++) {
          var run = analysis.runs[r];
          var rx1 = Math.max(0, mapping.timeToLocalX(run.startMs));
          var rx2 = Math.min(w, mapping.timeToLocalX(run.endMs));
          if (rx2 - rx1 >= 1) ctx.fillRect(rx1, 0, rx2 - rx1, h);
        }
      }

      // 2. Protected spacing exclusion bands around existing/auto slots
      if (minGapMs > 0 && currentData.showExclusions) {
        for (var e = 0; e < existingSlots.length; e++) {
          var es = existingSlots[e];
          var ex1 = Math.max(0, mapping.timeToLocalX(Math.max(0, es.timeMs - minGapMs)));
          var ex2 = Math.min(w, mapping.timeToLocalX(Math.min(mapping.videoDurationMs, es.timeMs + minGapMs)));
          drawHatchedBand(ctx, ex1, ex2, h, palette.exclusionFill, palette.exclusionHatch);
        }
      }

      // 2b. Sponsor exclusion zone (sponsor range + 35s buffer)
      if (plan && plan.sponsorRange) {
        var spX1 = Math.max(0, mapping.timeToLocalX(plan.sponsorRange.startMs));
        var spX2 = Math.min(w, mapping.timeToLocalX(plan.sponsorRange.endMs));
        drawHatchedBand(ctx, spX1, spX2, h, 'rgba(237, 184, 92, 0.14)', 'rgba(237, 184, 92, 0.35)');
      }

      // 3. Draw stems and collect interactive markers
      var markers = [];

      // Existing slots
      for (var s = 0; s < existingSlots.length; s++) {
        var slot = existingSlots[s];
        var sx = mapping.timeToLocalX(slot.timeMs);
        var isWarn = Slots && Slots.isVerifiedWarning(slot);
        var color = isWarn ? palette.warning : (slot.type === 'auto' ? palette.auto : palette.manual);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha = isWarn ? 0.9 : 0.6;
        ctx.lineWidth = isWarn ? 1.8 : 1.2;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
        ctx.stroke();
        ctx.restore();

        markers.push({
          key: 'existing:' + slot.timeMs + ':' + slot.type,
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
          var ax = mapping.timeToLocalX(add.timeMs);
          ctx.save();
          ctx.strokeStyle = isExcl ? palette.excluded : palette.proposed;
          ctx.lineWidth = selectedKey === aKey ? 2.4 : 1.8;
          ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.moveTo(ax, 0);
          ctx.lineTo(ax, h);
          ctx.stroke();
          ctx.restore();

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
          var rx = mapping.timeToLocalX(rem.timeMs);
          ctx.save();
          ctx.strokeStyle = palette.removal;
          ctx.lineWidth = selectedKey === rKey ? 2.4 : 1.8;
          ctx.beginPath();
          ctx.moveTo(rx, 0);
          ctx.lineTo(rx, h);
          ctx.stroke();
          ctx.restore();

          markers.push({
            key: rKey,
            timeMs: rem.timeMs,
            kind: 'removal',
            label: 'Remove ' + Slots.formatMs(rem.timeMs, false) + ' · ' + (rem.reason || ''),
            item: rem,
          });
        }
      }

      // Render clustered pin heads in the top pin lane
      pinLane.innerHTML = '';
      var clusters = OverlayMath.clusterMarkers(markers, mapping, 12);
      for (var c = 0; c < clusters.length; c++) {
        var cl = clusters[c];
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pin';
        btn.style.left = Math.round(cl.x) + 'px';

        var pinColor = palette.proposed;
        if (cl.kind === 'auto') pinColor = palette.auto;
        else if (cl.kind === 'manual') pinColor = palette.manual;
        else if (cl.kind === 'warning') pinColor = palette.warning;
        else if (cl.kind === 'removal') pinColor = palette.removal;
        btn.style.color = pinColor;

        if (cl.items.length > 1) {
          btn.classList.add('shape-cluster');
          btn.textContent = String(cl.items.length);
          btn.title = cl.items.length + ' ' + cl.kind + ' slots near ' + Slots.formatMs(cl.items[0].timeMs, false);
        } else {
          var single = cl.items[0];
          btn.title = single.label;
          if (cl.kind === 'proposed') {
            btn.classList.add('shape-diamond');
            if (single.excluded) btn.classList.add('excluded');
          } else if (cl.kind === 'auto') {
            btn.classList.add('shape-diamond', 'solid');
          } else if (cl.kind === 'manual') {
            btn.classList.add('shape-circle', 'solid');
          } else if (cl.kind === 'warning' || cl.kind === 'removal') {
            btn.classList.add('shape-circle', 'solid');
          }
          if (selectedKey && single.key === selectedKey) btn.classList.add('selected');
        }

        (function (clusterItems) {
          btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (callbacks.onSelectMarker) callbacks.onSelectMarker(clusterItems[0]);
          });
        })(cl.items);

        pinLane.appendChild(btn);
      }

      lastStatus = { aligned: true, driftPx: mapping.driftPx };
      if (callbacks.onAlignmentChange) callbacks.onAlignmentChange(lastStatus);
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
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollTimelineOverlay = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
