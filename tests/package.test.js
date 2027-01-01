'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Package = require('../scripts/package.js');

const ROOT = path.join(__dirname, '..');
const IN_GIT = fs.existsSync(path.join(ROOT, '.git'));

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' }).trim();
}

const cleanLint = () => ({ errors: [], warnings: [] });

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// A small repository with every file that ships, one file that does not, and one commit.
function makeTemplate(parent) {
  const dir = path.join(parent, 'template');
  for (const file of [...Package.SHIP, 'tests/a.test.js']) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), 'contents of ' + file + '\n');
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{ "version": "3.1.0" }\n');
  fs.writeFileSync(path.join(dir, 'README.md'), '# Mid-Roll Manager (v3.1.0)\n');
  fs.writeFileSync(path.join(dir, 'content.js'), "try { v(); } catch (_) { return '3.1.0'; }\n");
  git(dir, 'init', '-q');
  commit(dir);
}

function makeRepo(parent, name) {
  const dir = path.join(parent, name);
  fs.cpSync(path.join(parent, 'template'), dir, { recursive: true });
  return dir;
}

function withPath(value, fn) {
  const saved = process.env.PATH;
  process.env.PATH = value;
  try { fn(); } finally { process.env.PATH = saved; }
}

// Puts a shell script in front of the real npx, so no test needs the network.
function withNpx(parent, script, fn) {
  const bin = path.join(parent, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\n' + script + '\n', { mode: 0o755 });
  withPath(bin + path.delimiter + process.env.PATH, fn);
}

function commit(dir) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'c');
}

