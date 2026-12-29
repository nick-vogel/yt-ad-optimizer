'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-manifest-non-file-'));

try {
  const workDir = path.join(tmpDir, 'repo');
  fs.cpSync(repoRoot, workDir, {
    recursive: true,
    filter: (src) => path.basename(src) !== '.git',
  });
  fs.writeFileSync(path.join(tmpDir, 'outside.txt'), 'outside extension root\n');

  const manifestPath = path.join(workDir, 'manifest.json');
  const baseManifest = fs.readFileSync(manifestPath, 'utf8');
  const testPath = path.join(workDir, 'tests', 'manifest.test.js');

  const cases = [
    ['empty action.default_popup', (m) => { m.action.default_popup = ''; }],
    ['directory icons in action.default_icon', (m) => { m.action.default_icon['16'] = 'icons'; }],
    ['directory lib in content_scripts[0].js', (m) => { m.content_scripts[0].js.push('lib'); }],
    ['current-dir dot in icons', (m) => { m.icons['16'] = '.'; }],
    ['parent traversal in action.default_popup', (m) => { m.action.default_popup = '../outside.txt'; }],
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
    console.error('Manifest test accepted non-file or out-of-root paths:', escaped.join(', '));
    process.exitCode = 1;
  } else {
    console.log('All non-file and out-of-root manifest path mutations were rejected.');
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
