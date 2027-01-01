'use strict';

// Proves that deleting a manifest-referenced file on disk (uncommitted rm in a git checkout,
// or missing file in a non-git archive checkout) passes HEAD's tests/manifest.test.js and
// tests/package.test.js, whereas BASE (71a72f3) tests/manifest.test.js caught both.
//
// Run from repo root:
//   node docs/reviews/yt-ad-optimizer-70/repro/break-1-manifest-missing-on-disk-and-nogit.js
//
// Exits 1 while the gap exists (HEAD passes when icons/icon48.png is deleted on disk),
// and exits 0 once the suite rejects missing manifest files on disk in both modes.

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-manifest-disk-'));

try {
  // 1. Git checkout with an uncommitted deletion of icons/icon48.png on disk.
  const gitCopy = path.join(tmp, 'git-copy');
  execFileSync('git', ['clone', '-q', ROOT, gitCopy]);
  execFileSync('git', ['-C', gitCopy, 'checkout', '-q', 'HEAD']);
  for (const rel of ['tests/manifest.test.js', 'tests/package.test.js']) {
    fs.copyFileSync(path.join(ROOT, rel), path.join(gitCopy, rel));
  }
  fs.rmSync(path.join(gitCopy, 'icons', 'icon48.png'));

  const gitRun = spawnSync(
    process.execPath,
    ['--test', path.join(gitCopy, 'tests', 'manifest.test.js'), path.join(gitCopy, 'tests', 'package.test.js')],
    { encoding: 'utf8' }
  );

  // 2. Non-git source tree (e.g. git archive) with icons/icon48.png missing on disk.
  const nogitCopy = path.join(tmp, 'nogit-copy');
  fs.cpSync(gitCopy, nogitCopy, { recursive: true, filter: (src) => path.basename(src) !== '.git' });

  const nogitRun = spawnSync(
    process.execPath,
    ['--test', path.join(nogitCopy, 'tests', 'manifest.test.js'), path.join(nogitCopy, 'tests', 'package.test.js')],
    { encoding: 'utf8' }
  );

  const missedGit = gitRun.status === 0;
  const missedNogit = nogitRun.status === 0;

  console.log('uncommitted rm icons/icon48.png (git checkout):', missedGit ? 'MISSED (tests passed)' : 'CAUGHT (tests failed)');
  console.log('missing icons/icon48.png (non-git checkout):   ', missedNogit ? 'MISSED (tests passed)' : 'CAUGHT (tests failed)');

  if (missedGit || missedNogit) {
    process.exitCode = 1;
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
