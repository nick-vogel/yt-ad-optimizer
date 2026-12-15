(function (root) {
  'use strict';

  var Queue = root.MidRollQueue;

  // Unobtrusive floating Shadow DOM pill for v2.5 Guided Queue:
  // - On Studio's Content list page: lets the user start a human-gated Guided Queue
  //   from checked rows (or visible >=8 min videos).
  // - On Studio's Video Monetization page: shows Queue X of N, Skip, Next Video, and End Queue
  //   without touching Studio's fixed-height mid-roll modal vertical budget.
  function createQueueUI(callbacks) {
    callbacks = callbacks || {};
    var host = null;
    var shadow = null;
    var box = null;

    function ensureMounted() {
      if (host && host.isConnected) return;
      host = document.createElement('div');
      host.id = 'midroll-mgr-queue-host';
      host.style.cssText = 'position:fixed;right:18px;bottom:16px;z-index:2147483500;pointer-events:auto;';
      shadow = host.attachShadow({ mode: 'open' });

      var style = document.createElement('style');
      style.textContent = [
        ':host { all: initial; font-family: Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; }',
        '.q-pill { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 10px;',
        '  background: #1f1f1f; color: #f1f1f1; border: 1px solid #3c3c3c;',
        '  box-shadow: 0 6px 22px rgba(0,0,0,0.32); font-size: 12px; line-height: 1.3; max-width: 460px; }',
        '.q-dot { width: 8px; height: 8px; border-radius: 50%; background: #6ED9D5; flex-shrink: 0; }',
        '.q-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }',
        '.q-title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
        '.q-sub { font-size: 11px; color: #aaaaaa; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
        '.q-sub.warn { color: #EDB85C; }',
        '.q-actions { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }',
        'button { border: 1px solid #4a4a4a; background: #2c2c2c; color: #f1f1f1; font: 600 11px/1 inherit;',
        '  padding: 6px 9px; border-radius: 6px; cursor: pointer; white-space: nowrap; }',
        'button:hover { border-color: #888; }',
        'button.primary { background: #6ED9D5; color: #0f0f0f; border-color: transparent; }',
        'button.primary:hover { opacity: 0.9; }',
        'button.close { padding: 5px 7px; color: #aaa; background: transparent; border-color: transparent; }',
        'button.close:hover { color: #fff; }',
      ].join('\n');

      box = document.createElement('div');
      shadow.appendChild(style);
      shadow.appendChild(box);
      document.body.appendChild(host);
    }

    function hide() {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = null;
      shadow = null;
      box = null;
    }

    function renderContentListLauncher(info) {
      ensureMounted();
      box.innerHTML = '';
      var pill = document.createElement('div');
      pill.className = 'q-pill';

      if (info.collecting) {
        pill.innerHTML =
          '<span class="q-dot"></span>' +
          '<div class="q-text">' +
            '<span class="q-title"></span>' +
            '<span class="q-sub"></span>' +
          '</div>';
        pill.querySelector('.q-title').textContent =
          'Collecting page ' + info.pagesCollected + '... (' + info.queuedEligible + ' eligible)';
        pill.querySelector('.q-sub').textContent =
          'Walking Studio pages at human pace (skipping <8m videos).';

        var cActions = document.createElement('div');
        cActions.className = 'q-actions';
        var stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.textContent = 'Stop';
        stopBtn.addEventListener('click', function () {
          if (callbacks.onStopCollect) callbacks.onStopCollect();
        });
        cActions.appendChild(stopBtn);
        pill.appendChild(cActions);
        box.appendChild(pill);
        return;
      }

      var selectedCount = info.selectedCount || 0;
      var eligibleVisible = info.eligibleVisibleCount || 0;
      var queuedEligible = info.queuedEligible || 0;

      var labelTitle = queuedEligible > 0
        ? ('Guided Queue: ' + queuedEligible + ' videos ready')
        : (selectedCount > 0
          ? ('Mid-Roll Queue (' + selectedCount + ' selected)')
          : ('Mid-Roll Queue (' + eligibleVisible + ' eligible on page)'));
      var labelSub = info.statusNote || (queuedEligible > 0
        ? 'Add more pages, collect the full catalog, or Start.'
        : 'Queue this page, add pages as you browse, or collect all pages.');

      pill.innerHTML =
        '<span class="q-dot"></span>' +
        '<div class="q-text">' +
          '<span class="q-title"></span>' +
          '<span class="q-sub"></span>' +
        '</div>';
      pill.querySelector('.q-title').textContent = labelTitle;
      pill.querySelector('.q-sub').textContent = labelSub;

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
        clearBtn.className = 'close';
        clearBtn.title = 'Clear Queue';
        clearBtn.textContent = '×';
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

      pill.appendChild(actions);
      box.appendChild(pill);
    }

    function renderActiveQueueBar(queue, context) {
      context = context || {};
      var summary = Queue.getQueueSummary(queue);
      var current = Queue.getCurrentItem(queue);
      if (!summary.active || !current) {
        hide();
        return;
      }

      ensureMounted();
      box.innerHTML = '';
      var pill = document.createElement('div');
      pill.className = 'q-pill';

      var titleText = 'Queue ' + summary.currentNum + ' of ' + summary.eligible + ': ' + current.title;
      var subText = context.ineligibleReason
        ? ('Ineligible: ' + context.ineligibleReason)
        : (context.editorOpen
          ? 'Review pins, apply, click Continue and Save, then Next.'
          : 'Click Manage mid-rolls in Studio, or Skip this video.');

      pill.innerHTML =
        '<span class="q-dot"></span>' +
        '<div class="q-text">' +
          '<span class="q-title"></span>' +
          '<span class="q-sub' + (context.ineligibleReason ? ' warn' : '') + '"></span>' +
        '</div>';
      pill.querySelector('.q-title').textContent = titleText;
      pill.querySelector('.q-sub').textContent = subText;

      var actions = document.createElement('div');
      actions.className = 'q-actions';

      var skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.textContent = 'Skip';
      skipBtn.addEventListener('click', function () {
        if (callbacks.onSkip) callbacks.onSkip(context.ineligibleReason || 'Skipped by user');
      });
      actions.appendChild(skipBtn);

      var nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'primary';
      nextBtn.textContent = summary.remaining > 1 ? 'Next Video' : 'Finish Queue';
      nextBtn.addEventListener('click', function () {
        if (callbacks.onNext) callbacks.onNext();
      });
      actions.appendChild(nextBtn);

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'close';
      closeBtn.title = 'End Guided Queue';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', function () {
        if (callbacks.onClear) callbacks.onClear();
      });
      actions.appendChild(closeBtn);

      pill.appendChild(actions);
      box.appendChild(pill);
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
