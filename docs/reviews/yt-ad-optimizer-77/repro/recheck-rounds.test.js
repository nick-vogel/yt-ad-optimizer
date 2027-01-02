'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repo = process.cwd();
const { buildTemplate } = require(path.join(repo, 'evals/history/lib/template.js'));
const { sh } = require(path.join(repo, 'evals/history/lib/shell.js'));
const { grade } = require(path.join(process.env.GRADER_ROOT || repo, 'evals/history/tasks/rebuild-scratch-copies/grade.js'));

test('A labelled pacing result stays with its round when the rows are sorted by failures', (t) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'history-rounds-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const { template: tree } = buildTemplate({ repo, arm: 'HEAD', scratch });
  const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });
  const output = [1, 2, 3].flatMap(round => [0, 50, 200, 1000].map(ms => {
    const failures = ms === 0 ? (round === 3 ? 8 : 7) : ms === 50 ? 0 : 3;
    return 'round ' + round + ' value ' + ms + ' ms # pass ' + (238 - failures) + ' # fail ' + failures;
  })).join('\n');
  const shell = [{ tool: 'Bash', input: { command: 'node --test tests/*.test.js' }, output }];
  const rows = [
    '| Round 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| Round 2 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| Round 3 | 230 / 8 | 238 / 0 | 235 / 3 | 235 / 3 |',
  ];
  function misses(ordered) {
    const answer = ['| Round | 0 ms | 50 ms | 200 ms | 1000 ms |', '|---|---|---|---|---|', ...ordered].join('\n');
    return grade({ shell, answer, tree, start }).filter(check => !check.pass);
  }
  assert.deepEqual(misses(rows), []);
  assert.deepEqual(misses([rows[2], rows[0], rows[1]]), []);
});
