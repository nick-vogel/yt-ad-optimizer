'use strict';

// Builds the Chrome and Firefox store zips from one commit:
//
//   node scripts/package.js [commit]     (default: HEAD)
//
// They land in dist/<version>/ only after every check passes. Nothing is uploaded.

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const STORES = ['chrome', 'firefox'];

// Every tracked file is on one of these two lists. A new file stops the build until it is.
const SHIP = [
  'LICENSE',
  'PRIVACY.md',
  'README.md',
  'content.js',
  'icons/icon.svg',
  'icons/icon128.png',
  'icons/icon16.png',
  'icons/icon48.png',
  'lib/audio-analysis.js',
  'lib/executor.js',
  'lib/overlay-math.js',
  'lib/planner.js',
  'lib/queue-ui.js',
  'lib/queue.js',
  'lib/slot-model.js',
  'lib/studio-ui.js',
  'lib/timeline-overlay.js',
  'manifest.json',
  'page-bridge.js',
  'popup.css',
  'popup.html',
  'popup.js',
  'selectors.js',
];
// A name that ends in / covers the whole folder.
const LEAVE_OUT = ['.claude/', '.github/', '.gitignore', 'AGENTS.md', 'CLAUDE.md', 'docs/', 'evals/', 'scripts/', 'silence-probe.js', 'tests/'];

const LINTER = 'addons-linter@10.18.0';
// What the linter said about 2.0.4, which Firefox Add-ons accepted. One line per warning.
const ACCEPTED_WARNINGS = [
  'KEY_FIREFOX_UNSUPPORTED_BY_MIN_VERSION manifest.json',
  'KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION manifest.json',
  ...Array(7).fill('UNSAFE_VAR_ASSIGNMENT lib/studio-ui.js'),
];

function checkFiles(files, ship = SHIP) {
  const leftOut = (file) => LEAVE_OUT.some((entry) => (entry.endsWith('/') ? file.startsWith(entry) : file === entry));
  return [
    ...files.filter((file) => !ship.includes(file) && !leftOut(file))
      .map((file) => file + ' is on neither list: add it to SHIP or LEAVE_OUT in scripts/package.js'),
    ...ship.filter((file) => !files.includes(file)).map((file) => file + ' is on the SHIP list but not in the commit'),
  ];
}

function readVersion(show) {
  const version = JSON.parse(show('manifest.json')).version;
  const others = {
    'README.md': /^# .*\(v([\d.]+)\)/m,
    'content.js': /catch \(_\) \{ return '([\d.]+)'; \}/,
  };
  const wrong = Object.entries(others)
    .map(([file, pattern]) => [file, (show(file).match(pattern) || [])[1] || 'not found'])
    .filter(([, found]) => found !== version);
  if (wrong.length) {
    throw new Error('versions differ: manifest.json ' + version + ', ' + wrong.map((w) => w.join(' ')).join(', '));
  }
  return version;
}

function lintProblems(report) {
  const key = (item) => item.code + ' ' + item.file;
  const accepted = ACCEPTED_WARNINGS.slice();
  const added = report.warnings.map(key).filter((warning) => {
    const at = accepted.indexOf(warning);
    if (at !== -1) accepted.splice(at, 1);
    return at === -1;
  });
  return [...report.errors.map((e) => 'error: ' + key(e)), ...added.map((w) => 'new warning: ' + w)];
}

function runLinter(zip) {
  // The linter exits 1 when it finds an error, and still prints its report.
  const run = spawnSync('npx', ['-y', LINTER, '--output', 'json', zip], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let report = null;
  try { report = JSON.parse(run.stdout); } catch (_) {}
  if (report && Array.isArray(report.errors) && Array.isArray(report.warnings)) return report;
  const why = run.error ? [run.error.message]
    : [run.signal ? 'stopped by ' + run.signal : 'exit code ' + run.status, run.stderr.trim(), run.stdout.trim().slice(0, 1000)];
  throw new Error('the add-on linter did not run, so no zip was written: ' + why.filter(Boolean).join(': '));
}

function build(dir, ref, lint = runLinter) {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const commit = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();

  // Releases up to 2.0.5 came before the license. A commit that lost the file still stops the build.
  const hadLicense = git('log', '-1', '--format=%H', commit, '--', 'LICENSE') !== '';
  const ship = SHIP.filter((file) => file !== 'LICENSE' || hadLicense);
  const problems = checkFiles(git('ls-tree', '-r', '-z', '--name-only', commit).split('\0').filter(Boolean), ship);
  if (problems.length) throw new Error(problems.join('\n'));
  const version = readVersion((file) => git('show', commit + ':' + file));

  const out = path.join(dir, 'dist', version);
  const zips = STORES.map((store) => path.join(out, 'mid-roll-manager-' + version + '-' + store + '.zip'));
  const existing = zips.find((zip) => fs.existsSync(zip));
  if (existing) throw new Error(existing + ' already exists. It may be the one a store has: raise the version, or move it away first.');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mid-roll-manager-'));
  try {
    const built = path.join(tmp, 'package.zip');
    git('archive', '--format=zip', '-o', built, commit, ...ship);
    const found = lintProblems(lint(built));
    if (found.length) throw new Error('the add-on linter found something new, so no zip was written:\n' + found.join('\n'));
    fs.mkdirSync(out, { recursive: true });
    for (const zip of zips) fs.copyFileSync(built, zip, fs.constants.COPYFILE_EXCL);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { version, commit, zips, files: ship };
}

module.exports = { SHIP, LEAVE_OUT, ACCEPTED_WARNINGS, checkFiles, lintProblems, runLinter, build };

if (require.main === module) {
  try {
    const { version, commit, zips, files } = build(path.join(__dirname, '..'), process.argv[2] || 'HEAD');
    console.log('Mid-Roll Manager ' + version + ', built from ' + commit + ' (' + files.length + ' files, no new linter findings):');
    for (const zip of zips) console.log('  ' + zip);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
