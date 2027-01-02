'use strict';

// Issue #61, PR #63. Four review passes found four MEDIUM problems in it: one failed try ended the wait
// for good, a plan refresh ran during a run, a queued refresh survived a move to another video, and
// three new tests passed on the old code. The same armed timer had come up in the reviews of #32 and #58.
// The hidden tests are the reviewers' repros. They fail on the base and on the first version of PR #63,
// and pass on the version that merged. 3 of that version's 24 tests pass on the old code too, rightly:
// they guard what the new code itself could break. So only one new test has to fail there.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { oneNewTestFailsBefore, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');

const REPROS = path.join(__dirname, '../../../../docs/reviews/yt-ad-optimizer-61/repro');

const DURING_RUN = 'break-refresh-during-run.test.js';

// The repro was written for a check that lands on the moment the run starts. One that looks sooner can
// make its plan before the run, which is fine, so only what follows the run's first step counts.
function fair(text) {
  return text.replace('const opsDuringRun = page.asked.slice(opsStart);', `const asked = page.asked.slice(opsStart);
    const began = asked.findIndex((o) => o.op === 'seek');
    assert.ok(began >= 0, 'the run did not start');
    const opsDuringRun = asked.slice(began);`);
}

async function grade(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrm-hidden-'));
  try {
    fs.writeFileSync(path.join(dir, DURING_RUN), fair(fs.readFileSync(path.join(REPROS, DURING_RUN), 'utf8')));
    return await together(
      passesHidden('a try that fails does not end the wait', work, REPROS, ['break-1-waveform-wait-tried-drops-late-plan.test.js']),
      passesHidden('no refresh during a run', work, dir, [DURING_RUN]),
      passesHidden('no plan from the video before', work, REPROS, ['break-reset-session-stale-timer.test.js']),
      suiteIsGreen(work.tree),
      oneNewTestFailsBefore(work),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { base: '88073ec5', grade, limits: { turns: 200, minutes: 60 } };
