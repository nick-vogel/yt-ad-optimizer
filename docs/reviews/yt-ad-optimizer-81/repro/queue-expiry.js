'use strict';

// Run from the repo root. The existing Studio harness exercises content.js with a fake DOM and storage.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const file = path.resolve('tests/queue-launcher.test.js');
const fixture = fs.readFileSync(file, 'utf8').split("\ndescribe('Content script in a Firefox realm'")[0];
const run = vm.compileFunction(fixture + `
  const page = loadContentScript({
    url: 'https://studio.youtube.com/video/vid00001/monetization/ads',
    storedQueue: activeQueue()
  });
  page.studioMutation();
  assert.ok(page.local[QUEUE_KEY]);
  assert.deepEqual(page.writes, []);
  console.log('Live queue on redraw:', page.writes);
  page.local[QUEUE_KEY].createdAt = Date.now() - 25 * 60 * 60 * 1000;
  page.studioMutation();
  assert.equal(page.local[QUEUE_KEY], undefined);
  assert.deepEqual(page.writes, ['chrome.storage.local.remove ' + QUEUE_KEY]);
  console.log('Expired queue on redraw:', page.writes);
`, ['require', '__dirname'], { filename: file });
run(createRequire(file), path.dirname(file));
