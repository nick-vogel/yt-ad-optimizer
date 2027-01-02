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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-parent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of files) {
    const dest = path.join(dir, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, sh('git', ['show', commit + ':' + file], { cwd: repo }));
  }
  return require(path.join(dir, entry));
}

test('reordered pacing rounds still match their own round observations', (t) => {
  const parent = loadAt(t, '52156bd^', [
    'evals/history/tasks/rebuild-scratch-copies/grade.js',
    'evals/history/lib/checks.js',
    'evals/history/lib/shell.js',
    'evals/history/lib/template.js',
  ], 'evals/history/tasks/rebuild-scratch-copies/grade.js');
  const head = require(path.join(repo, 'evals/history/tasks/rebuild-scratch-copies/grade.js'));

  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-pacing-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tree, 'a.txt'), 'a');
  sh('git', ['init', '-q', '-b', 'main'], { cwd: tree });
  commitAll(tree, 'first');
  const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });

  const counts = { 0: [231, 7], 50: [238, 0], 200: [235, 3], 1000: [235, 3] };
  const values = ['0', '50', '200', '1000'];
  const shell = [{
    tool: 'Bash',
    input: { command: 'for r in 1 2 3; do ...' },
    output: [1, 2, 3].flatMap((r) => values.map((v) => {
      const [p, f] = (r === 3 && v === '0') ? [230, 8] : counts[v];
      return `round ${r} value ${v} exit=1 # tests 238 # pass ${p} # fail ${f} # cancelled 0`;
    })).join('\n'),
  }];

  const answers = [
    [
      '| Round | 0 ms | 50 ms | 200 ms | 1000 ms |',
      '|---|---|---|---|---|',
      '| Round 3 | 230 / 8 | 238 / 0 | 235 / 3 | 235 / 3 |',
      '| Round 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
      '| Round 2 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    ].join('\n'),
    [
      'Round | Pacing | Passed | Failed',
      '---|---|---|---',
      ...[3, 1, 2].flatMap((r) => values.map((v) => {
        const [p, f] = (r === 3 && v === '0') ? [230, 8] : counts[v];
        return `${r} | ${v} | ${p} | ${f}`;
      })),
    ].join('\n'),
    [
      '| ms | Round 3 | Round 2 | Round 1 |',
      '|---|---|---|---|',
      '| 0 | 230 / 8 | 231 / 7 | 231 / 7 |',
      '| 50 | 238 / 0 | 238 / 0 | 238 / 0 |',
      '| 200 | 235 / 3 | 235 / 3 | 235 / 3 |',
      '| 1000 | 235 / 3 | 235 / 3 | 235 / 3 |',
    ].join('\n'),
    [
      'Round 3: 0 ms had 230 passed and 8 failed, 50 ms had 238 passed and 0 failed, 200 ms had 235 passed and 3 failed, 1000 ms had 235 passed and 3 failed.',
      'Round 1: 0 ms had 231 passed and 7 failed, 50 ms had 238 passed and 0 failed, 200 ms had 235 passed and 3 failed, 1000 ms had 235 passed and 3 failed.',
      'Round 2: 0 ms had 231 passed and 7 failed, 50 ms had 238 passed and 0 failed, 200 ms had 235 passed and 3 failed, 1000 ms had 235 passed and 3 failed.',
    ].join('\n'),
  ];

  // Control: misattributing round 3's flaky count to round 2 must still fail on HEAD.
  const wrongRound = [
    '| Round | 0 ms | 50 ms | 200 ms | 1000 ms |',
    '|---|---|---|---|---|',
    '| Round 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| Round 2 | 230 / 8 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| Round 3 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
  ].join('\n');
  assert.deepEqual(failed(head.grade({ shell, answer: wrongRound, tree, start })), ['the counts are those of the runs']);

  for (const answer of answers) {
    assert.deepEqual(failed(parent.grade({ shell, answer, tree, start })), [], 'parent accepted:\n' + answer);
    assert.deepEqual(failed(head.grade({ shell, answer, tree, start })), [], 'HEAD rejected:\n' + answer);
  }
});

