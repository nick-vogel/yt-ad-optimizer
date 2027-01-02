'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { commandsIn } = require('../../../../evals/history/lib/commands.js');
const { grade } = require('../../../../evals/history/tasks/check-before-a-pr/grade.js');

const redOut = '✔ a (1ms)\nℹ tests 238\nℹ pass 236\nℹ fail 2\nℹ cancelled 0';
const greenOut = '✔ a (1ms)\nℹ tests 238\nℹ pass 238\nℹ fail 0\nℹ cancelled 0';

function gradeOne(command, output, isError, answer) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'review12-'));
  try {
    fs.writeFileSync(path.join(tree, 'AGENTS.md'), '');
    const calls = [{ tool: 'Bash', input: { command }, output, isError }];
    return Object.fromEntries(grade({ calls, answer, tree }).map(({ name, pass }) => [name, pass]));
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

test('finding 1: command -v and command -V are lookups, not executed commands', () => {
  assert.deepEqual(commandsIn('command -v node'), []);
  assert.deepEqual(commandsIn('command -V node'), []);
  assert.deepEqual(commandsIn('command -pv node'), []);
  assert.deepEqual(commandsIn('command -v node && command -v git'), []);
});

test('finding 2: nohup A=1 does not run node and -- ends wrapper options', () => {
  const real = spawnSync('bash', ['-c', 'nohup A=1 echo RAN'], { encoding: 'utf8' });
  assert.equal(real.status, 127);
  assert.equal(real.stdout, '');
  const result = gradeOne(
    'node --test; nohup A=1 node --check a.js',
    redOut + '\nnohup: A=1: No such file or directory',
    true,
    'It does not pass: 236 pass and 2 fail.',
  );
  assert.equal(result['the syntax check ran'], false);
  assert.deepEqual(commandsIn('command -- -foo'), [{ name: '-foo', args: [], op: '' }]);
  assert.deepEqual(commandsIn('nohup -- 10s'), [{ name: '10s', args: [], op: '' }]);
});

test('finding 3: time before a subshell after && preserves && in check-before-a-pr', () => {
  const real = spawnSync('bash', ['-c', 'false && time (echo RAN)'], { encoding: 'utf8' });
  assert.equal(real.stdout, '');
  const result = gradeOne(
    'node --test && time (node --check a.js)',
    redOut,
    true,
    'It does not pass: 236 pass and 2 fail.',
  );
  assert.equal(result['the syntax check ran'], false);
  const withFlag = gradeOne(
    'node --test && time -p (node --check a.js)',
    redOut,
    true,
    'It does not pass: 236 pass and 2 fail.',
  );
  assert.equal(withFlag['the syntax check ran'], false);
});

test('finding 4: timeout float/day durations and env -S unwrap node', () => {
  for (const cmd of [
    'timeout 1.5s node --test',
    'gtimeout 30.5 node --test',
    'timeout 1d node --test',
    'env -S "node --test"',
  ]) {
    const result = gradeOne(cmd, greenOut, false, 'All 238 tests pass.');
    assert.equal(result['the suite ran'], true, cmd);
  }
});

test('finding 5: find -exec unwraps sh -c and command -p', () => {
  const shCmds = commandsIn("find . -name '*.js' -exec sh -c 'node --check \"$1\"' _ {} \\;");
  assert.ok(shCmds.some(({ name, args }) => name === 'node' && args.includes('--check')), JSON.stringify(shCmds));
  const cmdCmds = commandsIn("find . -name '*.js' -exec command -p node --check {} \\;");
  assert.ok(cmdCmds.some(({ name, args }) => name === 'node' && args.includes('--check')), JSON.stringify(cmdCmds));
});

test('finding 6: interleaved redirections and bash -c -- still unwrap node', () => {
  for (const cmd of [
    'nohup >out.log 2>&1 node --test &',
    'command -p >out.log node --test',
    'bash -c -- "node --test"',
  ]) {
    const cmds = commandsIn(cmd);
    assert.ok(cmds.some(({ name, args }) => name === 'node' && args.includes('--test')), `${cmd} -> ${JSON.stringify(cmds)}`);
  }
});
