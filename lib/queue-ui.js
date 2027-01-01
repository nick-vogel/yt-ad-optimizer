(function (root) {
  'use strict';

  var Queue = root.MidRollQueue;

  // Unobtrusive floating Shadow DOM pill for v2.0 Guided Queue:
  // - On Studio's Content list page: lets the user start a human-gated Guided Queue
  //   from checked rows (or visible >=8 min videos). Opened from the popup, closable with ×.
  // - On Studio's Video Monetization page: shows Queue X of N, Skip, Next Video, and End Queue
  //   without touching Studio's fixed-height mid-roll modal vertical budget.
  function createQueueUI(callbacks) {
    callbacks = callbacks || {};
    var host = null;
    var shadow = null;
    var box = null;
    var drawn = null;
    var skipReason = null;

    function updateTheme(editorOpen) {
      var anchor = editorOpen ? document.getElementById('midroll-mgr-studio-host') : document.querySelector('ytcp-video-row');
      box.classList.toggle('light', !root.MidRollStudioUI.detectStudioDarkTheme(anchor));
      // In shorter windows the editor extends behind the usual bottom-right position.
      var timeline = editorOpen && document.querySelector('ytve-timeline');
      var overlaps = timeline && timeline.getBoundingClientRect().bottom > window.innerHeight - 90;
      host.style.top = overlaps ? '12px' : 'auto';
      host.style.bottom = overlaps ? 'auto' : '16px';
    }

    function ensureMounted(editorOpen) {
      if (host && host.isConnected) { updateTheme(editorOpen); return; }
      host = document.createElement('div');
      host.id = 'midroll-mgr-queue-host';
      host.style.cssText = 'position:fixed;right:18px;bottom:16px;z-index:2147483500;pointer-events:auto;';
      shadow = host.attachShadow({ mode: 'open' });

      var style = document.createElement('style');
      style.textContent = `
        :host { all:initial; font:13px/1.4 Roboto,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif; }
        * { box-sizing:border-box; }
        .q-pill {
          --surface:#282828; --fg:#f1f1f1; --muted:#b8b8b8; --border:#484848; --hover:#3d3d3d;
          --accent:#6ed9d5; --warning:#ffc166; --inverse:#0f0f0f;
          display:flex; align-items:center; gap:12px; padding:10px 12px 10px 16px;
          width:max-content; max-width:min(620px, 100vw - 36px);
          background:var(--surface); color:var(--fg); border:1px solid var(--border); border-radius:16px;
          box-shadow:0 2px 6px #0002,0 8px 28px #0002; font-variant-numeric:tabular-nums;
        }
        .light .q-pill {
          --surface:#fff; --fg:#0f0f0f; --muted:#606060; --border:#dedede; --hover:#ededed;
          --accent:#006d67; --warning:#985000; --inverse:#fff;
        }
        .q-icon { flex:none; color:var(--accent); }
        .q-text { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1; }
        .q-title { font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .q-sub { font-size:12px; color:var(--muted); overflow-wrap:anywhere; }
        .q-sub.warn { color:var(--warning); }
        .q-actions { display:flex; align-items:center; gap:4px; }
        button { font:inherit; font-weight:500; color:var(--fg); background:transparent;
          border:0; padding:0 10px; height:32px; border-radius:18px; cursor:pointer; white-space:nowrap; }
        button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
        button:disabled { cursor:default; opacity:.45; }
        button:hover:enabled { background:var(--hover); }
        button.primary { background:var(--fg); color:var(--inverse); padding:0 14px; }
        button.primary:hover:enabled { background:var(--fg); opacity:.86; }
        button.close { padding:0; width:32px; color:var(--muted); font-size:20px; }
        @media (max-width:640px) {
          .q-pill { flex-wrap:wrap; gap:8px; }
          .q-text { flex-basis:75%; }
          .q-actions { flex-wrap:wrap; justify-content:flex-end; width:100%; }
        }
      `;

      box = document.createElement('div');
      box.setAttribute('role', 'region');
      box.setAttribute('aria-label', 'Guided Queue');
      ['keydown', 'keypress', 'keyup'].forEach(function (name) {
        box.addEventListener(name, function (ev) { ev.stopPropagation(); });
      });
      shadow.appendChild(style);
      shadow.appendChild(box);
      document.body.appendChild(host);
      updateTheme(editorOpen);
      drawn = null;
    }

    function hide() {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = null;
      shadow = null;
      box = null;
    }

    // A click counts only when the button it was pressed on is still there on release, so the
    // buttons are replaced only when `data` differs from what the pill was last drawn from.
    function alreadyDrawn(data) {
      var next = JSON.stringify(data);
      if (next === drawn) return true;
      drawn = next;
      return false;
    }

    function setSubtitle(subtitle, warning) {
      var sub = box.querySelector('.q-sub');
      if (sub.textContent !== subtitle) sub.textContent = subtitle;
      sub.classList.toggle('warn', !!warning);
    }

    function createPill(title, subtitle, warning) {
      var pill = document.createElement('div');
      pill.className = 'q-pill';
      pill.innerHTML =
        '<svg class="q-icon" aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
          '<path d="M2 5h12M2 10h8M2 15h5M13 14v2m3-6v9m3-6v3"/></svg>' +
        '<div class="q-text"><span class="q-title"></span><span class="q-sub"></span></div>';
      var heading = pill.querySelector('.q-title');
      heading.title = heading.textContent = title;
      box.replaceChildren(pill);
      setSubtitle(subtitle, warning);
      return pill;
    }

    function appendDismissButton(actions) {
      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'close';
      dismissBtn.title = 'Close Guided Queue';
      dismissBtn.setAttribute('aria-label', dismissBtn.title);
      dismissBtn.textContent = '×';
      dismissBtn.addEventListener('click', function () {
        if (callbacks.onDismiss) callbacks.onDismiss();
        else hide();
      });
      actions.appendChild(dismissBtn);
    }

    function renderContentListLauncher(info) {
      ensureMounted(false);
      if (alreadyDrawn(['list', info])) return;
      if (info.collecting) {
        var collecting = createPill('Collecting page ' + info.pagesCollected + ' · ' + info.queuedEligible + ' eligible',
          'Skipping videos under 8 minutes.');

        var cActions = document.createElement('div');
        cActions.className = 'q-actions';
        var stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.textContent = 'Stop';
        stopBtn.addEventListener('click', function () {
          if (callbacks.onStopCollect) callbacks.onStopCollect();
        });
        cActions.appendChild(stopBtn);
        appendDismissButton(cActions);
        collecting.appendChild(cActions);
        return;
      }

      var selectedCount = info.selectedCount || 0;
      var eligibleVisible = info.eligibleVisibleCount || 0;
      var queuedEligible = info.queuedEligible || 0;

      var labelTitle = 'Guided Queue · ' + (queuedEligible > 0
        ? queuedEligible + ' ready'
        : (selectedCount > 0 ? selectedCount + ' selected' : eligibleVisible + ' eligible on this page'));
      var labelSub = info.statusNote || (queuedEligible > 0
        ? 'Add more videos or start the queue.'
        : 'Choose videos at least 8 minutes long.');
      var pill = createPill(labelTitle, labelSub);

      var actions = document.createElement('div');
      actions.className = 'q-actions';

      // Option 1: Append current page (selected rows if checked, otherwise visible page)
      var addPageBtn = document.createElement('button');
      addPageBtn.type = 'button';
      addPageBtn.textContent = selectedCount > 0 ? ('+ Add ' + selectedCount) : '+ Add page';
      addPageBtn.disabled = (selectedCount === 0 && eligibleVisible === 0);
      addPageBtn.addEventListener('click', function () {
        if (callbacks.onAddPage) callbacks.onAddPage(selectedCount > 0 ? 'selected' : 'visible');
      });
      actions.appendChild(addPageBtn);

      // Option 2: Paced UI pagination collector across all pages
      var collectBtn = document.createElement('button');
      collectBtn.type = 'button';
      collectBtn.textContent = 'Collect all pages';
      collectBtn.disabled = (eligibleVisible === 0 && !info.hasNextPage);
      collectBtn.addEventListener('click', function () {
        if (callbacks.onCollectAllPages) callbacks.onCollectAllPages();
      });
      actions.appendChild(collectBtn);

      if (info.hasActiveQueue) {
        var resumeBtn = document.createElement('button');
        resumeBtn.type = 'button';
        resumeBtn.className = 'primary';
        resumeBtn.textContent = 'Start (' + queuedEligible + ')';
        resumeBtn.addEventListener('click', function () {
          if (callbacks.onResumeQueue) callbacks.onResumeQueue();
        });
        actions.appendChild(resumeBtn);

        var clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.title = 'Clear queue';
        clearBtn.textContent = 'Clear';
        clearBtn.addEventListener('click', function () {
          if (callbacks.onClear) callbacks.onClear();
        });
        actions.appendChild(clearBtn);
      } else {
        var startBtn = document.createElement('button');
        startBtn.type = 'button';
        startBtn.className = 'primary';
        startBtn.textContent = selectedCount > 0 ? 'Start Selected' : 'Start Page';
        startBtn.disabled = (selectedCount === 0 && eligibleVisible === 0);
        startBtn.addEventListener('click', function () {
          if (callbacks.onStartFromList) callbacks.onStartFromList(selectedCount > 0 ? 'selected' : 'visible');
        });
        actions.appendChild(startBtn);
      }

      appendDismissButton(actions);
      pill.appendChild(actions);
    }

    function renderActiveQueueBar(queue, context) {
      context = context || {};
      var summary = Queue.getQueueSummary(queue);
      var current = Queue.getCurrentItem(queue);
      if (!summary.active || !current) {
        hide();
        return;
      }

      ensureMounted(context.editorOpen);
      var titleText = 'Queue ' + summary.currentNum + ' of ' + summary.eligible + ' · ' + current.title;
      var subText = context.ineligibleReason || (context.editorOpen
        ? 'Review slots, then click Continue and Save before moving on.'
        : 'Open Manage mid-rolls or skip this video.');
      var nextText = summary.remaining > 1 ? 'Next Video' : 'Finish Queue';
      skipReason = context.ineligibleReason;
      // With videoId, a press begun on one video never acts on the next one.
      if (alreadyDrawn(['bar', current.videoId, titleText, nextText])) {
        setSubtitle(subText, skipReason);
        return;
      }
      var pill = createPill(titleText, subText, skipReason);

      var actions = document.createElement('div');
      actions.className = 'q-actions';

      var skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.textContent = 'Skip';
      skipBtn.addEventListener('click', function () {
        if (callbacks.onSkip) callbacks.onSkip(skipReason || 'Skipped by user');
      });
      actions.appendChild(skipBtn);

      var nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'primary';
      nextBtn.textContent = nextText;
      nextBtn.addEventListener('click', function () {
        if (callbacks.onNext) callbacks.onNext();
      });
      actions.appendChild(nextBtn);

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'close';
      closeBtn.title = 'End Guided Queue';
      closeBtn.setAttribute('aria-label', closeBtn.title);
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', function () {
        if (callbacks.onClear) callbacks.onClear();
      });
      actions.appendChild(closeBtn);

      pill.appendChild(actions);
    }

    return {
      renderContentListLauncher: renderContentListLauncher,
      renderActiveQueueBar: renderActiveQueueBar,
      hide: hide,
    };
  }

  var api = {
    createQueueUI: createQueueUI,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MidRollQueueUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
