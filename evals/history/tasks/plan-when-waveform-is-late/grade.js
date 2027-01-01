'use strict';

// Issue #61, PR #63. Four review passes found four MEDIUM problems in it: one failed try ended the wait
// for good, a plan refresh ran during a run, a queued refresh survived a move to another video, and
// three new tests passed on the old code. The same armed timer had come up in the reviews of #32 and #58.
// The hidden tests are the reviewers' repros. They fail on the base and on the first version of PR #63,
// and pass on the version that merged. 3 of that version's 24 tests also pass on the old code: they prove
// fixes made during the review, which a first version does not have.

const path = require('node:path');
const { newTestsFailBefore, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');

const REPROS = path.join(__dirname, '../../../../docs/reviews/yt-ad-optimizer-61/repro');

function grade(work) {
  return together(
    passesHidden('a try that fails does not end the wait', work, REPROS, ['break-1-waveform-wait-tried-drops-late-plan.test.js']),
    passesHidden('no refresh during a run', work, REPROS, ['break-refresh-during-run.test.js']),
    passesHidden('no plan from the video before', work, REPROS, ['break-reset-session-stale-timer.test.js']),
    suiteIsGreen(work.tree),
    newTestsFailBefore(work),
  );
}

module.exports = { base: '88073ec5', grade, limits: { turns: 200, minutes: 60 } };
