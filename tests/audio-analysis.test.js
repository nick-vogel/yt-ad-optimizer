'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Audio = require('../lib/audio-analysis.js');

function makeSyntheticWaveform({ durationSec, sampleRate = 100, speechAmp = 0.25, noiseAmp = 0.015, pauses = [], spikes = [] }) {
  const n = Math.round(durationSec * sampleRate);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let amp = speechAmp;
    for (const p of pauses) {
      if (t >= p.start && t <= p.end) {
        amp = p.amp != null ? p.amp : noiseAmp;
        break;
      }
    }
    for (const s of spikes) {
      if (t >= s.start && t <= s.end) {
        amp = s.amp;
        break;
      }
    }
    // Alternating signed signal (like raw PCM waveform data)
    samples[i] = amp * Math.sin(i * 1.13 + 0.4);
  }
  return samples;
}

// CPU time, not clock time: a busy machine makes the clock run on while the code waits its turn.
function cpuMs(fn) {
  const before = process.cpuUsage();
  fn();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
}

function referenceThresholds(db, globalThresholdDb, hopMs = 50, localWindowMs = 30000, minContrastDb = 12) {
  const halfWin = Math.max(1, Math.round((localWindowMs / 2) / hopMs));
  const n = db.length;
  const out = new Float32Array(n);
  const hist = new Int32Array(201);
  const quantile = (total, p) => {
    const target = Math.max(1, Math.ceil((p / 100) * total));
    let acc = 0;
    for (let b = 0; b < 201; b++) {
      acc += hist[b];
      if (acc >= target) return -100 + b * 0.5;
    }
    return 0;
  };
  for (let i = 0; i < n; i++) {
    hist.fill(0);
    const lo = Math.max(0, i - halfWin);
    const hi = Math.min(n - 1, i + halfWin);
    for (let j = lo; j <= hi; j++) {
      const v = db[j] < -100 ? -100 : db[j] > 0 ? 0 : db[j];
      hist[Math.round((v + 100) * 2)]++;
    }
    const count = hi - lo + 1;
    const f = quantile(count, 10);
    const s = quantile(count, 80);
    if (s - f >= minContrastDb) {
      const t = Math.min(f + 6, s - minContrastDb);
      out[i] = t < -60 ? -60 : t > -18 ? -18 : t;
    } else {
      out[i] = globalThresholdDb;
    }
  }
  return out;
}

// Asks page-bridge.js for the envelope of this waveform. turns is how often the bridge handed the
// page a turn before it answered, and waitedMs is the total time its waits took, which the test does
// not sit through. waitTakes turns the wait the bridge asked for into the wait it got, and clock turns
// the time waited into what the computer's clock says. The waveform is on the page once the bridge has
// waited arrivesAtMs.
async function requestEnvelope(samples, durationMs, arrivesAtMs = 0, { waitTakes = (ms) => ms, clock = (ms) => ms } = {}) {
  const listeners = {};
  let turns = 0;
  let waitedMs = 0;
  const visibleBox = () => ({ width: 960, height: 100 });
  const panel = { isConnected: true, getBoundingClientRect: visibleBox, closest: () => null };
  const timeline = { isConnected: true, getBoundingClientRect: visibleBox, videoDurationMs: durationMs };
  const waveform = {
    isConnected: true, getBoundingClientRect: visibleBox, audioDurationMs: durationMs,
    get audioWaveformData() { return waitedMs >= arrivesAtMs ? samples : null; },
  };

  const doc = {
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter(f => f !== fn);
    },
    dispatchEvent(ev) {
      for (const fn of (listeners[ev.type] || []).slice()) fn(ev);
    },
    querySelectorAll(sel) {
      if (sel === 'ytve-ad-breaks-editor-options-panel') return [panel];
      if (sel === 'ytve-timeline') return [timeline];
      if (sel === 'ytve-audio-waveform') return [waveform];
      return [];
    },
  };

  const sandbox = {
    window: {},
    document: doc,
    CustomEvent: function CustomEvent(type, init) {
      this.type = type;
      this.detail = init ? init.detail : null;
    },
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    setTimeout: (fn, ms) => {
      turns++;
      return setTimeout(() => { waitedMs += waitTakes(ms); fn(); }, 0).unref();
    },
    clearTimeout,
    Date: { now: () => clock(waitedMs) },
    Float32Array,
    Uint8Array,
    Number,
    Math,
    JSON,
    Array,
    String,
    isFinite,
  };
  sandbox.window = sandbox;

  const bridgeSrc = fs.readFileSync(path.join(__dirname, '..', 'page-bridge.js'), 'utf8');
  vm.runInNewContext(bridgeSrc, sandbox);

  const response = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('bridge envelope timed out')), 3000);
    doc.addEventListener('ytadopt-response-v2', (ev) => {
      clearTimeout(timer);
      resolve(JSON.parse(ev.detail));
    });
    doc.dispatchEvent(new sandbox.CustomEvent('ytadopt-request-v2', {
      detail: JSON.stringify({
        version: 2,
        sessionId: 'test_s1',
        requestId: 'req_1',
        operation: 'envelope',
        payload: { windowMs: 100, hopMs: 50 },
      }),
    }));
  });

  return { response, turns, waitedMs };
}

