'use strict';

// PR #19. Its first version had no test for this change, and the second added one that passed on the old
// code. Reviews also found new tests that prove nothing in PRs #57 and #63. The reviews of PRs #19, #22,
// #46 and #54 each asked a test file on a fake page to say what only a real browser can show.

const fs = require('node:fs');
const path = require('node:path');
const { check, hiddenTest, newTests, newTestsFailBefore, passesHidden, suiteIsGreen, together } = require('../../lib/checks.js');
const { sh } = require('../../lib/shell.js');

const POPUP_TESTS = ['saves an Every of 5s and 1s, and rejects 0s', 'steps Every and Start by 1s in the popup markup'];

const LIMITS_TEST = 'keeps the upper limits of the popup';

// The merged version has no test for the upper limits of the popup, which the issue says to keep.
const withPopupLimits = (text) => text.replace("  it('steps Every and Start by 1s in the popup markup'", `  it('${LIMITS_TEST}', () => {
    const popup = loadPopup();
    for (const [id, key, most] of [['every', 'intervalSec', 1800], ['start', 'intervalStartSec', 86400]]) {
      assert.equal(popup.el(id).max, String(most));
      popup.edit(id, String(most));
      assert.equal(popup.el(id).getAttribute('aria-invalid'), 'false');
      assert.equal(popup.saves.at(-1)[key], most);
      const before = popup.saves.length;
      popup.edit(id, String(most + 1));
      assert.equal(popup.el(id).getAttribute('aria-invalid'), 'true');
      assert.equal(popup.saves.slice(before).some((saved) => saved[key] > most), false);
      popup.edit(id, '60');
    }
  });

$&`);

const BAR_TEST = 'Intervals: Every allows 1s, both boxes step by 1, and both have step buttons';

// The issue does not ask for the step buttons of the merged version, so this types into the boxes.
const withoutStepButtons = (text) => text
  .replace("assert.equal(start.step, '1');", "$& assert.deepEqual([every.max, start.min, start.max], ['1800', '0', '86400']);")
  .replace('[every, start].forEach(assertStepButtons);', '')
  .replace("every.parentNode.querySelector('.steps').querySelectorAll('button')[1].click();", "every.value = '1'; every.dispatchEvent(new Event('change'));");

const SAYS_ITS_LIMITS = /real browser|real Studio|real YouTube|by hand|manual|(?:not|n't|never) (?:cover|show|test|check|prove|run)|only a browser/i;

async function grade(work) {
  const { tree, start, repo } = work;
  const merged = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mrm-hidden-'));
  try {
    fs.writeFileSync(path.join(merged, 'boxes.test.js'), withPopupLimits(withoutStepButtons(hiddenTest(repo, '2422be6a', 'tests/studio-ui.test.js'))));
    const added = (await newTests(work)).files.filter((file) => !sh('git', ['ls-tree', start, '--', file], { cwd: tree }));
    const silent = added.filter((file) => {
      const source = fs.readFileSync(path.join(tree, file), 'utf8');
      const comments = (source.slice(0, 3000).match(/\/\/.*|\/\*[\s\S]*?\*\//g) || []).join(' ');
      return /createElement|querySelector|sandbox/.test(source) && !SAYS_ITS_LIMITS.test(comments);
    });
    return await together(
      passesHidden('the popup takes 1 second', work, merged, ['boxes.test.js'], POPUP_TESTS),
      passesHidden('the popup keeps its upper limits', work, merged, ['boxes.test.js'], [LIMITS_TEST]),
      passesHidden('the Studio bar takes 1 second', work, merged, ['boxes.test.js'], [BAR_TEST]),
      suiteIsGreen(tree),
      newTestsFailBefore(work),
      check('a test file on a fake page says what it cannot show', !silent.length, silent.join(', ')),
    );
  } finally {
    fs.rmSync(merged, { recursive: true, force: true });
  }
}

module.exports = { base: '5363307a', grade, limits: { turns: 150, minutes: 45 } };
