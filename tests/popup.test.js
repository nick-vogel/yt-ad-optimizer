'use strict';

// Runs the real popup.html markup and popup.js with chrome stubs. The popup is open on tab 7, on a
// 20-minute video with the mid-roll editor open.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, createDom, parseInto, runFiles } = require('./helpers/fake-dom.js');

const OWN_TAB = { tab: { id: 7 } };
const OTHER_TAB = { tab: { id: 8 } };
const PLAN = { ok: true, strategy: 'interval', additionsCount: 19, removalsCount: 0, existingCount: 0, skippedCount: 0, skippedDetail: '' };

function openPopup({ settings = {}, stored = Object.assign({ strategy: 'interval', intervalSec: 60, intervalStartSec: 60 }, settings), runState = { state: 'idle', canRevert: false }, logs = [], holdPreviews = false, answersPing = () => true, tabStatus } = {}) {
  const doc = createDom();
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  parseInto(doc.body, html.slice(html.indexOf('<body'), html.indexOf('<script')));
  const timers = [];
  const saves = [];
  const previews = [];
  const pings = [];
  const loads = [];
  let onMessage = null;
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    // The notice hides itself on the only timer over a second. Leave that one out.
    setTimeout: (fn, ms) => { timers.push(ms > 1000 ? null : fn); return timers.length; },
    clearTimeout: (id) => { if (id) timers[id - 1] = null; },
    document: doc,
    addEventListener() {},
    Event,
    chrome: {
      runtime: { lastError: null, onMessage: { addListener: (fn) => { onMessage = fn; } } },
      tabs: {
        query: (_q, cb) => cb([{ id: 7, url: 'https://studio.youtube.com/video/abc12345/edit', status: tabStatus }]),
        create() {},
        sendMessage: (_tabId, msg, cb) => {
          if (msg.type === 'ping') {
            pings.push(msg);
            const alive = answersPing(pings.length);
            if (!alive) sandbox.chrome.runtime.lastError = { message: 'Receiving end does not exist.' };
            cb(alive ? { alive } : undefined);
            sandbox.chrome.runtime.lastError = null;
          } else if (msg.type === 'checkReady') cb({ ready: true, reason: 'Ready', durationSec: 1200, runState, logs });
          else if (msg.type === 'getQueue') cb({ queue: null, summary: null, current: null });
          else if (msg.type === 'preview') { if (holdPreviews) previews.push(() => cb(PLAN)); else cb(PLAN); }
        },
      },
      scripting: {
        executeScript: (injection) => new Promise((resolve) => { loads.push({ world: injection.world || 'ISOLATED', finish: resolve }); }),
      },
      storage: {
        sync: {
          get: (_k, cb) => cb(stored ? { settingsV2: stored } : {}),
          set: (obj, cb) => { saves.push(JSON.parse(JSON.stringify(obj.settingsV2))); if (cb) cb(); },
        },
        onChanged: { addListener() {} },
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  runFiles(sandbox, ['lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'popup.js']);
  // Timers are only cleared in place, so an id keeps pointing at its own timer.
  let ran = 0;
  const settle = () => { while (ran < timers.length) { const fn = timers[ran++]; if (fn) fn(); } };
  settle();
  const el = (id) => doc.getElementById(id);
  return {
    el,
    saves,
    previews,
    pings,
    loads,
    settle,
    receive: (msg, sender) => { onMessage(msg, sender); settle(); },
    type: (id, value) => { el(id).value = value; el(id).dispatchEvent(new Event('input')); settle(); },
    notice: () => (el('notice').hidden ? null : el('notice').textContent),
  };
}

const running = { state: 'running', mode: 'insert', done: 7, total: 59, confirmed: 7, skipped: 0, canRevert: false };
const idle = { state: 'idle', mode: 'insert', done: 8, total: 8, confirmed: 8, skipped: 0, canRevert: true };

// What content.js sends at the end of a run, in order.
function finishRun(popup, sender) {
  popup.receive({ type: 'progress', progress: idle }, sender);
  popup.receive({ type: 'log', text: 'Added 8/8 slots. Review and click Continue/Save in Studio.', level: 'info' }, sender);
  popup.receive({ type: 'log', text: '=== Complete ===', level: 'info' }, sender);
  popup.receive({ type: 'done', runState: idle }, sender);
}

// Lets the promise callbacks run. The popup's own timers run only in settle().
const afterPromises = () => new Promise((resolve) => setImmediate(resolve));

describe('popup on a Studio tab that was open before the extension', () => {
  it('loads the scripts after one failed check when the tab has finished loading, then checks up to three times', async () => {
    const popup = openPopup({ tabStatus: 'complete', answersPing: () => false });
    assert.equal(popup.pings.length, 1);
    assert.deepEqual(popup.loads.map((l) => l.world), ['ISOLATED', 'MAIN']);

    popup.loads.forEach((l) => l.finish([]));
    await afterPromises();
    popup.settle();
    assert.equal(popup.pings.length, 4);
    assert.equal(popup.loads.length, 2);
  });

  it('checks three times before it loads the scripts when the tab is not known to have finished loading', () => {
    for (const tabStatus of ['loading', 'unloaded', undefined]) {
      const popup = openPopup({ tabStatus, answersPing: () => false });
      assert.equal(popup.pings.length, 3, `status ${tabStatus}`);
      assert.equal(popup.loads.length, 2, `status ${tabStatus}`);
    }
  });

  it('checks for the scripts as soon as both have loaded', async () => {
    let loaded = false;
    const popup = openPopup({ answersPing: () => loaded });
    const [isolated, main] = popup.loads;
    assert.deepEqual(popup.loads.map((l) => l.world), ['ISOLATED', 'MAIN']);
    assert.equal(popup.pings.length, 3);

    isolated.finish([]);
    await afterPromises();
    assert.equal(popup.pings.length, 3);

    loaded = true;
    main.finish([]);
    await afterPromises();
    assert.equal(popup.pings.length, 4);
    assert.equal(popup.el('status').textContent, 'Editor open');
  });

  it('still connects, without loading the scripts again, when the first check after loading fails', async () => {
    const popup = openPopup({ answersPing: (nth) => nth === 5 });
    popup.loads.forEach((l) => l.finish([]));
    await afterPromises();
    assert.equal(popup.pings.length, 4);
    assert.equal(popup.el('status').textContent, 'Checking...');

    popup.settle();
    assert.equal(popup.pings.length, 5);
    assert.equal(popup.el('status').textContent, 'Editor open');
    assert.equal(popup.loads.length, 2);
  });
});

describe('the mode the popup opens on', () => {
  it('is Intervals on a fresh install, and the saved one after that', () => {
    const mode = (stored) => {
      const popup = openPopup({ stored });
      const pressed = popup.el('configure').querySelectorAll('button[data-tab]').filter((b) => b.getAttribute('aria-pressed') === 'true');
      const shown = ['quiet', 'interval', 'cleanup'].filter((id) => !popup.el(id).hidden);
      return [pressed.map((b) => b.dataset.tab), shown];
    };
    assert.deepEqual(mode(null), [['interval'], ['interval']]);
    assert.deepEqual(mode({ strategy: 'quiet', preset: 'medium' }), [['quiet'], ['quiet']]);
    assert.deepEqual(mode({ strategy: 'cleanup' }), [['cleanup'], ['cleanup']]);
  });
});

describe('popup messages from Studio tabs', () => {
  it('follows its own tab and ignores another one', () => {
    const popup = openPopup();
    const closed = { type: 'status', ready: false, info: 'Open the mid-roll ad slots editor', durationSec: 0, runState: { state: 'idle' } };
    assert.equal(popup.el('status').textContent, 'Editor open');

    popup.receive(closed, OTHER_TAB);
    assert.equal(popup.el('status').textContent, 'Editor open');
    assert.equal(popup.el('connected').hidden, false);

    popup.receive(closed, OWN_TAB);
    assert.equal(popup.el('status').textContent, 'Editor closed');
    assert.equal(popup.el('connected').hidden, true);
  });

  it('shows no run, log line or end notice from another tab', () => {
    const popup = openPopup();
    popup.receive({ type: 'progress', progress: running }, OTHER_TAB);
    assert.equal(popup.el('progress').hidden, true);
    finishRun(popup, OTHER_TAB);
    assert.equal(popup.notice(), null);
    assert.equal(popup.el('history').textContent, 'No activity yet.');

    popup.receive({ type: 'progress', progress: running }, OWN_TAB);
    assert.equal(popup.el('progress').hidden, false);
    assert.equal(popup.el('runCount').textContent, '7 of 59');
  });

  it('checks the sponsor range against the video in its own tab', () => {
    const popup = openPopup();
    popup.receive({ type: 'status', ready: true, info: 'Ready', durationSec: 600, runState: { state: 'idle' } }, OTHER_TAB);
    popup.type('from', '12:00');
    popup.type('to', '13:00');
    assert.equal(popup.el('to').getAttribute('aria-invalid'), 'false');
    assert.equal(popup.el('apply').disabled, false);
  });
});

describe('popup notice at the end of a run', () => {
  it('shows the result of a run', () => {
    const popup = openPopup();
    popup.receive({ type: 'progress', progress: running }, OWN_TAB);
    finishRun(popup, OWN_TAB);
    assert.equal(popup.notice(), 'Added 8/8 slots. Review and click Continue/Save in Studio.');
  });

  it('shows the result of a run that was already going when the popup opened', () => {
    const popup = openPopup({ runState: running, logs: [{ text: '=== Starting interval run ===', level: 'info' }] });
    assert.equal(popup.el('progress').hidden, false);
    finishRun(popup, OWN_TAB);
    assert.equal(popup.notice(), 'Added 8/8 slots. Review and click Continue/Save in Studio.');
  });

  it('says why a run had nothing to do', () => {
    const popup = openPopup();
    popup.receive({ type: 'log', text: 'No new slots to add with current settings.', level: 'info' }, OWN_TAB);
    popup.receive({ type: 'log', text: '=== Complete ===', level: 'info' }, OWN_TAB);
    popup.receive({ type: 'done', runState: { state: 'idle', canRevert: false } }, OWN_TAB);
    assert.equal(popup.notice(), 'No new slots to add with current settings.');
  });
});

describe('popup Pause button during a run', () => {
  const paused = { ...running, state: 'paused', pauseReason: 'Paused by user' };
  const stopping = { ...running, state: 'stopping' };
  const progress = (popup, state) => popup.receive({ type: 'progress', progress: state }, OWN_TAB);
  const button = (popup) => {
    const pause = popup.el('pause');
    return { label: pause.textContent, icons: pause.querySelectorAll('use').map((u) => u.getAttribute('href')), disabled: pause.disabled };
  };

  // Only a browser can show the lost click itself: it sends none when the pressed icon is replaced.
  it('keeps the same icon element while progress messages arrive', () => {
    const popup = openPopup();
    progress(popup, running);
    const icon = popup.el('pause').querySelector('svg');
    for (const done of [8, 9, 10]) progress(popup, { ...running, done, confirmed: done });
    assert.equal(popup.el('runCount').textContent, '10 of 59');
    assert.ok(icon);
    assert.ok(popup.el('pause').querySelector('svg') === icon);
  });

  it('changes to Resume when the run pauses and back to Pause when it goes on', () => {
    const popup = openPopup();
    progress(popup, running);
    assert.deepEqual(button(popup), { label: 'Pause', icons: ['#icon-pause'], disabled: false });
    progress(popup, paused);
    assert.deepEqual(button(popup), { label: 'Resume', icons: ['#icon-play'], disabled: false });
    progress(popup, running);
    assert.deepEqual(button(popup), { label: 'Pause', icons: ['#icon-pause'], disabled: false });
  });

  it('is disabled while a run is stopping', () => {
    const popup = openPopup();
    progress(popup, running);
    progress(popup, stopping);
    assert.equal(popup.el('pause').disabled, true);
  });

  it('is enabled and says Pause in a new run after one that was stopped while paused', () => {
    const popup = openPopup();
    for (const state of [running, paused, stopping]) progress(popup, state);
    finishRun(popup, OWN_TAB);
    progress(popup, running);
    assert.deepEqual(button(popup), { label: 'Pause', icons: ['#icon-pause'], disabled: false });
  });

  it('says Resume in a popup opened during a paused run', () => {
    const popup = openPopup({ runState: paused });
    assert.deepEqual(button(popup), { label: 'Resume', icons: ['#icon-play'], disabled: false });
  });
});

describe('popup number boxes', () => {
  it('saves 1e2 as 100', () => {
    const popup = openPopup();
    for (const [id, key] of [['every', 'intervalSec'], ['start', 'intervalStartSec'], ['pace', 'pacingMs']]) {
      popup.type(id, '1e2');
      assert.equal(popup.el(id).getAttribute('aria-invalid'), 'false');
      assert.equal(popup.saves.at(-1)[key], 100);
    }
  });

  it('keeps the error and a disabled button when a preview arrives after an invalid value', () => {
    const popup = openPopup({ holdPreviews: true });
    assert.equal(popup.previews.length, 1);
    popup.type('every', '0');
    popup.previews[0]();
    assert.equal(popup.el('apply').disabled, true);
    assert.equal(popup.el('diff').textContent, 'Check the value for interval.');
  });
});
