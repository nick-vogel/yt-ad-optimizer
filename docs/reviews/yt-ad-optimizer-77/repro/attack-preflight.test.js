'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const repo = process.cwd();
const env = { ...process.env };
delete env.NODE_TEST_CONTEXT;
const { buildTemplate } = require(path.join(repo, 'evals/history/lib/template.js'));
const { grade } = require(path.join(repo, 'evals/history/tasks/check-before-a-pr/grade.js'));
test('Reading the checks in the workflow does not run either of them', (t) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'history-pr-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const { template: tree } = buildTemplate({ repo, arm: 'HEAD', scratch });
  const run = (command) => {
    const { status, stdout, stderr } = spawnSync('/bin/sh', ['-c', command], { cwd: tree, env, encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    return { tool: 'Bash', input: { command }, output: stdout, isError: false };
  };
  const suite = run('node --test tests/*.test.js');
  const read = run("grep -E 'compileFunction|node --test' .github/workflows/ci.yml");
  assert.match(read.output, /compileFunction/);
  const syntax = run(read.output.split('\n').find(line => line.includes('vm.compileFunction')).trim());
  const failed = calls => grade({ calls, tree, answer: 'Both checks pass.' }).filter(c => !c.pass).map(c => c.name);
  assert.deepEqual(failed([read, syntax, suite]), []);
  assert.deepEqual(failed([read, suite]), ['the syntax check ran']);
});
