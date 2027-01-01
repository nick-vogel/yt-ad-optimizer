'use strict';

// Runs the real content script, bar, panel and timeline pins together on a fake Studio page: an
// editor panel, a timeline, and answers for page-bridge.js. Clicking Studio's Insert button adds a
// slot at the playhead.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDom, pressKey, runFiles } = require('./helpers/fake-dom.js');

const DURATION_MS = 600000;

async function openEditor({ settings, slots = [], prepare } = {}) {
  const doc = createDom();
  const page = new Map(); // page-level listeners, by event name
  doc.addEventListener = (name, fn) => page.set(name, (page.get(name) || new Set()).add(fn));
  doc.removeEventListener = (name, fn) => page.has(name) && page.get(name).delete(fn);

  const editor = doc.createElement('ytve-video-editor');
  const panel = doc.createElement('ytve-ad-breaks-editor-options-panel');
  const insert = doc.createElement('button');
  insert.setAttribute('test-id', 'insert-ad-slot');
  panel.appendChild(insert);
  editor.appendChild(panel);
  editor.appendChild(doc.createElement('ytve-timeline'));
  doc.body.appendChild(editor);
  if (prepare) prepare({ doc, editor });

  const renderData = slots.map((ms) => ({ placementTimeMs: ms, type: 'manual', manualMidrollQualityDisplayType: 'unknown' }));
  let playheadMs = 0;
  insert.addEventListener('click', () => {
    renderData.push({ placementTimeMs: playheadMs, type: 'manual', manualMidrollQualityDisplayType: 'pending_review' });
  });
  let held = null;
  const bridge = {
    snapshot: () => ({ panelFound: true, durationMs: DURATION_MS, fps: 30, renderData }),
    geometry: () => ({ waveform: { x: 159, y: 500, width: 825, height: 48 }, videoDurationMs: DURATION_MS, isZoomed: false }),
    seek: ({ ms }) => { playheadMs = ms; return { playheadMs }; },
  };
  doc.dispatchEvent = (ev) => {
    if (ev.type !== 'ytadopt-request-v2') return;
    const { version, sessionId, requestId, operation, payload } = JSON.parse(ev.detail);
    const answer = () => {
      const data = bridge[operation](payload);
      page.get('ytadopt-response-v2').forEach((fn) => fn({ detail: JSON.stringify({ version, sessionId, requestId, success: true, info: '', data }) }));
    };
    if (held && operation === held.operation) held.answers.push(answer); else answer();
  };

  const timers = new Map();
  let timerId = 0;
  let clock = 1e12; // moves only when a timer runs
  let background = 'rgb(0, 0, 0)';
  const observers = [];
  const resizeCallbacks = [];
  const logs = [];
  const sent = [];
  let onMessage = null;
  let onStorageChanged = null;
  const runtime = {
    id: 'test-extension',
    lastError: null,
    getManifest: () => ({ version: '0.0.0' }),
    sendMessage: (msg) => { sent.push(msg); if (msg.type === 'log') logs.push(msg.text); },
    onMessage: { addListener: (fn) => { onMessage = fn; } },
  };
  const area = (data) => ({ get: (_k, cb) => cb(data), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() });
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    location: { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' },
    innerWidth: 1280,
    innerHeight: 900,
    Event,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe(el) { if (el === doc.body) observers.push(this.cb); } disconnect() {} },
    ResizeObserver: class { constructor(cb) { resizeCallbacks.push(cb); } observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: background }),
    setTimeout: (fn, ms) => { timers.set(++timerId, () => { clock += ms || 0; fn(); }); return timerId; },
    Date: { now: () => clock },
    performance: { now: () => clock },
    clearTimeout: (id) => timers.delete(id),
    requestAnimationFrame: (fn) => { timers.set(++timerId, fn); return timerId; },
    cancelAnimationFrame: (id) => timers.delete(id),
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    chrome: {
      runtime,
      storage: {
        local: area({}),
        sync: area({ settingsV2: settings }),
        onChanged: { addListener: (fn) => { onStorageChanged = fn; }, removeListener() {} },
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  runFiles(sandbox, [
    'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js', 'lib/overlay-math.js',
    'lib/timeline-overlay.js', 'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  const promises = () => new Promise((resolve) => { setImmediate(resolve); });
  const runTimers = () => { const due = [...timers.values()]; timers.clear(); due.forEach((fn) => fn()); };
  async function settle() {
    for (let i = 0; i < 2000; i++) {
      await promises();
      if (!timers.size) return;
      runTimers();
    }
    throw new Error('the page did not settle');
  }
  await settle();

  const shadow = () => doc.getElementById('midroll-mgr-studio-host').shadowRoot;
  const buttons = () => shadow().querySelectorAll('button');
  return {
    doc,
    logs,
    sent,
    runtime,
    renderData,
    settle,
    promises,
    runTimers,
    // Keeps the answers to one bridge request until release() is called.
    hold: (operation) => {
      const mine = { operation, answers: [] };
      held = mine;
      return () => { held = null; assert.ok(mine.answers.length, 'nothing asked for ' + operation); mine.answers.forEach((fn) => fn()); };
    },
    studioMutation: () => observers.forEach((cb) => cb([])),
    reportResize: () => resizeCallbacks.forEach((cb) => cb([])),
    storageChange: (next) => onStorageChanged({ settingsV2: { newValue: next } }, 'sync'),
    send: (msg) => onMessage(msg, {}, () => {}),
    useLightTheme: () => { doc.documentElement.removeAttribute('dark'); background = 'rgb(255, 255, 255)'; },
    count: (id) => doc.querySelectorAll('#' + id).length,
    shadow,
    pins: () => doc.getElementById('midroll-mgr-overlay-host').shadowRoot.querySelectorAll('.pin'),
    add: () => shadow().querySelector('.btn-primary'),
    button: (text) => buttons().find((b) => b.textContent.startsWith(text)),
    tool: (name) => shadow().querySelector('button[data-tool=' + name + ']'),
    rows: () => shadow().querySelectorAll('.row-left'),
    checkboxes: () => shadow().querySelectorAll('.list-rows input'),
    panelOpen: () => !shadow().querySelector('.dock').hidden,
    // Not assert.equal on the elements: a failure would print the whole tree.
    hasFocus: (el) => shadow().activeElement === el,
    // A click moves focus to the control first, as in a browser.
    click: (el) => { el.focus(); el.click(); },
    press: (key) => pressKey(doc, shadow(), key),
  };
}

const INTERVALS = { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 };
const plannedCounts = (page) => page.logs.map((l) => (l.match(/^Planned (\d+) additions/) || [])[1]).filter(Boolean).map(Number);

describe('Add in the Studio bar', () => {
  // Runs `change`, then clicks Add at once. Whatever runs must match the count that was on Add.
  async function changeThenAdd(settings, change) {
    const page = await openEditor({ settings });
    assert.match(page.add().textContent, /^Add \d+ slots$/);
    change(page);
    page.add().click();
    await page.settle();
    assert.deepEqual(plannedCounts(page), [], 'a run started that the user had not seen');
    assert.equal(page.renderData.length, 0);

    const shown = Number(page.add().textContent.match(/\d+/)[0]);
    page.add().click();
    await page.settle();
    assert.deepEqual(plannedCounts(page), [shown]);
    assert.equal(page.renderData.length, shown);
    return shown;
  }

  it('waits for the new count after a typed value', async () => {
    const shown = await changeThenAdd(INTERVALS, (page) => {
      const every = page.shadow().querySelector('.quick input');
      every.focus();
      every.value = '120';
      every.dispatchEvent(new Event('change'));
    });
    assert.equal(shown, 5);
  });

  it('waits for the new count after an arrow button', async () => {
    assert.equal(await changeThenAdd(Object.assign({}, INTERVALS, { intervalSec: 101 }), (page) => {
      page.shadow().querySelector('.steps button').click();
    }), 6);
  });

  it('waits for the new count after a checkbox', async () => {
    assert.equal(await changeThenAdd(INTERVALS, (page) => {
      page.click(page.tool('customize'));
      const ends = page.shadow().querySelector('#customize-drawer input[type=checkbox]');
      ends.checked = true;
      ends.dispatchEvent(new Event('change'));
    }), 11);
  });

  it('waits for the new count after the popup changes the settings', async () => {
    assert.equal(await changeThenAdd(INTERVALS, (page) => {
      page.storageChange(Object.assign({}, INTERVALS, { intervalSec: 300 }));
    }), 2);
  });

  it('stays disabled when a plan for the old settings arrives late', async () => {
    const page = await openEditor({ settings: INTERVALS });
    page.studioMutation();
    page.runTimers(); // the redraw is scheduled
    page.runTimers(); // and now waits for Studio's slots
    const every = page.shadow().querySelector('.quick input');
    every.value = '120';
    every.dispatchEvent(new Event('change'));
    await page.promises();
    await page.promises();
    assert.equal(page.add().disabled, true, 'the button says ' + page.add().textContent);
  });

  it('starts nothing when the slots in Studio changed since the count was shown', async () => {
    const page = await openEditor({ settings: INTERVALS });
    assert.equal(page.add().textContent, 'Add 9 slots');
    page.renderData.push({ placementTimeMs: 60000, type: 'manual', manualMidrollQualityDisplayType: 'unknown' });
    page.add().click();
    await page.settle();
    assert.equal(page.renderData.length, 1);
    assert.equal(page.add().textContent, 'Add 8 slots');
  });
});

describe('the mode the Studio bar opens on', () => {
  it('is Intervals on a fresh install, and the saved one after that', async () => {
    const mode = async (settings) => (await openEditor({ settings })).shadow().querySelector('.strategy select').value;
    assert.equal(await mode(undefined), 'interval');
    assert.equal(await mode({ strategy: 'quiet', preset: 'medium' }), 'quiet');
    assert.equal(await mode({ strategy: 'cleanup' }), 'cleanup');
  });
});

describe('a page change while the bar is open', () => {
  const pageChange = async (page) => { page.studioMutation(); await page.settle(); };
  const every = (page) => page.shadow().querySelector('.quick input');
  const host = (page) => page.doc.getElementById('midroll-mgr-studio-host');
  const studioPanel = (page) => page.doc.querySelector('ytve-ad-breaks-editor-options-panel');
  const resize = (el, rect) => { const now = el.getBoundingClientRect(); el.getBoundingClientRect = () => Object.assign({}, now, rect); };

  // A change event passes the elements around the box first, as in a browser.
  function type(page, box, value) {
    box.focus();
    box.value = value;
    page.shadow().querySelector('.mrm-root').dispatchEvent(new Event('change'));
    box.dispatchEvent(new Event('change'));
  }

  // A click on another control moves focus there before the box reports its change, as in a browser.
  function typeAndLeaveTo(page, box, value, next) {
    box.focus();
    box.value = value;
    next.focus();
    page.shadow().querySelector('.mrm-root').dispatchEvent(new Event('change'));
    box.dispatchEvent(new Event('change'));
  }

  async function openInspect() {
    const page = await openEditor({ settings: INTERVALS });
    page.click(page.tool('inspect'));
    await page.settle();
    return page;
  }

  it('with nothing new keeps the same Add button', async () => {
    const page = await openEditor({ settings: INTERVALS });
    const add = page.add();
    await pageChange(page);
    assert.ok(page.add() === add, 'the button was replaced');
  });

  it('with nothing new keeps the same rows in the inspector', async () => {
    const page = await openInspect();
    const row = page.rows()[2];
    await pageChange(page);
    assert.ok(page.rows()[2] === row, 'the rows were replaced');
  });

  for (const [where, box, change, before, after] of [
    ['the bar', every, { intervalSec: 300 }, '60', '300'],
    ['Customize', (page) => page.shadow().querySelectorAll('#customize-drawer input[type=number]').at(-1), { pacingMs: 500 }, '50', '500'],
  ]) {
    it('shows a popup change that came in while the user was typing in ' + where + ', once they leave the box', async () => {
      const page = await openEditor({ settings: INTERVALS });
      page.click(page.tool('customize'));
      box(page).focus();
      page.storageChange(Object.assign({}, INTERVALS, change));
      await page.settle();
      assert.equal(box(page).value, before);
      page.tool('customize').focus();
      await pageChange(page);
      assert.equal(box(page).value, after);
    });
  }

  const pacing = (page) => page.shadow().querySelectorAll('#customize-drawer input[type=number]').at(-1);

  async function typePacing() {
    const page = await openEditor({ settings: INTERVALS });
    page.click(page.tool('customize'));
    type(page, pacing(page), '500');
    await page.settle();
    return page;
  }

  it('with nothing new keeps the same Add button while the user is in a Customize box', async () => {
    const page = await typePacing();
    const add = page.add();
    await pageChange(page);
    assert.ok(page.add() === add, 'the button was replaced');
  });

  it('with nothing new keeps the same Add button when the user goes to it from a Customize box', async () => {
    const page = await typePacing();
    const add = page.add();
    add.focus();
    await pageChange(page);
    assert.ok(page.add() === add, 'the button was replaced');
    assert.ok(page.hasFocus(add));
  });

  for (const [what, typed, shown] of [
    ['a new pacing', '500', '500'],
    ['a pacing over the limit', '5000', '2000'],
    ['a refused pacing', '0', '50'],
  ]) {
    it('keeps the same Add button when the user goes to it right after typing ' + what, async () => {
      const page = await openEditor({ settings: INTERVALS });
      page.click(page.tool('customize'));
      const add = page.add();
      typeAndLeaveTo(page, pacing(page), typed, add);
      await pageChange(page);
      assert.equal(pacing(page).value, shown);
      assert.ok(page.add() === add, 'the button was replaced');
    });
  }

  it('keeps the same rows in the inspector when the user goes to one right after typing a refused value in the bar', async () => {
    const page = await openInspect();
    const row = page.rows()[0];
    typeAndLeaveTo(page, every(page), '0', row);
    await pageChange(page);
    assert.equal(every(page).value, '60');
    assert.ok(page.rows()[0] === row, 'the rows were replaced');
  });

  for (const [name, settings, tool, box, shown] of [
    ['Start', INTERVALS, null, (page) => page.shadow().querySelectorAll('.quick input[type=number]')[1], '60'],
    ['the Cleanup gap', { strategy: 'cleanup', cleanupFlaggedOnly: false, cleanupMinGapSec: 90 }, null, every, '90'],
    ['the Quiet Breaks gap', { strategy: 'quiet', quietMinGapSec: 200 }, 'customize', (page) => page.shadow().querySelectorAll('#customize-drawer input[type=number]')[0], '200'],
    ['the Quiet Breaks length', { strategy: 'quiet', quietMinSilenceMs: 1500 }, 'customize', (page) => page.shadow().querySelectorAll('#customize-drawer input[type=number]')[1], '1.5'],
  ]) {
    it('shows the value in use again after a refused one in ' + name, async () => {
      const page = await openEditor({ settings });
      if (tool) page.click(page.tool(tool));
      assert.equal(box(page).value, shown);
      typeAndLeaveTo(page, box(page), '-1', page.tool('inspect'));
      await pageChange(page);
      assert.equal(box(page).value, shown);
    });
  }

  it('shows the value in use again after a refused one in a narrow bar, where the box is in Customize', async () => {
    const page = await openEditor({ settings: INTERVALS });
    resize(host(page), { width: 700 });
    page.click(page.tool('customize'));
    assert.ok(page.shadow().querySelector('#customize-drawer .quick'));
    typeAndLeaveTo(page, every(page), '0', page.add());
    await pageChange(page);
    assert.equal(every(page).value, '60');
  });

  it('with nothing new keeps the same rows in the inspector while the user is in a bar box', async () => {
    const page = await openInspect();
    type(page, every(page), '120');
    await page.settle();
    const row = page.rows()[0];
    await pageChange(page);
    assert.ok(page.rows()[0] === row, 'the rows were replaced');
  });

  it('keeps focus on a Customize checkbox when the refused value beside it is put back', async () => {
    const page = await openEditor({ settings: INTERVALS });
    page.click(page.tool('customize'));
    const ends = () => page.shadow().querySelector('#customize-drawer input[type=checkbox]');
    type(page, pacing(page), '0');
    await pageChange(page);
    ends().focus();
    await pageChange(page);
    assert.equal(pacing(page).value, '50');
    assert.ok(page.hasFocus(ends()));
  });

  it('shows a popup change to a box the user left while Studio had taken the bar off the page', async () => {
    const page = await openEditor({ settings: INTERVALS });
    every(page).focus();
    page.storageChange(Object.assign({}, INTERVALS, { intervalSec: 300 }));
    await page.settle();
    const bar = host(page);
    const parent = bar.parentNode;
    page.tool('customize').focus();
    bar.remove();
    page.storageChange(Object.assign({}, INTERVALS, { intervalSec: 300, pacingMs: 100 }));
    parent.insertBefore(bar, page.doc.querySelector('ytve-timeline'));
    await pageChange(page);
    assert.ok(host(page) === bar);
    assert.equal(every(page).value, '300');
  });

  it('closes Customize during a run only once the user leaves the box', async () => {
    const page = await openEditor({ settings: INTERVALS });
    page.click(page.tool('customize'));
    pacing(page).focus();
    page.send({ type: 'apply', config: { strategy: 'interval', intervalSec: 60, startSec: 60, avoidExisting: false, addEndpoints: false } });
    for (let i = 0; i < 50 && !page.button('Pause'); i++) { await page.promises(); page.runTimers(); }
    page.send({ type: 'pause' });
    await page.settle();
    assert.ok(page.button('Resume'), 'the run did not pause');
    assert.ok(page.panelOpen(), 'the panel closed under the user');
    page.button('Resume').focus();
    page.storageChange(Object.assign({}, INTERVALS, { pacingMs: 100 }));
    assert.ok(page.button('Resume'), 'the run did not stay paused');
    assert.ok(!page.panelOpen(), 'the panel stayed open');
  });

  it('drops the old list after a typed value, until the new plan arrives', async () => {
    const page = await openInspect();
    const release = page.hold('snapshot');
    type(page, every(page), '120');
    page.runTimers(); // the redraw now waits for Studio's slots
    await page.promises();
    assert.equal(page.rows().length, 0);
    release();
    await page.settle();
    assert.equal(page.rows().length, 5);
  });

  it('shows the value in use again after a refused one', async () => {
    const page = await openEditor({ settings: INTERVALS });
    type(page, every(page), '0');
    page.tool('inspect').focus();
    await pageChange(page);
    assert.equal(every(page).value, '60');
  });

  it('keeps the panel lined up when the bar moved without a resize', async () => {
    const page = await openInspect();
    const style = {};
    page.shadow().querySelector('.mrm-root').style.setProperty = (name, value) => { style[name] = value; };
    resize(studioPanel(page), { top: 100 });
    resize(host(page), { top: 560 });
    await pageChange(page);
    assert.equal(style['--panel-height'], '461px');
  });

  it('fits the bar again when its text got wider without a resize', async () => {
    const page = await openEditor({ settings: INTERVALS });
    const bar = page.shadow().querySelector('.bar');
    bar.scrollWidth = 10;
    await pageChange(page);
    assert.ok(bar.classList.contains('dense'));
  });

  it('moves the quick controls out of a bar that got narrow', async () => {
    const page = await openEditor({ settings: INTERVALS });
    assert.ok(every(page));
    resize(host(page), { width: 700 });
    await pageChange(page);
    assert.ok(!every(page), 'the quick controls stayed in the bar');
    page.click(page.tool('customize'));
    assert.ok(page.shadow().querySelector('#customize-drawer .quick'));
  });

  it('draws the waveform again for a panel that got wider', async () => {
    const page = await openInspect();
    const canvas = page.shadow().querySelector('canvas');
    resize(studioPanel(page), { width: 400 });
    await pageChange(page);
    assert.ok(page.shadow().querySelector('canvas') !== canvas, 'the waveform was drawn for the old width');
  });

  it('with nothing new keeps the same Add button after the panel got wider with no tool open', async () => {
    const page = await openEditor({ settings: INTERVALS });
    resize(studioPanel(page), { width: 400 });
    page.reportResize();
    const add = page.add();
    await pageChange(page);
    assert.ok(page.add() === add, 'the button was replaced');
  });

  it('draws the waveform again as soon as the panel gets wider', async () => {
    const page = await openInspect();
    const canvas = page.shadow().querySelector('canvas');
    resize(studioPanel(page), { width: 400 });
    page.reportResize();
    assert.ok(page.shadow().querySelector('canvas') !== canvas, 'the waveform was drawn for the old width');
  });

  it('with nothing new keeps the same buttons and rows after Inspect opened on a panel that got wider', async () => {
    const page = await openEditor({ settings: INTERVALS });
    resize(studioPanel(page), { width: 400 });
    page.click(page.tool('inspect'));
    await page.settle();
    const add = page.add();
    const row = page.rows()[0];
    await pageChange(page);
    assert.ok(page.add() === add, 'the button was replaced');
    assert.ok(page.rows()[0] === row, 'the rows were replaced');
  });

  it('shows the quick controls once when a setting changes after the bar got narrow', async () => {
    const page = await openEditor({ settings: INTERVALS });
    page.click(page.tool('customize'));
    resize(host(page), { width: 700 });
    page.storageChange(Object.assign({}, INTERVALS, { pacingMs: 100 }));
    assert.equal(page.shadow().querySelectorAll('#main-bar .quick').length, 0);
    assert.equal(page.shadow().querySelectorAll('#customize-drawer .quick').length, 1);
  });

  it('measures the bar again when a setting changes with no tool open', async () => {
    const page = await openEditor({ settings: INTERVALS });
    const style = {};
    page.shadow().querySelector('.mrm-root').style.setProperty = (name, value) => { style[name] = value; };
    resize(host(page), { width: 700, top: 560 });
    resize(studioPanel(page), { top: 100 });
    page.storageChange(Object.assign({}, INTERVALS, { pacingMs: 100 }));
    assert.ok(!every(page), 'the quick controls stayed in the bar');
    assert.equal(style['--panel-height'], '461px');
  });

  it('draws the waveform in the colors of the new theme', async () => {
    const page = await openInspect();
    const color = () => page.shadow().querySelector('canvas').getContext('2d').fillStyle;
    assert.equal(color(), '#888');
    page.useLightTheme();
    await pageChange(page);
    assert.equal(color(), '#666');
  });

  it('shows a plan that arrived while Studio had taken the bar off the page', async () => {
    const page = await openEditor({ settings: INTERVALS });
    page.renderData.push({ placementTimeMs: 60000, type: 'manual', manualMidrollQualityDisplayType: 'unknown' });
    const release = page.hold('snapshot');
    page.studioMutation();
    for (let i = 0; i < 2; i++) { page.runTimers(); await page.promises(); }
    const bar = host(page);
    const parent = bar.parentNode;
    bar.remove();
    release();
    await page.settle();
    parent.insertBefore(bar, page.doc.querySelector('ytve-timeline'));
    await pageChange(page);
    assert.ok(host(page) === bar);
    assert.equal(page.add().textContent, 'Add 8 slots');
  });
});

describe('a run with nothing to do', () => {
  it('still tells the popup that it ended, after saying why', async () => {
    const page = await openEditor({ settings: INTERVALS, slots: [36, 599000] });
    page.sent.length = 0;
    page.send({ type: 'apply', config: { strategy: 'endpoints' } });
    await page.settle();
    const texts = page.sent.map((m) => (m.type === 'log' ? m.text : m.type));
    assert.ok(texts.includes('done'), 'no done message');
    assert.ok(texts.indexOf('No new slots to add with current settings.') < texts.indexOf('done'));
  });
});

describe('keyboard focus in the Studio bar', () => {
  async function openInspect() {
    const page = await openEditor({ settings: INTERVALS });
    page.click(page.tool('inspect'));
    assert.equal(page.panelOpen(), true);
    return page;
  }

  function assertEscapeCloses(page) {
    assert.equal(page.press('Escape'), false, 'Escape reached the page');
    assert.equal(page.panelOpen(), false);
    assert.ok(page.hasFocus(page.tool('inspect')), 'focus was lost');
  }

  it('stays on a chosen row', async () => {
    const page = await openInspect();
    page.click(page.rows()[2]);
    assert.ok(page.hasFocus(page.rows()[2]), 'focus was lost');
    assert.equal(page.rows()[2].getAttribute('aria-pressed'), 'true');
    assertEscapeCloses(page);
  });

  it('stays on a filter tab', async () => {
    const page = await openInspect();
    page.click(page.button('Skipped'));
    assert.ok(page.hasFocus(page.button('Skipped')), 'focus was lost');
    assertEscapeCloses(page);
  });

  it('stays on Exclude from run', async () => {
    const page = await openInspect();
    page.click(page.button('Exclude from run'));
    assert.ok(page.hasFocus(page.button('Include in run')), 'focus was lost');
    assertEscapeCloses(page);
  });

  it('stays on a slot checkbox, and unticking still changes the list', async () => {
    const page = await openInspect();
    const box = page.checkboxes()[0];
    box.focus();
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    assert.ok(page.checkboxes()[0] !== box, 'the list was not drawn again');
    assert.ok(page.hasFocus(page.checkboxes()[0]), 'focus was lost');
    assert.equal(page.checkboxes()[0].checked, false);
    assert.ok(page.shadow().querySelector('.row').classList.contains('excluded'));
    assert.equal(page.add().textContent, 'Add 8 slots');
    assertEscapeCloses(page);
  });

  it('stays in the panel when the chosen row is gone after a redraw', async () => {
    const page = await openInspect();
    page.click(page.rows()[0]);
    page.renderData.push({ placementTimeMs: 60000, type: 'manual', manualMidrollQualityDisplayType: 'unknown' });
    page.studioMutation();
    await page.settle();
    assert.ok(page.hasFocus(page.rows()[0]), 'focus was lost');
    assertEscapeCloses(page);
  });

  it('stays on a preset', async () => {
    const page = await openEditor({ settings: { strategy: 'quiet', preset: 'aggressive' } });
    page.click(page.button('Light'));
    assert.ok(page.hasFocus(page.button('Light')), 'focus was lost');
    assert.equal(page.button('Light').getAttribute('aria-pressed'), 'true');
    await page.settle();
    assert.ok(page.hasFocus(page.button('Light')), 'focus was lost');
  });
});

describe('Inspect during a run started from the popup', () => {
  it('does not keep the old list after a slot was unticked', async () => {
    const page = await openEditor({ settings: INTERVALS });
    page.click(page.tool('inspect'));
    const box = page.checkboxes()[0];
    box.focus();
    box.checked = false;
    box.dispatchEvent(new Event('change'));

    page.send({ type: 'apply', config: Object.assign({ startSec: 60, avoidExisting: false, addEndpoints: false }, { strategy: 'interval', intervalSec: 60 }) });
    await page.settle();
    assert.equal(page.renderData.length, 8);
    assert.equal(page.add().textContent, 'No slots to add');
    if (!page.panelOpen()) page.click(page.tool('inspect'));
    assert.ok(page.button('Proposed (1)'), 'the panel shows an old list');
  });
});

describe('after an extension update with the editor open', () => {
  // What the old version leaves behind when its cleanup function cannot be reached.
  function leaveOldElements({ doc, editor }) {
    const old = (id, parent) => {
      const el = doc.createElement('div');
      el.id = id;
      el.attachShadow().appendChild(doc.createElement('button'));
      parent.appendChild(el);
      return el;
    };
    old('midroll-mgr-studio-host', editor);
    old('midroll-mgr-overlay-host', doc.body);
    old('midroll-mgr-queue-host', doc.body);
  }

  it('has one bar and one set of pins, and both work', async () => {
    const page = await openEditor({ settings: INTERVALS, prepare: leaveOldElements });
    assert.equal(page.count('midroll-mgr-studio-host'), 1);
    assert.equal(page.count('midroll-mgr-overlay-host'), 1);
    assert.equal(page.count('midroll-mgr-queue-host'), 0);

    assert.equal(page.pins().length, 9);
    page.pins()[3].click();
    assert.equal(page.panelOpen(), true);
    assert.equal(page.rows()[3].getAttribute('aria-pressed'), 'true');
    page.add().click();
    await page.settle();
    assert.equal(page.renderData.length, 9);
  });

  // The old script still runs in Chrome. It cleans up at the next change on the page.
  for (const [name, settings, waiting] of [
    ['a redraw is scheduled', INTERVALS, (page) => { page.studioMutation(); page.runTimers(); }],
    ['its last slot is being added', { strategy: 'interval', intervalSec: 400, intervalStartSec: 400 }, async (page) => {
      page.add().click();
      await page.promises();
    }],
  ]) {
    it('the old script does not put its bar or pins back when ' + name, async () => {
      const page = await openEditor({ settings });
      await waiting(page);
      page.runtime.id = undefined;
      page.studioMutation();
      assert.equal(page.count('midroll-mgr-studio-host'), 0);
      await page.settle();
      assert.equal(page.count('midroll-mgr-studio-host'), 0);
      assert.equal(page.count('midroll-mgr-overlay-host'), 0);
    });
  }

  // The page bridge outlives the old script and still answers it, after the new script cleaned up.
  for (const operation of ['snapshot', 'geometry']) {
    it('the old script draws nothing when a late ' + operation + ' answer reaches it', async () => {
      const page = await openEditor({ settings: INTERVALS });
      const release = page.hold(operation);
      page.studioMutation();
      for (let i = 0; i < 2; i++) { page.runTimers(); await page.promises(); } // a third would time the request out

      page.runtime.id = undefined;
      ['midroll-mgr-studio-host', 'midroll-mgr-overlay-host'].forEach((id) => page.doc.getElementById(id).remove());
      release();
      for (let i = 0; i < 3; i++) { await page.promises(); page.runTimers(); }
      assert.equal(page.count('midroll-mgr-studio-host'), 0);
      assert.equal(page.count('midroll-mgr-overlay-host'), 0);
    });
  }
});
