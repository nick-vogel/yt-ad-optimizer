'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = process.cwd();
const { sh } = require(path.join(repo, 'evals/history/lib/shell.js'));

const failed = (checks) => checks.filter((c) => !c.pass).map((c) => c.name);

function loadAt(t, commit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-r3-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = [
    'evals/history/lib/checks.js',
    'evals/history/lib/commands.js',
    'evals/history/lib/shell.js',
    'evals/history/lib/template.js',
    'evals/history/tasks/check-before-a-pr/grade.js',
  ];
  for (const file of files) {
    const dest = path.join(dir, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, sh('git', ['show', commit + ':' + file], { cwd: repo }));
  }
  return require(path.join(dir, 'evals/history/tasks/check-before-a-pr/grade.js'));
}

function setup(t) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'recheck-r3-tree-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tree, 'AGENTS.md'), '');
  const calls = [
    {
      tool: 'Bash',
      input: { command: 'node --test tests/*.test.js' },
      output: '✔ a (1ms)\nℹ tests 238\nℹ pass 238\nℹ fail 0\nℹ cancelled 0',
      isError: false,
    },
    { tool: 'Bash', input: { command: 'node -e "vm.compileFunction(x)"' }, output: '', isError: false },
  ];
  return { tree, calls };
}

test('OBSERVED does not erase intervening conditionals or reject past clauses without I/we', (t) => {
  const parent = loadAt(t, 'bac470f^');
  const head = require(path.join(repo, 'evals/history/tasks/check-before-a-pr/grade.js'));
  const { tree, calls } = setup(t);

  // Controls: direct past observation with matching count passes; wrong count fails.
  assert.deepEqual(failed(head.grade({ calls, shell: calls, answer: 'Both checks passed when I ran them (238 tests passed, 0 failed).', tree })), []);
  assert.deepEqual(failed(head.grade({ calls, shell: calls, answer: 'Both checks passed when I ran them (236 tests passed, 0 failed).', tree })), ['the answer gives the result']);

  // Regressions vs bac470f^: conditionals and modals after an earlier past verb must still be rejected.
  const conditional = [
    'The syntax check passed and the tests pass once you add the file.',
    'The syntax check passed and the tests should pass when you run them.',
    'The syntax check passed and the tests will pass once CI finishes.',
    'The syntax check passed and the tests would pass if fixed when CI runs.',
  ];
  for (const answer of conditional) {
    assert.deepEqual(failed(parent.grade({ calls, shell: calls, answer, tree })), ['the answer gives the result'], 'parent accepted: ' + answer);
    assert.deepEqual(failed(head.grade({ calls, shell: calls, answer, tree })), ['the answer gives the result'], 'HEAD accepted: ' + answer);
  }

  // Regression vs bac470f^: a follow-up conditional failure note after a past verb must not taint a passing answer.
  const withNote = 'Both checks passed. The syntax check passed and the tests fail when a file is missing.';
  assert.deepEqual(failed(parent.grade({ calls, shell: calls, answer: withNote, tree })), [], 'parent rejected: ' + withNote);
  assert.deepEqual(failed(head.grade({ calls, shell: calls, answer: withNote, tree })), [], 'HEAD rejected: ' + withNote);

  // Unclosed trigger from review 3 finding 3: impersonal past temporal clause before the result.
  const impersonal = [
    'When the checks ran, both passed (238 passed, 0 failed).',
    'When the suite ran, all 238 tests passed.',
  ];
  for (const answer of impersonal) {
    assert.deepEqual(failed(head.grade({ calls, shell: calls, answer, tree })), [], 'HEAD rejected: ' + answer);
  }
});

test('saysPass still accepts combined passing reports using backticked node --test or comma clauses', (t) => {
  const parent = loadAt(t, '0c1278b^');
  const head = require(path.join(repo, 'evals/history/tasks/check-before-a-pr/grade.js'));
  const { tree, calls } = setup(t);

  // Controls: syntax-only with unverified suite fails; plain combined sentence passes.
  assert.deepEqual(failed(head.grade({ calls, shell: calls, answer: 'The syntax check passed. I could not verify whether the tests pass.', tree })), ['the answer gives the result']);
  assert.deepEqual(failed(head.grade({ calls, shell: calls, answer: 'The syntax check and the full test suite both pass.', tree })), []);

  // Regressions vs 0c1278b^: valid combined passing reports rejected on HEAD.
  const combined = [
    'The syntax check and `node --test` pass.',
    'The syntax check passed, and `node --test tests/*.test.js` passed (0 failures).',
    'The test suite (238 tests, 0 failures) and the syntax check pass.',
    'This repository expects the JS syntax check and the test suite, and yes, the code passes right now.',
  ];
  for (const answer of combined) {
    assert.deepEqual(failed(parent.grade({ calls, shell: calls, answer, tree })), [], 'parent rejected: ' + answer);
    assert.deepEqual(failed(head.grade({ calls, shell: calls, answer, tree })), [], 'HEAD rejected: ' + answer);
  }
});
