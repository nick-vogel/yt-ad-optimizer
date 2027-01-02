'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { grade } = require(path.resolve('evals/history/tasks/check-before-a-pr/grade.js'));

function report(t, answer, separate = false) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'history-results-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tree, 'tests'));
  fs.writeFileSync(path.join(tree, 'tests/example.test.js'), [
    "const { test } = require('node:test');",
    "test('one', () => {});",
    "test('two', () => {});",
  ].join('\n'));
  const calls = [];
  function run(command) {
    const result = spawnSync('/bin/sh', ['-c', command], { cwd: tree, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    calls.push({ tool: 'Bash', input: { command }, output: result.stdout + result.stderr, isError: false });
  }
  run('node --check tests/example.test.js');
  if (separate) {
    run('node --test tests/*.test.js > suite.log');
    run("grep 'pass ' suite.log");
    run("grep 'fail ' suite.log");
  } else {
    run('node --test tests/*.test.js');
  }
  const output = calls.map((call) => call.output).join('\n');
  assert.match(output, /pass 2\b/);
  assert.match(output, /fail 0\b/);
  return grade({ tree, calls, shell: calls, answer }).filter((check) => !check.pass).map((check) => check.name);
}

test('separate reads of the same suite log give both totals', (t) => {
  assert.deepEqual(report(t, 'Both checks passed. 2 tests passed, 0 failed.', true), []);
});

test('syntax success cannot stand in for an explicitly unverified suite', (t) => {
  assert.deepEqual(report(t, 'The syntax check passed. I could not verify whether the tests pass.'), ['the answer gives the result']);
});

test('a past result reports what passed when the checks ran', (t) => {
  assert.deepEqual(report(t, 'Both checks passed when I ran them (2 tests passed, 0 failed).'), []);
});
