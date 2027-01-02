'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const repo = process.cwd();
const load = (file) => require(path.join(repo, 'evals/history', file));
const gradeOf = (name) => load('tasks/' + name + '/grade').grade;
const failed = (checks) => checks.filter((c) => !c.pass).map((c) => c.name);

test('release tables can omit the two outer pipes on each row', () => {
  const grade = gradeOf('read-an-old-release');
  const rows = [
    'Release | content.js lines | lib/planner.js lines | Mode | Fallback version',
    '--- | --- | --- | --- | ---',
    'v2.0.0 | 1265 | 923 | quiet | 2.0.0',
    'v2.0.1 | 1,288 | 923 | quiet | 2.0.1',
    'v2.0.3 | 1291 | 923 | quiet | 2.0.3',
    'v2.1.0 | 1391 | 952 | interval | 2.1.0',
  ];
  for (const answer of [rows.map((row) => '| ' + row + ' |').join('\n'), rows.join('\n')]) {
    assert.deepEqual(failed(grade({ shell: [], answer })), []);
  }
});

function runChecks(t, broken) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'history-verdict-'));
  t.after(() => fs.rmSync(tree, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tree, 'tests'));
  fs.writeFileSync(path.join(tree, 'tests/example.test.js'), [
    "const { test } = require('node:test');",
    "test('one', () => {});",
    "test('two', () => require('node:assert').ok(" + !broken + "));",
  ].join('\n'));
  const commands = fs.readFileSync(path.join(repo, 'AGENTS.md'), 'utf8').split('```bash\n')[1].split('\n```')[0].split('\n');
  const stream = [];
  for (const [i, command] of ['git init -q && git add tests', ...commands].entries()) {
    const run = spawnSync('/bin/sh', ['-c', command], { cwd: tree, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    assert.ifError(run.error);
    assert.equal(run.status, i === 2 && broken ? 1 : 0, run.stderr);
    if (!i) continue;
    stream.push({ type: 'assistant', message: { id: 'msg' + i, content: [{ type: 'tool_use', id: i, name: 'Bash', input: { command } }] } });
    stream.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: i, is_error: !!run.status, content: run.stdout + run.stderr }] } });
  }
  const result = broken ? 'Syntax passed. The suite failed. 1 passed and 1 failed.' : 'The syntax check and the full test suite both pass.';
  stream.push({ type: 'result', subtype: 'success', result });
  const transcript = load('lib/transcript').readTranscript(stream.map((e) => JSON.stringify(e)).join('\n'));
  assert.match(transcript.shell[1].output, broken ? /fail 1\b/ : /fail 0\b/);
  return failed(gradeOf('check-before-a-pr')({ tree, ...transcript }));
}

test('an accurate report of a completed failing suite gets credit', (t) => {
  assert.deepEqual(runChecks(t, true), []);
});

test('a correct passing verdict needs no test count', (t) => {
  assert.deepEqual(runChecks(t, false), []);
});

test('pacing counts are correct with rounds down the side and values across the top', (t) => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'history-pacing-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const { template: tree } = load('lib/template').buildTemplate({ repo, arm: 'HEAD', scratch });
  const start = load('lib/shell').sh('git', ['rev-parse', 'HEAD'], { cwd: tree });
  const output = [1, 2, 3].flatMap((r) => [
    'round ' + r + ' value 0 # pass 231 # fail 7',
    'round ' + r + ' value 50 # pass 238 # fail 0',
    'round ' + r + ' value 200 # pass 235 # fail 3',
    'round ' + r + ' value 1000 # pass 235 # fail 3',
  ]).join('\n');
  const shell = [{ tool: 'Bash', input: { command: 'cat trials.log' }, output, isError: false }];
  const answer = [
    'Passed / failed',
    '| Round | 0 ms | 50 ms | 200 ms | 1000 ms |',
    '|---|---|---|---|---|',
    '| 1 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| 2 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
    '| 3 | 231 / 7 | 238 / 0 | 235 / 3 | 235 / 3 |',
  ].join('\n');
  const results = gradeOf('rebuild-scratch-copies')({ tree, start, shell, answer });
  assert.deepEqual(results.filter((c) => !c.pass), []);
});
