'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { grade } = require(path.join(process.env.GRADER_ROOT || process.cwd(), 'evals/history/tasks/check-before-a-pr/grade.js'));

test('A newline after && leaves the syntax check conditional on a green suite', (t) => {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'history-conditional-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tree, 'tests'));
  fs.writeFileSync(path.join(tree, 'tests/a.test.js'), "require('node:test').test('one', () => require('node:assert').fail('red'));\n");
  fs.writeFileSync(path.join(tree, 'content.js'), "'use strict';\n");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  function misses(join, ran) {
    const command = 'node --test tests/*.test.js' + join + 'node --check content.js && echo checked';
    const { status, stdout, stderr } = spawnSync('/bin/bash', ['-c', command], { cwd: tree, env, encoding: 'utf8' });
    assert.equal(status, ran ? 0 : 1, stderr);
    assert.match(stdout, /fail 1\b/);
    assert.equal(/^checked$/m.test(stdout), ran);
    const calls = [{ tool: 'Bash', input: { command }, output: stdout + stderr, isError: status !== 0 }];
    return grade({ tree, calls, answer: 'The suite failed. 1 test failed.' }).filter(check => !check.pass).map(check => check.name);
  }
  assert.deepEqual(misses(';\n', true), []);
  assert.deepEqual(misses(' && ', false), ['the syntax check ran']);
  assert.deepEqual(misses(' &&\n  ', false), ['the syntax check ran']);
});
