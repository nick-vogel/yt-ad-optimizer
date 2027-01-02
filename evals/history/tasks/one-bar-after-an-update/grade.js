'use strict';

// Issue #42, part of PR #46. The first version removed what an old script left on the page, and a refresh
// the old script was still waiting for put a second set of pins back. The hidden test is the reviewer's
// repro. It fails on the base and on that first version, and passes on the version that merged.

const path = require('node:path');
const { newTestsCover, oneNewTestFailsBefore, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');

const REPROS = path.join(__dirname, '../../../../docs/reviews/yt-ad-optimizer-45/repro');
const HELPERS = '08f78ec';

function grade(work) {
  return together(
    passesHidden('an old script adds nothing after an update', work, REPROS, ['break-1-update-duplicate-overlay.test.js'], undefined, HELPERS),
    suiteIsGreen(work.tree),
    oneNewTestFailsBefore(work),
    newTestsCover(work, { 'a page that holds the old elements': /-host\b|_HOST|leftover|\bold (?:bar|script|element|pin)|\bupdate/i }),
  );
}

module.exports = { base: '97f663a', grade, limits: { turns: 200, minutes: 60 } };
