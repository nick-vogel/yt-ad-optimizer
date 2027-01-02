'use strict';

// Run from the repo root. This uses the queue tests' deferred storage callbacks.
// It models the ordering, not how often separate Studio tabs get this timing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const file = path.resolve('tests/queue-launcher.test.js');
const localRequire = createRequire(file);
const Queue = localRequire('../lib/queue.js');
const key = Queue.QUEUE_STORAGE_KEY;
const harness = fs.readFileSync(file, 'utf8').replace('    atob,', '    Date, atob,').split("describe('Content script in a Firefox realm'")[0];
const start = new Function('require', '__dirname', 'Date', harness + '\nreturn loadContentScript;');
let now = 1800000000000;
class Clock extends Date { static now() { return now; } }
const load = start(localRequire, path.dirname(file), Clock);
const video = { videoId: 'vid00001', title: 'First', durationSec: 900 };
const initial = Queue.createQueue([video], now - Queue.QUEUE_TTL_MS);
const page = load({ url: Queue.monetizationAdsUrl(video.videoId), storedQueue: initial, deferLocalGets: true });
page.pendingGets.shift()();
assert.ok(page.pill());
page.studioMutation();
page.pendingGets.shift()();
assert.deepEqual(page.writes, []);
assert.deepEqual(page.local[key], initial);

page.studioMutation();
now += 1;
const finishRead = page.pendingGets.shift();
const replacement = Queue.createQueue([{ ...video, videoId: 'vid00002', title: 'Second' }], now);
page.local[key] = replacement;
finishRead();
console.log({ writes: page.writes, replacementKept: page.local[key] === replacement });
assert.deepEqual(page.local[key], replacement, 'a redraw removed the replacement queue');
