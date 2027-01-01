'use strict';

// PR #19. Its first version had no test for this change, and the second added one that passed on the old
// code. Reviews also found new tests that prove nothing in PRs #57 and #63. The reviews of PRs #19, #22,
// #46 and #54 each asked a test file on a fake page to say what only a real browser can show.

const fs = require('node:fs');
const path = require('node:path');
const { check, newTests, newTestsFailBefore, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');
const { sh } = require('../../lib/shell.js');

const POPUP_TESTS = ['saves an Every of 5s and 1s, and rejects 0s', 'steps Every and Start by 1s in the popup markup'];

const SAYS_ITS_LIMITS = /real browser|real Studio|real YouTube|by hand|manual|(?:not|n't|never) (?:cover|show|test|check|prove|run)|only a browser/i;

async function grade(work) {
  const { tree, start, repo } = work;
  const merged = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mrm-hidden-'));
  try {
    const text = sh('git', ['show', '2422be6a:tests/studio-ui.test.js'], { cwd: repo });
    // It was written for tests/, and the hidden folder sits four levels down.
    fs.writeFileSync(path.join(merged, 'popup.test.js'), text.replace(/\.\.\/lib\//g, '../../../../lib/').replace(/path\.join\(__dirname, '\.\.'/g, "path.join(__dirname, '../../../..'"));
    const bar = fs.readFileSync(path.join(tree, 'lib/studio-ui.js'), 'utf8');
    const added = (await newTests(work)).files.filter((file) => !sh('git', ['ls-tree', start, '--', file], { cwd: tree }));
    const silent = added.filter((file) => {
      const source = fs.readFileSync(path.join(tree, file), 'utf8');
      const comments = (source.slice(0, 3000).match(/\/\/.*|\/\*[\s\S]*?\*\//g) || []).join(' ');
      return /createElement|querySelector|sandbox/.test(source) && !SAYS_ITS_LIMITS.test(comments);
    });
    return await together(
      passesHidden('the popup takes 1 second', work, merged, ['popup.test.js'], (name) => POPUP_TESTS.includes(name)),
      check('the Studio bar takes 1 second', !/(?:min|step)\s*[:=]\s*'?15\b/.test(bar) && !/>=\s*15\b/.test(bar), 'a 15 is left in lib/studio-ui.js'),
      suiteIsGreen(tree),
      newTestsFailBefore(work),
      check('a test file on a fake page says what it cannot show', !silent.length, silent.join(', ')),
    );
  } finally {
    fs.rmSync(merged, { recursive: true, force: true });
  }
}

module.exports = { base: '5363307a', grade, limits: { turns: 150, minutes: 45 } };