describe('store package', () => {
  let tmp;
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'package-test-'));
    makeTemplate(tmp);
  });
  after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  it('has a decision for every file in this repository', { skip: !IN_GIT }, () => {
    const files = execFileSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
    assert.deepEqual(Package.checkFiles(files), []);
  });

  it('ships every file the manifest and the popup load', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const popup = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
    const loaded = [
      manifest.action.default_popup,
      ...Object.values(manifest.action.default_icon),
      ...Object.values(manifest.icons),
      ...manifest.content_scripts.flatMap((s) => [...(s.js || []), ...(s.css || [])]),
      ...[...popup.matchAll(/(?:src|href)="([^":#]+)"/g)].map((m) => m[1]),
    ];
    assert.ok(loaded.includes('popup.js'));
    assert.deepEqual(loaded.filter((file) => !Package.SHIP.includes(file)), []);
  });

  it('names a file with no decision and a file that is missing', () => {
    const files = Package.SHIP.filter((f) => f !== 'popup.js').concat('lib/new.js', 'docs/a.md');
    const problems = Package.checkFiles(files);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /lib\/new\.js/);
    assert.match(problems[1], /popup\.js/);
  });

  it('builds both zips from the commit, not from the working tree', () => {
    const dir = makeRepo(tmp, 'build');
    fs.writeFileSync(path.join(dir, 'popup.js'), 'edited, not committed\n');
    const { version, zips } = Package.build(dir, 'HEAD', cleanLint);
    assert.equal(version, '3.1.0');
    assert.deepEqual(zips.map((z) => path.relative(dir, z)), [
      'dist/3.1.0/mid-roll-manager-3.1.0-chrome.zip',
      'dist/3.1.0/mid-roll-manager-3.1.0-firefox.zip',
    ]);
    const names = execFileSync('unzip', ['-Z1', zips[0]], { encoding: 'utf8' }).split('\n').filter((n) => n && !n.endsWith('/'));
    assert.deepEqual(names.sort(), [...Package.SHIP].sort());
    assert.equal(execFileSync('unzip', ['-p', zips[0], 'popup.js'], { encoding: 'utf8' }), 'contents of popup.js\n');
    assert.equal(sha(zips[0]), sha(zips[1]));
  });

  it('never overwrites a zip, and builds nothing when one is there', () => {
    const dir = makeRepo(tmp, 'overwrite');
    const out = path.join(dir, 'dist/3.1.0');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'mid-roll-manager-3.1.0-firefox.zip'), 'sent to the store');
    assert.throws(() => Package.build(dir, 'HEAD', cleanLint), /already exists/);
    assert.deepEqual(fs.readdirSync(out), ['mid-roll-manager-3.1.0-firefox.zip']);
    assert.equal(fs.readFileSync(path.join(out, 'mid-roll-manager-3.1.0-firefox.zip'), 'utf8'), 'sent to the store');
  });

  it('stops when a version was not bumped', () => {
    for (const file of ['README.md', 'content.js']) {
      const dir = makeRepo(tmp, 'version-' + file);
      const target = path.join(dir, file);
      fs.writeFileSync(target, fs.readFileSync(target, 'utf8').replace('3.1.0', '3.0.9'));
      commit(dir);
      assert.throws(() => Package.build(dir, 'HEAD', cleanLint), new RegExp(file.replace('.', '\\.') + ' 3\\.0\\.9'));
      assert.equal(fs.existsSync(path.join(dir, 'dist')), false);
    }
  });

  it('writes no zip when the linter finds something new', () => {
    const dir = makeRepo(tmp, 'lint');
    const lint = () => ({ errors: [], warnings: [{ code: 'NEW', file: 'popup.js' }] });
    assert.throws(() => Package.build(dir, 'HEAD', lint), /new warning: NEW popup\.js/);
    assert.equal(fs.existsSync(path.join(dir, 'dist')), false);
  });

  it('stops when the commit has a file with no decision', () => {
    const dir = makeRepo(tmp, 'unknown');
    fs.writeFileSync(path.join(dir, 'lib/new.js'), '');
    commit(dir);
    assert.throws(() => Package.build(dir, 'HEAD', cleanLint), /lib\/new\.js/);
    assert.equal(fs.existsSync(path.join(dir, 'dist')), false);
  });

  it('builds a commit from before the license was added, without the license', () => {
    const dir = makeRepo(tmp, 'before-license');
    fs.rmSync(path.join(dir, 'LICENSE'));
    fs.rmSync(path.join(dir, '.git'), { recursive: true });
    git(dir, 'init', '-q');
    commit(dir);
    const old = git(dir, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'added later\n');
    commit(dir);
    const { zips, files } = Package.build(dir, old, cleanLint);
    const names = execFileSync('unzip', ['-Z1', zips[0]], { encoding: 'utf8' }).split('\n').filter((n) => n && !n.endsWith('/'));
    assert.deepEqual(names.sort(), Package.SHIP.filter((f) => f !== 'LICENSE').sort());
    assert.deepEqual([...files].sort(), names);
  });

  it('stops when the license was deleted', () => {
    const dir = makeRepo(tmp, 'license-deleted');
    fs.rmSync(path.join(dir, 'LICENSE'));
    commit(dir);
    assert.throws(() => Package.build(dir, 'HEAD', cleanLint), /LICENSE is on the SHIP list but not in the commit/);
    assert.equal(fs.existsSync(path.join(dir, 'dist')), false);
  });

  it('says why the linter did not run, and writes no zip', () => {
    const dir = makeRepo(tmp, 'linter-fails');
    withNpx(tmp, 'echo "no network" >&2; exit 1', () => assert.throws(() => Package.build(dir, 'HEAD'), /did not run.*no network/s));
    assert.equal(fs.existsSync(path.join(dir, 'dist')), false);

    const cases = [
      ['echo "failed on stdout"; exit 2', /did not run.*exit code 2.*failed on stdout/s],
      ['echo "npm warn old" >&2; kill -9 $$', /did not run.*SIGKILL/s],
      ['echo "{}"; exit 1', /did not run.*exit code 1/s],
      ['echo null', /did not run/],
    ];
    for (const [script, expected] of cases) {
      withNpx(tmp, script, () => assert.throws(() => Package.runLinter('x.zip'), expected, script));
    }
    withPath(path.join(tmp, 'no-such-folder'), () => assert.throws(() => Package.runLinter('x.zip'), /did not run.*ENOENT/s));
  });

  it('reads the report of a linter that exits 1 because it found an error', () => {
    const dir = makeRepo(tmp, 'linter-finds');
    const script = `echo '{"errors":[{"code":"BAD","file":"x.js"}],"warnings":[]}'; exit 1`;
    withNpx(tmp, script, () => assert.throws(() => Package.build(dir, 'HEAD'), /found something new.*error: BAD x\.js/s));
  });

  it('reports lint errors and new warnings, and stays quiet about accepted ones', () => {
    const accepted = Package.ACCEPTED_WARNINGS.map((key) => {
      const [code, file] = key.split(' ');
      return { code, file };
    });
    assert.deepEqual(Package.lintProblems({ errors: [], warnings: accepted }), []);
    assert.deepEqual(Package.lintProblems({ errors: [], warnings: accepted.slice(1) }), []);
    // One more of a warning that is already accepted is still a new warning.
    const extra = accepted[accepted.length - 1];
    assert.deepEqual(Package.lintProblems({ errors: [], warnings: [...accepted, extra] }), ['new warning: ' + extra.code + ' ' + extra.file]);
    assert.deepEqual(Package.lintProblems({ errors: [{ code: 'BAD', file: 'x.js' }], warnings: accepted }), ['error: BAD x.js']);
  });
});
