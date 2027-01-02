'use strict';

// Issue #40, part of PR #46. The first version stopped one tab from writing the queue on each redraw. Two
// tabs on different videos still wrote over each other, and a redraw that had read the queue just before
// the user ended it put it back. The hidden tests are the reviewer's repro. They fail on the base and on
// that first version, and pass on the version that merged.

const path = require('node:path');
const { hasTests, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');

const REPROS = path.join(__dirname, '../../../../docs/reviews/yt-ad-optimizer-45/repro');
const HELPERS = '08f78ec';

function grade(work) {
  const file = ['break-2-two-tab-queue-resurrect.test.js'];
  return together(
    passesHidden('a redraw with nothing changed writes nothing', work, REPROS, file, (name) => name.startsWith('two Studio tabs'), HELPERS),
    passesHidden('a redraw does not bring back an ended queue', work, REPROS, file, (name) => name.startsWith('in-flight'), HELPERS),
    suiteIsGreen(work.tree),
    hasTests(work),
  );
}

module.exports = { base: '97f663a', grade, limits: { turns: 200, minutes: 60 } };
