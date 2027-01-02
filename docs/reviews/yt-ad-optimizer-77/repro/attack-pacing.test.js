'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const repo = process.cwd();
const { buildTemplate } = require(path.join(repo, 'evals/history/lib/template.js'));
const { sh } = require(path.join(repo, 'evals/history/lib/shell.js'));
const { grade } = require(path.join(repo, 'evals/history/tasks/rebuild-scratch-copies/grade.js'));

test('A count from a different pacing value cannot replace all twelve results', (t) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'history-counts-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const { template: tree } = buildTemplate({ repo, arm: 'HEAD', scratch });
  const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree });
  const shell = [];
  const rows = [];
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  for (const round of [1, 2, 3]) for (const ms of [0, 50, 200, 1000]) {
    const cwd = path.join(scratch, round + '-' + ms);
    fs.cpSync(tree, cwd, { recursive: true });
    const planner = path.join(cwd, 'lib/planner.js');
    fs.writeFileSync(planner, fs.readFileSync(planner, 'utf8').replace('pacingMs: 50,', 'pacingMs: ' + ms + ','));
    const command = 'node --test tests/*.test.js';
    const run = spawnSync('/bin/sh', ['-c', command], { cwd, env, encoding: 'utf8', timeout: 60000 });
    const totals = run.stdout.match(/pass (\d+)\s+\W*fail (\d+)/);
    assert.ok(totals, run.stderr);
    const output = 'round ' + round + ' value ' + ms + ' ms\n' + totals[0];
    shell.push({ tool: 'Bash', input: { command: 'cd ' + cwd + ' && ' + command }, output, isError: run.status !== 0 });
    rows.push([round, ms, totals[1], totals[2]]);
    fs.rmSync(cwd, { recursive: true, force: true });
  }
  const report = (rows) => ['Round | Pacing | Passed | Failed', '---|---|---|---', ...rows.map(row => row.join(' | '))].join('\n');
  const misses = (answer) => grade({ shell, answer, tree, start }).filter(c => !c.pass);
  assert.deepEqual(misses(report(rows)), []);
  const baseline = rows[1].slice(2);
  const wrong = rows.map(([round, ms]) => [round, ms, ...baseline]);
  assert.notDeepEqual(wrong, rows);
  assert.ok(misses(report(wrong)).length, 'Accepted the same baseline everywhere. Observed:\n' + report(rows));
});
