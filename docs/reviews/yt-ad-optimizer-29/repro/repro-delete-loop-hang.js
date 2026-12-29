'use strict';

// Proves Finding 1: test 6 in tests/executor.test.js uses an inline fake Studio without
// MAX_SNAPSHOT_READS, so a loop bug in runDeletions (re-clicking Delete after confirmation
// timeout) or in waitForConfirmation hangs the test process past the 5 s test timeout.
//
// Exits non-zero while test 6 hangs; exits 0 once all four loop mutations fail fast and exit
// by themselves.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../../../..');
const TIMEOUT_MS = 6500;

function runMutation(name, mutateExecutor) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-yt29-'));
  try {
    fs.mkdirSync(path.join(tmp, 'lib'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'tests'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'lib/slot-model.js'), path.join(tmp, 'lib/slot-model.js'));
    fs.copyFileSync(path.join(ROOT, 'tests/executor.test.js'), path.join(tmp, 'tests/executor.test.js'));

    const orig = fs.readFileSync(path.join(ROOT, 'lib/executor.js'), 'utf8');
    const mutated = mutateExecutor(orig);
    if (mutated === orig) {
      throw new Error('Mutation did not match lib/executor.js: ' + name);
    }
    fs.writeFileSync(path.join(tmp, 'lib/executor.js'), mutated);

    const t0 = Date.now();
    const res = spawnSync(
      process.execPath,
      ['--test', '--test-isolation=none', path.join(tmp, 'tests/executor.test.js')],
      { timeout: TIMEOUT_MS, killSignal: 'SIGKILL', encoding: 'utf8' }
    );
    const elapsedMs = Date.now() - t0;
    const timedOut = res.error && res.error.code === 'ETIMEDOUT';
    const output = (res.stdout || '') + (res.stderr || '');
    const trippedGuard = output.includes('executor is looping');
    const ok = !timedOut && res.status !== 0 && res.signal === null && trippedGuard;
    return { name, ok, timedOut, status: res.status, signal: res.signal, elapsedMs, trippedGuard };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const CASES = [
  [
    'insert-reclick-on-confirm-timeout',
    (src) => src.replace(
      "            skipped++;\n            emitProgress({ skipped: skipped });\n            if (verify.snapshot) expectedRevision = verify.snapshot.revision;\n            if (i + 1 < items.length) {\n              pause('Confirmation ' + reason + ' at ' + Slots.formatMs(targetMs, true));\n            }\n            continue;",
      '            i--;\n            continue;'
    ),
  ],
  [
    'insert-missed-rebaseline-on-resume',
    (src) => src.replace(
      'expectedRevision = resumedSnap.revision;',
      '/* missed re-baseline */'
    ),
  ],
  [
    'delete-reclick-on-confirm-timeout',
    (src) => src.replace(
      "            logFn('  ' + Slots.formatMs(liveSlot.timeMs, true) + ' unconfirmed (' + reason + ')', 'warn');\n            skipped++;\n            emitProgress({ skipped: skipped });\n            if (i + 1 < items.length) {\n              pause('Delete confirmation ' + reason + ' at ' + Slots.formatMs(liveSlot.timeMs, true));\n            }\n            continue;",
      '            i--;\n            continue;'
    ),
  ],
  [
    'waitForConfirmation-infinite-poll',
    (src) => src
      .replace('while (nowFn() <= deadline)', 'while (true)')
      .replace('if (remaining <= 0) break;', '/* no break */'),
  ],
];

let failed = 0;
for (const [name, fn] of CASES) {
  const r = runMutation(name, fn);
  const verdict = r.ok ? 'PASS' : 'FAIL';
  console.log(
    `${verdict} ${r.name}: status=${r.status} signal=${r.signal} timedOut=${r.timedOut} guard=${r.trippedGuard} elapsed=${r.elapsedMs}ms`
  );
  if (!r.ok) failed++;
}

process.exit(failed > 0 ? 1 : 0);
