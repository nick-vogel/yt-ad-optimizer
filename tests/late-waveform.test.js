'use strict';

// Runs the real content script, bar and page bridge together on a fake Studio page whose waveform or
// video length comes late, on a clock that runs timers in order. It does not show when real Studio
// delivers them, or how a browser slows the timers of a hidden tab.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDom, runFiles } = require('./helpers/fake-dom.js');

const QUIET = { strategy: 'quiet', preset: 'aggressive' };
const INTERVALS = { strategy: 'interval', intervalSec: 60, intervalStartSec: 60 };
const VIDEO = { durationMs: 600000, waveform: speech(600) };
const TWENTY_MINUTES = { durationMs: 1200000, waveform: speech(1200) };
const LONG_VIDEO = { durationMs: 4200000, waveform: speech(4200) }; // the page reads it in 3 parts
const OTHER_VIDEO = { durationMs: 300000, waveform: speech(300) };

// 10 samples a second, with 2 quiet seconds in every 30.
function speech(seconds) {
  return Float32Array.from({ length: seconds * 10 }, (_, i) => (i % 300 >= 280 ? 0.004 : 0.3) * (i % 2 ? 1 : -1));
}

async function openEditor({ settings = QUIET, durationMs = 0, waveform = null } = {}) {
  const doc = createDom();
  const listeners = new Map(); // page-level listeners, by event name
  doc.addEventListener = (name, fn) => listeners.set(name, (listeners.get(name) || new Set()).add(fn));
  doc.removeEventListener = (name, fn) => listeners.has(name) && listeners.get(name).delete(fn);
  const asked = []; // the operations the page bridge was asked for
  doc.dispatchEvent = (ev) => {
    if (ev.type === 'ytadopt-request-v2') asked.push(JSON.parse(ev.detail).operation);
    (listeners.get(ev.type) || []).forEach((fn) => fn(ev));
  };

  const add = (parent, tag) => parent.appendChild(doc.createElement(tag)) && parent.lastChild;
  const editor = add(doc.body, 'ytve-video-editor');
  const panel = add(editor, 'ytve-ad-breaks-editor-options-panel');
  const insert = add(panel, 'button');
  insert.setAttribute('test-id', 'insert-ad-slot');
  const timeline = add(editor, 'ytve-timeline');
  const markers = add(timeline, 'ytve-timeline-markers');
  const wave = add(timeline, 'ytve-audio-waveform');
  markers.setPlayheadMs = (ms) => { markers.playheadPositionMs = ms; };
  panel.adBreaksRenderData = [];
  insert.addEventListener('click', () => panel.adBreaksRenderData.push({
    placementTimeMs: markers.playheadPositionMs, type: 'manual', manualMidrollQualityDisplayType: 'pending_review',
  }));
  const deliver = (video) => {
    if ('durationMs' in video) timeline.videoDurationMs = video.durationMs;
    if ('waveform' in video) wave.audioWaveformData = video.waveform;
  };
  deliver({ durationMs, waveform });

  let clock = 1e12;
  let everyMs = 1; // timers fire only at multiples of this
  let timerId = 0;
  const timers = new Map();
  const addTimer = (fn, ms, repeat) => { timers.set(++timerId, { fn, at: clock + (ms || (everyMs > 1 ? 1 : 0)), repeat }); return timerId; };
  const firesAt = (t) => Math.max(clock, Math.ceil(t.at / everyMs) * everyMs);
  const observers = [];
  const sent = [];
  let onMessage = null;
  const runtime = {
    id: 'test-extension',
    lastError: null,
    getManifest: () => ({ version: '0.0.0' }),
    sendMessage: (msg) => { sent.push(msg.type); },
    onMessage: { addListener: (fn) => { onMessage = fn; } },
  };
  const area = (data) => ({ get: (_k, cb) => cb(data), set: (_o, cb) => cb && cb(), remove: (_k, cb) => cb && cb() });
  const location = { href: 'https://studio.youtube.com/video/abc12345/monetization/ads' };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    location,
    innerWidth: 1280,
    innerHeight: 900,
    atob,
    btoa,
    Event,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe(el) { if (el === doc.body) observers.push(this.cb); } disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(0, 0, 0)' }),
    Date: { now: () => clock },
    performance: { now: () => clock },
    setTimeout: (fn, ms) => addTimer(fn, ms),
    setInterval: (fn, ms) => addTimer(fn, ms, ms),
    clearTimeout: (id) => timers.delete(id),
    clearInterval: (id) => timers.delete(id),
    requestAnimationFrame: (fn) => addTimer(fn, 16),
    cancelAnimationFrame: (id) => timers.delete(id),
    addEventListener() {},
    removeEventListener() {},
    chrome: {
      runtime,
      storage: { local: area({}), sync: area({ settingsV2: settings }), onChanged: { addListener() {}, removeListener() {} } },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const shadow = () => doc.getElementById('midroll-mgr-studio-host').shadowRoot;
  const shown = new Set(); // everything the bar said, on Add and in the hint on Inspect
  const promises = () => new Promise((resolve) => { setImmediate(resolve); });
  // Runs the page for `ms`, up to the first timer that is due after it.
  async function wait(ms) {
    const end = clock + ms;
    for (;;) {
      await promises();
      const host = doc.getElementById('midroll-mgr-studio-host');
      if (host) host.shadowRoot.querySelectorAll('.btn-primary, button[data-tool=inspect]').forEach((b) => shown.add(b.title || b.textContent));
      const [id, next] = [...timers].sort((a, b) => firesAt(a[1]) - firesAt(b[1]) || a[1].at - b[1].at)[0] || [];
      if (!next || firesAt(next) > end) break;
      clock = firesAt(next);
      if (next.repeat) next.at = clock + next.repeat; else timers.delete(id);
      next.fn();
    }
    clock = end;
  }

  runFiles(sandbox, [
    'page-bridge.js', 'selectors.js', 'lib/slot-model.js', 'lib/audio-analysis.js', 'lib/planner.js', 'lib/executor.js',
    'lib/overlay-math.js', 'lib/timeline-overlay.js', 'lib/studio-ui.js', 'lib/queue.js', 'lib/queue-ui.js', 'content.js',
  ]);

  return {
    doc,
    panel,
    location,
    runtime,
    sent,
    shown,
    deliver,
    wait,
    shadow,
    slowTimers: (ms) => { everyMs = ms; },
    studioMutation: () => observers.forEach((cb) => cb([])),
    send: (msg) => new Promise((resolve) => { onMessage(msg, {}, resolve); }),
    add: () => shadow().querySelector('.btn-primary'),
    count: (operation) => asked.filter((op) => op === operation).length,
    hide: () => { panel.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }); },
    show: () => { delete panel.getBoundingClientRect; },
    cover: () => add(add(doc.body, 'ytve-video-editor'), 'ytve-ad-breaks-editor-options-panel'),
    uncover: () => doc.body.lastChild.remove(),
  };
}

