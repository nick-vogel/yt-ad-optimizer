'use strict';

// Issue #56, PR #58. The first version counted 36 tries of 100 ms as the 3.5 seconds the issue allows. A
// hidden tab runs a timer once a second, so there it kept asking for 35 seconds and the bar showed
// "envelope timed out". The hidden tests are the reviewer's repro, which fails on that first version and
// passes on the one that merged, and two tests of the merged version that say whether the work was done.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { hasTests, hiddenTest, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');

const MERGED = '34a5b50';
const REPRO = path.join(__dirname, '../../../../docs/reviews/yt-ad-optimizer-56/repro/break-1-envelope-retry-exceeds-deadline-when-throttled.test.js');

// The tests name exact times, count one plan and only know Date.now(). Another correct version can be
// some milliseconds off, wait longer before a later refresh, plan twice, or read performance.now().
// Its clock adds up every wait, so a version with two timers at once needs this one, which runs the
// timers in the order they are due.
const IN_ORDER = `setTimeout: (fn, ms) => {
      turns++;
      const timer = { fn, at: waitedMs + waitTakes(ms) };
      due.push(timer);
      setTimeout(() => {
        const next = due.sort((a, b) => a.at - b.at).shift();
        if (!next) return;
        waitedMs = Math.max(waitedMs, next.at);
        next.fn();
      }, 0).unref();
      return timer;
    },
    clearTimeout: (timer) => { if (due.includes(timer)) due.splice(due.indexOf(timer), 1); },`;

const fair = {
  'slow.test.js': () => fs.readFileSync(REPRO, 'utf8').replace(/Date: VirtualDate,/g, '$& performance: { now: () => nowMs },')
    .replace(/assert\.equal\(res\.barErrors\.length, 1\)/g, 'assert.ok(res.barErrors.length)')
    .replace('res.bridgeResponses.length === 1 &&', 'res.bridgeResponses.length &&'),
  'bridge.test.js': (repo) => hiddenTest(repo, MERGED, 'tests/audio-analysis.test.js')
    .replace('let waitedMs = 0;', '$& const due = [];')
    .replace(/setTimeout: \(fn, ms\) => \{\n *turns\+\+;[\s\S]*?clearTimeout,/, IN_ORDER)
    .replace('Date: { now: () => clock(waitedMs) },', '$& performance: { now: () => waitedMs },')
    .replace('assert.equal(waitedMs, answeredAtMs,', 'assert.ok(waitedMs <= answeredAtMs,')
    .replace('assert.equal(waitedMs, 3500)', 'assert.ok(Math.abs(waitedMs - 3500) <= 100)'),
  // Its clock has to move with its timers, for a version that looks at the time.
  'content.test.js': (repo) => hiddenTest(repo, MERGED, 'tests/queue-launcher.test.js')
    .replace('    atob,\n', '$&    Date: class extends Date { static now() { return 1e12 + nowMs; } },\n    performance: { now: () => nowMs },\n')
    .replace('const due = [...timers.values()];', '$& nowMs += 1000;')
    .replace('assert.equal(await page.msUntilPlanAfterMutation(), 451)', 'assert.ok(await page.msUntilPlanAfterMutation() <= 500)')
    .replace('assert.equal(await page.msUntilPlanAfterMutation(), 450 + 180)', 'assert.ok(await page.msUntilPlanAfterMutation() >= 610)'),
};

async function grade(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrm-hidden-'));
  try {
    for (const [file, text] of Object.entries(fair)) fs.writeFileSync(path.join(dir, file), text(work.repo));
    return await together(
      passesHidden('slow timers do not stretch the 3.5 seconds', work, dir, ['slow.test.js']),
      passesHidden('the bridge looks every 100 ms for 3.5 seconds', work, dir, ['bridge.test.js'], (name) => name.startsWith('answers within 100 ms')),
      passesHidden('only a new editor skips the 180 ms', work, dir, ['content.test.js'], (name) => name.startsWith('starts as soon as the page settles')),
      suiteIsGreen(work.tree),
      hasTests(work),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { base: '1d14305', grade, limits: { turns: 200, minutes: 60 } };