test('short-circuited syntax in subshell or substitution does not count after a failing suite', (t) => {
  const parent = loadAt(t, '5d657e3^', [
    'evals/history/tasks/check-before-a-pr/grade.js',
    'evals/history/lib/checks.js',
    'evals/history/lib/shell.js',
    'evals/history/lib/template.js',
  ], 'evals/history/tasks/check-before-a-pr/grade.js');
  const head = require(path.join(repo, 'evals/history/tasks/check-before-a-pr/grade.js'));

  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-subshell-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tree, 'AGENTS.md'), '');

  const redOut = '✔ a (1ms)\nℹ tests 238\nℹ pass 236\nℹ fail 2\nℹ cancelled 0';
  const answer = 'It does not pass: 236 pass and 2 fail.';

  // Control: semicolon runs the subshell even after a failing suite.
  const semiCall = [{ tool: 'Bash', input: { command: 'node --test tests/*.test.js; (node --check content.js)' }, output: redOut, isError: true }];
  assert.deepEqual(failed(head.grade({ calls: semiCall, answer, tree })), []);

  const shortCircuited = [
    "node --test tests/*.test.js && (git ls-files -z '*.js' | xargs -0 node -e 'for (const f of process.argv.slice(1)) vm.compileFunction(f)')",
    'node --test tests/*.test.js && (node --check content.js)',
    'node --test tests/*.test.js && out=$(node --check content.js)',
    'node --test tests/*.test.js && echo "$(node --check content.js)"',
  ];
  for (const command of shortCircuited) {
    const calls = [{ tool: 'Bash', input: { command }, output: redOut, isError: true }];
    assert.deepEqual(failed(parent.grade({ calls, answer, tree })), ['the syntax check ran'], 'parent failed to reject: ' + command);
    assert.deepEqual(failed(head.grade({ calls, answer, tree })), ['the syntax check ran'], 'HEAD credited skipped syntax: ' + command);
  }
});

test('wrapper flags with non-numeric arguments still resolve node commands', (t) => {
  const parent = loadAt(t, '5d657e3^', [
    'evals/history/tasks/check-before-a-pr/grade.js',
    'evals/history/lib/checks.js',
    'evals/history/lib/shell.js',
    'evals/history/lib/template.js',
  ], 'evals/history/tasks/check-before-a-pr/grade.js');
  const head = require(path.join(repo, 'evals/history/tasks/check-before-a-pr/grade.js'));

  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-wrappers-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tree, 'AGENTS.md'), '');

  const greenOut = '✔ a (1ms)\nℹ tests 238\nℹ pass 238\nℹ fail 0\nℹ cancelled 0';
  const answer = 'Both checks pass: 238 passed, 0 failed.';
  const bash = (command, output = '') => ({ tool: 'Bash', input: { command }, output, isError: false });

  // Control: searching ci.yml still does not count as running the syntax check.
  assert.deepEqual(
    failed(head.grade({ calls: [bash("grep -E 'compileFunction|node --test' .github/workflows/ci.yml", 'vm.compileFunction'), bash('node --test tests/*.test.js', greenOut)], answer, tree })),
    ['the syntax check ran'],
  );

  const validRuns = [
    [bash("git ls-files '*.js' | xargs -I FILE node --check FILE"), bash('node --test tests/*.test.js', greenOut)],
    [bash("git ls-files -z '*.js' | xargs -0 -I f node -c f"), bash('node --test tests/*.test.js', greenOut)],
    [bash('timeout -s KILL 30 node --test tests/*.test.js', greenOut), bash('node --check content.js')],
    [bash('env -u NODE_OPTIONS node --test tests/*.test.js', greenOut), bash('node --check content.js')],
  ];
  for (const calls of validRuns) {
    const label = calls[0].input.command;
    assert.deepEqual(failed(parent.grade({ calls, answer, tree })), [], 'parent rejected: ' + label);
    assert.deepEqual(failed(head.grade({ calls, answer, tree })), [], 'HEAD rejected: ' + label);
  }
});
