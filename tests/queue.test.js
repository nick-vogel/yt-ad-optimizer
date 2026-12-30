'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Queue = require('../lib/queue.js');

describe('queue', () => {
  it('parses video IDs, duration badges, and monetization URLs', () => {
    assert.equal(Queue.extractVideoIdFromHref('/video/abcDEF_1234/edit'), 'abcDEF_1234');
    assert.equal(Queue.extractVideoIdFromHref('https://studio.youtube.com/video/xyz98765432/monetization/ads'), 'xyz98765432');
    assert.equal(Queue.parseDurationTextToSec('9:01'), 541);
    assert.equal(Queue.parseDurationTextToSec('1:12:04'), 4324);
    assert.equal(Queue.parseDurationTextToSec('0:45'), 45);
    assert.equal(Queue.parseDurationTextToSec('Live'), null);
    assert.equal(Queue.monetizationAdsUrl('abc12345'), 'https://studio.youtube.com/video/abc12345/monetization/ads');
  });

  it('auto-skips under-8-minute videos, deduplicates, and advances cleanly through a queue', () => {
    const q = Queue.createQueue([
      { videoId: 'short001', title: 'Short Clip', durationSec: 320 },
      { videoId: 'vid00001', title: 'First Long Video', durationSec: 600 },
      { videoId: 'vid00001', title: 'Duplicate Entry', durationSec: 600 },
      { videoId: 'vid00002', title: 'Second Long Video', durationSec: 900 },
    ], 10000);

    assert.equal(q.active, true);
    assert.equal(q.items.length, 3);
    assert.equal(q.items[0].status, 'skipped');
    assert.equal(Queue.getCurrentItem(q).videoId, 'vid00001');

    const s1 = Queue.getQueueSummary(q);
    assert.equal(s1.eligible, 2);
    assert.equal(s1.skipped, 1);
    assert.equal(s1.currentNum, 1);
    assert.equal(s1.remaining, 2);

    const step1 = Queue.advanceQueue(q, 'done');
    assert.equal(step1.finished, false);
    assert.equal(step1.nextItem.videoId, 'vid00002');
    assert.equal(Queue.getQueueSummary(step1.queue).currentNum, 2);

    const step2 = Queue.advanceQueue(step1.queue, 'skipped', 'Editor disabled');
    assert.equal(step2.finished, true);
    assert.equal(step2.queue.active, false);
    assert.equal(step2.nextItem, null);
  });

  it('expires stale queues after 24 hours', () => {
    const q = Queue.createQueue([{ videoId: 'vid00001', title: 'Long', durationSec: 600 }], 1000);
    assert.equal(Queue.isQueueExpired(q, 1000 + 3600 * 1000), false);
    assert.equal(Queue.isQueueExpired(q, 1000 + 25 * 3600 * 1000), true);
  });

  it('appends additional pages with deduplication and preserves progress', () => {
    const page1 = Queue.createQueue([
      { videoId: 'vid00001', title: 'One', durationSec: 600 },
      { videoId: 'vid00002', title: 'Two', durationSec: 700 },
    ], 1000);
    const afterDone = Queue.advanceQueue(page1, 'done').queue;

    const res = Queue.appendToQueue(afterDone, [
      { videoId: 'vid00002', title: 'Two duplicate', durationSec: 700 },
      { videoId: 'short999', title: 'Short', durationSec: 120 },
      { videoId: 'vid00003', title: 'Three', durationSec: 900 },
    ], 2000);

    assert.equal(res.addedEligible, 1);
    assert.equal(res.skippedShort, 1);
    assert.equal(res.duplicates, 1);
    assert.equal(res.queue.items.length, 4);
    assert.equal(res.queue.items[0].status, 'done');
    assert.equal(Queue.getCurrentItem(res.queue).videoId, 'vid00002');
    assert.equal(Queue.getQueueSummary(res.queue).remaining, 2);
  });

  describe('on the page of a queued video', () => {
    const three = () => Queue.createQueue(['vid00001', 'vid00002', 'vid00003'].map((videoId) => ({ videoId, title: videoId, durationSec: 600 })), 1000);
    const statuses = (q) => q.items.map((it) => it.status);

    it('makes that video the current one, and changes nothing when it already is', () => {
      const q = three();
      const synced = Queue.syncQueueToVideo(q, 'vid00002');
      assert.deepEqual(statuses(synced), ['pending', 'current', 'pending']);
      assert.equal(Queue.getCurrentItem(synced).videoId, 'vid00002');
      assert.deepEqual(statuses(q), ['current', 'pending', 'pending'], 'the stored queue was changed in place');

      assert.equal(Queue.syncQueueToVideo(synced, 'vid00002'), synced);
      assert.equal(Queue.syncQueueToVideo(q, 'notqueued'), q);
      const back = Queue.syncQueueToVideo(Queue.advanceQueue(q, 'done').queue, 'vid00001');
      assert.equal(Queue.syncQueueToVideo(back, 'vid00001'), back);
    });

    it('counts a finished video the user went back to', () => {
      let q = Queue.advanceQueue(three(), 'done').queue;
      q = Queue.syncQueueToVideo(q, 'vid00001');
      assert.deepEqual(statuses(q), ['done', 'pending', 'pending']);
      const sum = Queue.getQueueSummary(q);
      assert.equal(sum.currentNum, 1);
      assert.equal(sum.eligible, 3);
      assert.equal(Queue.advanceQueue(q, 'done').nextItem.videoId, 'vid00002');
    });
  });

  it('keeps the content list launcher closed until opened and closed once dismissed, on each page by itself', () => {
    const gate = Queue.createLauncherGate();
    assert.equal(gate.isOpen(), false);

    gate.open();
    assert.equal(gate.isOpen(), true);
    // A fresh page load (a new gate) starts closed, even while another gate is open.
    assert.equal(Queue.createLauncherGate().isOpen(), false);

    gate.close();
    assert.equal(gate.isOpen(), false);
  });
});
