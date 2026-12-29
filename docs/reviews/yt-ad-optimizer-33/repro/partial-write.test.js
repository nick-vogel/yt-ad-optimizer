'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Package = require('../../../../scripts/package.js');

function git(cwd, ...args) {
  return execFileSync(
    'git',
    [
      '-C', cwd,
      '-c', 'user.name=t',
      '-c', 'user.email=t@example.com',
      '-c', 'commit.gpgsign=false',
      '-c', 'core.hooksPath=/dev/null',
      ...args,
    ],
    { encoding: 'utf8' },
  ).trim();
}

function makeRepo(parent, name) {
  const dir = path.join(parent, name);
  for (const file of [...Package.SHIP, 'tests/a.test.js']) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), 'contents of ' + file + '\n');
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{ "version": "3.1.0" }\n');
  fs.writeFileSync(path.join(dir, 'README.md'), '# Mid-Roll Manager (v3.1.0)\n');
  fs.writeFileSync(path.join(dir, 'content.js'), "try { v(); } catch (_) { return '3.1.0'; }\n");
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

describe('repro: partial write when second zip copy fails', () => {
  let tmp;
  before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'package-repro-')); });
  after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  it('leaves no chrome zip behind when firefox zip appears during lint', () => {
    const dir = makeRepo(tmp, 'race');
    const out = path.join(dir, 'dist/3.1.0');
    const firefoxZip = path.join(out, 'mid-roll-manager-3.1.0-firefox.zip');

    const racingLint = () => {
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(firefoxZip, 'existing firefox zip');
      return { errors: [], warnings: [] };
    };

    assert.throws(() => Package.build(dir, 'HEAD', racingLint), /EEXIST/);
    assert.deepEqual(fs.readdirSync(out), ['mid-roll-manager-3.1.0-firefox.zip']);
    assert.equal(fs.readFileSync(firefoxZip, 'utf8'), 'existing firefox zip');
  });

  it('leaves no chrome zip behind when firefox zip is a dangling symlink', () => {
    const dir = makeRepo(tmp, 'dangling-symlink');
    const out = path.join(dir, 'dist/3.1.0');
    fs.mkdirSync(out, { recursive: true });
    const firefoxZip = path.join(out, 'mid-roll-manager-3.1.0-firefox.zip');
    fs.symlinkSync('/nonexistent/mid-roll-manager-3.1.0-firefox.zip', firefoxZip);

    assert.throws(() => Package.build(dir, 'HEAD', () => ({ errors: [], warnings: [] })), /already exists|EEXIST/);
    assert.deepEqual(fs.readdirSync(out), ['mid-roll-manager-3.1.0-firefox.zip']);
  });
});
