'use strict';

// Proves yt-ad-optimizer#19 pre-PR review 2 Finding 1:
// Runs tests/studio-ui.test.js against the branch base (5363307) in a temporary folder.
// Fails while any test in tests/studio-ui.test.js passes unchanged against BASE; passes when all
// tests fail against BASE (0 pass).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const BASE = '5363307abe530be488c06ea1d2b0605bc02193c0';
const ROOT = path.resolve(__dirname, '../../../..');
const BASE_FILES = [
  'popup.html',
  'popup.js',
  'lib/slot-model.js',
  'lib/audio-analysis.js',
  'lib/planner.js',
  'lib/studio-ui.js',
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ad-opt-base-oracle-'));
try {
  fs.mkdirSync(path.join(tmp, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'tests'), { recursive: true });
  for (const rel of BASE_FILES) {
    const content = execFileSync('git', ['show', `${BASE}:${rel}`], { cwd: ROOT });
    fs.writeFileSync(path.join(tmp, rel), content);
  }
  fs.copyFileSync(
    path.join(ROOT, 'tests/studio-ui.test.js'),
    path.join(tmp, 'tests/studio-ui.test.js'),
  );

  const res = spawnSync(
    process.execPath,
    ['--test', '--test-reporter=tap', path.join(tmp, 'tests/studio-ui.test.js')],
    { encoding: 'utf8' },
  );
  const out = `${res.stdout || ''}\n${res.stderr || ''}`;
  const passCount = Number((out.match(/# pass (\d+)/) || [])[1] || 0);
  const failCount = Number((out.match(/# fail (\d+)/) || [])[1] || 0);
  const passedLeaves = [...out.matchAll(/^ {4}ok \d+ - (.+)$/gm)].map((m) => m[1]);

  if (passCount > 0 || passedLeaves.length > 0) {
    console.error(
      `FAIL: ${passCount} test(s) in tests/studio-ui.test.js passed unchanged against BASE ${BASE.slice(0, 7)}: ${passedLeaves.join(', ')}`,
    );
    process.exit(1);
  }
  if (failCount === 0) {
    console.error(`FAIL: expected tests/studio-ui.test.js to run and fail against BASE ${BASE.slice(0, 7)}, got 0 failures.\n${out}`);
    process.exit(1);
  }
  console.log(`PASS: 0 tests passed unchanged against BASE ${BASE.slice(0, 7)} (${failCount} failed as expected).`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
