'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const Planner = require(path.join(ROOT, 'lib/planner.js'));

test('buildIntervalPlan start-slot allowance still respects another existing slot closer than intervalMs', () => {
  const plan = Planner.buildPlan({
    durationMs: 600000,
    slots: [
      { timeMs: 45, type: 'manual', quality: 'good' },
      { timeMs: 119970, type: 'auto', quality: 'good' },
    ],
    revision: 'r1',
  }, null, {
    strategy: 'interval',
    intervalSec: 60,
    startSec: 60,
    avoidExisting: true,
  });

  assert.equal(
    plan.additions.some((a) => a.timeMs === 60000),
    false,
    '01:00 is 59.97s from the existing auto slot at 01:59.97 and must be skipped when avoidExisting is on'
  );
});
