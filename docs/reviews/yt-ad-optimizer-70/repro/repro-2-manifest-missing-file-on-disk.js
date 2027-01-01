'use strict';

// Proves Finding 2: deleting a manifest-referenced file on disk (unstaged in git, or in a
// non-git export where IN_GIT is false) passes tests/manifest.test.js and tests/package.test.js
// at HEAD (7f4a169), whereas BASE (71a72f3) failed in both cases.
// Exits non-zero while either deletion goes unnoticed; exits 0 once both are caught.

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Package = require('../../../../scripts/package.js');

const ROOT = path.resolve(__dirname, '../../../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-manifest-'));

try {
  for (const file of [...Package.SHIP, 'scripts/package.js', 'tests/manifest.test.js', 'tests/package.test.js']) {
    const dest = path.join(tmp, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), dest);
  }

  execFileSync('git', ['-C', tmp, 'init', '-q']);
  execFileSync('git', [
    '-C', tmp,
    '-c', 'user.name=t',
    '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=/dev/null',
    'add', '-A',
  ]);
  execFileSync('git', [
    '-C', tmp,
    '-c', 'user.name=t',
    '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=/dev/null',
    'commit', '-q', '-m', 'init',
  ]);

  fs.unlinkSync(path.join(tmp, 'icons', 'icon16.png'));

  let missed = 0;
  for (const [label, dropGit] of [['unstaged rm in git checkout', false], ['missing file without .git', true]]) {
    if (dropGit) fs.rmSync(path.join(tmp, '.git'), { recursive: true, force: true });
    const run = spawnSync(process.execPath, ['--test', 'tests/manifest.test.js', 'tests/package.test.js'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    if (run.status === 0) {
      console.error('MISSED DELETION (tests passed):', label);
      missed++;
    } else {
      console.log('CAUGHT DELETION (tests failed):', label);
    }
  }

  if (missed > 0) {
    console.error(`${missed}/2 missing-manifest-file cases went unnoticed.`);
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
