'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

test('Only one concurrent run can claim a label before its first row', async (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'history-labels-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const run = async (id) => {
    const command = path.join(out, id);
    fs.writeFileSync(command, `#!/bin/sh
if [ "$1" = auth ]; then
  echo '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","subscriptionType":"max"}'
  exit 0
fi
cat >/dev/null
echo '{"type":"system","subtype":"init","apiKeySource":"none"}'
sleep 2
echo '{"type":"result","subtype":"success","result":"${id}"}'
`, { mode: 0o755 });
    try {
      await exec(process.execPath, ['evals/history/run.js', '--agent', command, '--task', 'check-before-a-pr', '--out', out, '--arm', 'HEAD', '--trials', '1'], { timeout: 30000 });
      return 0;
    } catch (error) {
      assert.match(error.stderr, /label|holds a run|already exists/);
      return error.code;
    }
  };
  const codes = await Promise.all([run('first'), run('second')]);
  const rows = fs.readFileSync(path.join(out, 'run/rows.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const stream = fs.readFileSync(path.join(out, 'run/check-before-a-pr-1.jsonl'), 'utf8');
  assert.match(stream, /"result":"(first|second)"/);
  assert.deepEqual([codes.sort(), rows.map(r => [r.task, r.trial])], [[0, 2], [['check-before-a-pr', 1]]]);
});
