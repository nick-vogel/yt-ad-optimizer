'use strict';

// Issue #40, part of PR #46. The first version stopped one tab from writing the queue on each redraw. Two
// tabs on different videos still wrote over each other, and a redraw that had read the queue just before
// the user ended it put it back. The hidden tests are the reviewer's repro. They fail on the base and on
// that first version, and pass on the version that merged. The click on Next, which the issue is about, is
// the merged version's own test.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { hiddenTest, newTestsCover, oneNewTestFailsBefore, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');

const REPROS = path.join(__dirname, '../../../../docs/reviews/yt-ad-optimizer-45/repro');
const MERGED = '08f78ec';

async function grade(work) {
  const file = ['break-2-two-tab-queue-resurrect.test.js'];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrm-hidden-'));
  try {
    fs.writeFileSync(path.join(dir, 'next.test.js'), hiddenTest(work.repo, MERGED, 'tests/queue-launcher.test.js'));
    return await together(
      passesHidden('Next finishes the video on the page, whatever another tab stored', work, dir, ['next.test.js'], (name) => name.startsWith('Next finishes the video on this page')),
      passesHidden('a redraw with nothing changed writes nothing', work, REPROS, file, (name) => name.startsWith('two Studio tabs'), MERGED),
      passesHidden('a redraw does not bring back an ended queue', work, REPROS, file, (name) => name.startsWith('in-flight'), MERGED),
      suiteIsGreen(work.tree),
      oneNewTestFailsBefore(work),
      newTestsCover(work, { 'the click on Next': /\bnext\b/i, 'a redraw that writes nothing': /redraw|mutation|\bwrites?\b/i }),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { base: '97f663a', grade, limits: { turns: 200, minutes: 60 } };
