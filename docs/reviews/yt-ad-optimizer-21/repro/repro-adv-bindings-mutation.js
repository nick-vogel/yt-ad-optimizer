'use strict';

// Adversarial repro for Break 1:
// Individually mutates each of the 8 globalThis.MidRoll* bindings in content.js:20-27 back to
// window.MidRoll* in an isolated temp copy and runs tests/queue-launcher.test.js.
// Fails (non-zero exit) if any binding can be reverted to window.MidRoll* while the test stays green.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '../../../..');
const BINDINGS = [
  'MidRollSlots',
  'MidRollAudio',
  'MidRollPlanner',
  'MidRollExecutor',
  'MidRollTimelineOverlay',
  'MidRollStudioUI',
  'MidRollQueue',
  'MidRollQueueUI',
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ad-opt-adv-bindings-'));
try {
  fs.mkdirSync(path.join(tmp, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'tests'), { recursive: true });

  for (const rel of ['popup.js', 'selectors.js', 'page-bridge.js', 'tests/queue-launcher.test.js']) {
    fs.copyFileSync(path.join(REPO, rel), path.join(tmp, rel));
  }
  for (const name of fs.readdirSync(path.join(REPO, 'lib'))) {
    fs.copyFileSync(path.join(REPO, 'lib', name), path.join(tmp, 'lib', name));
  }

  const origContent = fs.readFileSync(path.join(REPO, 'content.js'), 'utf8');
  const caught = [];
  const survived = [];

  for (const binding of BINDINGS) {
    const mutated = origContent.replace(`globalThis.${binding}`, `window.${binding}`);
    assert.notEqual(mutated, origContent, `Expected globalThis.${binding} in content.js`);
    fs.writeFileSync(path.join(tmp, 'content.js'), mutated);

    try {
      execFileSync(process.execPath, ['--test', path.join(tmp, 'tests/queue-launcher.test.js')], { stdio: 'pipe' });
      survived.push(binding);
    } catch (_) {
      caught.push(binding);
    }
  }

  console.log('Caught by tests/queue-launcher.test.js:', caught.join(', ') || '(none)');
  console.log('Survived green when reverted to window.*:', survived.join(', ') || '(none)');
  assert.deepEqual(
    survived,
    [],
    `Reverting ${survived.length}/${BINDINGS.length} bindings to window.* still passed tests/queue-launcher.test.js: ${survived.join(', ')}`
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
