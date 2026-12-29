'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-manifest-version-name-'));

try {
  const workDir = path.join(tmpDir, 'repo');
  fs.cpSync(repoRoot, workDir, {
    recursive: true,
    filter: (src) => path.basename(src) !== '.git',
  });

  const manifestPath = path.join(workDir, 'manifest.json');
  const baseManifest = fs.readFileSync(manifestPath, 'utf8');
  const testPath = path.join(workDir, 'tests', 'manifest.test.js');

  const cases = [
    ['leading zero in version (2.04.0)', (m) => { m.version = '2.04.0'; }],
    ['version segment above 65535 (1.0.65536)', (m) => { m.version = '1.0.65536'; }],
    ['all-zero version (0.0.0)', (m) => { m.version = '0.0.0'; }],
    ['whitespace-only name', (m) => { m.name = '   '; }],
    ['non-string name', (m) => { m.name = 123; }],
  ];

  const escaped = [];
  for (const [label, mutate] of cases) {
    const manifest = JSON.parse(baseManifest);
    mutate(manifest);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    const result = spawnSync(process.execPath, ['--test', testPath], { encoding: 'utf8' });
    if (result.status === 0) {
      escaped.push(label);
    }
  }

  if (escaped.length > 0) {
    console.error('Manifest test accepted store-rejected version or invalid name:', escaped.join(', '));
    process.exitCode = 1;
  } else {
    console.log('All invalid version and name mutations were rejected.');
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
