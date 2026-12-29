'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Package = require('../../../../scripts/package.js');

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' }).trim();
}

function makeRepo(parent) {
  const dir = path.join(parent, 'repo');
  for (const file of Package.SHIP) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), 'contents of ' + file + '\n');
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{ "version": "3.1.0" }\n');
  fs.writeFileSync(path.join(dir, 'README.md'), '# Mid-Roll Manager (v3.1.0)\n');
  fs.writeFileSync(path.join(dir, 'content.js'), "try { v(); } catch (_) { return '3.1.0'; }\n");
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'c');
  return dir;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-runlinter-'));
const origPath = process.env.PATH;

try {
  const repo = makeRepo(tmp);
  const fakebin = path.join(tmp, 'fakebin');
  fs.mkdirSync(fakebin);
  const npxPath = path.join(fakebin, 'npx');
  process.env.PATH = fakebin + path.delimiter + origPath;

  const cases = [
    {
      name: 'stdout-only failure with empty stderr',
      script: '#!/bin/sh\necho "lint failed on stdout"\nexit 2\n',
      expect: /the add-on linter did not run.*lint failed on stdout/,
    },
    {
      name: 'signal termination with empty stdout and stderr',
      script: '#!/bin/sh\nkill -9 $$\n',
      expect: /the add-on linter did not run.*SIGKILL/,
    },
    {
      name: 'valid non-report JSON output',
      script: '#!/bin/sh\necho "{}"\nexit 1\n',
      expect: /the add-on linter did not run/,
    },
  ];

  const failures = [];
  for (const c of cases) {
    fs.writeFileSync(npxPath, c.script, { mode: 0o755 });
    let caught = null;
    try {
      Package.build(repo, 'HEAD');
    } catch (error) {
      caught = error;
    }
    assert.equal(fs.existsSync(path.join(repo, 'dist')), false, c.name + ': dist must not be written');
    if (!caught || !c.expect.test(caught.message)) {
      failures.push(c.name + ': got ' + JSON.stringify(caught ? caught.message : 'no error'));
    }
  }

  if (failures.length) {
    console.error('FAIL:\n' + failures.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('PASS: all 3 runLinter failure modes surfaced actionable errors without writing zips');
  }
} finally {
  process.env.PATH = origPath;
  fs.rmSync(tmp, { recursive: true, force: true });
}
