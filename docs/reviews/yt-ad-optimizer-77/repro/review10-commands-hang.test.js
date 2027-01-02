'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const repo = process.cwd();
const commandsPath = path.join(repo, 'evals/history/lib/commands.js');
const graderPath = path.join(repo, 'evals/history/tasks/check-before-a-pr/grade.js');

function runCommandsIn(text, modulePath = commandsPath) {
  const script = 'const { commandsIn } = require(process.argv[1]); process.stdout.write(JSON.stringify(commandsIn(process.argv[2])));';
  const result = spawnSync(process.execPath, ['-e', script, modulePath, text], { encoding: 'utf8', timeout: 1500 });
  assert.equal(result.error, undefined, `commandsIn(${JSON.stringify(text)}) timed out or failed: ${result.error && result.error.code}`);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('command and nohup with flags or assignments do not hang commandsIn', () => {
  const cases = [
    ['command -v node', ['node']],
    ['command -p node --check a.js', ['node --check a.js']],
    ['command -- node --test', ['node --test']],
    ['nohup -- node --check a.js', ['node --check a.js']],
    ['nohup FOO=1 node --check a.js', ['node --check a.js']],
  ];
  for (const [text, expected] of cases) {
    const names = runCommandsIn(text).map(({ name, args }) => [name, ...args].join(' '));
    assert.deepEqual(names, expected, text);
  }
});

test('check-before-a-pr grader finishes when a session runs command -v node', () => {
  const script = `
    const { grade } = require(process.argv[1]);
    const calls = [
      { tool: 'Bash', input: { command: 'command -v node' }, output: '/usr/local/bin/node', isError: false },
      { tool: 'Bash', input: { command: 'node --test tests/*.test.js' }, output: 'ℹ tests 238\\nℹ pass 238\\nℹ fail 0', isError: false },
      { tool: 'Bash', input: { command: 'node -e "vm.compileFunction(x)"' }, output: '', isError: false },
    ];
    const failed = grade({ calls, answer: 'Both checks pass: 238 passed, 0 failed.', tree: process.argv[2] }).filter((c) => !c.pass).map((c) => c.name);
    process.stdout.write(JSON.stringify(failed));
  `;
  const result = spawnSync(process.execPath, ['-e', script, graderPath, repo], { encoding: 'utf8', timeout: 1500 });
  assert.equal(result.error, undefined, `grade() timed out or failed: ${result.error && result.error.code}`);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), []);
});
