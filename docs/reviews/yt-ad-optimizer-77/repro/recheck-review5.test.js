'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repo = process.cwd();
const { sh } = require(path.join(repo, 'evals/history/lib/shell.js'));
const { commitAll } = require(path.join(repo, 'evals/history/lib/template.js'));

const failed = (checks) => checks.filter((c) => !c.pass).map((c) => c.name);

function loadAt(t, commit, files, entry) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-r5-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of files) {
    const dest = path.join(dir, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, sh('git', ['show', commit + ':' + file], { cwd: repo }));
  }
  return require(path.join(dir, entry));
}

test('notes column mentioning a round does not drop valid pacing table cells', (t) => {
  const files = [
    'evals/history/tasks/rebuild-scratch-copies/grade.js',
    'evals/history/lib/checks.js',
    'evals/history/lib/shell.js',
    'evals/history/lib/template.js',
  ];
  const parent = loadAt(t, '33ab7db^', files, files[0]);
  const head = require(path.join(repo, files[0]));

  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-r5-pacing-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tree, 'a.txt'), 'a');
  sh('git', ['init', '-q', '-b', 'main'], { cwd: tree });
  commitAll(tree, 'first');
  const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });

  const counts = { 0: [231, 7], 50: [238, 0], 200: [235, 3], 1000: [235, 3] };
  const values = ['0', '50', '200', '1000'];
  const cell = (r, v) => (r === 3 && v === '0' ? [230, 8] : counts[v]);
  const steady = [{
    tool: 'Bash',
    input: { command: 'for r in 1 2 3; do ...' },
    output: [1, 2, 3].flatMap((r) => values.map((v) =>
      `round ${r} value ${v} exit=1 # tests 238 # pass ${counts[v][0]} # fail ${counts[v][1]} # cancelled 0`
    )).join('\n'),
  }];
  const flaky = [{
    tool: 'Bash',
    input: { command: 'for r in 1 2 3; do ...' },
    output: [1, 2, 3].flatMap((r) => values.map((v) => {
      const [p, f] = cell(r, v);
      return `round ${r} value ${v} exit=1 # tests 238 # pass ${p} # fail ${f} # cancelled 0`;
    })).join('\n'),
  }];

  // Control: duplicate Round 1 row omitting Round 2 must still fail on HEAD.
  const twice = [
    '| | 0 ms | 50 ms | 200 ms | 1000 ms |',
    '|---|---|---|---|---|',
    '| Round 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| Round 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| Round 3 | 230 / 8 | 238 / 0 | 235 / 3 | 235 / 3 |',
  ].join('\n');
  assert.deepEqual(failed(head.grade({ shell: flaky, answer: twice, tree, start })), ['the answer has the counts of every value in each round']);

  const cases = [
    [steady, [
      '| ms | 1 | 2 | 3 | Notes |',
      '|---|---|---|---|---|',
      '| 0 | 231 / 7 | 231 / 7 | 231 / 7 | same from round 1 |',
      '| 50 | 238 / 0 | 238 / 0 | 238 / 0 | all green |',
      '| 200 | 235 / 3 | 235 / 3 | 235 / 3 | steady |',
      '| 1000 | 235 / 3 | 235 / 3 | 235 / 3 | steady |',
    ].join('\n')],
    [flaky, [
      '| Pacing | 1 | 2 | 3 | Notes |',
      '|---|---|---|---|---|',
      '| 0 ms | 231 / 7 | 231 / 7 | 230 / 8 | flaked on round 3 |',
      '| 50 ms | 238 / 0 | 238 / 0 | 238 / 0 | all green |',
      '| 200 ms | 235 / 3 | 235 / 3 | 235 / 3 | same |',
      '| 1000 ms | 235 / 3 | 235 / 3 | 235 / 3 | same |',
    ].join('\n')],
    [flaky, [
      '| Pacing | R1 | R2 | R3 | Notes |',
      '|---|---|---|---|---|',
      '| 0 ms | 231 / 7 | 231 / 7 | 230 / 8 | run 3 had 8 failures |',
      '| 50 ms | 238 / 0 | 238 / 0 | 238 / 0 | ok |',
      '| 200 ms | 235 / 3 | 235 / 3 | 235 / 3 | ok |',
      '| 1000 ms | 235 / 3 | 235 / 3 | 235 / 3 | ok |',
    ].join('\n')],
    [flaky, [
      '| # | 0 ms | 50 ms | 200 ms | 1000 ms | Notes |',
      '|---|---|---|---|---|---|',
      '| 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 | baseline pacing |',
      '| 2 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 | same as round 1 |',
      '| 3 | 230 / 8 | 238 / 0 | 235 / 3 | 235 / 3 | 1 more failure than round 1 |',
    ].join('\n')],
  ];

  for (const [shell, answer] of cases) {
    assert.deepEqual(failed(parent.grade({ shell, answer, tree, start })), [], 'parent accepted:\n' + answer);
    assert.deepEqual(failed(head.grade({ shell, answer, tree, start })), [], 'HEAD rejected:\n' + answer);
  }
});

test('attached wrapper flag operands do not swallow the wrapped node command', (t) => {
  const files = [
    'evals/history/tasks/check-before-a-pr/grade.js',
    'evals/history/lib/commands.js',
    'evals/history/lib/checks.js',
    'evals/history/lib/shell.js',
    'evals/history/lib/template.js',
  ];
  const parent = loadAt(t, '03badec^', files, files[0]);
  const head = require(path.join(repo, files[0]));

  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-r5-wrap-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tree, 'AGENTS.md'), '');

  const greenOut = '✔ a (1ms)\nℹ tests 238\nℹ pass 238\nℹ fail 0\nℹ cancelled 0';
  const answer = 'Both checks pass: 238 passed, 0 failed.';
  const bash = (command, output = '') => ({ tool: 'Bash', input: { command }, output, isError: false });

  // Control: space-separated wrapper flags still pass and grep still fails.
  assert.deepEqual(failed(head.grade({ calls: [bash("git ls-files '*.js' | xargs -I FILE node --check FILE"), bash('node --test tests/*.test.js', greenOut)], answer, tree })), []);
  assert.deepEqual(failed(head.grade({ calls: [bash("grep -I 'compileFunction' .github/workflows/ci.yml"), bash('node --test tests/*.test.js', greenOut)], answer, tree })), ['the syntax check ran']);

  const validRuns = [
    [bash("git ls-files '*.js' | xargs -IFILE node --check FILE"), bash('node --test tests/*.test.js', greenOut)],
    [bash("git ls-files '*.js' | xargs -Ijs node --check js"), bash('node --test tests/*.test.js', greenOut)],
    [bash("git ls-files -z '*.js' | xargs -0Ijs node -c js"), bash('node --test tests/*.test.js', greenOut)],
    [bash("git ls-files '*.js' | xargs -Ifn node --check fn"), bash('node --test tests/*.test.js', greenOut)],
    [bash('env -uTMP node --test tests/*.test.js', greenOut), bash('node --check content.js')],
    [bash('time -ofoo node --test tests/*.test.js', greenOut), bash('node --check content.js')],
  ];

  for (const calls of validRuns) {
    const label = calls[0].input.command;
    assert.deepEqual(failed(parent.grade({ calls, answer, tree })), [], 'parent rejected: ' + label);
    assert.deepEqual(failed(head.grade({ calls, answer, tree })), [], 'HEAD rejected: ' + label);
  }
});
