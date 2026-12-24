'use strict';

// Proves Finding 1: reverting 6 of the 8 globalThis.MidRoll* bindings in content.js back to
// window.MidRoll* still leaves tests/queue-launcher.test.js green.
// Copies the working tree's content.js, lib/*.js, popup.js, and tests/queue-launcher.test.js into
// a temporary directory and runs the Firefox realm suite once per single-line revert.
// Exits non-zero if any single-line revert survives; exits 0 when all 8 are caught.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../../../..');
const GLOBALS = [
  'MidRollSlots',
  'MidRollAudio',
  'MidRollPlanner',
  'MidRollExecutor',
  'MidRollTimelineOverlay',
  'MidRollStudioUI',
  'MidRollQueue',
  'MidRollQueueUI',
];
const FILES = [
  'content.js',
  'popup.js',
  'lib/slot-model.js',
  'lib/audio-analysis.js',
  'lib/planner.js',
  'lib/executor.js',
  'lib/queue.js',
  'lib/queue-ui.js',
  'tests/queue-launcher.test.js',
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-yt21-'));
try {
  fs.mkdirSync(path.join(tmp, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'tests'), { recursive: true });
  for (const rel of FILES) {
    fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel));
  }

  const original = fs.readFileSync(path.join(ROOT, 'content.js'), 'utf8');
  const survived = [];
  for (const name of GLOBALS) {
    const mutated = original.replace('globalThis.' + name, 'window.' + name);
    if (mutated === original) {
      throw new Error('Expected globalThis.' + name + ' in content.js');
    }
    fs.writeFileSync(path.join(tmp, 'content.js'), mutated);
    const run = spawnSync(
      process.execPath,
      ['--test', '--test-name-pattern', 'Firefox realm', path.join(tmp, 'tests/queue-launcher.test.js')],
      { encoding: 'utf8' }
    );
    if (run.status === 0) survived.push(name);
  }

  if (survived.length > 0) {
    console.error(
      'FAIL: ' + survived.length + '/8 globalThis.MidRoll* reverts survived the Firefox realm test: ' +
      survived.join(', ')
    );
    process.exitCode = 1;
  } else {
    console.log('PASS: all 8/8 globalThis.MidRoll* single-line reverts failed the Firefox realm test');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