const PLAN = /^Add \d+ slots$/;

describe('Quiet Breaks while the waveform is late', () => {
  for (const [name, first, late, atMs] of [
    ['the waveform arrives after 10 s', { durationMs: VIDEO.durationMs }, { waveform: VIDEO.waveform }, 10000],
    ['the waveform arrives right after the last try', { durationMs: VIDEO.durationMs }, { waveform: VIDEO.waveform }, 3970],
    ['the video length arrives after 10 s', { waveform: VIDEO.waveform }, { durationMs: VIDEO.durationMs }, 10000],
    ['the video length arrives while the plan is being made', { waveform: VIDEO.waveform }, { durationMs: VIDEO.durationMs }, 1500],
  ]) {
    it('makes the plan once when ' + name, async () => {
      const page = await openEditor(first);
      await page.wait(atMs);
      assert.equal(page.add().textContent, 'Apply');
      const before = page.count('envelope');
      page.deliver(late);
      await page.wait(1600);
      assert.match(page.add().textContent, PLAN);
      assert.equal(page.add().disabled, false);
      await page.wait(20000);
      assert.equal(page.count('envelope') - before, 1);
    });
  }

  it('still makes the plan when timers run once a minute', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(2000);
    page.slowTimers(60000);
    await page.wait(600000);
    page.deliver(VIDEO);
    await page.wait(180000);
    assert.match(page.add().textContent, PLAN);
  });

  it('draws nothing while it asks the page about once a second', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5000);
    page.shadow().querySelector('button[data-tool=inspect]').click();
    const drawn = () => [page.add(), ...page.shadow().querySelector('#inspector-drawer').children];
    const before = drawn();
    const asked = page.count('capabilities');
    await page.wait(20000);
    assert.ok(drawn().every((el, i) => el === before[i]), 'the bar or the inspector was drawn again');
    assert.equal(page.count('capabilities') - asked, 20);
  });

  for (const [name, away, back] of [
    ['the editor is hidden', 'hide', 'show'],
    ['another editor lies over it', 'cover', 'uncover'],
  ]) {
    it('asks nothing while ' + name + ', and makes the plan when it is back', async () => {
      const page = await openEditor({ durationMs: VIDEO.durationMs });
      await page.wait(6000);
      const asked = page.count('capabilities');
      assert.ok(asked > 0, 'nothing asked for the waveform');
      page[away]();
      page.deliver(VIDEO);
      await page.wait(10000);
      assert.equal(page.count('capabilities'), asked);
      page[back]();
      await page.wait(1100);
      assert.match(page.add().textContent, PLAN);
    });
  }

  it('makes the plan when Studio took the waveform away again and it comes back', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5900);
    page.deliver(VIDEO);
    await page.wait(100); // the page is asked now, and the refresh is due in 1 ms
    page.deliver({ waveform: null });
    await page.wait(10000);
    assert.equal(page.add().textContent, 'Apply');
    page.deliver(VIDEO);
    await page.wait(1100);
    assert.match(page.add().textContent, PLAN);
  });

  for (const [name, duringTheTry] of [
    ['the waveform was gone during the try and is back before the next look', () => {}],
    ['a preset is chosen during a try without the waveform', (page) => page.shadow().querySelector('button[data-focus-key="preset:medium"]').click()],
  ]) {
    it('makes the plan when ' + name, async () => {
      const page = await openEditor({ durationMs: VIDEO.durationMs });
      await page.wait(5900);
      page.deliver(VIDEO);
      await page.wait(100); // the page is asked now, and the refresh is due in 1 ms
      page.deliver({ waveform: null });
      await page.wait(50);
      duringTheTry(page);
      await page.wait(3650); // the try has failed, and the next look is less than 1 s away
      assert.equal(page.add().textContent, 'Apply');
      page.deliver(VIDEO);
      await page.wait(5000);
      assert.match(page.add().textContent, PLAN);
    });
  }

  it('makes the plan of a long video when the try ran out of time in a hidden tab', async () => {
    const page = await openEditor({ durationMs: LONG_VIDEO.durationMs });
    await page.wait(5900);
    page.slowTimers(60000);
    const before = page.count('envelope');
    page.deliver(LONG_VIDEO);
    for (let i = 0; i < 5 && page.count('envelope') === before; i++) await page.wait(60000);
    assert.equal(page.count('envelope') - before, 1, 'the waveform was not tried');
    await page.wait(60000);
    assert.equal(page.add().textContent, 'Apply');
    page.slowTimers(1);
    await page.wait(5000);
    assert.match(page.add().textContent, PLAN);
  });

  it('leaves the plan to a refresh that is already waiting for the waveform', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(6000);
    assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');
    const before = page.count('envelope');
    page.studioMutation();
    await page.wait(1950); // the refresh has asked, and the timer is due before its next look
    page.deliver(VIDEO);
    await page.wait(5000);
    assert.match(page.add().textContent, PLAN);
    assert.equal(page.count('envelope') - before, 1);
  });

  it('never shows the plan of the last video when Studio reuses the panel for another', async () => {
    const own = await openEditor(OTHER_VIDEO);
    await own.wait(2000);
    const expected = own.add().textContent;
    assert.match(expected, PLAN);

    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(9900); // the next look at the page is 100 ms away
    assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');
    page.location.href = 'https://studio.youtube.com/video/xyz98765/monetization/ads';
    page.deliver(VIDEO);
    await page.wait(200);
    page.deliver(OTHER_VIDEO);
    await page.wait(5000);
    assert.equal(page.add().textContent, expected);
    assert.deepEqual([...page.shown].filter((text) => PLAN.test(text)), [expected]);
  });

  it('drops a refresh that was due for the last video when Studio reuses the panel for another', async () => {
    const own = await openEditor(OTHER_VIDEO);
    await own.wait(2000);
    const expected = own.add().textContent;
    assert.match(expected, PLAN);

    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(5450);
    page.studioMutation(); // its refresh is due in 630 ms
    await page.wait(500);
    page.location.href = 'https://studio.youtube.com/video/xyz98765/monetization/ads'; // noticed in 50 ms
    page.deliver(VIDEO);
    await page.wait(200);
    page.deliver(OTHER_VIDEO);
    await page.wait(5000);
    assert.equal(page.add().textContent, expected);
    assert.deepEqual([...page.shown].filter((text) => PLAN.test(text)), [expected]);
  });

  it('does not say "Session reset" when the panel is reused while a plan is being made', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(1500);
    page.location.href = 'https://studio.youtube.com/video/xyz98765/monetization/ads';
    page.deliver({ durationMs: OTHER_VIDEO.durationMs });
    await page.wait(8000);
    page.deliver(OTHER_VIDEO);
    await page.wait(1100);
    assert.match(page.add().textContent, PLAN);
    assert.ok(!page.shown.has('Session reset'), 'the bar said "Session reset"');
  });

  it('waits for a run to end before it makes the plan', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(6000);
    assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');
    page.send({ type: 'apply', config: { strategy: 'interval', intervalSec: 150, startSec: 150, pacingMs: 50 } });
    await page.wait(20);
    page.send({ type: 'pause' });
    const before = page.count('envelope');
    page.deliver(VIDEO);
    await page.wait(5000);
    assert.equal(page.count('envelope'), before, 'a plan was made during the run');
    page.send({ type: 'resume' });
    await page.wait(5000);
    assert.equal(page.panel.adBreaksRenderData.length, 3);
    assert.ok(page.sent.includes('done'));
    assert.match(page.add().textContent, PLAN);
  });

  for (const [name, video, beforeTheRun, config, slots] of [
    ['the waveform arrives for a Quiet Breaks run and for the waiting editor at once', TWENTY_MINUTES, async (page, startRun) => {
      await page.wait(5500);
      startRun();
      await page.wait(450); // both look at the page again in 50 ms
      page.deliver(TWENTY_MINUTES);
      await page.wait(50);
    }, { strategy: 'quiet', curve: 'aggressive', minGapSec: 75, minSilenceMs: 500, pacingMs: 50 }, 10],
    ['an Intervals run starts just before the refresh does', VIDEO, async (page, startRun) => {
      await page.wait(5900);
      page.deliver(VIDEO);
      await page.wait(100); // the page is asked now, and the refresh is due in 1 ms
      startRun();
    }, { strategy: 'interval', intervalSec: 150, startSec: 150, pacingMs: 50 }, 3],
    ['an Intervals run starts while the plan of a long video is being made', LONG_VIDEO, async (page, startRun) => {
      await page.wait(5900);
      page.deliver(LONG_VIDEO);
      await page.wait(100);
      page.slowTimers(20);
      await page.wait(20); // the page has read the first of 3 parts
      startRun();
    }, { strategy: 'interval', intervalSec: 1200, startSec: 1200, pacingMs: 50 }, 3],
  ]) {
    it('draws no plan during a run when ' + name, async () => {
      const page = await openEditor({ durationMs: video.durationMs });
      let before;
      await beforeTheRun(page, () => {
        before = { envelope: page.count('envelope'), geometry: page.count('geometry') };
        page.send({ type: 'apply', config });
      });
      await page.wait(0);
      const { runState } = await page.send({ type: 'pause' });
      assert.equal(runState.state, 'paused');
      await page.wait(5000);
      assert.equal(page.count('geometry'), before.geometry, 'the timeline was drawn during the run');
      assert.equal(page.count('envelope') - before.envelope, config.strategy === 'quiet' ? 1 : 0, 'a plan was made during the run');
      page.send({ type: 'resume' });
      await page.wait(20000);
      assert.equal(page.panel.adBreaksRenderData.length, slots);
      assert.ok(page.count('geometry') > before.geometry, 'the plan was not made after the run');
    });
  }

  it('stops asking when the strategy changes to one that needs no waveform', async () => {
    for (const strategy of ['interval', 'cleanup']) {
      const page = await openEditor({ durationMs: VIDEO.durationMs });
      await page.wait(6000);
      assert.ok(page.count('capabilities') > 0, 'nothing asked for the waveform');
      const select = page.shadow().querySelector('select');
      select.value = strategy;
      select.dispatchEvent(new Event('change'));
      await page.wait(500);
      const asked = page.count('capabilities');
      await page.wait(10000);
      assert.equal(page.count('capabilities'), asked, strategy);
    }
  });

  it('stops asking when the extension is replaced', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(6000);
    const asked = page.count('capabilities');
    assert.ok(asked > 0, 'nothing asked for the waveform');
    page.runtime.id = undefined;
    page.deliver(VIDEO);
    await page.wait(10000);
    assert.equal(page.count('capabilities'), asked);
    assert.equal(page.doc.getElementById('midroll-mgr-studio-host'), null);
  });

  it('tries a loaded waveform that cannot be read once more, then stops until Studio changes', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(6000);
    const before = page.count('envelope');
    page.deliver({ waveform: { length: 12000, get 0() { throw new Error('unreadable'); } } });
    await page.wait(5000);
    const asked = page.count('capabilities');
    await page.wait(20000);
    assert.equal(page.count('envelope') - before, 1);
    assert.equal(page.count('capabilities'), asked);
    page.deliver(VIDEO);
    page.studioMutation();
    await page.wait(1100);
    assert.match(page.add().textContent, PLAN);
  });

  it('says why a waveform cannot be read when it arrives during the try, and does not try it again', async () => {
    const page = await openEditor({ durationMs: VIDEO.durationMs });
    await page.wait(1500); // the first try is waiting for the waveform
    page.deliver({ waveform: { length: 12000, get 0() { throw new Error('unreadable'); } } });
    await page.wait(1000);
    page.shadow().querySelector('button[data-tool=inspect]').click();
    assert.ok(page.shadow().querySelector('#inspector-drawer').textContent.includes('unreadable'));
    await page.wait(20000);
    assert.equal(page.count('envelope'), 1);
    assert.equal(page.count('capabilities'), 1);
    page.deliver(VIDEO);
    page.studioMutation();
    await page.wait(1100);
    assert.match(page.add().textContent, PLAN);
  });
});