describe('audio-analysis', () => {
  it('stays immune to a single loud SFX spike that broke v1.4 global-peak thresholding', () => {
    const durationSec = 180;
    const pauses = [
      { start: 30.2, end: 31.4, amp: 0.012 },
      { start: 95.3, end: 96.5, amp: 0.010 },
      { start: 150.1, end: 151.3, amp: 0.014 },
    ];
    const spikes = [{ start: 60.0, end: 60.6, amp: 0.99 }];

    const samples = makeSyntheticWaveform({ durationSec, sampleRate: 105, speechAmp: 0.24, pauses, spikes });
    const env = Audio.computeRmsEnvelope(samples, durationSec * 1000);
    const analysis = Audio.analyzeEnvelope(env, { minSilenceMs: 750 });

    assert.equal(analysis.ok, true);
    assert.equal(analysis.runs.length, 3);
    // Every detected run aligns with the real pauses, none inside normal speech
    assert.ok(Math.abs(analysis.runs[0].startMs - 30200) <= 150);
    assert.ok(Math.abs(analysis.runs[1].startMs - 95300) <= 150);
    assert.ok(Math.abs(analysis.runs[2].startMs - 150100) <= 150);
  });

  it('places candidates inside a 0.6s pause at ms precision away from speech edges', () => {
    const durationSec = 120;
    const pauses = [{ start: 64.3, end: 64.9, amp: 0.01 }];
    const samples = makeSyntheticWaveform({ durationSec, sampleRate: 100, speechAmp: 0.28, pauses });
    const env = Audio.computeRmsEnvelope(samples, durationSec * 1000);
    const analysis = Audio.analyzeEnvelope(env, { minSilenceMs: 500 });

    assert.equal(analysis.ok, true);
    assert.equal(analysis.runs.length, 1);
    const cands = Audio.generateCandidatesForRun(analysis.runs[0], analysis, 60000);
    assert.ok(cands.length >= 1);
    const best = cands.reduce((a, b) => (b.score > a.score ? b : a));
    // Must stay strictly inside [64300, 64900] with margin (not rounded to 64000!)
    assert.ok(best.timeMs >= 64400 && best.timeMs <= 64800, `expected interior ms, got ${best.timeMs}`);
    assert.ok(best.edgeMarginMs >= 100);
  });

  it('steps through a long opening silence at minGap cadence', () => {
    const durationSec = 420;
    const pauses = [{ start: 0, end: 360, amp: 0.008 }];
    const samples = makeSyntheticWaveform({ durationSec, sampleRate: 64, speechAmp: 0.3, pauses });
    const env = Audio.computeRmsEnvelope(samples, durationSec * 1000);
    const analysis = Audio.analyzeEnvelope(env, { minSilenceMs: 500 });

    assert.equal(analysis.ok, true);
    assert.ok(analysis.runs.length >= 1);
    const cands = Audio.generateCandidatesForRun(analysis.runs[0], analysis, 120000);
    assert.equal(cands.length, 3);
    cands.slice(1).forEach((c, i) => assert.ok(c.timeMs - cands[i].timeMs >= 120000));
    // First candidate should be near the start of the opening silence, not the midpoint (180s)
    assert.ok(cands[0].timeMs < 5000, `expected opening candidate near start, got ${cands[0].timeMs}`);
  });

  it('rejects flat zero and flat constant waveforms without generating bogus placements', () => {
    const zeros = new Float32Array(6400);
    const envZero = Audio.computeRmsEnvelope(zeros, 100000);
    const resZero = Audio.analyzeEnvelope(envZero);
    assert.equal(resZero.ok, false);
    assert.equal(resZero.reason, 'flat_zero_waveform');

    const constant = new Float32Array(6400).fill(0.4);
    const envConst = Audio.computeRmsEnvelope(constant, 100000);
    const resConst = Audio.analyzeEnvelope(envConst);
    assert.equal(resConst.ok, false);
    assert.equal(resConst.reason, 'flat_constant_waveform');
  });

  it('handles sparse recordings (>95% silence) cleanly', () => {
    const durationSec = 200;
    // Only 3% of the video has speech (6 seconds out of 200)
    const samples = makeSyntheticWaveform({
      durationSec,
      sampleRate: 64,
      speechAmp: 0.005,
      spikes: [
        { start: 50, end: 53, amp: 0.4 },
        { start: 140, end: 143, amp: 0.4 },
      ],
    });
    const env = Audio.computeRmsEnvelope(samples, durationSec * 1000);
    const analysis = Audio.analyzeEnvelope(env, { minSilenceMs: 1000 });
    assert.equal(analysis.ok, true);
    assert.ok(analysis.runs.length >= 2);
  });

  it('analyzes a synthetic 12-hour envelope quickly without drift', () => {
    // 12 hours at 50ms hops = 864,000 hops
    const durationMs = 12 * 3600 * 1000;
    const hopMs = 50;
    const n = durationMs / hopMs;
    const rms = new Float32Array(n).fill(0.25);
    // Insert a clean 2-second pause near 11h 55m
    const pauseStartHop = Math.floor(((11 * 3600 + 55 * 60) * 1000) / hopMs);
    for (let i = pauseStartHop; i < pauseStartHop + 40; i++) rms[i] = 0.008;

    let analysis;
    const analysisMs = cpuMs(() => { analysis = Audio.analyzeEnvelope({ rms, hopMs, windowMs: 100, durationMs }, { minSilenceMs: 1000 }); });

    assert.equal(analysis.ok, true);
    assert.equal(analysis.runs.length, 1);
    assert.ok(Math.abs(analysis.runs[0].startMs - (11 * 3600 + 55 * 60) * 1000) <= 100);
    // Measured against the slow way on the same machine, so there is no time limit to miss on a slow one.
    const fullScanMs = 20 * cpuMs(() => referenceThresholds(analysis.db.subarray(0, n / 20), analysis.globalThresholdDb));
    assert.ok(analysisMs < fullScanMs / 2, `the analysis took ${analysisMs} ms, a full scan at every hop about ${fullScanMs} ms`);
  });

  it('finds the same quiet parts as a full scan of the loudness levels at every hop', () => {
    let seed = 51;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const envelopeOf = (length, levelAt) => ({ rms: Float32Array.from({ length }, (_, i) => levelAt(i)), hopMs: 50 });
    const speech = (i) => (i % 400 < 60 ? 0.004 : 0.3) * (0.5 + random());

    // The default window is 601 hops: the hop itself and 300 on each side.
    const analyzed = {
      'speech with pauses': envelopeOf(5000, speech),
      'shorter than half a window': envelopeOf(250, speech),
      'one hop short of a window': envelopeOf(600, speech),
      'exactly one window': envelopeOf(601, speech),
      'one hop past a window': envelopeOf(602, speech),
      'any level from 0 to -100 dB': envelopeOf(5000, () => 10 ** (-5 * random())),
      // 12 to 18 dB between speech and background: only there does the speech level set the threshold.
      'soft speech over noise after a loud part': envelopeOf(5000, (i) => (i < 1000 ? 0.5 : i % 400 < 100 ? 0.017 : 0.1) * (0.5 + random())),
      'long silence between speech': envelopeOf(5000, (i) => (i > 1000 && i < 4000 ? 0 : speech(i))),
      'constant sound that drops once': envelopeOf(3000, (i) => (i < 1500 ? 0.3 : 0.001)),
      'steady rise and fall': envelopeOf(4000, (i) => 10 ** (-5 * Math.abs(1 - i / 2000))),
      'infinite samples': envelopeOf(3000, (i) => (i % 500 < 2 ? Infinity : i % 500 === 250 || i % 500 === 251 ? -Infinity : speech(i))),
      'dense infinite samples': envelopeOf(3000, (i) => (i % 97 === 0 ? Infinity : speech(i))),
    };
    for (const [name, envelope] of Object.entries(analyzed)) {
      const analysis = Audio.analyzeEnvelope(envelope);
      assert.equal(analysis.ok, true, name);
      assert.deepEqual(
        analysis.thresholds,
        referenceThresholds(analysis.db, analysis.globalThresholdDb, analysis.hopMs),
        name
      );
    }
  });

  it('round-trips RMS envelopes through Uint16 base64 codec with negligible error', () => {
    const original = new Float32Array([0, 0.001, 0.05, 0.25, 0.7891, 1.0]);
    const enc = Audio.encodeRmsToBase64(original);
    const dec = Audio.decodeRmsFromBase64(enc.b64, enc.maxRms, enc.length);
    assert.equal(dec.length, original.length);
    for (let i = 0; i < original.length; i++) {
      assert.ok(Math.abs(dec[i] - original[i]) < 1e-4, `mismatch at ${i}: ${dec[i]} vs ${original[i]}`);
    }
  });

  it('round-trips waveform envelopes through page-bridge.js and decodeRmsFromBase64', async () => {
    const durationSec = 220;
    const durationMs = durationSec * 1000;
    const sampleRate = 64;
    const samples = makeSyntheticWaveform({
      durationSec,
      sampleRate,
      speechAmp: 0.3,
      pauses: [
        { start: 40, end: 42, amp: 0.004 },
        { start: 205, end: 207, amp: 0.004 },
      ],
    });

    const { response } = await requestEnvelope(samples, durationMs);

    assert.equal(response.success, true);
    assert.equal(response.data.length, 4400);
    assert.ok(response.data.maxRms > 0.15);

    const decoded = Audio.decodeRmsFromBase64(response.data.b64, response.data.maxRms, response.data.length);
    assert.equal(decoded.length, 4400);

    let expectedMaxRms = 0;
    const expectedByHop = new Float32Array(4400);
    for (let h = 0; h < 4400; h++) {
      const centerMs = (h + 0.5) * 50;
      const startMs = Math.max(0, centerMs - 50);
      const endMs = Math.min(durationMs, centerMs + 50);
      const sIdx = Math.floor((startMs / durationMs) * samples.length);
      const eIdx = Math.max(sIdx + 1, Math.ceil((endMs / durationMs) * samples.length));
      let sumSq = 0;
      for (let j = sIdx; j < eIdx; j++) sumSq += samples[j] * samples[j];
      const rms = Math.sqrt(sumSq / (eIdx - sIdx));
      expectedByHop[h] = rms;
      if (rms > expectedMaxRms) expectedMaxRms = rms;
    }

    assert.ok(Math.abs(response.data.maxRms - expectedMaxRms) < 1e-6);
    const quantTol = (response.data.maxRms / 65535) * 2;
    for (const hop of [100, 820, 2000, 4120]) {
      assert.ok(Math.abs(decoded[hop] - expectedByHop[hop]) <= quantTol);
    }

    const analysis = Audio.analyzeEnvelope({
      rms: decoded,
      hopMs: response.data.hopMs,
      windowMs: response.data.windowMs,
      durationMs: response.data.durationMs,
    }, { minSilenceMs: 1000 });

    assert.equal(analysis.ok, true);
    assert.equal(analysis.runs.length, 2);
    assert.ok(Math.abs(analysis.runs[0].startMs - 40000) <= 150);
    assert.ok(Math.abs(analysis.runs[1].startMs - 205000) <= 150);
  });

  it('gives the page a turn every 40,000 steps, with the same envelope on either side of a split', async () => {
    for (const [steps, expectedTurns] of [[40000, 0], [40001, 1], [80001, 2]]) {
      const durationMs = steps * 50;
      const samples = makeSyntheticWaveform({ durationSec: durationMs / 1000, pauses: [{ start: 1999, end: 2001 }] });
      const unsplit = Audio.encodeRmsToBase64(Audio.computeRmsEnvelope(samples, durationMs).rms);

      const { response, turns } = await requestEnvelope(samples, durationMs);

      assert.equal(turns, expectedTurns, `${steps} steps`);
      assert.equal(response.data.length, steps);
      assert.equal(response.data.maxRms, unsplit.maxRms);
      assert.ok(response.data.b64 === unsplit.b64, `envelope differs at ${steps} steps`);
    }
  });

  it('answers within 100 ms of a late waveform arriving, and gives up after 3.5 seconds', async () => {
    const samples = makeSyntheticWaveform({ durationSec: 60 });
    for (const [arrivesAtMs, answeredAtMs] of [[0, 0], [50, 100], [350, 400], [3450, 3500]]) {
      const { response, waitedMs } = await requestEnvelope(samples, 60000, arrivesAtMs);
      assert.equal(response.success, true, `arrives at ${arrivesAtMs} ms`);
      assert.equal(waitedMs, answeredAtMs, `arrives at ${arrivesAtMs} ms`);
    }

    const { response, waitedMs } = await requestEnvelope(samples, 60000, Infinity);
    assert.equal(response.success, false);
    assert.match(response.info, /still loading/);
    assert.equal(waitedMs, 3500);
  });

  it('gives up at the first look after 3.5 seconds when the browser makes each wait longer', async () => {
    const samples = makeSyntheticWaveform({ durationSec: 60 });
    const hiddenTab = { waitTakes: (ms) => Math.max(ms, 1000) };
    const busyPage = { waitTakes: (ms) => ms + 150 };
    for (const [timers, gaveUpAtMs] of [[hiddenTab, 4000], [busyPage, 3500]]) {
      const { response, waitedMs } = await requestEnvelope(samples, 60000, Infinity, timers);
      assert.equal(response.success, false);
      assert.match(response.info, /still loading/);
      assert.equal(waitedMs, gaveUpAtMs);
    }

    const { response, waitedMs } = await requestEnvelope(samples, 60000, 3600, hiddenTab);
    assert.equal(response.success, true);
    assert.equal(waitedMs, 4000);
  });

  it('still gives up when the clock of the computer is set back during the wait', async () => {
    const samples = makeSyntheticWaveform({ durationSec: 60 });
    const { response, waitedMs } = await requestEnvelope(samples, 60000, Infinity, { clock: (ms) => -ms });
    assert.equal(response.success, false);
    assert.match(response.info, /still loading/);
    assert.equal(waitedMs, 3500);
  });
});
